import test from 'node:test';
import assert from 'node:assert/strict';
import {createSurfaceBuffer,mayRenderDepth} from '../web/structure/visual/surface-depth.mjs';
import {splitCellWires,sphereSpans,wireDepth,paintCellWires} from '../web/structure/visual/cell-depth.mjs';
import {mountViewport} from '../web/structure/visual/viewport.mjs';

const wire=(za,zb=za,extra={})=>({kind:'wire',a:{x:0,y:30.5,z:za,depth:1},b:{x:100,y:30.5,z:zb,depth:1},
  r:1.5,opacity:1,color:'#00ff00',...extra});
const sphere={x:50.5,y:30.5,z:0,depthRadius:.2,r:20,opacity:1};
const atom={kind:'atom',p:sphere,r:20,dz:.2,color:'#ff0000',material:'flat',opacity:1};
const raster=createSurfaceBuffer();
const color=(items,x=50,y=30)=>{
  const data=raster.paint(100,60,100,60,items);
  return [...data.slice(4*(100*y+x),4*(100*y+x)+4)];
};
const green=[0,255,0,255],red=[255,0,0,255];

test('wire uses per-pixel depth across the curved front, not the atom center or a painter midpoint',()=>{
  for(const items of [[wire(.5),atom],[atom,wire(.5)]]) assert.deepEqual(color(items),green);
  for(const items of [[wire(-.5),atom],[atom,wire(-.5)]]) assert.deepEqual(color(items),red);
  const grazing=[wire(.15),atom];
  assert.deepEqual(color(grazing),red);
  assert.deepEqual(color(grazing,33),green);
  assert.deepEqual(color(grazing,67),green);
  assert.deepEqual(color([wire(-.5),{...atom,opacity:.5}]),[128,127,0,255]);
  assert.deepEqual(color([wire(.5,.5,{opacity:.5}),atom]),[127,128,0,255]);
  assert.equal(mayRenderDepth(100,60,grazing),true);
});

test('perspective, tilted crossing and fallback chord agree with independent ray samples',()=>{
  for(const perspective of [false,true]) for(const [za,zb] of [[-1,1],[1,-1],[.17,.17],[-.4,.9],[.2,.7],[-.5,-.6]]) {
    const edge=wire(za,zb);
    if(perspective) {edge.a.depth=4/(4-za);edge.b.depth=4/(4-zb);}
    const spans=sphereSpans(edge,sphere);
    for(let x=31;x<70;x++) {
      const t=(x+.5)/100;
      const line=perspective?4-4/((1-t)*edge.a.depth+t*edge.b.depth):za+(zb-za)*t;
      const front=.2*Math.sqrt(1-((x-50)/20)**2);
      if(Math.abs(line-front)<.0005) continue;
      const hidden=front>line;
      assert.equal(spans.some(([l,r])=>l<=t && t<=r),hidden);
      assert.deepEqual(color([edge,atom],x),hidden?red:green);
    }
  }
});

test('projected midpoint uses reciprocal camera distance, including a wire that leaves and re-enters the front',()=>{
  const edge=wire(-1,1,{a:{x:10.5,y:30.5,z:-1,depth:.8},b:{x:90.5,y:30.5,z:1,depth:4/3}});
  // At z=0.25 the projected x of this line is exactly 50.5. Linear z
  // and reversing the perspective weights would both incorrectly hide it.
  assert.ok(Math.abs(wireDepth(edge.a,edge.b,.5)-.25)<1e-12);
  assert.deepEqual(color([atom,edge]),green);
  assert.ok(!sphereSpans(edge,sphere).some(([l,r])=>l<=.5 && r>=.5));
});

test('tiled crop and dash phase match a full-frame diagonal; a zero-length wire covers nothing',()=>{
  const edge=wire(-.2,.6,{b:{x:90,y:2,z:.6,depth:1.12},dash:[4,4]});
  const data=Uint8Array.from(raster.paint(100,60,100,60,[atom,edge]));
  const tile=raster.paint(37,23,37,23,[atom,edge],{originX:34,originY:8});
  for(let y=0;y<23;y++) for(let x=0;x<37;x++) for(let i=0;i<4;i++)
    assert.equal(tile[4*(y*37+x)+i],data[4*((y+8)*100+x+34)+i]);
  assert.deepEqual(color([wire(0,0,{b:{x:0,y:30.5,z:2}})]),[0,0,0,0]);
  assert.deepEqual(color([wire(1,1,{dash:[4,4]}),atom],54),red);
});

