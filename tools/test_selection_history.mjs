import test from 'node:test';
import assert from 'node:assert/strict';
import {mountSelectionPanel} from '../web/structure/selection-panel.mjs';

// Exercise the real selection actions, with manual scheduling instead of wall
// clock delays. No browser storage, trajectory, worker or remote file is used.
function fixture() {
    const fields=new Map(),buttons=new Map(),history=[],requests=[],timers=new Set();
    const store=new Map();
    const win=Object.assign(new EventTarget(),{
        localStorage:{getItem:key=>store.get(key)??null,setItem:(key,data)=>store.set(key,data)},
        setTimeout(fn){timers.add(fn);return fn;},
        clearTimeout(fn){timers.delete(fn);}
    });
    let focused;
    function el(tag,cls,label='') {
        const listeners=new Map(),classes=new Set((cls||'').split(' ').filter(Boolean));
        return {tag,dataset:{},textContent:label,value:'',checked:false,clientWidth:0,
            classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);return classes.has(name);},
                contains:name=>classes.has(name)},
            setAttribute(){},append(){},focus(){focused=this;},scrollIntoView(){},replaceChildren(...options){this.value=options[0]?.value??'';},
            addEventListener(type,fn){listeners.set(type,fn);},
            change(){listeners.get('change')?.({target:this,type:'change'});},
            get valueAsNumber(){return this.value===''?NaN:Number(this.value);}};
    }
    let submit,ordinal=0,picks=[],writing=false;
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
        getSelection:()=>picks,
        replaceSelection(indices,label,before){
            assert.equal(writing,false,'selection projection must not recursively select');
            writing=true;
            try {
                if(label)history.push({before,picks});
                picks=[...new Set(indices)];
            }finally{writing=false;}
        }
    });
    panel.update();
    function tick() {
        for(const fn of [...timers]){timers.delete(fn);fn();}
    }
    return {
        panel,history,requests,timers,tick,focused:()=>focused,
        action:label=>buttons.get(label)(),
        manual(indices){
            history.push({picks,before:panel.captureSelection()});
            picks=[...new Set(indices)];
            panel.manualSelectionChanged();
        },
        setSource(explicitIds,index,swap=false){
            ordinal=index;
            frame={explicitIds,atoms:['C','O','O'].map((element,i)=>({id:(swap && i ? 3-i : i)+1,element}))};
            panel.update();
        },
        saveOxygen(){
            this.manual([1]);
            fields.get('选择集名称').value='oxygen';
            submit();
            buttons.get('应用到选中原子')();
        },
        colorAt:index=>panel.visual(frame).color?.(frame.atoms[index],index),
        start(){
            const {property,lower}=panel.settingsFields;
            property.value='coordination';property.change();
            lower.value='2';
            this.saveRule('Automatic coordination');tick();
        },
        saveRule(name){
            fields.get('选择集名称').value=name;
            fields.get('保存方式').value='rule';
            submit();
        },
        clear:()=>buttons.get('清空当前选择')(),
        undo(){
            const entry=history.pop();
            picks=entry.picks;
            panel.restoreSelection(entry.before);
        },
        matches:()=>[...picks],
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

for(const [kind,key,other] of [['coordination','cutoff','displacement'],['displacement','refFrame','coordination']]){
    test(kind+' shortcut focuses its input without replacing an existing filter or reading frames',t=>{
        const f=fixture(),fields=f.panel.settingsFields;
        t.after(()=>f.panel.dispose());
        f.manual([0,2]);
        assert.equal(f.panel.showProperty(kind),true);
        assert.equal(fields.property.value,kind);
        assert.equal(f.focused(),fields[key]);
        fields.lower.value='1';
        assert.equal(f.panel.showProperty(other),false);
        assert.equal(f.panel.showProperty('invalid'),false);
        assert.equal(fields.property.value,kind);
        assert.equal(fields.lower.value,'1');
        f.tick();
        assert.equal(f.requests.length,0);
        assert.deepEqual(f.matches(),[0,2]);
    });
}

for(const explicit of [true,false]) {
    test('fixed '+(explicit?'ID':'row')+' group and color require compatible identifiers even at the same ordinal',t=>{
        const f=fixture();
        t.after(()=>f.panel.dispose());
        f.setSource(explicit,0);
        f.saveOxygen();
        assert.deepEqual(f.matches(),[1]);
        assert.equal(f.colorAt(1),'#e8873c');
        for(const index of [0,1]){
            f.setSource(!explicit,index);
            assert.deepEqual(f.matches(),[]);
            assert.equal(f.colorAt(1),undefined);
            assert.deepEqual(f.panel.projectGroups(),[{name:'oxygen',indices:[],missing:1}]);
        }
        f.setSource(explicit,1,explicit);
        const expected=explicit?2:1; // Stable ID 2 follows the swapped O rows.
        assert.deepEqual(f.matches(),[expected]);
        assert.equal(f.colorAt(expected),'#e8873c');
        assert.deepEqual(f.panel.projectGroups(),[{name:'oxygen',indices:[expected],missing:0}]);
    });
}

test('first zero-hit criterion isolates an empty set, not the entire frame',t=>{
    const f=fixture();
    t.after(()=>f.panel.dispose());
    const {isolate,elements}=f.panel.settingsFields;
    isolate.checked=true;isolate.change();
    elements.value='Xe';elements.change();
    assert.equal(f.visible(),undefined);
    assert.equal(f.history.length,0);
    f.action('应用原子选择条件');
    assert.deepEqual(f.visible(),new Set());
    elements.change();
    f.action('应用原子选择条件');
    assert.equal(f.history.length,1);
    f.undo();
    assert.equal(f.visible(),undefined);
});

test('manual sites, saved groups and overlapping color edits have independent lifetimes',t=>{
    const f=fixture();
    t.after(()=>f.panel.dispose());
    f.saveOxygen();
    const first=f.panel.captureColors(),saved=structuredClone(first);
    f.manual([1,2,1]); // multiple displayed occurrences of one site
    assert.deepEqual(f.panel.tracked().items.map(x=>x.id),['2','3']);
    f.panel.settingsFields.colorPick.value='#34abef';
    f.action('应用到选中原子');
    assert.deepEqual(first,saved,'a previous session snapshot remains immutable');
    assert.equal(f.colorAt(1),'#34abef');assert.equal(f.colorAt(2),'#34abef');
    f.clear();assert.deepEqual(f.matches(),[]);
    assert.equal(f.colorAt(1),'#34abef','selection clear does not clear paint');
    f.undo();assert.deepEqual(f.matches(),[1,2]);
    f.manual([1]);const prior=f.history.length;
    f.action('清除选中原子颜色');
    assert.equal(f.colorAt(1),undefined);assert.equal(f.colorAt(2),'#34abef');
    assert.deepEqual(f.matches(),[1]);assert.equal(f.history.length,prior);
    f.manual([0]);f.action('载入选择集');
    assert.deepEqual(f.matches(),[1]);
    f.undo();assert.deepEqual(f.matches(),[0]);
    f.action('清除全部自定义着色');
    assert.deepEqual(f.matches(),[0]);assert.equal(f.colorAt(2),undefined);
});

test('editing bounds and completing a manual computation require explicit selection',async t=>{
    const f=fixture();
    t.after(()=>f.panel.dispose());
    const {property,lower}=f.panel.settingsFields;
    property.value='coordination';property.change();
    f.action('计算原子属性');
    f.manual([0]);
    await f.finish([1,2,3]);
    lower.value='2';lower.change();
    assert.deepEqual(f.matches(),[0]);assert.equal(f.history.length,1);
    f.action('应用原子选择条件');assert.deepEqual(f.matches(),[1,2]);
    f.undo();assert.deepEqual(f.matches(),[0]);
});

test('a late automatic rule cannot reclaim a manual selection or resume on the next frame',async t=>{
    const f=fixture();
    t.after(()=>f.panel.dispose());
    f.start();f.manual([0]);
    await f.finish([1,2,3]);f.tick();
    assert.deepEqual(f.matches(),[0]);
    f.next();
    assert.equal(f.requests.length,0);
    assert.equal(f.panel.captureSelection().rule,undefined);
});

test('only the last adopted rule claims a compatible result already in flight',async t=>{
    const f=fixture();
    t.after(()=>f.panel.dispose());
    f.start();
    const {lower}=f.panel.settingsFields;
    assert.equal(f.history.length,1);
    lower.value='3';lower.change();
    f.saveRule('Coordination at least three');
    assert.equal(f.history.length,2);
    await f.finish([1,2,3]);f.tick();
    assert.deepEqual(f.matches(),[2]);
    assert.equal(f.timers.size,0);
    assert.equal(f.requests.length,0);
    assert.equal(f.history.length,2,'the worker completion is not a separate user action');
});

test('undo to a pending rule does not resurrect it over a newer manual choice',async t=>{
    const f=fixture();
    t.after(()=>f.panel.dispose());
    f.start();f.clear();await f.finish([1,2,3]);
    f.undo();f.manual([0]);f.tick();
    assert.deepEqual(f.matches(),[0]);
    assert.equal(f.requests.length,0);
    assert.equal(f.panel.captureSelection().rule,undefined);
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
