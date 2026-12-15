'use strict';
// Synthetic UI fixtures only; no solver, network, filesystem exports, or plugin data.
// The real renderers and analysis kernels run with a small DOM shim (WebGL is stubbed).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {setTimeout:delay}=require('node:timers/promises');
const fixtures=require('./phonon-fixtures.cjs');
const root=path.join(__dirname,'../web/structure');
const moduleURL=n=>pathToFileURL(path.join(root,n+'.mjs')).href;

function controls(lang) {
    const doc={documentElement:{lang}},nodes=[];
    class Item {
        constructor(tag,cls='',text=''){
            this.tag=tag;this.className=cls;this.textContent=text;this.children=[];this.value='';this.ownerDocument=doc;
            this.dataset={};this.style={};this.hidden=false;this.classList={toggle(){},add(){}};
            nodes.push(this);
        }
        append(...items){this.children.push(...items);}
        prepend(...items){this.children.unshift(...items);}
        replaceChildren(...items){this.children=items;}
        before(){} after(){} showModal(){} remove(){}
        setAttribute(k,v){this[k]=v;}
        getAttribute(k){return this[k]??null;}
        addEventListener(k,v){this['on'+k]=v;}
        checkValidity(){return true;}
        reportValidity(){return true;}
        get firstElementChild(){return this.children[0];}
        get options(){return this.children;}
        get selectedOptions(){return this.options.filter(o=>o.value===this.value);}
        get valueAsNumber(){return Number(this.value);}
        add(o){this.append(o);}
        focus(){doc.activeElement=this;}
        querySelector(sel){return sel.includes('ph-thermal')?find('ph-thermal'):new Item('stub');}
    }
    const el=(...a)=>new Item(...a);
    const find=k=>nodes.find(n=>[n.dataset.action,n.dataset.role,n.dataset.rs,n.name].includes(k));
    const Observer=class {observe(){} disconnect(){}};
    doc.defaultView={addEventListener(){},removeEventListener(){},cancelAnimationFrame(){},requestAnimationFrame(){},
        MutationObserver:Observer,ResizeObserver:Observer,Option:class extends Item{
            constructor(label,value){super('option','',label);this.value=value;}}};
    doc.body=el('body');doc.createElement=el;doc.createElementNS=(_,tag)=>el(tag);
    return {doc,find,nodes,el};
}

async function phonons(){
    const body=fs.readFileSync(path.join(root,'phonon-view.mjs'),'utf8')
        .replace("import {mountViewport} from './visual/viewport.mjs';",
            'const mountViewport=()=>({update(){},fit(){},dispose(){}});')
        .replace("import {parseScienceFile,scienceEntries} from './science-file.mjs';",
            "const scienceEntries=api=>api.list?.()??{files:[]},parseScienceFile=(api,name,kind,signal)=>api.read(name,signal);")
        .replace("await import('./spectra-view.mjs')","({showSpectra:(doc,api,options)=>api.thermal(options)})")
        .replaceAll("from './","from '"+pathToFileURL(root+path.sep).href);
    return import('data:text/javascript;base64,'+Buffer.from(body).toString('base64'));
}

function pending(){
    let resolve;
    const promise=new Promise(r=>{resolve=r;});
    return {promise,resolve};
}
const settled=()=>new Promise(setImmediate);

async function sources(initial,{list,read}={}){
    const {doc,find,nodes}=controls('en'),{showPhonons}=await phonons();
    const {parsePhonopy,parsePhononDos}=await import(moduleURL('phonon-data'));
    const reads=[],writes=[],handoffs=[];
    const parse=name=>{
        if(name==='broken.yaml')throw Error('Synthetic invalid source');
        if(name==='total_dos.dat')return parsePhononDos(fixtures.dos());
        const raw=fixtures.data({bands:name==='band.yaml',n:5});
        return parsePhonopy(name==='qpoints.yaml'?raw.replace(/^  weight: 2\n/gm,''):raw);
    };
    const panel=showPhonons(doc,{local:true,list,read:(name,signal)=>{
        reads.push(name);return read?read(name,signal,parse):parse(name);
    },save:async(_,body)=>writes.push(body),thermal:({name,compute})=>handoffs.push([name,compute])},initial);
    const edit=(name,k='ph-source')=>{const n=find(k);n.value=name;n.oninput();};
    const load=()=>find('ph-load').onclick();
    const save=async()=>{await find('ph-save').onclick();return writes.at(-1);};
    const thermal=async()=>{await find('ph-thermal').onclick();return handoffs.at(-1);};
    return {find,nodes,reads,panel,edit,load,save,thermal};
}

