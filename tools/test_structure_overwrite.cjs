'use strict';
// Isolated preload + main-process save handler. Dialog responses are synthetic; all I/O is in a fresh temp directory.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const {validBatchName} = require('../electron/structure-batch.js');
const read = name => fs.readFileSync(path.join(__dirname,'../electron',name),'utf8');
const main = read('main.js');
function section(start,end) {
    const a=main.indexOf(start), b=main.indexOf(end,a+start.length);
    assert.ok(a>=0 && b>a);
    return main.slice(a,b);
}
const handlerSource = [
    section('const validExportName =','async function saveStructureBatch('),
    section('async function saveGeneratedFile(', '// ---- tray:'),
    section("ipcMain.handle('rdt-save-structure',", "ipcMain.handle('rdt-save-analysis-pdf',")
].join('\n');

function fixture(t,lang='zh-CN') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-save-test-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const owner = {isDestroyed:()=>state.closed};
    const state = {dir,target:path.join(dir,'POSCAR'),prompts:[],answer:0,closed:false};
    let native;
    const dialog = {
        showSaveDialog:async (win,opts)=>{
            assert.equal(win,owner);
            assert.equal(path.dirname(opts.defaultPath),dir);
            state.picker=opts;
            return {canceled:!!state.cancelPicker,filePath:state.target};
        },
        showOpenDialog:async (win,opts)=>{
            assert.equal(win,owner);
            assert.ok(opts.properties.includes('openFile') && !opts.properties.includes('multiSelections'));
            state.openPicker=opts;
            return {canceled:!!state.cancelPicker,filePaths:[state.target]};
        },
        showMessageBox:async (win,opts)=>{
            assert.equal(win,owner);
            state.prompts.push(opts);
            await state.duringPrompt?.();
            return {response:state.answer};
        }
    };
    // Simulated OS key vault survives renderer/main restarts. No actual key store or account is used.
    const keys=new Map(),safeStorage={
        isEncryptionAvailable:()=>!state.offline,
        getSelectedStorageBackend:()=>state.weak ? 'basic_text':'test-vault',
        encryptString:s=>{const id=require('node:crypto').randomBytes(24);keys.set(id.toString('hex'),s);return id;},
        decryptString:id=>state.lostKey ? '00'.repeat(32) : keys.get(id.toString('hex'))
    };
    const io=Object.create(fs.promises),profile=path.join(dir,'profile');
    fs.mkdirSync(profile,{mode:0o700});
    state.io=io;
    state.store=path.join(profile,'structure-recovery-v1');
    state.records=()=>fs.readdirSync(state.store).flatMap(slot=>{
        const folder=path.join(state.store,slot);
        return fs.readdirSync(folder).map(n=>path.join(folder,n));
    });
    state.restart=()=>{
        const handlers=new Map();
        delete require.cache[require.resolve('../electron/structure-recovery.js')];
        const {replaceStructure,sameStructureFormat}=require('../electron/structure-recovery.js');
        vm.runInNewContext(handlerSource,{
            require,fs:{promises:io},path,Buffer,app:{getPath:key=>key==='userData'?profile:dir},
            dialog,uiLanguage:lang,label:s=>s,validBatchName,replaceStructure,sameStructureFormat,safeStorage,
            isAppFrame:()=>false,structureContext:()=>state.untrusted ? undefined : {win:owner},
            ipcMain:{handle:(channel,fn)=>handlers.set(channel,fn)}
        });
        state.rawRestore=(...args)=>handlers.get('rdt-restore-structure-previous')({},...args);
        const electron = {
            contextBridge:{exposeInMainWorld:(name,api)=>{assert.equal(name,'rdtNative');native=api;}},
            ipcRenderer:{invoke:(channel,...args)=>{
                if (channel==='rdt-restore-structure-previous') assert.equal(args.length,0);
                else {
                    assert.equal(channel,'rdt-save-structure');
                    assert.equal('path' in args[0],false);
                }
                return handlers.get(channel)({},...args);
            }}
        };
        vm.runInNewContext(read('preload.js'),{location:{protocol:'http:'},require:name=>{assert.equal(name,'electron');return electron;}});
    };
    state.restart();
    state.restore=(...args)=>native.restoreStructurePrevious(...args);
    state.save=(name='frame.vasp',options={allowReplace:true},body='new frame\n')=>native.saveStructure(name,body,options);
    state.content=()=>fs.readFileSync(state.target,'utf8');
    state.write=(text='old frame\n')=>fs.writeFileSync(state.target,text);
    state.clean=()=>assert.ok(!fs.readdirSync(dir).some(n=>n.startsWith('.rdt-structure-')));
    return state;
}

