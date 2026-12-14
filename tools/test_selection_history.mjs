import test from 'node:test';
import assert from 'node:assert/strict';
import {mountSelectionPanel} from '../web/structure/selection-panel.mjs';

// Exercise the real selection actions, with manual scheduling instead of wall
// clock delays. No browser storage, trajectory, worker or remote file is used.
function fixture() {
    const fields=new Map(),buttons=new Map(),history=[],requests=[],timers=new Set();
    const store=new Map();
    const win={
        localStorage:{getItem:key=>store.get(key)??null,setItem:(key,data)=>store.set(key,data)},
        setTimeout(fn){timers.add(fn);return fn;},
        clearTimeout(fn){timers.delete(fn);}
    };
    function el(tag,cls,label='') {
        const listeners=new Map();
        return {tag,dataset:{},textContent:label,value:'',checked:false,clientWidth:0,
            setAttribute(){},append(){},focus(){},replaceChildren(...options){this.value=options[0]?.value??'';},
            addEventListener(type,fn){listeners.set(type,fn);},
            change(){listeners.get('change')?.({target:this,type:'change'});},
            get valueAsNumber(){return this.value===''?NaN:Number(this.value);}};
    }
    let submit,ordinal=0;
    let frame={explicitIds:true,atoms:['C','O','O'].map((element,i)=>({id:i+1,element}))};
    const panel=mountSelectionPanel({
        doc:{defaultView:win,documentElement:{lang:'zh'}},el,help:{add(){}},
        field(label,node){fields.set(label,node);return node;},
        input:(type,settings)=>Object.assign(el('input'),{type,...settings}),
        choices:rows=>Object.assign(el('select'),{value:rows[0]?.[0]??''}),
        button(label,action){buttons.set(label,action);return el('button','',label);},
        onSubmit(_form,action){submit=action;},
        frame:()=>frame,ordinal:()=>ordinal,available:()=>2,original:()=>true,
        layer:()=>null,picked:()=>-1,sessionKey:'synthetic',fingerprint:'fixture',sourceFormat:'xyz',
        compute:(_frame,options)=>new Promise(resolve=>requests.push({options,resolve})),
        onSelectionHistory:before=>history.push(before)
    });
    panel.update();
    function tick() {
        for(const fn of [...timers]){timers.delete(fn);fn();}
    }
    return {
        panel,history,requests,timers,tick,
        start(){
            const {property,lower}=panel.settingsFields;
            property.value='coordination';property.change();
            lower.value='2';
            fields.get('选择集名称').value='Automatic coordination';
            fields.get('保存方式').value='rule';
            submit();tick();
        },
        clear:()=>buttons.get('清空当前选择')(),
        undo:()=>panel.restoreSelection(history.pop()),
        matches:()=>[...panel.visual(frame).highlight],
        visible:()=>panel.visual(frame).visible,
        next(){frame={...frame};ordinal++;panel.update();tick();},
        async finish(values) {
            assert.equal(requests.length,1);
            const request=requests.shift();
            assert.equal(request.options.property,'coordination');
            request.resolve({values,units:''});
            await Promise.resolve();
        }
    };
}

test('first zero-hit criterion isolates an empty set, not the entire frame',t=>{
    const f=fixture();
    t.after(()=>f.panel.dispose());
    const {isolate,elements}=f.panel.settingsFields;
    isolate.checked=true;isolate.change();
    elements.value='Xe';elements.change();
    assert.deepEqual(f.visible(),new Set());
    elements.change();
    assert.equal(f.history.length,1);
    f.undo();
    assert.equal(f.visible(),undefined);
});

for(const completedFirst of [true,false]) {
    test('undo a cleared automatic rule '+(completedFirst?'after':'before')+' its pending result arrives',async t=>{
        const f=fixture();
        t.after(()=>f.panel.dispose());
        f.start();
        assert.equal(f.requests.length,1);
        // Only the explicit clear belongs to this undo step.
        const prior=f.history.length;
        f.clear();
        assert.equal(f.history.length,prior+1);
        if(completedFirst) {
            await f.finish([1,2,3]);
            assert.deepEqual(f.matches(),[],'a cleared rule cannot repopulate itself');
        }
        f.undo();
        if(!completedFirst)await f.finish([1,2,3]);
        f.tick();
        assert.deepEqual(f.matches(),[1,2]);
        assert.equal(f.requests.length,0,'reuse the matching result without a second request');
        assert.equal(f.history.length,prior,'automatic refresh must not insert a manual selection');
        f.next();
        await f.finish([4,1,0]);
        assert.deepEqual(f.matches(),[0],'undo must restore a rule, not just the previous IDs');
        assert.equal(f.history.length,prior);
        assert.equal(f.timers.size,0);
    });
}
