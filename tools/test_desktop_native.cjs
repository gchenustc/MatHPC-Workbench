'use strict';
// Never point this at an installation. The only accepted input is a freshly
// built, empty test package under %TEMP%\mathpc-qa-XXXXXX\build-desktop-qa-<VERSION without dots>.
// --preflight creates a private second copy and validates it without launching.
// --run exercises the suite. --draft-only uses an independent, fresh profile
// for the two-start autosave proof even when an earlier ZIP check failed.
// For stamped packages append --local-commit <SHA> or --release-commit <SHA>
// to --preflight or --run. Supply the independent full Git commit; never
// derive it from the package itself. By default neither stamp may exist.
// Both launch only the hidden QA copy. No shell or debugging port.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const net=require('node:net'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const {bulk,zipEntries}=require('./next-modeling/modeling-acceptance-fixtures.cjs');
const {prepareQa,sourceVersion}=require('./desktop-qa-isolation.cjs');
const version=sourceVersion(),appName='MatHPC-Workbench.exe';
const buildName='build-desktop-qa-'+version.replaceAll('.','');
const sourceRoot=path.resolve(__dirname,'..');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const same=(a,b)=>path.relative(a,b)==='';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function permittedPackage(temp,dir,paths=path){
    const parts=paths.relative(temp,dir).split(paths.sep);
    return paths.isAbsolute(dir)&&parts.length===2&&/^mathpc-qa-[\w-]{6}$/.test(parts[0])&&parts[1]===buildName;
}
function real(file){
    const stat=fs.lstatSync(file);
    if(stat.isSymbolicLink()||!(stat.isFile()||stat.isDirectory())||!same(file,fs.realpathSync(file)))
        throw Error('The test build must contain only physical files and directories');
    return true;
}
function expectedCommits(args){
    const expected={localCommit:'',releaseCommit:''};
    if(!args.length)return expected;
    const [option,sha]=args;
    if(args.length!==2||!['--local-commit','--release-commit'].includes(option)||!/^[a-f0-9]{40}$/i.test(sha))
        throw Error('Expected exactly one local or release commit with its full 40-digit Git SHA');
    expected[option==='--local-commit'?'localCommit':'releaseCommit']=sha.toLowerCase();
    return expected;
}
function checkStamps(root,expected){
    for(const [name,sha] of [['LOCAL-SOURCE-COMMIT.txt',expected.localCommit],['RELEASE-COMMIT.txt',expected.releaseCommit]]){
        const file=path.join(root,name);
        const stat=fs.lstatSync(file,{throwIfNoEntry:false});
        if(!sha){assert.ok(!stat,'Unexpected build stamp: '+name);continue;}
        assert.ok(stat?.isFile()&&stat.nlink===1&&stat.size<=128,'Missing or invalid build stamp: '+name);
        assert.equal(fs.readFileSync(file,'utf8').trim().toLowerCase(),sha,'Wrong build stamp: '+name);
    }
}
function checkSource(root,expected=expectedCommits([])){
    assert.equal(sourceVersion(),version,'Source version changed during QA');
    if(!permittedPackage(os.tmpdir(),root))throw Error('Refusing anything other than a fresh '+version+' build in the QA temporary tree');
    real(path.dirname(root));real(root);
    checkStamps(root,expected);
    const app=path.join(root,'resources','app'),runtime=path.join(app,'runtime');
    const data=path.join(runtime,'data');
    for(const file of [path.join(root,appName),app,runtime,data,path.join(app,'package.json'),path.join(runtime,'VERSION')])real(file);
    const pkg=readJson(path.join(app,'package.json'));
    assert.equal(pkg.name,'remotedrive-term');
    assert.equal(pkg.version,version);
    assert.equal(pkg.main,'electron/main.js');
    assert.equal(fs.readFileSync(path.join(runtime,'VERSION'),'utf8').trim(),version);
    assert.equal(fs.readdirSync(data).length,0,'Refusing a nonempty runtime profile');
    assert.ok(!fs.existsSync(path.join(root,'resources','app.asar')),'Unexpected second application');
    for(const name of ['electron/main.js','electron/preload.js','electron/local-workspace.js','electron/runtime-evidence.js',
        'web/structure/local-workspace.mjs','web/structure/local-reopen.mjs','web/structure/handoff-audit-view.mjs','web/structure/reaction-free-energy-view.mjs',
        'web/index.html','web/structure/model-recipes-panel.mjs','web/structure/model-recipes.mjs']){
        const packaged=path.join(name.startsWith('web/')?runtime:app,name);
        real(packaged);
        assert.ok(fs.readFileSync(path.join(sourceRoot,name)).equals(fs.readFileSync(packaged)),
            'Static build differs from checkout: '+name);
    }
}
function validateReady(qa,packageDir,scratchDir,suite){
    const {port,executable,args,env,outputDir,profileDir}=qa;
    assert.ok(Number.isInteger(port)&&port>1024&&port<=65535&&![18763,18764].includes(port));
    assert.ok(same(executable,path.join(packageDir,appName)));real(executable);
    assert.ok(Array.isArray(args)&&args.every(a=>typeof a==='string'&&!/--(?:remote-debugging|inspect|no-sandbox)/i.test(a)));
    assert.ok(!Object.keys(env).some(k=>/^(?:NODE_OPTIONS|NODE_PATH|ELECTRON_RUN_AS_NODE|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)$/i.test(k)));
    assert.ok(same(outputDir,path.join(scratchDir,suite==='input-zip'?'output-中文':'output')));real(outputDir);
    assert.equal(fs.readdirSync(outputDir).length,0);
    const rel=path.relative(path.join(scratchDir,'qa-state'),profileDir);
    assert.ok(!path.isAbsolute(rel)&&!rel.split(path.sep).includes('..'));real(profileDir);
    const app=path.join(packageDir,'resources','app');
    assert.equal(readJson(path.join(app,'package.json')).main,'electron/desktop-qa-main.cjs');
    real(path.join(app,'electron','desktop-qa-main.cjs'));
    assert.equal(fs.readdirSync(path.join(app,'runtime','data')).length,0);
}
async function requireUnusedPort(port){
    // Exclusively bind our disposable port. Never send a request to a listener
    // whose identity has not yet been established by the isolation bootstrap.
    await new Promise((resolve,reject)=>{
        const server=net.createServer();
        server.once('error',reject);
        server.listen({host:'127.0.0.1',port,exclusive:true},()=>server.close(err=>err?reject(err):resolve()));
    });
}
async function verifyArchives(outputDir){
    assert.deepEqual(fs.readdirSync(outputDir).sort(),['model-recipe.zip','model-recipes.zip']);
    const load=name=>{
        const file=path.join(outputDir,name);
        real(file);
        const stat=fs.statSync(file);
        assert.ok(stat.size>=22&&stat.size<64*1024*1024);
        return zipEntries(fs.readFileSync(file));
    };
    const recipe=load('model-recipe.zip'),models=load('model-recipes.zip');
    assert.deepEqual([...recipe.keys()],['recipe.json']);
    assert.equal(recipe.get('recipe.json'),models.get('recipe.json'));
    const data=JSON.parse(recipe.get('recipe.json')),manifest=JSON.parse(models.get('manifest.json'));
    assert.equal(data.version,1);
    assert.ok(data.steps.some(s=>s.op==='slab')&&data.steps.some(s=>s.op==='fixBottom'));
    assert.equal(manifest.format,'extxyz');
    assert.equal(manifest.models.length,1);
    assert.ok(manifest.models[0].file.endsWith('.extxyz'));
    const {parseStructure}=await import('../web/structure/index.mjs');
    const frame=parseStructure(models.get(manifest.models[0].file),'extxyz').getFrame(0);
    assert.equal(frame.atoms.length,16);
    assert.ok(frame.atoms.every(a=>a.element==='Cu'));
    assert.equal(frame.atoms.filter(a=>a.movable?.every(v=>v===false)).length,8);
    return {entries:models.size,atoms:frame.atoms.length};
}
async function runPhase({qa,scratchDir,packageDir,phase,token,draftOnly}){
    const reportFile=path.join(scratchDir,'phase'+phase+'.json');
    assert.ok(!fs.existsSync(reportFile));
    await requireUnusedPort(qa.port);
    const proc=spawn(qa.executable,qa.args,{cwd:packageDir,windowsHide:true,shell:false,
        env:{...qa.env,MATHPC_QA_PHASE:String(phase),MATHPC_QA_TOKEN:token,MATHPC_QA_DRAFT_ONLY:draftOnly?'1':'0'},stdio:['ignore','pipe','pipe']});
    proc.stdout.resume();proc.stderr.resume();
    const code=await new Promise((resolve,reject)=>{
        const limit=setTimeout(()=>{
            // Only the test hook may call app.quit(). A hung app blocks the next
            // phase and cleanup; never force-stop a user or unknown process.
            proc.stdout.destroy();proc.stderr.destroy();proc.unref();
            reject(Error('Native QA timeout; no relaunch or cleanup attempted'));
        },115000);
        proc.once('error',e=>{clearTimeout(limit);reject(e);});
        proc.once('close',(n,signal)=>{clearTimeout(limit);if(signal)reject(Error('Unexpected desktop exit'));else resolve(n);});
    });
    assert.equal(code,0,'Desktop must quit cleanly');
    const report=readJson(reportFile);
    assert.ok(report.pid===proc.pid&&report.phase===phase&&report.token===token);
    if(!report.ok)throw Error('Native QA failed at '+report.stage+' ('+report.issue+')');
    const owned=readJson(path.join(scratchDir,'qa-state','owned-'+proc.pid+'.json'));
    assert.equal(owned.app,'remotedrive-term');
    assert.equal(owned.port,qa.port);
    assert.ok(Number.isInteger(owned.javaPid)&&owned.javaPid>0&&owned.javaPid!==proc.pid&&owned.build);
    assert.ok(report.steps.includes('owned-main-empty-servers'));
    assert.ok(report.steps.includes(phase===1?'draft-autosave':'draft-restored-unconfirmed'));
    assert.deepEqual(report.handCheck,[[1,0.75,0.95,0.95],[-1,-0.50,-0.70,0.25]]);
    assert.deepEqual(report.closures.map(x=>x.selector),draftOnly?['.rs-reaction-energy']:
        ['.rs-handoff-audit','.rs-handoff-audit','.rs-reaction-energy']);
    for(const x of report.closures)assert.ok(Number.isInteger(x.pendingCleanup)&&x.pendingCleanup>=0);
    if(!draftOnly){
        for(const step of ['about-'+version+'-aligned-isolated-desktop','local-handoff-zip-entry',
            'ordinary-research-zip-two-matches','busy-second-retry-cleared','ordinary-artifact-zip-one-match',
            'zip-close-reopen-next-action'])assert.ok(report.steps.includes(step),step);
    }
    if(phase===1&&!draftOnly){
        assert.ok(report.steps.includes('ctrl-k-detached-recipes'));
        for(const step of ['local-failed-structure-text-reopened','local-text-refresh-and-retry-clean',
            'failed-detached-read-retried','local-change-protected-working-copy',
            'same-bytes-reused-and-fresh-after-close'])assert.ok(report.steps.includes(step),step);
        assert.equal(report.pickCount,3);
        assert.deepEqual(report.saves,['model-recipe.zip','model-recipes.zip'].flatMap(name=>[{name,cancel:true},{name,cancel:false}]));
    }else{
        assert.equal(report.pickCount,0);assert.deepEqual(report.saves,[]);
    }
    for(let i=0;;i++){
        try{await requireUnusedPort(qa.port);break;}
        catch(e){if(i>=40||e.code!=='EADDRINUSE')throw e;await wait(125);}
    }
    assert.equal(fs.readFileSync(path.join(scratchDir,'input','Cu-native.vasp'),'utf8'),bulk);
    console.log('PASS desktop phase '+phase+': '+report.steps.join(', ')+', pending cleanup: '+
        report.closures.map(x=>x.pendingCleanup).join('/')+', owned backend released');
    return {pid:proc.pid,...owned};
}
async function main(args){
    if(args.length<3||args[0]!=='--package'||!['--preflight','--run','--draft-only'].includes(args[2])||!path.isAbsolute(args[1]))
        throw Error('Usage: node tools/test_desktop_native.cjs --package <absolute temporary static QA build> --preflight|--run|--draft-only [--local-commit SHA|--release-commit SHA]');
    const expected=expectedCommits(args.slice(3));
    if(args.length>3&&args[2]==='--draft-only')throw Error('Use --run for stamped runtime checks');
    assert.equal(process.platform,'win32');assert.ok(Number(process.versions.node.split('.')[0])>=22);
    const source=path.resolve(args[1]);
    checkSource(source,expected);
    const scratchDir=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-qa-'));
    console.log('Native QA scratch (retained): '+scratchDir);
    real(scratchDir);
    const packageDir=path.join(scratchDir,'package');
    fs.cpSync(source,packageDir,{recursive:true,force:false,errorOnExist:true,filter:real});
    checkStamps(packageDir,expected);
    const qa=await prepareQa({packageDir,scratchDir,expected});
    validateReady(qa,packageDir,scratchDir);
    fs.mkdirSync(path.join(scratchDir,'input'));
    fs.writeFileSync(path.join(scratchDir,'input','Cu-native.vasp'),bulk,{flag:'wx'});
    await requireUnusedPort(qa.port);
    console.log('PASS private '+version+' copy, empty data, isolated profile, temporary loopback port, synthetic input');
    console.log('PASS package commit markers: '+JSON.stringify(expected));
    if(args[2]==='--preflight')return;
    const draftOnly=args[2]==='--draft-only';
    const token=crypto.randomBytes(16).toString('hex');
    const first=await runPhase({qa,scratchDir,packageDir,phase:1,token,draftOnly});
    if(!draftOnly){
        const zip=await verifyArchives(qa.outputDir);
        console.log('PASS ZIP paths, CRC, recipe parity, '+zip.entries+' model entries, '+zip.atoms+' Cu atoms, 8 constrained');
    }
    const second=await runPhase({qa,scratchDir,packageDir,phase:2,token,draftOnly});
    assert.notEqual(first.pid,second.pid);assert.notEqual(first.javaPid,second.javaPid);
    assert.equal(first.build,second.build);
    if(draftOnly)assert.deepEqual(fs.readdirSync(qa.outputDir),[]);
    else await verifyArchives(qa.outputDir);
    checkSource(source,expected);
    checkStamps(packageDir,expected);
    console.log('PASS clean restart with a fresh application and backend; saved draft reopened unconfirmed. Hidden windows; DOM keys and simulated picker responses in the full suite.');
}
module.exports={expectedCommits,checkStamps,permittedPackage,checkSource,validateReady,verifyArchives};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