test('current frame: new save stays exclusive, picker cancel and native default cancel leave bytes intact',async t=>{
    const q=fixture(t);
    q.cancelPicker=true;
    assert.equal((await q.save()).cancelled,true);
    assert.ok(!fs.existsSync(q.target));
    q.cancelPicker=false;
    assert.equal((await q.save()).path,q.target);
    assert.equal(q.prompts.length,0);
    q.write();
    assert.equal((await q.save()).cancelled,true);
    assert.equal(q.content(),'old frame\n');
    const [warning]=q.prompts;
    assert.equal(warning.detail.split('\n')[0],q.target);
    assert.match(warning.detail,/只写入当前帧.*其他轨迹帧/);
    assert.equal(warning.defaultId,0);assert.equal(warning.cancelId,0);
    assert.equal(warning.buttons[0],'取消');
    q.clean();
});

test('renderer routing and both native and remote replacement agree for derived names, aliases and archives',async()=>{
    const {detectStructure}=await import('../web/structure/index.mjs');
    const {sameStructureFormat}=require('../electron/structure-recovery.js');
    const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
    const route=html.slice(html.indexOf('function structureReplacementName('),html.indexOf('async function saveStructureFile('));
    const remote=vm.runInNewContext(route+'\nstructureReplacementName',{structureFormat:detectStructure});
    const proposals={poscar:'frame.vasp',xyz:'frame.xyz',extxyz:'frame.extxyz',pdb:'frame.pdb',cif:'frame.cif','lammps-data':'frame.data'};
    for(const [format,names,readOnly=false] of [
        ['poscar',['XDATCAR-derived.vasp','XDATCAR-1.VASP','POSCAR','POSCAR.optimized','CONTCAR.final','Cu.poscar','run.contcar']],
        ['xyz',['POSCAR-derived.xyz','CONTCAR-12.ExtXYZ','XDATCAR.xyz']],
        ['pdb',['POSCAR-frame.pdb','XDATCAR.ENT']],['cif',['XDATCAR.cif','CONTCAR-2.CIF']],
        ['lammps-data',['POSCAR-derived.data','dump.2.data']],['lammps-data',['POSCAR.lmp','CONTCAR.lammps','data.sample'],true],
        ['xdatcar',['XDATCAR','XDATCAR.large','XDATCAR_2025','POSCAR.xdatcar'],true],
        ['lammps-dump',['dump.production','POSCAR.dump','CONTCAR.lammpstrj'],true],
        ['', ['ordinary.txt','XDATCAR.gz','POSCAR.bz2','CONTCAR.xz','dump.zip','POSCAR.zst','POSCAR.7z'],true]
    ]) for(const name of names){
        assert.equal(detectStructure('/fixture/'+name),format,name);
        for(const [kind,file] of Object.entries(proposals)){
            const canReplace=!readOnly && format===(kind==='extxyz'?'xyz':kind);
            assert.equal(sameStructureFormat(file,name),canReplace,'native '+file+' to '+name);
            assert.equal(remote(kind,name),canReplace,'remote '+file+' to '+name);
        }
    }
});

