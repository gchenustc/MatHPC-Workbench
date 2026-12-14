import assert from 'node:assert/strict';
import test from 'node:test';
import {mountViewport} from '../web/structure/visual/viewport.mjs';

const xyz=[[1,0,0],[0,1,0],[0,0,1]];
const scaled=(a,k)=>a.map(x=>x*k);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const close=(a,b)=>assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<1e-10,a+' != '+b);

function fixture(){
  let draw,picked;
  const handlers={};
  const win={requestAnimationFrame(fn){draw=fn;return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const ctx=new Proxy({createRadialGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]??(()=>{})});
  const canvas={clientWidth:640,clientHeight:420,ownerDocument:{defaultView:win},getContext:()=>ctx,
    addEventListener(name,fn){handlers[name]=fn;},removeEventListener(){},focus(){},classList:{add(){},remove(){}},
    getBoundingClientRect:()=>({left:0,top:0,width:640,height:420})};
  const view=mountViewport(canvas,{onPick:i=>{picked=i;}});
  function pickFocus(){
    assert.ok(draw,'a direction change schedules a redraw');
    draw();draw=null;
    const {panX,panY}=view.camera();
    const event={pointerId:1,button:0,clientX:320+panX,clientY:210+panY};
    picked=undefined;
    handlers.pointerdown(event);
    handlers.pointerup({...event,type:'pointerup'});
    return picked;
  }
  return {view,pickFocus};
}

test('the six Cartesian sides have deterministic screen right and up, including both poles',()=>{
  const {view}=fixture(),[x,y,z]=xyz;
  view.update({atoms:[{element:'C',position:[1,2,3]}]},-1,[],{});
  for(const [side,right,up] of [
    [x,scaled(z,-1),y],[scaled(x,-1),z,y],
    [y,x,scaled(z,-1)],[scaled(y,-1),x,z],
    [z,x,y],[scaled(z,-1),scaled(x,-1),y]
  ]){
    view.rotateAboutScreenAxis(2,.37);
    view.lookAlong(side);
    const [u,v,n]=view.camera().orientation;
    close(u,right);close(v,up);close(n,side);close(cross(u,v),n);
  }
  view.dispose();
});

test('signed skew lattice views pick the atom on the camera side, not the opposite or a plane normal',()=>{
  const {view,pickFocus}=fixture();
  const origin=[7,-9,3],cell=[[10,-1,2],[3,9,-1],[-2,1,8]];
  const focus=origin.map((x,i)=>x+cell.reduce((s,a)=>s+a[i]/2,0));
  for(const axis of cell)for(const projection of ['orthographic','perspective']){
    // The two atoms lie on one ray through the translated cell center.
    const frame={origin,cell,atoms:[1,-1].map((k,i)=>({id:100+i,element:'C',
      position:focus.map((x,j)=>x+k*axis[j]/3)}))};
    const original=structuredClone(frame);
    view.update(frame,-1,[],{renderMode:'atoms',projection,angstrom:true,overlays:false});
    for(const sign of [1,-1]){
      const side=scaled(axis,sign);
      view.lookAlong(side);
      const camera=view.camera(),[u,v,n]=camera.orientation;
      close(camera.center,focus);close(n,scaled(side,1/Math.hypot(...side)));
      close(cross(u,v),n);close(cross(v,n),u);close(cross(n,u),v);
      assert.equal(pickFocus(),sign===1?0:1,projection+' '+side);
      view.rotateAboutScreenAxis(1,-.73);
      view.setCamera({...view.camera(),panX:48,panY:-26});
      const moved=view.camera();
      view.lookAlong(side);
      assert.deepEqual(view.camera(),camera,'refit is independent of previous pan and rotation');
      view.setCamera(moved);assert.deepEqual(view.camera(),moved);
      view.setCamera(camera);assert.equal(pickFocus(),sign===1?0:1);
    }
    assert.deepEqual(frame,original,'changing view and picking must not modify coordinates or the cell');
  }
  view.dispose();
});

test('invalid directions do not reset the camera or an existing pan',()=>{
  const {view}=fixture();
  view.setCamera({...view.camera(),panX:31,panY:21});
  const before=view.camera();
  for(const vector of [[0,0,0],[0,NaN,1],[Infinity,0,0],[0,1]]){
    view.lookAlong(vector);assert.deepEqual(view.camera(),before);
  }
  view.dispose();
});
