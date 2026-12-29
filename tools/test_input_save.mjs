import test from 'node:test';
import assert from 'node:assert/strict';
import {fileSaveMessage,inputSaveError,inputSaveMessage,saveReceipt,tableSaveFeedback,tableExportGroup} from '../web/structure/save-receipt.mjs';
import {figureSaveReceipt} from '../web/structure/analysis-figure.mjs';

const en=(_zh,english)=>english;
test('a named export shows only the confirmed leaf alongside the operation',()=>{
    const options={savedLabel:'Segment exported',changed:true};
    const path='D:\\private\\notes/actual\n.dat';
    assert.equal(fileSaveMessage({path},en,options),'Segment exported · actual.dat. Later edits are not included.');
    for (const reply of [{downloadRequested:true,path},{canceled:true,path},{}])
        assert.doesNotMatch(fileSaveMessage(reply,en,options),/Segment exported|actual|private/);
    assert.throws(()=>fileSaveMessage({saved:false,path},en,options),/Save failed/);
});
test('input exports require a write receipt, with a separate legacy plot convention',()=>{
    for(const reply of [null,undefined,{}, {path:' '},{path:32},{cancelled:false},{canceled:false}]){
        assert.equal(saveReceipt(reply),'requested');
        assert.match(inputSaveMessage(reply,en),/not confirmed/);
        assert.match(inputSaveMessage(reply),/未确认/);
    }
    for(const reply of [{cancelled:false},{canceled:false}])assert.equal(figureSaveReceipt(reply),'saved');
    for(const reply of [true,{ok:true},{saved:true},{path:'input.inp'}])assert.equal(saveReceipt(reply),'saved');
});
test('download and cancellation always take precedence over proposed filenames',()=>{
    for(const options of [{},{zip:true,vasp:true,changed:true}]){
        const request={downloadRequested:true,path:'proposed.zip',ok:true};
        assert.match(inputSaveMessage(request,en,options),/^Download requested/);
        assert.doesNotMatch(inputSaveMessage(request,undefined,options),/已保存|proposed|补齐/);
        for(const r of [false,{cancelled:true},{canceled:true,path:'prior.zip'},{...request,canceled:true}])
            assert.equal(inputSaveMessage(r,en,options),'Cancelled.');
    }
});
test('save failures override a location and collisions advise choosing another name',()=>{
    for(const r of [{error:'write denied'},{ok:false},{saved:false,downloadRequested:true}])
        assert.throws(()=>inputSaveMessage({...r,path:'x.inp'},en),/denied|failed/);
    for(const e of [{code:'EEXIST'},Error('EEXIST'),Error('目标已存在，不会覆盖。请使用新文件名。'),Error('The target already exists.')]){
        assert.match(inputSaveError(e),/原文件未改动/);
        assert.match(inputSaveError(e,en),/Choose a new name/);
    }
    assert.equal(inputSaveError(Error('disk full'),en),'disk full');
});
test('reports the actual leaf only and distinguishes an earlier snapshot from the current edits',()=>{
    for(const reply of [null,{downloadRequested:true}]){
        assert.match(inputSaveMessage(reply,en,{changed:true}),/Later edits/);
        assert.match(inputSaveMessage(reply,undefined,{changed:true}),/未包含后续修改/);
    }
    for(const path of ['D:\\private-folder\\新名.zip','/private-folder/新名.zip']){
        const r={path};
        assert.match(inputSaveMessage(r),/^已保存 · 新名\.zip。$/);
        const note=inputSaveMessage(r,en,{zip:true,changed:true,vasp:true});
        assert.match(note,/Local ZIP saved.*新名\.zip.*Later edits.*required files/);
        assert.doesNotMatch(note,/private-folder/);
    }
});

function note(){
    const classes=new Set();
    return {classes,dataset:{},setAttribute(k,v){this[k]=v;},
        classList:{add:key=>classes.add(key),toggle:(key,on)=>on?classes.add(key):classes.delete(key)}};
}
test('table and chart share a single snapshot and localize the last result on demand',async()=>{
    const a=note(),b=note();
    let english=false,finish,calls=0;
    const feedback=tableSaveFeedback({tr:(zh,en)=>english?en:zh},a,b);
    assert.ok(a.hidden && b.hidden);
    const start=()=>feedback.write(()=>{calls++;return new Promise(resolve=>{finish=resolve;});});
    const pending=start();
    feedback.edited();
    await start();
    assert.equal(calls,1);
    assert.equal(a.textContent,'正在导出…');
    finish({path:'/tmp/renamed.dat'});
    await pending;
    assert.match(b.textContent,/已保存 · renamed\.dat。.*未包含后续修改/);
    english=true;feedback.refresh();
    assert.match(a.textContent,/Saved · renamed\.dat.*Later edits/);
    assert.equal(a.textContent,b.textContent);
    feedback.edited();
    assert.ok(a.hidden && b.hidden);
    await feedback.write(()=>{throw Error('EEXIST');});
    assert.ok(a.classes.has('swb-error'));
    assert.match(b.textContent,/new name/);
    await feedback.write(()=>({downloadRequested:true,path:'guess.dat'}));
    assert.ok(!b.classes.has('swb-error'));
    assert.match(a.textContent,/Download requested/);
    assert.doesNotMatch(a.textContent,/guess/);
});
test('related DAT actions recheck source availability, including when a different write is still active',async()=>{
    const status=note(),jobs=[];
    const group=tableExportGroup({tr:en,button:(label,click)=>({label,click}),
        saveData:(name,text)=>new Promise(finish=>jobs.push({name,text,finish}))},status);
    let ready=true;
    const a=group.action('DOS','dos',()=>'current data',()=>ready);
    const b=group.action('Grid','grid',()=>'coverage',()=>true);
    group.sync();
    const first=a.click();
    await b.click();
    assert.ok(a.disabled && b.disabled);
    assert.equal(jobs.length,1);
    group.reset();
    const second=b.click();
    ready=false;
    jobs[0].finish({path:'stale.dat'});await first;
    assert.ok(a.disabled && b.disabled);
    assert.equal(status.textContent,'Exporting…');
    jobs[1].finish({path:'/private/grid.dat'});await second;
    assert.equal(status.textContent,'Saved · grid.dat.');
    assert.ok(a.disabled && !b.disabled);
    const invalid=group.action('Invalid','bad',()=>{throw Error('Bad table');},()=>true);
    group.sync();await invalid.click();
    assert.equal(status.textContent,'Bad table');
    assert.equal(jobs.length,2);
    assert.ok(!invalid.disabled && a.disabled);
});
test('late writes, cancellations and failures cannot replace a new analysis receipt',async()=>{
    for(const old of [{path:'late.dat'},false,{error:'failed'},Error('rejected')]){
        let finish;
        const target=note(),feedback=tableSaveFeedback({tr:en},target);
        const pending=feedback.write(()=>new Promise((resolve,reject)=>{finish=old instanceof Error?reject:resolve;}));
        feedback.reset();
        await feedback.write(()=>({path:'current.dat'}));
        finish(old);await pending;
        assert.equal(target.textContent,'Saved · current.dat.');
        assert.equal(target.role,'status');
        assert.ok(!target.classes.has('swb-error'));
    }
});
