'use strict';

// Real preload, main handlers and recovery store. Only the platform key vault
// and native dialogs are doubles. No live profile, Electron, or remote service.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const vm=require('node:vm');
const {createHash,randomBytes}=require('node:crypto');
const {validBatchName}=require('../electron/structure-batch.js');
const {replaceStructure,inspectStructure}=require('../electron/structure-recovery.js');
const read=name=>fs.readFileSync(path.join(__dirname,'../electron',name),'utf8');
const main=read('main.js');
const section=(from,to)=>{
    const a=main.indexOf(from),b=main.indexOf(to,a+1);
    assert.ok(a>=0 && b>a,'missing handler boundary: '+from);
    return main.slice(a,b);
};
const source=[
    section('const validExportName =','async function saveStructureBatch('),
    section('async function saveGeneratedFile(', '// ---- tray:'),
    section("ipcMain.handle('rdt-save-structure',","ipcMain.handle('rdt-save-analysis-pdf',")
].join('\n');
const inspectChannel='rdt-inspect-structure-previous';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const previous=Buffer.from('2\r\nsensitive old comment Ω\r\nCu 1 0 0\r\nCu 2 0 0\r\n');
const current='1\nprivate new comment\nN 0 0 1\n';

async function fixture(t,{old=previous,now=current,ext='xyz',lang='en'}={}) {
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-inspect-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const profile=path.join(dir,'profile'),target=path.join(dir,'sample.'+ext);
    fs.mkdirSync(profile,{mode:0o700});
    fs.writeFileSync(target,old,{flag:'wx'});
    const state={target,out:path.join(dir,'recovered.'+ext),choice:0,opens:[],prompts:[],saves:[]};
    const keys=new Map(),safeStorage={
        isEncryptionAvailable:()=>!state.locked,getSelectedStorageBackend:()=>'fixture',
        encryptString(value){const key=randomBytes(16);keys.set(key.toString('hex'),value);return key;},
        decryptString(key){return keys.get(key.toString('hex'));}
    };
    const handlers=new Map(),owner={isDestroyed:()=>false};
    const dialog={
        async showOpenDialog(win,opts){state.opens.push(opts);return {canceled:!!state.cancelOpen,filePaths:[target]};},
        async showMessageBox(win,opts){state.prompts.push(opts);return {response:state.choice};},
        async showSaveDialog(win,opts){
            state.saves.push(opts);
            state.duringPicker?.();
            return {canceled:!!state.cancelSave,filePath:state.out};
        }
    };
    const seeded=await replaceStructure({fs:fs.promises,profile,storage:safeStorage,owner,
        dialog:{showMessageBox:async()=>({response:1})},text:(zh,en)=>en,target,content:Buffer.from(now)});
    assert.equal(seeded.recoverable,true,seeded.error);
    vm.runInNewContext(source,{require,fs,path,Buffer,app:{getPath:key=>key==='userData'?profile:dir},
        dialog,uiLanguage:lang,label:s=>s,validBatchName,replaceStructure,inspectStructure,safeStorage,
        isAppFrame:()=>false,structureContext:()=>state.untrusted?undefined:{win:owner},
        ipcMain:{handle:(channel,fn)=>handlers.set(channel,fn)}});
    const bridge={
        contextBridge:{exposeInMainWorld:(key,api)=>{assert.equal(key,'rdtNative');state.api=api;}},
        ipcRenderer:{invoke:(channel,...args)=>{
            assert.equal(channel,inspectChannel);
            assert.equal(args.length,0,'only the native picker supplies paths');
            return handlers.get(channel)({},...args);
        }}
    };
    vm.runInNewContext(read('preload.js'),{location:{protocol:'http:'},require:name=>{assert.equal(name,'electron');return bridge;}});
    state.inspect=async(...args)=>({...await state.api.inspectStructurePrevious(...args)});
    state.raw=(...args)=>handlers.get(inspectChannel)({},...args);
    const records=()=>fs.readdirSync(profile,{recursive:true}).filter(n=>n.endsWith('.mhp')).map(n=>path.join(profile,n));
    assert.equal(records().length,1);
    state.backup=records()[0];
    const snapshot=()=>[target,...records()].map(file=>{
        const {ino,mtimeNs}=fs.statSync(file,{bigint:true});
        return {file,ino,mtimeNs,bytes:fs.readFileSync(file)};
    });
    const before=snapshot();
    state.unchanged=()=>{
        assert.deepEqual(snapshot(),before,'current file and encrypted slot must not be replaced or rotated');
        assert.equal(fs.readdirSync(dir).some(n=>n.startsWith('.rdt-structure-')),false);
    };
    return state;
}

test('inspection is opt-in, native-path-only and read-only by default',async t=>{
    const q=await fixture(t);
    q.untrusted=true;assert.equal((await q.raw()).cancelled,true);q.untrusted=false;
    assert.equal((await q.raw(q.target)).cancelled,true);
    assert.equal(q.opens.length,0);
    q.cancelOpen=true;assert.deepEqual(await q.inspect(),{cancelled:true});q.cancelOpen=false;
    assert.equal(q.prompts.length,0);
    assert.deepEqual(await q.inspect('ignored renderer argument'),{inspected:true});
    assert.equal(q.opens.length,2);
    assert.ok(q.opens[1].properties.includes('openFile') && !q.opens[1].properties.includes('multiSelections'));
    const [prompt]=q.prompts;
    assert.equal(prompt.defaultId,0);assert.equal(prompt.cancelId,0);
    assert.match(prompt.buttons[0],/Close/i);assert.match(prompt.buttons[1],/Save previous version as/i);
    for(const bytes of [previous,Buffer.from(current)]) {
        assert.ok(prompt.detail.includes(digest(bytes)),'digest must cover the unmodified file bytes');
        assert.ok(prompt.detail.includes(String(bytes.length)));
    }
    assert.doesNotMatch(prompt.detail,/sensitive old comment|private new comment/);
    assert.equal(q.saves.length,0);q.unchanged();
});

