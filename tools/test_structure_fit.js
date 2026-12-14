import test from 'node:test';
import assert from 'node:assert/strict';
import {mountViewport} from '../web/structure/visual/viewport.mjs';

function fixture(width,height,positions,settings={},cell){
  const disks=[],lines=[],labels=[];
  // The small, fixed X/Y/Z orientation legend in the corner is not scene geometry.
  let hud=false;
  const ctx=new Proxy({
    set lineWidth(value){if(value===1.6)hud=true;},
    arc(x,y,r){if(!hud)disks.push([x,y,r]);},
    measureText(text){return {width:text.length*7};},
    fillText(text,x,y){if(!hud&&/^(?:C|O)?\d+$/.test(text))labels.push([x,y,text]);},
    createLinearGradient:()=>({addColorStop(){}}),
    moveTo(x,y){if(!hud)lines.push([x,y,0]);},lineTo(x,y){if(!hud)lines.push([x,y,0]);},
    createRadialGradient:()=>({addColorStop(){}})
  },{get(o,k){return k in o?o[k]:()=>{};}});
  let flush;
  const win={requestAnimationFrame(fn){flush=fn;return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const canvas={ownerDocument:{defaultView:win},clientWidth:width,clientHeight:height,getContext:()=>ctx,
    addEventListener(){},removeEventListener(){}};
  const view=mountViewport(canvas,{}),frame={atoms:positions.map((position,i)=>({element:i===1?'O':'C',position})),cell};
  const options={overlays:false,angstrom:true,projection:'orthographic',...settings};
  view.update(frame,-1,[],options);
  function draw(){
    hud=false;disks.length=lines.length=labels.length=0;flush();
    const pixels=cell?[...disks,...lines]:disks;
    const x0=Math.min(...pixels.map(([x,,r])=>x-r)),x1=Math.max(...pixels.map(([x,,r])=>x+r));
    const y0=Math.min(...pixels.map(([,y,r])=>y-r)),y1=Math.max(...pixels.map(([,y,r])=>y+r));
    const w=canvas.clientWidth,h=canvas.clientHeight;
    return {count:disks.length,edges:lines.length,fill:Math.max((x1-x0)/w,(y1-y0)/h),margin:Math.min(x0,y0,w-x1,h-y1),
      offset:Math.max(Math.abs(x0+x1-w),Math.abs(y0+y1-h))/2};
  }
  return {canvas,view,draw,options,frame,labels,disks,lines};
}
function framed(row,count){
  assert.ok(row.count>=count,JSON.stringify(row));
  assert.ok(row.margin>=5,JSON.stringify(row));
  assert.ok(row.fill>.895&&row.fill<.905,JSON.stringify(row));
  assert.ok(row.offset<.01,JSON.stringify(row));
}
test('fit fills the limiting canvas axis, including the painted radii; wheel zoom and resize remain independent',()=>{
  const {canvas,view,draw}=fixture(1000,500,[[-10,0,0],[10,0,0]]);
  view.lookAlong([0,0,1]);
  const fit=view.camera();framed(draw(),2);
  view.setCamera({...fit,zoom:1,panX:0,panY:0});
  const legacy=draw();
  assert.ok(legacy.fill>.37&&legacy.fill<.38,JSON.stringify(legacy));
  view.fit();framed(draw(),2);
  canvas.clientWidth=180;canvas.clientHeight=500;framed(draw(),2);
  view.zoom(.8);const manual=view.camera();
  canvas.clientWidth=600;draw();assert.deepEqual(view.camera(),manual);
  view.fit();framed(draw(),2);
  view.rotateAboutScreenAxis(1,.4);const moved=view.camera();
  canvas.clientHeight=300;draw();assert.deepEqual(view.camera(),moved);
  view.dispose();
});
test('tilt, perspective, large mixed atom scales, native units, compact and tall surfaces leave a balanced margin',()=>{
  for(const [w,h,angstrom] of [[210,780,true],[680,360,true],[800,210,false],[150,500,false]]){
    const {view,draw}=fixture(w,h,[[-4,-2,5],[8,1,-2],[1,5,4]],{
      projection:'perspective',renderMode:'spacefill',angstrom,size:1.7,styles:new Map([['O',{size:1.4}]]),
      atomScale:atom=>atom.element==='C'?.77:1
    });
    view.fit();framed(draw(),3);
    const once=view.camera();view.fit();assert.deepEqual(view.camera(),once);view.dispose();
  }
});
test('fit follows cell and replicated grid extents rather than fitting only atom centers',()=>{
  const cell=[[7,1,0],[2,8,0],[1,-2,4]];
  for(const grid of [undefined,{cell,bounds:[[-2,3],[0,1],[-1,1]]}]){
    const {view,draw}=fixture(760,500,[[3,3,2]],{projection:'perspective',cellGrid:grid},cell);
    view.fit();const row=draw();assert.ok(row.edges>0);framed(row,1);
    view.dispose();
  }
});
test('initially hidden canvas defers framing; visible periodic copies and isolated sets determine scale',()=>{
  const {canvas,view,draw}=fixture(0,0,[[0,0,0],[1,0,0],[800,0,0]],{visible:new Set([0,1]),
    images:[{shift:[1,0,0],delta:[10,0,0]}]});
  view.fit();canvas.clientWidth=480;canvas.clientHeight=360;
  framed(draw(),4);view.dispose();
});
test('an implicit periodic endpoint and a tiny Angstrom span stay within the drawable area',()=>{
  const f=fixture(280,350,[[0,0,0],[1,0,0]],{bonds:[{i:0,j:1,shift:[1,0,0],delta:[8,0,0],length:8}]});
  f.view.fit();framed(f.draw(),3);f.view.dispose();
  const tiny=fixture(190,480,[[-.0001,0,0],[.0001,0,0]],{renderMode:'spacefill'});
  tiny.view.fit();framed(tiny.draw(),2);
  const before=tiny.view.camera().zoom;tiny.view.zoom(.8);
  assert.ok(tiny.view.camera().zoom<=before);tiny.view.dispose();
});
test('fit retains the visible bond when both atoms are transparent, away from the origin',()=>{
  const bond={i:0,j:1,shift:[0,0,0],delta:[2,0,0],length:2};
  for(const allowImplicitEndpoints of [true,false]){
    const f=fixture(600,400,[[40,21,3],[42,21,3]],{lighting:{atomOpacity:0},bondStyle:{opacity:1},
      bonds:[bond],allowImplicitEndpoints});
    f.frame.atoms[1].element='C';
    f.view.lookAlong([0,0,1]);f.view.fit();
    assert.deepEqual(f.view.camera().center,[41,21,3]);
    const row=f.draw();assert.equal(row.count,0);assert.ok(row.edges>=2);
    const xs=f.lines.map(([x])=>x);
    assert.ok(Math.min(...xs)>0&&Math.min(...xs)<210&&Math.max(...xs)>390&&Math.max(...xs)<600);
    assert.ok(f.lines.every(([,y])=>Math.abs(y-200)<.01));
    f.view.dispose();
  }
});
test('fit also includes a bond when only one endpoint has an invisible atom',()=>{
  const f=fixture(600,400,[[40,21,3],[41.5,21,3]],{atomOpacityFor:(_,i)=>i?0:1,
    projection:'perspective',bonds:[{i:0,j:1,shift:[0,0,0],delta:[1.5,0,0],length:1.5}]});
  f.frame.atoms[1].element='C';
  f.view.fit();
  assert.deepEqual(f.view.camera().center,[40.75,21,3]);
  const row=f.draw();assert.equal(row.count,1);assert.ok(row.edges>=2);
  assert.ok(f.lines.every(([x,y])=>x>0&&x<600&&y>0&&y<400));
  f.view.dispose();
});
test('pure-bond fit respects per-item opacity, hidden bonds and explicit or implicit periodic targets',()=>{
  const local={i:0,j:1,shift:[0,0,0],delta:[2,0,0],length:2};
  const wrap={...local,shift:[1,0,0],delta:[12,0,0],length:12};
  const hidden={...local,j:2},clear={...local,j:3};
  for(const [allowImplicitEndpoints,copy,center] of [[false,false,41],[true,false,46],[false,true,46]]){
    const f=fixture(600,400,[[40,21,3],[42,21,3],[800,21,3],[-500,21,3]],{
      atomOpacityFor:()=>0,bondStyle:{opacity:0},bondOpacityFor:b=>b===clear?0:1,
      bonds:[local,wrap,clear,hidden],hiddenBonds:new Set([hidden]),allowImplicitEndpoints,
      images:copy?[{shift:[1,0,0],delta:[10,0,0]}]:[],repeatImageBonds:false});
    f.view.lookAlong([0,0,1]);f.view.fit();
    assert.deepEqual(f.view.camera().center,[center,21,3]);
    const row=f.draw();assert.equal(row.count,0);assert.ok(row.edges>=2);
    assert.ok(f.lines.every(([x,y])=>x>0&&x<600&&Math.abs(y-200)<.01));
    f.view.dispose();
  }
});

test('coordination focus includes the selected center radius even when no shell center index is supplied',()=>{
  const f=fixture(600,400,[[0,0,0],[2,0,0]]);
  f.frame.atoms[1].element='H';
  const points=f.frame.atoms.map(a=>a.position);
  f.options.coordination={neighbors:[{index:1,position:points[1]}],faces:[],edges:[]};
  f.view.update(f.frame,0,[],f.options);f.view.lookAlong([0,0,1]);f.view.fit(points);
  const row=f.draw();assert.ok(row.margin>24,JSON.stringify(row));assert.ok(row.fill>.88);
  f.view.dispose();
});
test('narrow fitted viewport preserves visible atom numbers and wireframe endpoints',()=>{
  const f=fixture(192,440,[[0,1,0],[200,1,0]],{atomNumbers:{mode:'global'},cellStyle:{width:4}},[[200,0,0],[0,2,0],[0,0,1]]);
  f.view.lookAlong([0,0,1]);const row=f.draw();framed(row,2);
  assert.ok(row.edges>=4);assert.equal(f.labels.length,2);
  for(const [x,y,text] of f.labels){
    const half=text.length*3.5+2;assert.ok(x>=half&&x<=192-half&&y>9&&y<438);
  }
  f.view.dispose();
});
