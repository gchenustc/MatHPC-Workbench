// node --test tools/next-modeling/feature-catalog.test.mjs
// Exercise the same module the desktop loads. Native <details> and shell
// integration are also checked by modeling-acceptance-live.cjs in Edge.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {featureGroups,searchFeatures,mountFeatureCatalog} from '../../web/interface/feature-catalog.mjs';

const native=['localFiles','localFolder','stitch','neb','thermal','about','addServer'];
const pages=['home','local','files','jobs','terminal','transfers','settings'];
const all=featureGroups.flatMap(group=>group.items);
const ids=(...args)=>searchFeatures(...args).flatMap(group=>group.items.map(item=>item.id));

test('catalog rows are immutable, bilingual and uniquely identified',()=>{
    assert.ok(Object.isFrozen(featureGroups));
    assert.equal(new Set(featureGroups.map(g=>g.id)).size,featureGroups.length);
    assert.equal(new Set(all.map(item=>item.id)).size,all.length);
    assert.ok(all.length>=50);
    for(const item of all){
        assert.ok(Object.isFrozen(item));
        assert.match(item.id,/^[a-z][a-z0-9-]*$/);
        for(const pair of [item.title,item.steps]){
            assert.ok(Object.isFrozen(pair));
            assert.match(pair[0],/[\u4e00-\u9fff]/);
            assert.match(pair[1],/[a-z]/i);
        }
    }
});

test('search accepts full-width text, independent terms, aliases and category filters',()=>{
    assert.equal(ids('  ').length,all.length);
    assert.deepEqual(ids('ＮＥＢ vasp 初始'),['neb']);
    assert.ok(ids('NaCl 水层','model').includes('water'));
    assert.ok(ids('recipe.JSON').includes('recipes'));
    assert.ok(ids('POTCAR.spec preflight').includes('preflight'));
    assert.ok(ids('LOCPOT').includes('work-function'));
    assert.ok(ids('SSH','start').includes('add-server'));
    assert.deepEqual(ids('NEB','preferences'),[]);
    assert.deepEqual(ids('','constructor'),[]);
    assert.deepEqual(ids('javascript:alert(1)'),[]);
});

// Small event harness, no Electron, filesystem or real IPC required.
function element(tag,ownerDocument){
    const children=[];
    return {tag,ownerDocument,children,dataset:{},attrs:{},value:'',open:false,
        get isConnected(){return tag==='main' || Boolean(this.parent?.isConnected);},
        setAttribute(name,value){this.attrs[name]=String(value);},
        focus(){ownerDocument.activeElement=this;},
        append(...items){for(const el of items){children.push(el);el.parent=this;}},
        replaceChildren(...items){for(const el of children)el.parent=null;children.length=0;this.append(...items);},
        remove(){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}
    };
}
function nodes(root){return [root,...root.children.flatMap(nodes)];}
function setup(language='zh-CN',actions={}){
    const doc={documentElement:{lang:'zh-CN'},createElement:tag=>element(tag,doc)};
    const calls=[];
    const root=mountFeatureCatalog(doc.createElement('main'),{language,actions,navigate:page=>calls.push(page)});
    const find=fn=>nodes(root).find(fn);
    const row=id=>find(n=>n.dataset.feature===id);
    const input=find(n=>n.id==='featureSearch');
    return {doc,root,calls,find,row,input,filter:q=>{input.value=q;input.oninput();}};
}
const entry=row=>row.children.find(n=>n.tag==='button');