test('explicit English confirmation replaces same-format aliases through a staged rename',async t=>{
    const q=fixture(t,'en');
    q.answer=1;
    const moves=[];
    q.io.rename=async (from,to)=>{
        assert.equal(path.dirname(path.dirname(from)),q.dir);
        assert.equal(fs.readFileSync(to,'utf8'),'old frame\n');
        moves.push(to);
        return fs.promises.rename(from,to);
    };
    for (const [name,dest] of [['out.vasp','POSCAR'],['out.vasp','CONTCAR'],['out.vasp','Cu.poscar'],
        ['out.vasp','POSCAR.optimized'],['out.vasp','CONTCAR.final'],
        ['out.xyz','a.extxyz'],['out.extxyz','A.XYZ'],['out.cif','model.cif'],['out.pdb','sites.ent'],['out.data','atoms.data']]) {
        q.target=path.join(q.dir,dest); q.write();
        if (process.platform!=='win32') fs.chmodSync(q.target,0o600);
        assert.equal((await q.save(name)).path,q.target);
        if (process.platform!=='win32') assert.equal(fs.statSync(q.target).mode & 0o777,0o600);
        assert.equal(q.content(),'new frame\n');
        assert.equal(moves.at(-1),q.target);
        assert.equal(q.prompts.at(-1).buttons[1],'Replace file');
        assert.match(q.prompts.at(-1).detail,/Only the current frame/);
        q.clean();
    }
    assert.equal(moves.length,10);
});

test('no implicit replace for old clients, untrusted requests, analyses, archives, unrelated targets or wrong formats',async t=>{
    const q=fixture(t);
    q.answer=1;q.write();
    q.untrusted=true;
    assert.equal((await q.save()).cancelled,true);
    assert.equal(q.picker,undefined);
    q.untrusted=false;
    for (const options of [null,{}, {allowReplace:'true'}, {allowReplace:1}]) assert.ok((await q.save('frame.vasp',options)).error);
    for (const proposal of ['curve.dat','chart.svg','a.pdf','map.cube','case.zip','frame.png','cp2k.inp','../file.vasp'])
        assert.ok((await q.save(proposal)).error);
    for (const dest of ['notes.txt','XDATCAR','other.cif','program.exe','POSCAR-derived.xyz','POSCAR-1.cif','CONTCAR.final.gz','POSCAR.xdatcar']) {
        q.target=path.join(q.dir,dest);q.write();
        assert.ok((await q.save()).error);
        assert.equal(q.content(),'old frame\n');
    }
    assert.equal(q.prompts.length,0);
    q.clean();
});

test('existing links and directories are never offered for replacement', async t=>{
    const q=fixture(t);
    q.answer=1;
    const real=path.join(q.dir,'real.vasp');
    fs.writeFileSync(real,'keep');
    fs.linkSync(real,q.target);
    assert.ok((await q.save()).error);
    fs.unlinkSync(q.target);
    const folder=path.join(q.dir,'directory.vasp');fs.mkdirSync(folder);
    q.target=folder;
    assert.ok((await q.save()).error);
    q.target=path.join(q.dir,'link.vasp');
    fs.symlinkSync(folder,q.target,process.platform==='win32'?'junction':'dir');
    assert.ok((await q.save()).error);
    assert.equal(fs.readFileSync(real,'utf8'),'keep');
    assert.equal(q.prompts.length,0);
    q.clean();
});

test('recheck target after consent: in-place edits, swapped file, removal and closed window all stop commit',async t=>{
    const q=fixture(t);
    q.answer=1;
    q.write();
    q.duringPrompt=()=>q.write('different\n');
    assert.ok((await q.save()).error);
    assert.equal(q.content(),'different\n');
    q.duringPrompt=()=>{fs.renameSync(q.target,path.join(q.dir,'before.vasp'));q.write('replacement\n');};
    assert.ok((await q.save()).error);
    assert.equal(q.content(),'replacement\n');
    q.duringPrompt=()=>fs.unlinkSync(q.target);
    assert.ok((await q.save()).error);
    assert.equal(fs.existsSync(q.target),false);
    q.write();q.duringPrompt=()=>{q.closed=true;};
    assert.ok((await q.save()).cancelled);
    assert.equal(q.content(),'old frame\n');
    q.clean();
});