test('Synthetic phonons: a late directory listing must not supersede a manually loaded file or its DAT',async()=>{
    const list=pending(),s=await sources('band.yaml',{list:()=>list.promise});
    s.edit('qpoints.yaml');await s.load();
    const first=await s.save();
    assert.match(first,/^# qpoints\.yaml\n/);
    list.resolve({files:[{name:'total_dos.dat'},{name:'mesh.yaml'}],truncated:true});await settled();
    assert.deepEqual(s.reads,['qpoints.yaml']);
    assert.equal(s.find('ph-source').value,'qpoints.yaml');
    assert.equal(s.find('ph-dos').value,'');
    assert.equal(await s.save(),first);
    assert.match(s.find('ph-source').title,/partial/);
    assert.ok(s.nodes.find(n=>n.tag==='datalist').options.some(o=>o.value==='mesh.yaml'));
});

test('Synthetic phonons: preserve pending unit edits, and skip auto-load after an explicit request',async()=>{
    const list=pending(),s=await sources('band.yaml',{list:()=>list.promise});
    s.edit('meV','ph-original');
    list.resolve({files:[{name:'total_dos.dat'}]});await settled();
    assert.deepEqual(s.reads,[]);
    assert.equal(s.find('ph-source').value,'band.yaml');
    assert.equal(s.find('ph-original').value,'meV');
    assert.match(s.find('ph-status').textContent,/Sources changed/);
    const other=pending(),manual=await sources('band.yaml',{list:()=>other.promise});
    await manual.load();other.resolve({files:[{name:'total_dos.dat'}]});await settled();
    assert.deepEqual(manual.reads,['band.yaml']);
});

test('Synthetic phonons: untouched openings still pair a DOS once; direct DOS remains DOS-only',async()=>{
    for(const name of ['band.yaml','total_dos.dat']){
        const s=await sources(name,{list:()=>({files:[{name:'total_dos.dat'}]})});await settled();
        assert.deepEqual(s.reads,name==='band.yaml'?[name,'total_dos.dat']:[name]);
        assert.equal(s.find('ph-density').disabled,false);
        assert.equal(s.find('ph-export-type').value,name==='band.yaml'?'modes':'dos');
        assert.ok((await s.save()).startsWith('# '+name+'\n'));
    }
});

test('Synthetic phonons: an older in-flight file cannot replace a newer file, including after close',async()=>{
    const old=pending();let aborted;
    const s=await sources('band.yaml',{read:(name,signal,parse)=>{
        if(name!=='band.yaml')return parse(name);
        aborted=signal;return old.promise.then(()=>parse(name));
    }});await settled();
    s.edit('mesh.yaml');await s.load();
    assert.equal(aborted.aborted,true);
    const latest=await s.save();assert.match(latest,/^# mesh\.yaml\n/);
    old.resolve();await settled();assert.equal(await s.save(),latest);
    const list=pending(),closed=await sources('band.yaml',{list:()=>list.promise});
    closed.panel.onclose();list.resolve({files:[]});await settled();
    assert.deepEqual(closed.reads,[]);
    const file=pending(),loading=await sources('band.yaml',{read:(name,signal,parse)=>{
        aborted=signal;return file.promise.then(()=>parse(name));
    }});await settled();
    loading.panel.onclose();assert.equal(aborted.aborted,true);
    file.resolve();await settled();assert.equal(loading.find('ph-save').hidden,true);
});

test('Synthetic thermal handoff uses the most recent loaded source, not drafts or failed reads',async()=>{
    for(const initial of ['band.yaml','mesh.yaml']){
        const s=await sources(initial);await settled();
        const next=initial==='band.yaml'?'mesh.yaml':'band.yaml';
        s.edit(next);await s.load();
        const expected=[next,next==='mesh.yaml'];
        assert.deepEqual(await s.thermal(),expected);
        s.edit(initial);assert.deepEqual(await s.thermal(),expected);
        s.edit('broken.yaml');await s.load();
        assert.equal(s.find('ph-thermal').hidden,false);
        assert.deepEqual(await s.thermal(),expected);
        s.edit('');s.edit('total_dos.dat','ph-dos');await s.load();
        assert.deepEqual(await s.thermal(),['total_dos.dat',false]);
    }
});

test('Failed synthetic file: independent thermal dialog stays accessible in the regular phonon view',async()=>{
    const {doc,find,nodes}=controls('en');
    const {showPhonons}=await phonons();
    showPhonons(doc,{local:true,read:()=>{throw Error('Synthetic invalid source');}},'band.yaml');
    await new Promise(setImmediate);
    assert.match(find('ph-status').textContent,/Synthetic invalid source/);
    const thermal=find('ph-thermal');
    assert.equal(thermal.hidden,false);
    assert.ok(nodes.find(n=>n.className.includes('sc-ph-sources')).children.includes(thermal));
    assert.equal(nodes.find(n=>n.className==='sc-ph-grid').hidden,true);
});

test('Synthetic path: reselecting the current phonon view preserves the trace seed and chosen DAT export',async()=>{
    const {doc,find}=controls('en');
    const {parsePhonopy}=await import(moduleURL('phonon-data'));
    const {showPhonons}=await phonons();
    const data=parsePhonopy(fixtures.data({turn:true}));
    const writes=[];
    showPhonons(doc,{local:true,save:async(name,body)=>writes.push([name,body])},'synthetic band',{data,focus:[24,0]});
    const menu=find('ph-views'),bands=find('ph-bands');
    menu.onkeydown({target:bands,key:'ArrowLeft',preventDefault(){}});
    assert.equal(doc.activeElement,find('ph-track'),'skip DOS when unavailable');
    assert.equal(bands.getAttribute('aria-pressed'),'true','focus alone does not activate a view');
    find('ph-track').onclick();
    for(let i=0;i<100&&find('ph-track-stats').hidden;i++)await delay(5);
    assert.equal(find('ph-track-stats').hidden,false,find('ph-track-status').textContent);
    const slider=find('ph-track-slider');
    slider.value=21;slider.oninput();
    const save=find('ph-save'),kind=find('ph-export-type');
    await save.onclick();
    assert.equal(writes[0][0],'phonon-branch.dat');
    find('ph-track').onclick();
    assert.equal(find('ph-track-stats').hidden,false,'active view must not restart the trace');
    assert.equal(save.disabled,false);
    await save.onclick();
    assert.deepEqual(writes[1],writes[0]);
    find('ph-bands').onclick();kind.value='vector';find('ph-bands').onclick();
    assert.equal(kind.value,'vector','do not silently change the chosen export');
    assert.equal(find('ph-thermal').hidden,true,'computed data must not open its parent again');
});

test('Synthetic phonons: missing eigenvectors and primitive data lead to different recovery fields',async()=>{
    const {parsePhonopy,parseVaspPhonon}=await import(moduleURL('phonon-data'));
    const {showPhonons}=await phonons();
    async function check(file,data,reason,target,lang='en'){
        const {doc,find}=controls(lang);
        const panel=showPhonons(doc,{local:true,read:()=>data},file);
        await settled();
        assert.equal(find('ph-status').textContent,'');
        assert.match(find('ph-unavailable').textContent,reason);
        assert.ok(find('ph-movie').hidden);
        const review=find('ph-review-source');
        assert.equal(review.hidden,false);
        review.onclick();
        assert.ok(find(target),target);
        assert.equal(doc.activeElement,find(target));
        panel.onclose();
    }
    const noVectors=parsePhonopy(fixtures.data({vectors:false}));
    await check('band.yaml',noVectors,/EIGENVECTORS = \.TRUE\./,'ph-source','zh');
    const noPrimitive=parsePhonopy(fixtures.data({points:false,bands:false}));
    await check('qpoints.yaml',noPrimitive,/phonopy.yaml/,'ph-primitive');
    await check('qpoints.yaml',{...noPrimitive,reciprocal:[]},/complete YAML/,'ph-source');
    const partial={...parseVaspPhonon(fixtures.outcar()),structure:undefined};
    await check('OUTCAR',partial,/完整 OUTCAR/,'ph-source','zh');
});

for (const lang of ['zh','en'])test('Synthetic FCC '+lang+': preserve peak page through export and local trace changes',async()=>{
    const {buildNewStructure,newStructureTemplate}=await import(moduleURL('new-structure'));
    const {mountPowderXrd}=await import(moduleURL('powder-xrd-panel'));
    const {doc,el,find,nodes}=controls(lang);
    const frame=buildNewStructure(newStructureTemplate('fcc')).frame, saved=[];
    const {update,dispose}=mountPowderXrd({doc,el,frame:()=>frame,help:{add(){}},
        sourceName:()=>String.raw`C:\session\local\Cu.vasp`,frameInfo:()=>({index:2}),
        input:(type,attrs)=>Object.assign(el('input'),{type,...attrs}),
        field:(s,n)=>{const l=el('label');l.append(el('span','',s),n);return l;},
        button:(s,fn)=>Object.assign(el('button','',s),{onclick:fn}),
        save:async(name,b)=>saved.push(new TextDecoder().decode(b))});
    update();
    const settings=nodes.find(n=>n.className==='swb-xrd-settings');
    const commands=nodes.find(n=>n.children.includes(find('simulate-xrd')));
    assert.deepEqual(commands.children,[find('simulate-xrd'),find('export-xrd'),find('export-xrd-profile')]);
    assert.match(settings.children.at(-1).textContent,lang==='zh'?/三维周期.*精修/:/3D periodic.*refinement/);
    find('xrdWavelength').value=.6;
    find('simulate-xrd').onclick();
    const next=nodes.find(n=>n.textContent===(lang==='zh'?'下一页':'Next'));
    const body=find('xrd-peaks').children[1];
    const current=()=>body.children[0].dataset.hkl;
    const first=current();
    next.onclick();const anchor=current();
    assert.notEqual(anchor,first);
    await find('export-xrd').onclick();
    assert.equal(current(),anchor,'export must not jump back to the selected peak page');
    assert.ok(saved[0].includes('Not a refinement.'));
    assert.match(saved[0],/frames 3 .*integrated peak weights, max=100/);
    assert.doesNotMatch(saved[0],/session|Cu\.vasp/);
    const [theta,d]=saved[0].split('\n').find(s=>/^\d+(?:\.\d+)?\t/.test(s)).split('\t').map(Number);
    // Synthetic FCC Cu, a=3.615 Å, first allowed reflection (111).
    const expected=3.615/Math.sqrt(3);
    assert.ok(Math.abs(d-expected)<1e-6);
    assert.ok(Math.abs(theta-360/Math.PI*Math.asin(.6/(2*expected)))<1e-5);
    const file=find('xrdExperiment'),comparison=find('xrd-comparison'),status=find('xrd-status');
    const load=async text=>{
        file.files=[{size:text.length,text:async()=>text}];
        await file.onchange();
        assert.equal(current(),anchor,'changing local traces should not reset peak selection');
    };
    const example=find('xrd-example').textContent;
    await load(example);
    assert.equal(comparison.hidden,false);
    assert.match(comparison.textContent,lang==='zh'?/不代表物相含量/:/not phase fractions/);
    // Hand fixture: substituting a theta file must clear the previous 2theta overlay and TSV values.
    const hasTrace=()=>nodes.find(n=>n.tag==='svg').children.some(c=>c['data-trace']==='experimental');
    const exported=async()=>{
        await find('export-xrd-profile').onclick();
        return saved.at(-1).split('\n').filter(s=>/^\d/.test(s)).map(s=>s.split('\t').slice(2));
    };
    assert.ok(hasTrace());
    await load('# theta,intensity\n20,100\n40,50');
    assert.match(status.textContent,lang==='zh'?/2θ.*度/:/2θ.*degrees/);
    assert.ok(comparison.hidden && !hasTrace());
    assert.ok((await exported()).every(cols=>cols.length===2 && cols.every(v=>v==='')));
    await load('# 2theta,intensity\n40,100\n80,50');
    assert.ok(!comparison.hidden && hasTrace());
    assert.deepEqual((await exported()).slice(0,2),[['40','100'],['80','50']]);
    // Two identical angles are invalid; two distinct points below the window are out of range.
    await load('40,1\n40,2');
    assert.ok(comparison.hidden);
    assert.match(status.textContent,lang==='zh'?/重新选择文件/:/select it again/);
    await load('1,1\n2,2');
    assert.ok(comparison.hidden);
    assert.match(status.textContent,lang==='zh'?/上下限/:/limits/);
    await load('20 1\n30 2\n');
    assert.equal(comparison.hidden,false);
    assert.doesNotMatch(status.textContent,/重新选择文件|上下限|select it again|limits/);
    find('remove-xrd').onclick();assert.equal(current(),anchor);
    assert.ok(comparison.hidden);
    const button=body.children[0].children[1].children[0];
    button.onclick();assert.ok(find('xrd-detail').textContent.includes(button.textContent));
    const graph=nodes.find(n=>n.tag==='svg');
    graph.getBoundingClientRect=()=>({left:0,width:560});
    graph.onclick({clientX:50});assert.equal(current(),first,'plot explicitly selects another peak and page');
    const archive=nodes.find(n=>n.className==='swb-xrd-previous');
    const wave=find('xrdWavelength');
    wave.value=1.7;wave.oninput();
    assert.equal(archive.hidden,false);
    assert.equal(find('export-xrd').hidden,true);
    archive.open=true;archive.ontoggle();
    assert.ok(archive.children.at(-1).children.length>0);
    assert.match(archive.children[1].textContent,/Cu\.vasp.*3 .*λ=0\.6 Å/);
    find('simulate-xrd').onclick();
    assert.equal(archive.hidden,true);
    assert.equal(find('export-xrd').hidden,false);
    if(lang==='en')assert.doesNotMatch(nodes.map(n=>n.textContent).join(' '),/[\u4e00-\u9fff]/);
    dispose();
});