test('lightweight path unions sphere spans, skips invisible/ring markers and keeps original dash coordinates',()=>{
  const edge=wire(-1,-1,{dash:[4,4]});
  const sample=[{sphere},{sphere:{...sphere,x:65}},{sphere:{...sphere,x:10,surfaceRing:true}},
    {sphere:{...sphere,x:95,opacity:0}}];
  const {front,back}=splitCellWires([edge],sample,100,60);
  assert.equal(back.length,1);
  assert.ok(Math.abs(back[0].start-.305)<1e-8);
  assert.ok(Math.abs(back[0].end-.85)<1e-8);
  assert.equal(front.length,2);
  const phases=[];
  paintCellWires({save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},setLineDash(){},
    stroke(){phases.push(this.lineDashOffset);}},front);
  assert.deepEqual(phases.map(n=>Math.round(n)),[0,85]);
  assert.equal(splitCellWires([wire(-.3,-.3,{a:{x:-1e9,y:50,z:0},b:{x:1e9,y:50,z:0}})],[],100,60).front.length,1);
});

function fixture() {
  let draw;
  const win={requestAnimationFrame(fn){draw=fn;return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const ctx={save(){},restore(){},measureText(){return {width:14};}};
  const canvas={ownerDocument:{defaultView:win},clientWidth:400,clientHeight:400,getContext:()=>ctx,addEventListener(){},removeEventListener(){}};
  const viewport=mountViewport(canvas,{});
  viewport.setCamera({orientation:[[1,0,0],[0,1,0],[0,0,1]],zoom:1,center:[0,0,0],extent:4,panX:0,panY:0});
  return viewport;
}
test('SVG/PDF preserve front/back ordering on regular, supercell and sampled mirror frames; cell does not change camera',async()=>{
  const view=fixture(), camera=view.camera();
  for(const projection of ['orthographic','perspective']) for(const z of [1.5,-1.5]) for(const type of ['primary','grid','mirror']) {
    const frame={atoms:[{element:'C',position:[0,0,0]}],cell:[[4,0,0],[0,2,0],[0,1,3]],origin:[-2,0,z],pbc:[true,true,true]};
    const settings={background:'#111111',atomColor:()=>'#dd0000',renderMode:'atoms',lighting:{material:'flat'},overlays:false,
      projection,cellStyle:{color:'#00ff00',mirrorColor:'#00ff00',mirrorLine:'solid',line:'solid'}};
    if(type==='grid') settings.cellGrid={cell:frame.cell,origin:frame.origin,bounds:[[0,1],[0,1],[0,1]]};
    if(type==='mirror') {
      frame.origin=[-6,0,z];
      settings.images=[{delta:[4,0,0],shift:[1,0,0]}];settings.mirrorSample=new Set();
    }
    view.update(frame,-1,[],settings);
    for(const format of ['svg','pdf']) {
      const svg=await (await view.capture({format,scale:1})).text();
      const circle=svg.indexOf('fill="#dd0000"');
      const hits=[...svg.matchAll(/<path d="M([\d.]+) 200L([\d.]+) 200[^"]*" stroke="#00ff00"/g)]
        .filter(m=>Number(m[1])<200 && Number(m[2])>200);
      assert.ok(circle>=0 && hits.length===1,projection+' '+type+' '+z+' '+svg.slice(0,950));
      assert.equal(hits[0].index>circle,z>0);
      assert.ok(!svg.includes('<image'));
    }
  }
  assert.deepEqual(view.camera(),camera);
  view.dispose();
});

test('50,000 atoms: tile culling and solid stroke batching keep each edge to at most two draw calls',()=>{
  const objects=Array.from({length:50000},(_,i)=>({sphere:{x:2+4*(i%250),y:2+3.5*Math.floor(i/250),r:1.7,depthRadius:.007,z:((i*71)%173)/100-.8}}));
  const wires=Array.from({length:12},(_,i)=>wire(0,0,{a:{x:0,y:i*631%700,z:-.6,depth:.87},b:{x:1000,y:700-(i*631%700),z:.8,depth:1.25}}));
  const runs=splitCellWires(wires,objects,1000,700);
  let calls=0;
  const target={save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},setLineDash(){},stroke(){calls++;}};
  paintCellWires(target,runs.back);paintCellWires(target,runs.front);
  assert.ok(runs.back.length>1000 && runs.front.length>1000);
  assert.ok(calls<=2*wires.length);
});
