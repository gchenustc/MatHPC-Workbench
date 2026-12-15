'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {closedDialog}=require('./desktop-native-hook.cjs');

function fixture() {
    const state={modal:false,rects:0,display:'none',attached:true,blocked:false,disabled:false};
    const panel={dataset:{},open:false,matches:()=>state.modal,getClientRects:()=>({length:state.rects})};
    const icon={};
    const target={matches:()=>state.disabled,closest:()=>null,
        getBoundingClientRect:()=>({x:10,y:40,width:60,height:30}),contains:n=>n===icon};
    const doc={querySelectorAll:()=>state.attached?[panel]:[],
        querySelector:sel=>sel==='dialog:modal'?(state.modal?panel:null):target,
        elementFromPoint:(x,y)=>x===40&&y===55&&!state.blocked?icon:panel};
    const inspect=vm.runInNewContext('('+closedDialog.toString()+')',
        {document:doc,getComputedStyle:()=>({display:state.display})});
    return {state,panel,result:()=>inspect('.rs-handoff-audit','#localHandoffAudit')};
}
test('hidden Chromium: animation-frame cleanup can lag behind a functional close',()=>{
    const {state,result}=fixture();
    assert.equal(result().pendingCleanup,1);
    state.attached=false;
    assert.equal(result().pendingCleanup,0);
});
test('an open or modal inspector, visible remnant, or failed delivered cleanup still fails',()=>{
    for(const patch of [{modal:true},{rects:1},{display:'flex'}]){
        const {state,result}=fixture();Object.assign(state,patch);
        assert.equal(result(),null);
    }
    const {panel,result}=fixture();
    panel.open=true;assert.equal(result(),null);
    panel.open=false;panel.dataset.qaCloseDelivered='yes';assert.equal(result(),null);
});
test('neither an invisible overlay blocking the next click nor disabled controls pass',()=>{
    const {state,result}=fixture();
    state.blocked=true;assert.equal(result(),null);
    state.blocked=false;state.disabled=true;assert.equal(result(),null);
});
