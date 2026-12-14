'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const numbers=import('../web/structure/visual/atom-numbers.mjs');

test('global and element ranks use the whole current atom order, never IDs or filtered row order',async()=>{
    const {atomNumberLookup}=await numbers;
    const atoms=[{element:'O',id:'9007199254740999'},{element:'H',id:4},{element:'O',id:1},{element:'H',id:2}];
    const original=structuredClone(atoms);
    assert.equal(atomNumberLookup(atoms,{mode:'off'}),null);
    const global=atomNumberLookup(atoms,{mode:'global'}),local=atomNumberLookup(atoms,{mode:'element'});
    assert.deepEqual([0,1,2,3].map(global),['1','2','3','4']);
    assert.deepEqual([0,1,2,3].map(local),['O1','H1','O2','H2']);
    const oxygen=atomNumberLookup(atoms,{mode:'element',element:'O'});
    assert.deepEqual([2,1,2,3].map(oxygen),['O2','','O2','']);
    assert.equal(atomNumberLookup(atoms.slice(1),{mode:'element'})(1),'O1');
    assert.equal(atomNumberLookup([{element:null}],{mode:'element'})(0),'X1');
    assert.deepEqual(atoms,original);
});

test('projected labels use the source index on images, skip covered centers, and restore the drawing state',async()=>{
    const {paintAtomNumbers,atomNumberLookup}=await numbers;
    const points=[{x:100,y:50,index:0,z:0},{x:200,y:50,index:1,z:0},{x:300,y:50,index:1,z:0,shift:[1,0,0]},
        {x:100,y:50,index:2,z:1},{x:302,y:50,index:3,z:1}].map(p=>({...p,r:15,depthRadius:.05,opacity:1}));
    const original=structuredClone(points),text=[];
    let depth=0;
    const ctx={save(){depth++;},restore(){depth--;},measureText:()=>({width:14}),setLineDash(){},
        strokeText(){},fillText(label){text.push(label);}};
    const config={w:500,h:100,light:true,nearby:()=>points};
    const oxygen=atomNumberLookup(['O','O','H','O'].map(element=>({element})),{mode:'element',element:'O'});
    paintAtomNumbers(ctx,points,oxygen,config);
    assert.deepEqual(text,['O3','O2']);
    text.length=0;
    paintAtomNumbers(ctx,points.slice(1,3),oxygen,{...config,nearby:()=>[]});
    assert.deepEqual(text,['O2','O2']);
    assert.equal(depth,0);
    assert.deepEqual(points,original);
});

test('long ordinals fit inside all four edges; off-screen centers stay hidden',async()=>{
    const {paintAtomNumbers}=await numbers;
    const points=[{x:18.6,y:2,index:12344},{x:301.4,y:239,index:12345},{x:-1,y:50,index:12346}];
    const labels=[];
    const ctx={save(){},restore(){},setLineDash(){},measureText:()=>({width:56}),strokeText(){},
        fillText(text,x,y){labels.push({text,x,y});}};
    const options={w:320,h:240,nearby:()=>[]};
    assert.equal(paintAtomNumbers(ctx,points,n=>'Na'+n,options),2);
    assert.deepEqual(labels,[{text:'Na12345',x:289,y:235},{text:'Na12344',x:31,y:13}]);
    assert.equal(paintAtomNumbers(ctx,points,String,{...options,w:60}),0);
    assert.equal(points[0].x,18.6);
});

test('dense views bound glyph output even when every candidate is well separated',async()=>{
    const {paintAtomNumbers,MAX_ATOM_NUMBERS}=await numbers;
    const points=Array.from({length:500},(_,i)=>({x:50*i+10,y:10,index:i})),text=[];
    const ctx={save(){},restore(){},setLineDash(){},measureText:()=>({width:18}),strokeText(){},fillText(s){text.push(s);}};
    paintAtomNumbers(ctx,points,String,{w:26000,h:100,nearby:()=>[]});
    assert.equal(text.length,MAX_ATOM_NUMBERS);
    assert.equal(MAX_ATOM_NUMBERS,300);
});