test('every row needs an explicit open and invokes only a known page or callback',async()=>{
    const called=[];
    const ui=setup('zh-CN',Object.fromEntries(native.map(id=>[id,()=>called.push(id)])));
    assert.equal(ui.find(n=>n.tag==='h1').textContent,'功能');
    assert.deepEqual(ui.calls,[]);
    assert.deepEqual(called,[]);
    for(const item of all){
        const row=ui.row(item.id),go=entry(row);
        assert.equal(row.tag,'details');
        assert.equal(row.children[0].tag,'summary');
        assert.equal(row.children[0].onclick,undefined);
        assert.equal(go.type,'button');
        const {target}=go.dataset;
        assert.ok([...native,...pages].includes(target),target);
        assert.ok(go.attrs['aria-label'].includes(item.title[0]));
        await go.onclick();
        assert.deepEqual(ui.calls,[]);
        assert.deepEqual(called,[]);
        row.open=true;
        go.dataset.target='untrusted-value';
        await go.onclick();
        assert.deepEqual([...ui.calls,...called],[target]);
        ui.calls.length=called.length=0;
    }
});

test('structure, result and job features open prerequisites instead of pretending to have a context',()=>{
    const ui=setup('en',Object.fromEntries(native.map(id=>[id,()=>{}])));
    for(const id of ['recipes','water','preflight','adsorption','defects','interface']){
        assert.equal(entry(ui.row(id)).dataset.target,'localFiles');
        assert.equal(entry(ui.row(id)).textContent,'Choose structure');
    }
    for(const id of ['handoff','restart','summary','timeline','bands','phonon']){
        assert.equal(entry(ui.row(id)).dataset.target,'localFolder');
    }
    assert.equal(entry(ui.row('progress')).dataset.target,'jobs');
    assert.equal(entry(ui.row('sync')).dataset.target,'files');
    for(const id of ['stitch','neb','thermal','about'])assert.equal(entry(ui.row(id)).dataset.target,id);
});

test('optional callbacks are own properties only; fallbacks have correct destinations and labels',async()=>{
    const inherited={about:()=>assert.fail(),localFiles:()=>assert.fail()};
    const ui=setup(()=>'en-US',Object.create(inherited));
    assert.equal(ui.find(n=>n.tag==='h1').textContent,'Features');
    for(const id of ['structure','handoff','stitch','neb','thermal','about','add-server']){
        const row=ui.row(id),go=entry(row);
        const settings=id==='about'||id==='add-server';
        assert.equal(go.textContent,settings?'Go to Settings':'Open Local');
        row.open=true;await go.onclick();
        assert.equal(ui.calls.pop(),settings?'settings':'local');
    }
});

test('filter, no-results reset, Escape and IME do not launch or resurrect stale actions',async()=>{
    const ui=setup(),stale=ui.row('local');
    stale.open=true;
    ui.find(n=>n.dataset.category==='model').onclick();
    ui.filter('NEB');
    assert.ok(!ui.row('neb'));
    assert.equal(ui.find(n=>n.attrs.role==='status').textContent,'0 项功能');
    await entry(stale).onclick();
    assert.deepEqual(ui.calls,[]);
    ui.find(n=>n.textContent==='查看全部功能').onclick();
    assert.ok(ui.row('neb'));
    assert.equal(ui.doc.activeElement,ui.input);
    ui.filter('配方');
    ui.input.onkeydown({key:'Escape',isComposing:true,preventDefault:()=>assert.fail()});
    assert.equal(ui.input.value,'配方');
    let stopped=false;
    ui.input.onkeydown({key:'Escape',preventDefault:()=>{stopped=true;}});
    assert.ok(stopped);
    assert.equal(ui.input.value,'');
    assert.equal(nodes(ui.root).filter(n=>n.tag==='details').length,all.length);
    assert.deepEqual(ui.calls,[]);
});

test('repeat clicks are ignored while pending; failed actions remain retryable',async()=>{
    let reject,calls=0;
    const ui=setup('en',{neb:()=>{calls++;return new Promise((_,no)=>{reject=no;});}});
    const row=ui.row('neb'),go=entry(row);
    row.open=true;
    const first=go.onclick();
    assert.equal(go.disabled,true);
    await go.onclick();
    assert.equal(calls,1);
    reject(Error('diagnostic should not be exposed'));
    await first;
    assert.equal(go.disabled,false);
    const warning=ui.find(n=>n.attrs.role==='alert');
    assert.ok(warning);
    assert.doesNotMatch(warning.textContent,/diagnostic/);
});
