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
    let handler, native;
    const dialog = {
        showSaveDialog:async (win,opts)=>{
            assert.equal(win,owner);
            assert.equal(path.dirname(opts.defaultPath),dir);
            state.picker=opts;
            return {canceled:!!state.cancelPicker,filePath:state.target};
        },
        showMessageBox:async (win,opts)=>{
            assert.equal(win,owner);
            state.prompts.push(opts);
            await state.duringPrompt?.();
            return {response:state.answer};
        }
    };
    const io=Object.create(fs.promises);
    state.io=io;
    vm.runInNewContext(handlerSource,{
        require,fs:{promises:io},path,Buffer,process:{platform:process.platform},app:{getPath:()=>dir},dialog,uiLanguage:lang,label:s=>s,validBatchName,
        isAppFrame:()=>false,structureContext:()=>state.untrusted ? undefined : {win:owner},
        ipcMain:{handle:(channel,fn)=>{assert.equal(channel,'rdt-save-structure');handler=fn;}}
    });
    const electron = {
        contextBridge:{exposeInMainWorld:(name,api)=>{assert.equal(name,'rdtNative');native=api;}},
        ipcRenderer:{invoke:(channel,payload)=>{
            assert.equal(channel,'rdt-save-structure');
            assert.equal('path' in payload,false);
            return handler({},payload);
        }}
    };
    vm.runInNewContext(read('preload.js'),{require:name=>{assert.equal(name,'electron');return electron;}});
    state.save=(name='frame.vasp',options={allowReplace:true})=>native.saveStructure(name,'new frame\n',options);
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
    for (const dest of ['notes.txt','XDATCAR','other.cif','program.exe']) {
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
