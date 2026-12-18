'use strict';
// Windows only for --manual and --unattended. Never point at an installed app.
// --self-test uses synthetic bytes in a fresh temp tree without starting Electron.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const net=require('node:net'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {prepareQa}=require('./desktop-qa-isolation.cjs');
const {checkSource,checkStamps,expectedCommits,validateReady}=require('./test_desktop_native.cjs');
const {zipEntries}=require('./next-modeling/modeling-acceptance-fixtures.cjs');
const {fixture,cases,selectedTarget}=require('./desktop-input-zip-hook.cjs');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const same=(a,b)=>path.relative(a,b)==='';

function zipFiles(bytes){
    // Independently verify the stored CRCs and central directory names, not
    // merely the presence of a file with a ZIP suffix. Extract into memory only.
    const files=zipEntries(bytes);
    const end=bytes.length-22;
    const central=bytes.readUInt32LE(end+16);
    assert.equal(central+bytes.readUInt32LE(end+12),end);
    assert.equal(bytes.readUInt16LE(end+20),0,'No trailing ZIP comment');
    const lowercase=new Set();
    let pos=central,local=0;
    for(const [name] of files){
        assert.match(name,/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/,'Expected flat portable archive paths');
        const key=name.toLowerCase();
        assert.ok(!lowercase.has(key),'Duplicate Windows ZIP name');
        lowercase.add(key);
        assert.equal(bytes.readUInt32LE(pos),0x02014b50);
        const size=bytes.readUInt16LE(pos+28),extra=bytes.readUInt16LE(pos+30),comment=bytes.readUInt16LE(pos+32);
        assert.equal(bytes.readUInt32LE(pos+42),local);
        assert.equal(bytes.toString('utf8',pos+46,pos+46+size),name);
        const n=bytes.readUInt16LE(local+26),e=bytes.readUInt16LE(local+28);
        local+=30+n+e+bytes.readUInt32LE(local+18);
        pos+=46+size+extra+comment;
    }
    assert.equal(local,central);assert.equal(pos,end);
    return files;
}
async function verifyZip(engine,bytes){
    assert.ok(bytes.length>22&&bytes.length<256*1024,'Small synthetic ZIP only');
    const files=zipFiles(bytes);
    const requireNames=keys=>assert.deepEqual([...files.keys()].sort(),keys.sort(),engine+' exact names');
    const atoms=fixture.atoms;
    if(engine==='lammps'){
        requireNames(['in.workbench','structure.data','CHECKLIST.txt']);
        assert.match(files.get('in.workbench'),/^read_data\s+structure\.data\s*$/m);
        assert.match(files.get('in.workbench'),/^minimize\s/m);
        assert.doesNotMatch(files.get('in.workbench'),/^\s*(?:Atoms|create_atoms)\b/m);
        const {parseLammps}=await import('../web/structure/md.mjs');
        const fromData=parseLammps(files.get('structure.data'),'lammps-data').getFrame(0).atoms;
        assert.deepEqual(fromData.map(a=>[a.id,...a.position]),atoms.map(a=>[a.id,...a.position]));
    }else if(engine==='vasp'){
        requireNames(['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
        assert.equal(files.get('POTCAR.spec'),'Si\nO\n','Manifest lists only the ordered element placeholders');
        assert.ok(![...files.values()].some(text=>/TITEL\s*=|End of Dataset/i.test(text)));
        assert.match(files.get('INCAR'),/^NSW\s*=\s*0\s*$/m);
        assert.doesNotMatch(files.get('INCAR'),/^\s*(?:Cartesian|Direct)\s*$/mi);
        assert.match(files.get('KPOINTS'),/Gamma/i);
        const {parseStructure}=await import('../web/structure/index.mjs');
        const fromPoscar=parseStructure(files.get('POSCAR'),'poscar').getFrame(0).atoms;
        // POSCAR intentionally groups species. The checklist must record
        // the source-to-file row mapping, not change the Workbench order.
        const order=[0,2,1,3];
        assert.deepEqual(fromPoscar.map(a=>[a.element,...a.position]),order.map(i=>[atoms[i].element,...atoms[i].position]));
        for(const [i,source] of order.entries()){
            assert.ok(files.get('CHECKLIST.txt').split('\n').includes((i+1)+'\t'+(source+1)+'\t'+atoms[source].element));
        }
    }else{
        assert.equal(engine,'cp2k');
        requireNames(['new-structure.inp','structure.inc','method.inc','manifest.json','README.txt']);
        const manifest=JSON.parse(files.get('manifest.json'));
        assert.equal(manifest.main,'new-structure.inp');
        assert.deepEqual([...manifest.files].sort(),['method.inc','new-structure.inp','structure.inc']);
        const control=files.get(manifest.main),geometry=files.get('structure.inc');
        assert.match(control,/@INCLUDE\s+"structure\.inc"/);
        assert.doesNotMatch(control,/^\s*&COORD\b/mi);
        assert.match(geometry,/^\s*&COORD\b/mi);
        const {readCp2kInput,cp2kInitialSource}=await import('../web/structure/cp2k-input.mjs');
        const expanded=control.replace('@INCLUDE "structure.inc"',geometry);
        const fromCp2k=cp2kInitialSource(readCp2kInput(expanded)).getFrame(0).atoms;
        assert.deepEqual(fromCp2k.map(a=>[a.element,...a.position]),atoms.map(a=>[a.element,...a.position]));
    }
    return files.size;
}
function physical(file){
    const st=fs.lstatSync(file);
    assert.ok(!st.isSymbolicLink()&&(st.isDirectory()||st.isFile()&&st.nlink===1));
    assert.ok(same(file,fs.realpathSync.native(file)));
    return true;
}
function requireUnusedPort(port){
    return new Promise((resolve,reject)=>{
        const socket=net.createServer();
        socket.once('error',reject);
        socket.listen({port,host:'127.0.0.1',exclusive:true},()=>socket.close(err=>err?reject(err):resolve()));
    });
}
function parseRunArgs(args){
    const [opt,root,runMode,...stamps]=args;
    if(opt!=='--package'||!root||!path.isAbsolute(root)||!['--manual','--manual-extended','--unattended','--unattended-extended'].includes(runMode))
        throw Error('Usage: node tools/test_desktop_input_zip.cjs --package <absolute temporary static QA build> --manual|--manual-extended|--unattended|--unattended-extended [--local-commit SHA|--release-commit SHA]');
    return {source:path.resolve(root),mode:runMode.slice(2),expected:expectedCommits(stamps)};
}
async function selfTest(){
    const testRoot=path.join(os.tmpdir(),'mathpc-qa-abcdef','build-desktop-qa-test');
    for(const mode of ['manual','manual-extended','unattended','unattended-extended'])
        assert.equal(parseRunArgs(['--package',testRoot,'--'+mode]).mode,mode);
    for(const args of [[],['--package',testRoot],['--package',testRoot,'--auto'],
        ['--package','relative','--unattended'],['--package',testRoot,'--manual','--unattended']])
        assert.throws(()=>parseRunArgs(args));
    const {batchArchive}=await import('../web/structure/batch.mjs');
    const {buildLammpsProject}=await import('../web/structure/lammps-project.mjs');
    const {buildVaspProject}=await import('../web/structure/vasp-project.mjs');
    const {buildCp2kInput,defaultCp2kOptions}=await import('../web/structure/cp2k-builder.mjs');
    const {cp2kPackagePlan,cp2kPackageFiles}=await import('../web/structure/cp2k-delivery.mjs');
    const result=buildCp2kInput(fixture,defaultCp2kOptions(fixture,'new-structure'));
    for(const [engine,files] of [
        ['lammps',buildLammpsProject(fixture,{job:'minimize'}).files],
        ['vasp',buildVaspProject(fixture,{},'lattice').files],
        ['cp2k',cp2kPackageFiles(cp2kPackagePlan(result,'new-structure'))]
    ]) await verifyZip(engine,Buffer.from(await batchArchive(files).arrayBuffer()));
    const unsafe=Buffer.from(await batchArchive([{name:'POTCAR',text:'synthetic unexpected payload'}]).arrayBuffer());
    await assert.rejects(verifyZip('vasp',unsafe));
    const malformed=Buffer.from(await batchArchive([{name:'../outside',text:'synthetic'}]).arrayBuffer());
    assert.throws(()=>zipFiles(malformed));
    // Check the real-dialog result guard with synthetic reply values, not with
    // a platform Save dialog. It must reject anything outside this output.
    const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-input-zip-selftest-'));
    const out=path.join(scratch,'output'),name=cases[0].name;
    fs.mkdirSync(out);
    try{
        assert.equal(selectedTarget({canceled:true},out,scratch,name,true).canceled,true);
        assert.equal(selectedTarget({canceled:false,filePath:path.join(out,name)},out,scratch,name,false).canceled,false);
        assert.throws(()=>selectedTarget({canceled:false,filePath:path.join(scratch,name)},out,scratch,name,false));
        assert.throws(()=>selectedTarget({canceled:false,filePath:path.join(out,'wrong.zip')},out,scratch,name,false));
        assert.throws(()=>selectedTarget({canceled:true},out,scratch,name,false));
        assert.deepEqual(fs.readdirSync(out),[]);
    } finally {fs.rmdirSync(out);fs.rmdirSync(scratch);}
    console.log('PASS three real engine writers, independent ZIP extraction, paths, atom order, no POTCAR body, native picker result guard (synthetic replies only)');
}
async function run(args){
    const {source,mode,expected}=parseRunArgs(args);
    const nativeDialogs=mode.startsWith('manual'),extended=mode.endsWith('-extended');
    assert.equal(process.platform,'win32');
    assert.ok(Number(process.versions.node.split('.')[0])>=22,'Node 22+ required');
    checkSource(source,expected);
    for(const rel of [
        'electron/generated-archive.js','web/structure/workbench.mjs','web/structure/lammps-project-view.mjs',
        'web/structure/lammps-project.mjs','web/structure/vasp-project-view.mjs','web/structure/vasp-project.mjs',
        'web/structure/cp2k-builder-view.mjs','web/structure/cp2k-lessons.mjs','web/structure/input-guide.mjs'
    ]){
        const bundled=path.join(source,'resources','app',rel.startsWith('web/')?'runtime':'',rel);
        physical(bundled);
        assert.ok(fs.readFileSync(bundled).equals(fs.readFileSync(path.join(__dirname,'..',rel))),rel+' must match checkout');
    }
    const scratchDir=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-qa-')),packageDir=path.join(scratchDir,'package');
    console.log('Isolated input ZIP scratch (retained): '+scratchDir);
    physical(scratchDir);
    fs.cpSync(source,packageDir,{recursive:true,force:false,errorOnExist:true,filter:physical});
    checkStamps(packageDir,expected);
    const qa=await prepareQa({packageDir,scratchDir,expected,suite:'input-zip'});
    validateReady(qa,packageDir,scratchDir,'input-zip');
    await requireUnusedPort(qa.port);
    const token=crypto.randomBytes(16).toString('hex');
    console.log(nativeDialogs&&extended?'12 real native Windows Save dialogs in a Chinese output path; follow each collision/cancellation instruction.':nativeDialogs
        ? 'Six native Save dialogs: LAMMPS, VASP, CP2K. Cancel the first and Save the second for each engine. Leave path and name unchanged.'
        : 'Unattended Electron ZIP QA: synthetic Save-dialog replies only; no Windows system dialog is tested.');
    const proc=spawn(qa.executable,qa.args,{cwd:packageDir,windowsHide:true,shell:false,
        env:{...qa.env,MATHPC_QA_TOKEN:token,MATHPC_QA_SAVE_PROMPT:mode},stdio:['ignore','pipe','pipe']});
    proc.stdout.pipe(process.stdout,{end:false});proc.stderr.resume();
    const code=await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>{
            proc.stdout.destroy();proc.stderr.destroy();proc.unref();
            reject(Error('Input ZIP QA timeout. No relaunch or cleanup attempted.'));
        },extended?810000:nativeDialogs?345000:175000);
        proc.once('error',error=>{clearTimeout(timeout);reject(error);});
        proc.once('close',(code,signal)=>{clearTimeout(timeout);if(signal)reject(Error('Unexpected QA exit'));else resolve(code);});
    });
    assert.equal(code,0,'QA desktop did not quit cleanly');
    const report=read(path.join(scratchDir,'input-zip-report.json'));
    assert.ok(report.pid===proc.pid&&report.token===token);
    assert.equal(report.mode,mode);
    assert.equal(report.nativeDialogs,nativeDialogs);
    if(!report.ok)throw Error(mode+' input ZIP QA failed at '+report.stage);
    const checks=extended?[[true,false],[false,false],[true,true],[false,true]]:[[true,false],[false,false]];
    assert.deepEqual(report.saves,cases.flatMap(({engine,name,title})=>checks.map(([cancel,existing])=>({engine,name,cancel,title,...(extended&&{existing})}))));
    assert.deepEqual(report.atoms,fixture.atoms.map(a=>[a.element,...a.position]));
    const owned=read(path.join(scratchDir,'qa-state','owned-'+proc.pid+'.json'));
    assert.ok(owned.app==='remotedrive-term'&&owned.port===qa.port&&owned.build&&Number.isSafeInteger(owned.javaPid));
    assert.deepEqual(fs.readdirSync(qa.outputDir).sort(),cases.map(step=>step.name).sort());
    for(const {engine,name} of cases) {
        const file=path.join(qa.outputDir,name);physical(file);
        const bytes=fs.readFileSync(file),count=await verifyZip(engine,bytes);
        console.log('PASS '+mode+' '+engine+': cancelled without writing, Electron ZIP saved, '+count+
            ' verified entries; SHA-256 '+crypto.createHash('sha256').update(bytes).digest('hex'));
    }
    for(let i=0;;i++){
        try {await requireUnusedPort(qa.port);break;}
        catch(error){if(i>=40||error.code!=='EADDRINUSE')throw error;await new Promise(resolve=>setTimeout(resolve,125));}
    }
    checkSource(source,expected);
    console.log('PASS '+mode+' three Electron ZIP round trips; original unsaved frame and source order unchanged, isolated backend released.'+
        (nativeDialogs?' Windows system dialogs exercised.':' Windows system dialogs not exercised.'));
}
module.exports={verifyZip,zipFiles};
if(require.main===module){
    const args=process.argv.slice(2);
    (args.length===1&&args[0]==='--self-test'?selfTest():run(args)).catch(e=>{
        console.error(e.message);process.exitCode=1;
    });
}
