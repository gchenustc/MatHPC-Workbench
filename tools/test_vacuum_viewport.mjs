import assert from 'node:assert/strict';
import test from 'node:test';
import {mountViewport} from '../web/structure/visual/viewport.mjs';
import {vacuumCompression} from '../web/structure/visual/vacuum-compression.mjs';

function fixture() {
  const labels=[],paths=[];
  let paint;
  const gradient=()=>({addColorStop(){}});
  const ctx=new Proxy({
    measureText:text=>({width:text.length*7}),
    fillText(text,x,y){labels.push({text,x,y});},
    createLinearGradient:gradient,createRadialGradient:gradient,
    setLineDash(dash){this.dash=dash;},
    moveTo(x,y){this.from=[x,y];},
    lineTo(x,y){paths.push({from:this.from,to:[x,y],dash:this.dash});}
  },{get:(obj,key)=>key in obj?obj[key]:()=>{}});
  const output={getContext:()=>ctx,toBlob:done=>done(new Blob(['png test double']))};
  const win={requestAnimationFrame(fn){paint=fn;return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const canvas={clientWidth:640,clientHeight:480,getContext:()=>ctx,addEventListener(){},removeEventListener(){},
    ownerDocument:{defaultView:win,createElement:()=>output}};
  const view=mountViewport(canvas,{});
  const draw=()=>{labels.length=paths.length=0;paint();};
  return {view,labels,paths,draw};
}
const sample=(tilt=0)=>({cell:[[4,0,0],[0,4,0],[tilt,0,26]],origin:[0,0,0],
  pbc:[true,true,false],units:'angstrom',
  atoms:[10,13,16].map((z,i)=>({position:[2+tilt*z/26,2,z],element:'O',id:i+1}))});
const scene={projection:'orthographic',overlays:false,angstrom:true,renderMode:'ball-stick'};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);

for(const target of [5,10,7.5])test('open c edge: 6 Å material plus '+target+' Å display-only gap',async t=>{
  const {view,labels,paths,draw}=fixture(),frame=sample(),raw=structuredClone(frame);
  t.after(()=>view.dispose());
  view.update(frame,-1,[],scene);view.lookAlong([0,1,0]);
  const original=view.camera();close(original.center[2],13);
  const map=vacuumCompression(frame,target),settings={...scene,vacuumCompression:map};
  view.update(frame,-1,[],settings);draw();
  const height=6+target;
  close(view.camera().center[2],height/2);
  const dashed=paths.filter(p=>p.dash?.join(',')==='6,4');
  assert.equal(dashed.length,8);
  for(const line of dashed)close(Math.abs(line.from[1]-line.to[1])*height/(.9*480),target/2);
  const caption='Vacuum 20 Å → '+target+' Å (display only)';
  assert.ok(labels.some(l=>l.text===caption));
  const svg=await (await view.capture({format:'svg',scale:1})).text();
  assert.ok(svg.includes(caption));
  assert.equal(svg.match(/stroke-dasharray="6 4"/g)?.length,8);
  assert.doesNotMatch(svg,/stroke-dasharray="4 4"/,'the material span of a non-periodic edge is solid');
  const pdfSource=await (await view.capture({format:'pdf',scale:1})).text();
  assert.ok(pdfSource.includes(caption));
  view.centerOn(frame.atoms[0].position);
  close(view.camera().center[2],target/2);
  view.showCell(false);view.fit();draw();
  assert.ok(!paths.some(p=>p.dash?.join(',')==='6,4'));
  assert.ok(labels.some(l=>l.text===caption),'do not silently lose the disclosure when wires are hidden');
  view.showCell(true);view.update(frame,-1,[],scene);draw();
  assert.deepEqual(frame,raw);
  assert.deepEqual(view.camera(),original);
  assert.ok(!labels.some(l=>l.text===caption));
});

test('oblique slab: fit uses mapped grid and contains the disclosure in cropped static exports',async t=>{
  const {view,labels,draw}=fixture(),frame=sample(4),raw=structuredClone(frame);
  t.after(()=>view.dispose());
  const map=vacuumCompression(frame,5);
  assert.ok(map);
  view.update(frame,-1,[],{...scene,projection:'perspective',vacuumCompression:map,
    cellGrid:{cell:frame.cell,bounds:[[0,1],[0,1],[0,2]]}});
  view.lookAlong([0,1,0]);draw();
  close(view.camera().center[2],11);
  const {x,y,width,height}=view.captureSize(1,{width:140,height:500}).crop;
  labels.length=0;
  await view.capture({format:'png',dimensions:{width:140,height:500}});
  const note=labels.find(n=>n.text.startsWith('Vacuum'));
  assert.ok(note && note.x>=x && note.x<x+width && note.y>=y && note.y<y+height);
  const pub=view.publicationView();
  assert.throws(()=>pub.draw({},{source:sample()}),/真空压缩/);
  assert.deepEqual(frame,raw);
});