test('late new-file collision and failed rename preserve previous contents, with no staging residue',async t=>{
    const q=fixture(t);q.answer=1;
    q.io.link=async (from,to)=>{q.write('racing writer');return fs.promises.link(from,to);};
    assert.ok((await q.save()).error);
    assert.equal(q.prompts.length,0);
    assert.equal(q.content(),'racing writer');
    q.io.rename=async ()=>{throw Object.assign(Error('locked'),{code:'EPERM'});};
    assert.ok((await q.save()).error);
    assert.equal(q.content(),'racing writer');
    q.clean();
});

test('exact previous bytes survive restart, chooser cancellation, a second save, restore and swap back',async t=>{
    const q=fixture(t);
    const original=Buffer.from([0xef,0xbb,0xbf,...Buffer.from('original coordinates\r\n\r\n'),0,0xff]);
    q.write(original);q.answer=1;
    const first=await q.save();
    assert.equal(first.recoverable,true);assert.equal(first.replaced,true);
    assert.equal(q.records().length,1);
    const encrypted=fs.readFileSync(q.records()[0]);
    assert.ok(!encrypted.includes(original) && !encrypted.includes(Buffer.from(q.target)));
    q.restart();
    q.cancelPicker=true;
    assert.equal((await q.restore()).cancelled,true);
    q.cancelPicker=false;q.answer=0;
    assert.equal((await q.restore()).cancelled,true);
    const prompt=q.prompts.at(-1);
    assert.equal(prompt.buttons[1],'恢复上一版');assert.equal(prompt.cancelId,0);assert.equal(prompt.defaultId,0);
    assert.equal(prompt.detail.split('\n')[0],q.target);
    assert.ok(fs.readFileSync(q.records()[0]).equals(encrypted));assert.equal(q.content(),'new frame\n');
    q.answer=1;
    assert.equal((await q.restore('ignored renderer path')).restored,true);
    assert.ok(fs.readFileSync(q.target).equals(original));
    q.restart();
    assert.equal((await q.restore()).restored,true);
    assert.equal(q.content(),'new frame\n');
    assert.equal((await q.save('other.vasp',{allowReplace:true},'third frame\n')).recoverable,true);
    assert.equal(q.content(),'third frame\n');
    assert.equal(q.records().length,1);
    assert.equal((await q.restore()).restored,true);
    assert.equal(q.content(),'new frame\n');assert.equal(q.records().length,1);
    q.clean();
});

test('cleanup failure never breaks the verified version; next successful swap retires only authentic records',async t=>{
    const q=fixture(t);q.write();q.answer=1;
    assert.ok((await q.save()).recoverable);
    const [first]=q.records();
    q.io.unlink=async file=>{if(file===first) throw Error('cleanup denied');return fs.promises.unlink(file);};
    assert.ok((await q.save('out.vasp',{allowReplace:true},'third')).recoverable);
    assert.equal(q.records().length,2);
    const unrelated=path.join(path.dirname(first),'0'.repeat(64)+'.mhp');
    fs.writeFileSync(unrelated,'not an application backup',{mode:0o600});
    delete q.io.unlink;
    q.restart();
    assert.ok((await q.restore()).restored);
    assert.equal(q.content(),'new frame\n');
    assert.equal(q.records().filter(name=>name!==unrelated).length,1);
    assert.equal(fs.readFileSync(unrelated,'utf8'),'not an application backup');
    q.clean();
});