test('Save As writes the exact previous bytes once and leaves both versions intact',async t=>{
    const q=await fixture(t,{lang:'zh-CN'});
    q.choice=1;q.cancelSave=true;
    const cancelled=await q.inspect();
    assert.ok(cancelled.cancelled && !cancelled.saved);
    assert.equal(fs.existsSync(q.out),false);q.unchanged();
    q.cancelSave=false;
    assert.deepEqual(await q.inspect(),{inspected:true,saved:true});
    assert.deepEqual(fs.readFileSync(q.out),previous);
    assert.match(q.prompts.at(-1).buttons[1],/上一版另存为/);
    q.unchanged();
    fs.writeFileSync(q.out,'other file');
    assert.ok((await q.inspect()).error);
    assert.equal(fs.readFileSync(q.out,'utf8'),'other file');
    q.out=q.target;assert.ok((await q.inspect()).error);
    q.out=path.join(path.dirname(q.target),'wrong.vasp');
    assert.ok((await q.inspect()).error);assert.equal(fs.existsSync(q.out),false);
    q.unchanged();
});

test('changed current file while the destination picker is open must not yield a stale copy',async t=>{
    const q=await fixture(t),backup=fs.readFileSync(q.backup);
    q.choice=1;q.duringPicker=()=>fs.writeFileSync(q.target,'changed elsewhere');
    assert.ok((await q.inspect()).error);
    assert.equal(fs.existsSync(q.out),false);
    assert.equal(fs.readFileSync(q.target,'utf8'),'changed elsewhere');
    assert.deepEqual(fs.readFileSync(q.backup),backup);
});

test('unavailable keys or damaged records cannot present an unverified preview or copy',async t=>{
    const q=await fixture(t);
    q.choice=1;q.locked=true;assert.ok((await q.inspect()).error);q.unchanged();
    q.locked=false;
    const bytes=fs.readFileSync(q.backup);bytes[bytes.length-1]^=1;fs.writeFileSync(q.backup,bytes);
    assert.ok((await q.inspect()).error);
    assert.deepEqual(q.prompts,[]);assert.deepEqual(q.saves,[]);
    assert.equal(fs.existsSync(q.out),false);
    assert.deepEqual(fs.readFileSync(q.backup),bytes);assert.equal(fs.readFileSync(q.target,'utf8'),current);
});

function summaries(q) {
    const {detail}=q.prompts.at(-1);
    const now=detail.indexOf('Current file'),old=detail.indexOf('Previous version');
    assert.ok(now>=0 && old>now,detail);
    return [detail.slice(now,old),detail.slice(old)];
}

test('verified XYZ frame metadata is independent; row order does not imply a displacement',async t=>{
    const old='2\nunknown IDs\nCu 1 0 0\nN 9 0 0\n2\nreversed\nN 8 0 0\nCu 2 0 0\n';
    const q=await fixture(t,{old});
    assert.deepEqual(await q.inspect(),{inspected:true});
    const [now,before]=summaries(q);
    assert.ok(now.includes(digest(current)) && before.includes(digest(old)));
    assert.match(now,/Frames\D+1\b/);assert.match(before,/Frames\D+2\b/);
    assert.match(now,/Atoms \(first frame\)\D+1\b/);assert.match(before,/Atoms \(first frame\)\D+2\b/);
    assert.match(before,/Elements \(first frame\).*Cu/);assert.doesNotMatch(now,/\bCu\b/);
    assert.doesNotMatch(q.prompts[0].detail,/(?:RMSD|displacement|atom map)\s*[:=]\s*[\d.]/i);
    q.unchanged();
});

test('POSCAR cell lengths use each version’s scale, not the open workbench frame',async t=>{
    const pos=scale=>'synthetic\n'+scale+'\n3 0 0\n0 4 0\n0 0 5\nSi\n1\nDirect\n0 0 0\n';
    const q=await fixture(t,{old:pos(2),now:pos(1),ext:'vasp'});
    assert.deepEqual(await q.inspect(),{inspected:true});
    const lengths=block=>block.split('\n').find(line=>line.includes('Cell lengths'))?.match(/\d+(?:\.\d+)?/g)?.map(Number);
    const [now,old]=summaries(q);
    assert.deepEqual(lengths(now),[3,4,5]);assert.deepEqual(lengths(old),[6,8,10]);
    q.unchanged();
});

test('incomplete, undecodable, unsupported or over-limit versions remain recoverable byte-for-byte',async t=>{
    const examples=[
        {old:current+'2\nunfinished\nO 0 0 0\n'},
        {old:Buffer.concat([Buffer.from('1\n'),Buffer.from([255]),Buffer.from('\nO 0 0 0\n')])},
        {old:'data_unused\n_cell_length_a 3\n',ext:'cif'},
        {old:'1\n'+ 'x'.repeat(1024*1024)+'\nO 0 0 0\n'}
    ];
    for(const item of examples) {
        const q=await fixture(t,item);q.choice=1;
        assert.deepEqual(await q.inspect(),{inspected:true,saved:true});
        const [,before]=summaries(q);
        assert.ok(before.includes(digest(item.old)));
        assert.doesNotMatch(before,/Atoms \(first frame\)\D+\d|Frames\D+\d|Cell lengths\D+\d/);
        assert.deepEqual(fs.readFileSync(q.out),Buffer.from(item.old));q.unchanged();
    }
});
