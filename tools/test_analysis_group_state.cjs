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
        before(){} after(){} showModal(){}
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
            "const scienceEntries=async()=>({files:[]}),parseScienceFile=async()=>{throw Error('Synthetic invalid source');};")
        .replaceAll("from './","from '"+pathToFileURL(root+path.sep).href);
    return import('data:text/javascript;base64,'+Buffer.from(body).toString('base64'));
}

test('Failed synthetic file: independent thermal dialog stays accessible in the regular phonon view',async()=>{
    const {doc,find,nodes}=controls('en');
    const {showPhonons}=await phonons();
    showPhonons(doc,{local:true},'band.yaml');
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

for (const lang of ['zh','en'])test('Synthetic FCC '+lang+': preserve peak page through export and local trace changes',async()=>{
    const {buildNewStructure,newStructureTemplate}=await import(moduleURL('new-structure'));
    const {mountPowderXrd}=await import(moduleURL('powder-xrd-panel'));
    const {doc,el,find,nodes}=controls(lang);
    const frame=buildNewStructure(newStructureTemplate('fcc')).frame, saved=[];
    const {update,dispose}=mountPowderXrd({doc,el,frame:()=>frame,help:{add(){}},
        input:(type,attrs)=>Object.assign(el('input'),{type,...attrs}),
        field:(s,n)=>{const l=el('label');l.append(el('span','',s),n);return l;},
        button:(s,fn)=>Object.assign(el('button','',s),{onclick:fn}),
        save:async(name,b)=>saved.push(new TextDecoder().decode(b))});
    update();
    const settings=nodes.find(n=>n.className==='swb-xrd-settings');
    assert.equal(settings.children.at(-1),find('simulate-xrd'));
    assert.match(settings.children.at(-2).textContent,lang==='zh'?/三维周期.*精修/:/3D periodic.*refinement/);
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
    const [theta,d]=saved[0].split('\n').find(s=>/^\d+(?:\.\d+)?\t/.test(s)).split('\t').map(Number);
    // Synthetic FCC Cu, a=3.615 Å, first allowed reflection (111).
    const expected=3.615/Math.sqrt(3);
    assert.ok(Math.abs(d-expected)<1e-6);
    assert.ok(Math.abs(theta-360/Math.PI*Math.asin(.6/(2*expected)))<1e-5);
    const file=find('xrdExperiment');
    file.files=[{size:16,text:async()=>'20 1\n30 2\n'}];await file.onchange();
    assert.equal(current(),anchor);
    assert.equal(find('xrd-comparison').hidden,false);
    find('remove-xrd').onclick();assert.equal(current(),anchor);
    const button=body.children[0].children[1].children[0];
    button.onclick();assert.ok(find('xrd-detail').textContent.includes(button.textContent));
    const graph=nodes.find(n=>n.tag==='svg');
    graph.getBoundingClientRect=()=>({left:0,width:560});
    graph.onclick({clientX:50});assert.equal(current(),first,'plot explicitly selects another peak and page');
    if(lang==='en')assert.doesNotMatch(nodes.map(n=>n.textContent).join(' '),/[\u4e00-\u9fff]/);
    dispose();
});