test('IPC accepts no path and no foreign sender; unrelated and externally changed files cannot be restored',async t=>{
    const q=fixture(t,'en');q.write();q.answer=1;
    assert.ok((await q.save()).recoverable);
    assert.ok((await q.rawRestore(q.target)).cancelled);
    q.untrusted=true;
    assert.ok((await q.restore()).cancelled);
    assert.equal(q.openPicker,undefined);
    q.untrusted=false;
    const a=q.target;q.target=path.join(q.dir,'sibling.vasp');q.write('new frame\n');
    assert.ok((await q.restore()).error);
    q.target=a;q.write('out of band\n');
    assert.ok((await q.restore()).error);
    assert.equal(q.content(),'out of band\n');
    assert.equal(q.prompts.length,1);
    q.clean();
});

test('a failed backup write, failed restore commit or unavailable vault leaves both generations unchanged',async t=>{
    const q=fixture(t,'en');q.write();q.answer=1;
    assert.equal((await q.save()).recoverable,true);
    const [prior]=q.records(),bytes=fs.readFileSync(prior);
    q.offline=true;
    assert.ok((await q.restore()).error);
    assert.ok((await q.save()).error);
    q.offline=false;
    q.io.open=async (file,...args)=>{
        if (file.endsWith('.mhp') && args[0]==='wx') throw Error('simulated full disk');
        return fs.promises.open(file,...args);
    };
    assert.ok((await q.save('out.vasp',{allowReplace:true},'unpublished')).error);
    delete q.io.open;
    q.io.rename=async ()=>{throw Error('simulated rename failure');};
    assert.ok((await q.restore()).error);
    assert.ok((await q.save()).error);
    delete q.io.rename;
    assert.deepEqual(q.records(),[prior]);assert.ok(fs.readFileSync(prior).equals(bytes));
    assert.equal(q.content(),'new frame\n');
    q.lostKey=true;assert.ok((await q.restore()).error);q.lostKey=false;
    assert.ok((await q.restore()).restored);assert.equal(q.content(),'old frame\n');
    q.clean();
});

test('reject altered, substituted, or linked recovery records and recheck the selected file after consent',async t=>{
    const q=fixture(t);q.write();q.answer=1;
    assert.ok((await q.save()).recoverable);
    const [file]=q.records(),bytes=fs.readFileSync(file),corrupt=Buffer.from(bytes);
    corrupt[corrupt.length-1]^=1;fs.writeFileSync(file,corrupt);
    assert.ok((await q.restore()).error);
    fs.writeFileSync(file,bytes);
    const link=path.join(q.dir,'alias');fs.linkSync(file,link);
    assert.ok((await q.restore()).error);fs.unlinkSync(link);
    const first=q.target;q.target=path.join(q.dir,'B.vasp');q.write('other structure');
    assert.ok((await q.save()).recoverable);
    const other=q.records().find(x=>x!==file);
    fs.writeFileSync(file,fs.readFileSync(other));q.target=first;
    assert.ok((await q.restore()).error);
    fs.writeFileSync(file,bytes);
    q.duringPrompt=()=>fs.writeFileSync(file,corrupt);
    assert.ok((await q.restore()).error);assert.equal(q.content(),'new frame\n');
    fs.writeFileSync(file,bytes);
    q.duringPrompt=()=>q.write('changed while confirming');
    assert.ok((await q.restore()).error);
    assert.equal(q.content(),'changed while confirming');
    q.clean();
});

test('reject a redirected profile vault and leave unrelated paths empty',async t=>{
    const q=fixture(t);q.write();q.answer=1;
    const unrelated=path.join(q.dir,'unrelated');
    fs.mkdirSync(unrelated,{mode:0o700});
    fs.symlinkSync(unrelated,q.store,process.platform==='win32'?'junction':'dir');
    assert.ok((await q.save()).error);
    assert.ok((await q.restore()).error);
    assert.deepEqual(fs.readdirSync(unrelated),[]);
    assert.equal(q.content(),'old frame\n');q.clean();
});
