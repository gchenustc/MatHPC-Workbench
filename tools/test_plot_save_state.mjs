import test from 'node:test';
import assert from 'node:assert/strict';
import {figureSaveMessage,figureSaveReceipt} from '../web/structure/analysis-figure.mjs';

const english=(_zh,en)=>en;
test('negative replies never claim an image or provenance write succeeded',()=>{
    for(const reply of [false,{cancelled:true},{canceled:true}])for(const provenance of [true,false]){
        const text=figureSaveMessage(reply,english,{provenance,changed:true});
        assert.match(text,/cancelled/);
        assert.doesNotMatch(text,/saved|Later edits/);
    }
    assert.throws(()=>figureSaveMessage({error:'disk full'},english),/disk full/);
});
test('download and no-receipt callbacks report only an export request',()=>{
    assert.match(figureSaveMessage({path:'plot.svg',downloadRequested:true},english),/Check your browser/);
    for(const reply of [undefined,null,{}, {format:'svg'}]){
        assert.equal(figureSaveMessage(reply,english),'Plot export requested.');
        assert.match(figureSaveMessage(reply,english,{provenance:true,changed:true}),/Provenance export requested.*Later edits/);
    }
});
test('explicit failures override paths, while a browser request is never a disk receipt',()=>{
    for(const reply of [{ok:false,path:'x.svg'},{saved:false,cancelled:false}])
        assert.throws(()=>figureSaveReceipt(reply,english),/Save failed/);
    assert.equal(figureSaveReceipt({canceled:true,path:'old.svg'}),'cancelled');
    assert.equal(figureSaveReceipt({downloadRequested:true,path:'x.svg'}),'download');
    for(const reply of [true,{path:'x.svg'},{ok:true},{saved:true},{canceled:false}])
        assert.equal(figureSaveReceipt(reply),'saved');
});
test('an earlier successful snapshot is distinct from the current plot',()=>{
    assert.equal(figureSaveMessage({path:'plot.svg'},english),'Plot saved.');
    assert.match(figureSaveMessage(true,undefined,{changed:true}),/未包含后续修改/);
    assert.equal(figureSaveMessage({cancelled:false},english,{provenance:true}),'Provenance saved.');
});
