// Geometry display helpers: fixed-mask provenance, styles and robust periodic MIC.
import test from 'node:test';
import assert from 'node:assert/strict';
import {elementStyle,displayRadius,constraintState,hasFixedAxis,matchingAtoms,editConstraints,FIXED_OUTLINE_COLOR} from '../web/structure/visual/elements.mjs';
import {bondImagePlacement,depthBlurFraction,imageAtomShown,imageCaptureGeometry,mountViewport,PRIMARY_IMAGE} from '../web/structure/visual/viewport.mjs';
import {nearestImageSolver,findBonds,measurementPoints,imagesWithinSolver,knownPeriodicAxes} from '../web/structure/visual/bonds.mjs';
import {findNeighbors,coordinationPolyhedron} from '../web/structure/visual/coordination.mjs';
import {tiltedCellExclusion} from '../web/structure/geometry-edit.mjs';

test('custom images use the largest centered crop at the requested aspect ratio',()=>{
  assert.deepEqual(imageCaptureGeometry(1000,600,2).crop,{x:0,y:0,width:1000,height:600});
  assert.deepEqual(imageCaptureGeometry(1000,600,NaN,{width:2400,height:1800}).crop,{x:100,y:0,width:800,height:600});
  const tall=imageCaptureGeometry(1000,600,NaN,{width:1200,height:2400});
  assert.deepEqual(tall.crop,{x:350,y:0,width:300,height:600});
  assert.equal(tall.width/tall.crop.width,tall.height/tall.crop.height);
  for (const dimensions of [{width:0,height:1},{width:2400.5,height:1800},{width:8000,height:3000},{width:9000,height:1}])
    assert.equal(imageCaptureGeometry(1000,600,NaN,dimensions).valid,false);
});

test('depth slope changes blur growth while preserving the near plane and upper limit',()=>{
  for (const slope of [0,.25,1,4]) assert.equal(depthBlurFraction(1,1,2,slope),0);
  const gentle=depthBlurFraction(0,1,2,.25),normal=depthBlurFraction(0,1,2),steep=depthBlurFraction(0,1,2,4);
  assert.ok(gentle>0 && gentle<normal && normal<steep);
  assert.equal(steep,1);
  assert.equal(depthBlurFraction(-10,1,2,4),1);
  assert.equal(depthBlurFraction(-10,1,2,0),0);
});

test('boundary images only draw copies and bonds with visible endpoints; explicit hides still apply',()=>{
  const frame={atoms:[{position:[0,0,0]},{position:[1,0,0]}]};
  const bond={i:0,j:1,shift:[0,0,0]};
  const image={shift:[1,0,0],delta:[10,0,0],boundaryAtoms:new Set([0,1]),bondCandidates:new Set([bond])};
  const at=shift=>shift[0]===0 ? PRIMARY_IMAGE : image;
  const scene={repeatImageBonds:false,mirrorSample:new Set()};
  assert.ok(imageAtomShown(0,image,scene));
  assert.deepEqual(bondImagePlacement(frame,bond,image,scene,at).finish,[11,0,0]);
  const outside={atom:(i,_,retained)=>!retained && i!==1,bond:()=>true,keptBond:()=>false};
  assert.equal(bondImagePlacement(frame,bond,image,{...scene,outside},at),null);
  image.boundaryAtoms.delete(1);
  assert.equal(bondImagePlacement(frame,bond,image,scene,at),null);
});

test('direct measurements use chosen copies and MIC keeps the measured chain anchored',()=>{
  const frame={cell:[[8,0,0],[0,8,0],[0,0,8]],pbc:[true,true,true],
    atoms:[{position:[.5,4,4]},{position:[7,4,4]}]};
  const copy={index:1,shift:[-1,0,0]};
  assert.deepEqual(measurementPoints(frame,[0,copy],false),[[.5,4,4],[-1,4,4]]);
  assert.deepEqual(measurementPoints(frame,[copy,0],true),[[-1,4,4],[.5,4,4]]);
});

test('cylinder immersion tints the wet end without changing dry pixels or alpha',async()=>{
  const {createSurfaceBuffer}=await import('../web/structure/visual/surface-depth.mjs');
  const sample={kind:'bond',a:{x:3,y:10,z:0,depth:1},b:{x:30,y:10,z:0,depth:1},r:3,dz:.2,color:'#aa3030',opacity:.7,material:'flat'};
  const image=item=>createSurfaceBuffer().paint(34,20,34,20,[item]);
  const dry=image(sample),wet=image({...sample,immersion:{normal:[1,0,0],from:-2,to:2,color:'#60ddbe'}});
  const pixel=(rgba,x)=>[...rgba.slice((10*34+x)*4,(10*34+x)*4+4)];
  assert.deepEqual(pixel(wet,29),pixel(dry,29));
  assert.notDeepEqual(pixel(wet,5).slice(0,3),pixel(dry,5).slice(0,3));
  assert.equal(pixel(wet,5)[3],pixel(dry,5)[3]);
});

test('implicit crossing endpoints respect boundary completion and rejoin kept atoms in either bond direction', async()=>{
  const {createPeriodicVisibility}=await import('../web/structure/periodic-visibility.mjs');
  const frame={cell:[[8,0,0],[0,8,0],[0,0,8]],pbc:[true,true,true],atoms:[
    {id:1,element:'N',position:[.5,4,4]},{id:2,element:'N',position:[7.1,4,4]}
  ]};
  const bond=findBonds({...frame,units:'angstrom'}).bonds[0];
  const controller=createPeriodicVisibility();
  controller.setFrame(frame);
  const primary=shift=>shift.every(n=>n===0) ? PRIMARY_IMAGE : undefined;
  assert.ok(bondImagePlacement(frame,bond,PRIMARY_IMAGE,{outside:controller.view(false)},primary).implicitEndpoint);
  assert.equal(bondImagePlacement(frame,bond,PRIMARY_IMAGE,{allowImplicitEndpoints:false},primary),null);

  const right=[1,0,0],left=[-1,0,0];
  controller.set(controller.atom(0,right),'keep');
  controller.set(controller.atom(1,left),'keep');
  const outside=controller.view(true);
  const images=outside.images.map(image=>({...image,retainedOnly:true,bondCandidates:new Set([bond])}));
  const at=shift=>primary(shift) ?? images.find(image=>image.shift[0]===shift[0]);
  const scene={outside,allowImplicitEndpoints:false,repeatImageBonds:false};
  assert.ok(bondImagePlacement(frame,bond,PRIMARY_IMAGE,scene,at)?.targetShown);
  assert.ok(bondImagePlacement(frame,bond,at(right),scene,at)?.targetShown);
  controller.set(controller.bond(bond,right),'hide');
  assert.equal(bondImagePlacement(frame,bond,at(right),{...scene,outside:controller.view(true)},at),null);
  controller.set(controller.atom(1,left),'hide');
  assert.equal(bondImagePlacement(frame,bond,PRIMARY_IMAGE,{...scene,outside:controller.view(true)},at),null);
});

test('element style, radius and fixed/partial/free/unknown states',()=>{
  assert.notEqual(elementStyle('C').color,elementStyle('O').color);
  assert.ok(displayRadius('C','spacefill') > displayRadius('C','ball-stick'));
  const atoms=[{element:'Si',movable:[false,false,false]},{element:'Si',movable:[true,false,true]},{element:'O',movable:[true,true,true]},{element:'X'}];
  assert.deepEqual(atoms.map(constraintState),['fixed','partial','free','unknown']);
  assert.deepEqual(atoms.map(hasFixedAxis),[true,true,false,false]);
  assert.equal(hasFixedAxis({movable:[false,true,null]}),false, 'invalid mask is not shown as fixed');
  assert.deepEqual(matchingAtoms(atoms,{element:'Si',constraint:'fixed'}),[0]);
  const changed=editConstraints(atoms,[0,1],[false,false,false]);assert.equal(changed.edited,1);assert.deepEqual(changed.atoms[0].movable,[false,false,false]);assert.deepEqual(changed.atoms[1].movable,[false,false,false]);
  const cleared=editConstraints(atoms,[0],null);assert.equal(cleared.edited,1);assert.equal(constraintState(cleared.atoms[0]),'unknown');
});

test('viewport draws one uniform outline per fixed or partially fixed atom, and none on toggle off',()=>{
  const strokes = [], widths=[];
  const ctx = new Proxy({stroke() { strokes.push(this.strokeStyle);widths.push(this.lineWidth); }, createRadialGradient:()=>({addColorStop(){}})}, {
    get(target,key) { return Reflect.has(target,key) ? Reflect.get(target,key) : () => {}; }
  });
  let draw;
  const win = {requestAnimationFrame(fn){draw = fn; return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const canvas = {ownerDocument:{defaultView:win},clientWidth:500,clientHeight:400,getContext:()=>ctx,addEventListener(){},removeEventListener(){}};
  const viewport = mountViewport(canvas,{onPick(){},onBondPick(){},onUnavailable(){}});
  const atoms = [[false,false,false],[true,false,true],[true,true,true],undefined].map((movable,i) => ({element:'C',position:[i-1.5,0,0],movable}));
  const frame = {atoms};
  viewport.update(frame,-1,[],{overlays:true,renderMode:'atoms',angstrom:true});
  viewport.fit(); draw();
  assert.equal(strokes.filter(color=>color===FIXED_OUTLINE_COLOR).length,2);
  strokes.length=0;
  viewport.update(frame,-1,[],{overlays:false,renderMode:'atoms',angstrom:true}); draw();
  assert.equal(strokes.filter(color=>color===FIXED_OUTLINE_COLOR).length,0);
  strokes.length=0;
  viewport.update(frame,-1,[],{overlays:true,renderMode:'atoms',angstrom:true,images:[{shift:[1,0,0],delta:[4,0,0]}]});
  viewport.fit(); draw();
  assert.equal(strokes.filter(color=>color===FIXED_OUTLINE_COLOR).length,4, 'fixed and partially fixed images get the same outline');
  strokes.length=widths.length=0;
  viewport.update(frame,0,[],{overlays:true,renderMode:'atoms',angstrom:true,fixedRing:{color:'#9649ef',width:4},
    selectionHighlight:new Set([0]),images:[{shift:[1,0,0],delta:[4,0,0]}]});
  draw();
  assert.deepEqual(widths.filter((_,i)=>strokes[i]==='#9649ef'),[4,4,4,4]);
  assert.equal(strokes.filter(color=>color==='#7de3f9').length,2,'the selected atom and its mirror share the blue set ring');
  strokes.length=widths.length=0;
  const crossing={atoms:[{...atoms[0],position:[.3,0,0]},{...atoms[1],position:[3.6,0,0]}],cell:[[4,0,0],[0,4,0],[0,0,4]]};
  viewport.update(crossing,1,[],{overlays:false,angstrom:true,selectionHighlight:new Set([1]),
    bonds:[{i:0,j:1,shift:[-1,0,0],delta:[-.7,0,0],length:.7}]});
  viewport.fit();draw();
  assert.equal(strokes.filter(color=>color==='#7de3f9').length,2,'the implicit bond endpoint also receives the membership ring');
  viewport.dispose();
});

test('uniform native cutoff and the large-frame cell grid find the exact skew periodic bond', () => {
  const cell = [[20,0,0],[4,20,0],[0,0,8000]], atoms = [
    {element:'X', position:[.2,1,0]}, {element:'X', position:[19.9,1,0]},
    ...Array.from({length:610}, (_, i) => ({element:'X',position:[8,9,10*(i+1)]}))
  ];
  const frame = {cell, atoms, pbc:[true,true,false], units:'native'};
  assert.equal(findBonds(frame).issue,'units');
  const result = findBonds(frame, new Map(), true, .5);
  assert.equal(result.issue, null);
  assert.equal(result.bonds.length, 1);
  assert.deepEqual([result.bonds[0].i,result.bonds[0].j,result.bonds[0].shift], [0,1,[-1,0,0]]);
  assert.ok(Math.abs(result.bonds[0].length-.3)<1e-12);
  assert.equal(findBonds(frame, new Map(), false, .5).bonds.length, 0);
});

test('wheel zoom keeps the projected point beneath an off-center cursor fixed', () => {
  const points = [], listeners = new Map();
  const ctx = new Proxy({arc(x,y) {points.push([x,y]);},createRadialGradient:()=>({addColorStop(){}})},{
    get(target,key) { return Reflect.has(target,key) ? Reflect.get(target,key) : () => {}; }
  });
  let draw;
  const win = {requestAnimationFrame(fn){draw=fn;return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const rect={left:38,top:52,width:750,height:600};
  const canvas = {ownerDocument:{defaultView:win},clientWidth:500,clientHeight:400,getContext:()=>ctx,
    getBoundingClientRect:()=>rect, addEventListener(name,fn){listeners.set(name,fn);},removeEventListener(){}};
  const viewport = mountViewport(canvas,{onPick(){},onBondPick(){},onUnavailable(){}});
  const frame = {atoms:[{element:'C',position:[-2,-1,0]},{element:'O',position:[3,1,2]}]};
  viewport.update(frame,-1,[],{renderMode:'atoms',projection:'perspective'});
  // Leave room for the second point to remain on screen during the anchored zoom-in.
  viewport.fit();viewport.zoom(.75);draw();
  const [a,b] = points;
  const event = {...{deltaMode:0,preventDefault(){}},clientX:rect.left+a[0]*1.5,clientY:rect.top+a[1]*1.5};
  for (const deltaY of [-110,110]) {
    points.length=0;
    listeners.get('wheel')({...event,deltaY}); draw();
    assert.ok(Math.hypot(points[0][0]-a[0],points[0][1]-a[1]) < 1e-10);
    const distance = Math.hypot(points[1][0]-a[0],points[1][1]-a[1]);
    const original = Math.hypot(b[0]-a[0],b[1]-a[1]);
    assert.ok(deltaY < 0 ? distance > original : Math.abs(distance-original) < 1e-10);
  }
  viewport.dispose();
});

test('a point press cannot select atoms after the frame changes before release',()=>{
  const handlers={};
  const ctx=new Proxy({createRadialGradient:()=>({addColorStop(){}})},{
    get(target,key){return Reflect.has(target,key) ? Reflect.get(target,key) : ()=>{};}
  });
  const win={requestAnimationFrame:()=>1,cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const canvas={ownerDocument:{defaultView:win},getContext:()=>ctx,clientWidth:480,clientHeight:360,
    addEventListener(name,handler){handlers[name]=handler;},removeEventListener(){},focus(){},classList:{add(){},remove(){}},
    getBoundingClientRect:()=>({left:0,top:0,width:480,height:360})};
  const picks=[];
  const viewport=mountViewport(canvas,{onPick:index=>picks.push(index)});
  const event={pointerId:1,button:0,clientX:240,clientY:180};
  const frame=id=>({atoms:[{id,element:'C',position:[0,0,0]}]});
  viewport.update(frame(1),-1,[],{renderMode:'atoms'});
  handlers.pointerdown(event);
  viewport.update(frame(2),-1,[],{renderMode:'atoms'});
  handlers.pointerup({...event,type:'pointerup'});
  assert.deepEqual(picks,[]);
  handlers.pointerdown(event);
  handlers.pointerup({...event,type:'pointerup'});
  assert.deepEqual(picks,[0]);
  viewport.dispose();
});

test('drag and numeric rotation use fixed screen axes after inversion',()=>{
  const handlers={},history=[];
  const canvas={ownerDocument:{defaultView:{requestAnimationFrame:()=>1,addEventListener(){},removeEventListener(){},cancelAnimationFrame(){}}},
    getContext:()=>({}),focus(){},classList:{add(){},remove(){}},
    addEventListener(name,handler){handlers[name]=handler;},removeEventListener(){}};
  const view=mountViewport(canvas,{onCameraChange:before=>history.push(before)});
  const camera={yaw:0,pitch:0,zoom:1,panX:0,panY:0,extent:3,center:[0,0,0]};
  const drag=(dx,dy)=>{
    handlers.pointerdown({pointerId:1,button:0,clientX:0,clientY:0});
    handlers.pointermove({pointerId:1,clientX:dx,clientY:dy});
    handlers.pointerup({pointerId:1,type:'pointerup'});
  };
  view.setCamera(camera);
  drag(20,0);
  assert.ok(Math.abs(view.camera().orientation[0][2]-Math.sin(.2))<1e-10);
  view.setCamera({...camera,pitch:Math.PI});
  drag(20,0);
  assert.ok(Math.abs(view.camera().orientation[0][2]+Math.sin(.2))<1e-10);
  view.setCamera(camera);
  drag(0,20);
  assert.ok(Math.abs(view.camera().orientation[1][2]+Math.sin(.2))<1e-10);
  const tilted={...camera,orientation:[[0,-1,0],[1,0,0],[0,0,1]]};
  const expected=[
    [[0,-1,0],[0,0,-1],[1,0,0]],
    [[0,0,1],[1,0,0],[0,1,0]],
    [[-1,0,0],[0,-1,0],[0,0,1]],
  ];
  for (const [axis,rows] of expected.entries()) {
    view.setCamera(tilted);
    view.rotateAboutScreenAxis(axis,Math.PI/2);
    assert.ok(view.camera().orientation.every((row,i)=>row.every((value,j)=>Math.abs(value-rows[i][j])<1e-10)));
  }
  assert.equal(history.length,3,'each drag captures a single pre-gesture camera');
  view.dispose();
});

test('relative camera framing transfers pan and focus to a rescaled and translated geometry',()=>{
  const win={requestAnimationFrame:()=>1,addEventListener(){},removeEventListener(){},cancelAnimationFrame(){}};
  const canvas={ownerDocument:{defaultView:win},clientWidth:600,clientHeight:400,getContext:()=>({}),addEventListener(){},removeEventListener(){}};
  const view=mountViewport(canvas,{});
  const frame=(left,right)=>({atoms:[left,right].map(x=>({position:[x,0,0],element:'C'}))});
  view.update(frame(-2,2),-1,[],{});view.fit();
  view.rotateAboutScreenAxis(1,-.3);
  view.setCamera({...view.camera(),zoom:1.5,panX:30,panY:-20,center:[1,0,0],extent:1});
  const preset=view.captureRelativeView();
  canvas.clientHeight=800;
  view.update(frame(10,18),-1,[],{});
  assert.equal(view.applyRelativeView(preset),true);
  assert.deepEqual(view.camera(),{orientation:preset.orientation,zoom:1.5,panX:45,panY:-30,center:[16,0,0],extent:2});
  assert.equal(view.applyRelativeView({...preset,zoom:null}),false);
  view.dispose();
});

test('partial periodic boundary uses nearest image and verifies skew cell bonds and length',()=>{
  const cell=[[2,0,0],[1.8,.4,0],[0,0,5]], solver=nearestImageSolver(cell,[true,true,false]);assert.ok(solver);
  const result=solver([1.9,.39,1]);assert.ok(Math.abs(result.length-Math.hypot(.1,-.01,1))<1e-10);assert.equal(result.shift.length,3);assert.equal(result.shift[2],0);
  const frame={units:'angstrom',cell,origin:[0,0,0],pbc:[true,true,false],pbcKnown:[true,true,true],atoms:[
    {id:1,element:'C',position:[0.1,.02,0]},
    {id:2,element:'C',position:[1.99,.38,0]},
  ]};
  const inferred=findBonds(frame,new Map(),true);assert.ok(!inferred.issue);assert.equal(inferred.bonds.length,1);
  assert.ok(inferred.bonds[0].shift.some(Boolean));
  const points=measurementPoints(frame,[0,1],true);assert.ok(points);assert.ok(Math.hypot(...points[1].map((n,i)=>n-points[0][i]))<.3);
});

test('unknown units and unsafe MIC do not claim Angstrom bonds',()=>{
  const frame={units:'native',cell:[[2,0,0],[0,2,0],[0,0,2]],pbc:[true,true,true],pbcKnown:[true,true,true],atoms:[{element:'C',position:[0,0,0]},{element:'C',position:[1,0,0]}]};
  assert.equal(findBonds(frame).issue,'units');
  assert.deepEqual(measurementPoints(frame,[0,1],true),[[0,0,0],[-1,0,0]]);
});

test('SrTiO3 counts all six oxygen images at the inclusive cutoff and builds an octahedron', () => {
  const cell = [[4,0,0], [0,4,0], [0,0,4]];
  const atoms = [
    {element:'Ti', position:[2,2,2]}, {element:'Sr', position:[0,0,0]},
    ...[[2,2,0], [2,0,2], [0,2,2]].map(position => ({element:'O', position}))
  ];
  const frame = {cell, atoms, pbc:[true,true,true]};
  const neighbors = findNeighbors(frame, 0, {element:'O', minimum:2, maximum:2});
  assert.deepEqual(neighbors.map(n => [n.index, n.shift, n.length]), [
    [2,[0,0,0],2], [2,[0,0,1],2], [3,[0,0,0],2], [3,[0,1,0],2], [4,[0,0,0],2], [4,[1,0,0],2]
  ]);
  const hull = coordinationPolyhedron(neighbors);
  assert.equal(hull.faces.length, 8);
  assert.ok(hull.faces.every(face => face.length === 3));
  assert.equal(hull.edges.length, 12);
  const unknown = { ...frame, lammps:{}, pbcKnown:[true,false,false] };
  assert.equal(findNeighbors(unknown, 0, {element:'O', minimum:0, maximum:2}).length, 4);
});

test('neighbor pruning matches full lattice search at faces, corners and either side of a cutoff', () => {
  const points = [[3,1,2],[0,1,2],[-3,1,2],[9,1,2],[12,1,2],[9,11,10],[0,1,10],
    [3+1e-14,1,2],[3-1e-14,1,2],[9+1e-14,1,2],[9-1e-14,1,2],[5,7,6],[25,1,2],[-36,1,2]];
  const atoms = points.map((position, i) => ({position, element:i%2 ? 'Si' : 'O'}));
  const box = [[12,0,0],[0,-10,0],[0,0,8]], pbc = [true,true,true];
  for (const frame of [{cell:box, pbc, atoms}, {cell:box, pbc, pbcKnown:[false,true,true], atoms},
    {cell:[[12,0,0],[5,-10,0],[0,0,8]], pbc, atoms}]) {
    const full = imagesWithinSolver(frame.cell, knownPeriodicAxes(frame));
    for (const center of [1,4,5]) for (const maximum of [3,4,8]) for (const element of [null,'O']) {
      const minimum = maximum === 3 ? 0 : 1;
      const expected = [], origin = atoms[center].position;
      atoms.forEach((atom,index) => {
        if (element && atom.element !== element) return;
        full(atom.position.map((v,i) => v-origin[i]), maximum, image => {
          if (image.length < minimum || (index === center && !image.shift.some(Boolean))) return;
          expected.push({...image,index,element:atom.element,position:image.delta.map((v,i) => v+origin[i])});
        }, () => {});
      });
      expected.sort((a,b) => a.length-b.length || a.index-b.index ||
        a.shift[0]-b.shift[0] || a.shift[1]-b.shift[1] || a.shift[2]-b.shift[2]);
      assert.deepEqual(findNeighbors(frame,center,{minimum,maximum,element}),expected);
    }
  }
});

test('a tilted face is screened by reciprocal projection, keeping distant periodic translations', () => {
  const cell = [[12,0,0],[3,12,0],[4,2,12]];
  const outside = tiltedCellExclusion(cell,[0,0,0],2);
  assert.equal(outside([6,6,6]),true);
  assert.equal(outside([3,10,0]),false);
  assert.equal(outside([4,2,10]),false);
  assert.equal(outside([4,2,10+1e-14]),false);
  assert.equal(outside([0,0,1e60]),false);
  assert.equal(outside([6,NaN,6]),false);
  assert.equal(tiltedCellExclusion(cell,[0,0,0],7),null);
  assert.equal(tiltedCellExclusion([[1,0,0],[1,.001,0],[0,0,1]],[0,0,0],.00001),null);
});

test('a distant axis never hides invalid coordinates or a damaged periodic box', () => {
  const cell = [[10,0,0],[0,10,0],[0,0,10]], pbc = [true,true,true];
  for (const position of [[5,0,NaN],[Infinity,5,0],[5,0],[5,0,0,1],[5,0,Number.MAX_VALUE]]) {
    const atoms = [{position:[0,0,0]}, {position}];
    assert.throws(() => findNeighbors({cell,pbc,atoms},0,{minimum:0,maximum:2}), RangeError);
  }
  assert.throws(() => findNeighbors({cell:[cell[0],cell[1],cell[1]],pbc,
    atoms:[{position:[0,0,0]}]},0,{minimum:0,maximum:2}), RangeError);
});

test('skew lattice neighbor ranges agree with exhaustive enumeration and include self images', () => {
  const cell = [[2,0,0], [1.8,.4,0], [.4,.2,2]];
  const atoms = [{element:'C', position:[.1,.2,.3]}, {element:'O', position:[13.9,1.3,2.6]}];
  const minimum = .33, maximum = 1.18;
  for (const pbc of [[true,true,false], [true,true,true]]) {
    const result = findNeighbors({cell, pbc, atoms}, 0, {minimum, maximum});
    const range = Array.from({length:31}, (_, i) => i - 15), expected = [];
    for (const [index, atom] of atoms.entries()) {
      for (const a of range) for (const b of range) for (const c of pbc[2] ? range : [0]) {
        if (!index && !a && !b && !c) continue;
        const length = Math.hypot(...atom.position.map((n, i) =>
          n - atoms[0].position[i] + cell[0][i]*a + cell[1][i]*b + cell[2][i]*c));
        if (length >= minimum && length <= maximum) expected.push(`${index}:${a},${b},${c}`);
      }
    }
    assert.ok(result.some(n => n.index === 0));
    assert.equal(result.some(n => n.index === 1), pbc[2]);
    assert.deepEqual(result.map(n => `${n.index}:${n.shift.join(',')}`).sort(), expected.sort());
  }
  assert.throws(() => findNeighbors({cell, atoms, pbc:[true,true,true]}, 0, {minimum:0, maximum:300}), /搜索范围|邻居超过/);
});

test('square facets of a cubic shell have no diagonals and coplanar shells have no volume', () => {
  const vectors = [[-1,-1,-1], [-1,-1,1], [-1,1,-1], [-1,1,1], [1,-1,-1], [1,-1,1], [1,1,-1], [1,1,1]];
  const points = delta => ({delta, length:Math.hypot(...delta)});
  const hull = coordinationPolyhedron([...vectors, vectors[0], [0,0,1], [0,0,0]].map(points));
  assert.equal(hull.faces.length, 6);
  assert.ok(hull.faces.every(face => face.length === 4));
  assert.equal(hull.edges.length, 12);
  assert.ok(hull.edges.every(([a, b]) => vectors[a].filter((n, i) => n !== vectors[b][i]).length === 1));
  assert.equal(coordinationPolyhedron(vectors.filter(v => v[0] === -1).map(points)).issue, 'coplanar');
});
test('helium is legible in ball-and-stick mode without altering its bond radius', () => {
  assert.ok(displayRadius('He','ball-stick') >= .3);
  assert.equal(elementStyle('He').covalent,.28);
});

test('surface depth clips a distant bond and blends a nearer translucent atom independent of input order',async()=>{
    const {createSurfaceBuffer}=await import('../web/structure/visual/surface-depth.mjs');
    const raster=createSurfaceBuffer(),camera={lighting:{intensity:0}};
    const atom={kind:'atom',p:{x:10.5,y:10.5,z:1},r:5,dz:.2,color:'#ff0000',opacity:1,material:'flat'};
    const bond={kind:'bond',a:{x:1,y:10.5,z:.5},b:{x:19,y:10.5,z:.5},r:1,dz:.05,color:'#00ff00',opacity:1};
    const glass={...atom,p:{...atom.p,z:2},color:'#0000ff',opacity:.5};
    const paint=items=>new Uint8Array(raster.paint(21,21,21,21,items,camera));
    const at=(pixels,x,y)=>Array.from(pixels.slice((y*21+x)*4,(y*21+x)*4+4));
    const first=paint([glass,bond,atom]),second=paint([atom,bond,glass]);
    assert.deepEqual(at(first,10,10),[127,0,128,255]);
    assert.deepEqual(at(first,2,10),[0,255,0,255]);
    assert.deepEqual(at(paint([bond,atom]),15,10),[128,127,0,255]);
    assert.deepEqual(first,second);
    const nearBond=paint([{...bond,a:{...bond.a,z:1.7},b:{...bond.b,z:1.7}},atom]);
    assert.deepEqual(at(nearBond,10,10),[0,255,0,255]);
    const depth=new Float32Array(21*21);
    raster.paint(21,21,21,21,[atom,bond],{...camera,depthOutput:depth});
    assert.ok(depth[10*21+10]>depth[10*21+13],'surface depth changes across a single sphere');
    const tilted={...bond,a:{...bond.a,z:1},b:{...bond.b,z:2}};
    raster.paint(21,21,21,21,[tilted],{...camera,depthOutput:depth});
    assert.ok(depth[10*21+16]>depth[10*21+3],'surface depth changes along a single bond');
    assert.equal(depth[0],-Infinity);
});

test('fixed-layer geometry respects the slab normal, cell origin and full constraints',async()=>{
    const {fixedLayer,fullyFixed}=await import('../web/structure/visual/fixed-layer.mjs');
    const fully={position:[2,4,6],movable:[false,false,false]};
    const partial={position:[2,4,11],movable:[false,true,false]};
    const frame={cell:[[4,0,0],[1,4,0],[2,1,10]],origin:[1,3,4],pbc:[true,true,false],atoms:[fully,partial]};
    const model=fixedLayer(frame,{radiusFor:()=>.5});
    assert.equal(model.axis,'c');
    assert.ok(Math.abs(model.level-.255)<1e-12,'the plane is above the top of the displayed fixed sphere');
    assert.equal(model.polygon.length,4);
    assert.ok(model.base.every(point=>point[2]===frame.origin[2]));
    assert.ok(model.polygon.every(point=>Math.abs(model.distance(point))<1e-12));
    assert.ok(model.distance([2,4,5])<0);
    assert.ok(model.distance([2,4,7])>0);
    assert.ok(fullyFixed(fully));
    assert.equal(fullyFixed(partial),false);
    assert.equal(fixedLayer({...frame,atoms:[partial]}).reason,'fixed');
    assert.equal(fixedLayer({...frame,pbc:[false,false,false]}).reason,'cell');
    assert.ok(fixedLayer(frame,{includePartial:true,radiusFor:()=>.5}).level>.75);
    assert.ok(fixedLayer({...frame,atoms:[{...fully,position:[2,4,13.9]}]},{radiusFor:()=>.5}).level>1);
    const floor={...fully,position:[2,4,4]};
    assert.equal(fixedLayer({...frame,atoms:[floor]}).level,.04,'auto gives floor atoms a visible liquid layer');
});

test('immersion changes only the fixed surface below the plane and preserves alpha',async()=>{
    const {createSurfaceBuffer}=await import('../web/structure/visual/surface-depth.mjs');
    const {immersionCoverage}=await import('../web/structure/visual/fixed-layer.mjs');
    const raster=createSurfaceBuffer();
    const fixed={kind:'atom',p:{x:8.5,y:8.5,z:1},r:5,dz:.2,color:'#ff0000',material:'flat',opacity:.6};
    const mobile={...fixed,p:{x:25.5,y:8.5,z:1}};
    const immersion={normal:[0,1,0],offset:0};
    const dry=new Uint8ClampedArray(raster.paint(34,18,34,18,[fixed,mobile]));
    const wet=raster.paint(34,18,34,18,[{...fixed,immersion},mobile]);
    const at=(pixels,x,y)=>[...pixels.slice((y*34+x)*4,(y*34+x)*4+4)];
    assert.deepEqual(at(wet,8,5),at(dry,8,5));
    assert.notDeepEqual(at(wet,8,11).slice(0,3),at(dry,8,11).slice(0,3));
    assert.equal(at(wet,8,11)[3],at(dry,8,11)[3]);
    assert.deepEqual(at(wet,25,11),at(dry,25,11));
    assert.ok(immersionCoverage({normal:[0,0,-1],offset:0},0,0,1,.1)>0);
});

test('element RGB and HSL controls round-trip without changing the stored RGB color',async()=>{
    const {hexToHsl,hslToHex}=await import('../web/structure/visual/color-value.mjs');
    for (const hex of ['#ffffff','#000000','#808080','#ff0000','#123456','#3050f8','#f0c8a0']) {
        const decimals=hexToHsl(hex).map(value=>+value.toFixed(3));
        assert.equal(hslToHex(...decimals),hex);
    }
    assert.equal(hslToHex(360,100,50),'#ff0000');
    assert.equal(hslToHex(120,100,50),'#00ff00');
});
test('outside visibility keeps one periodic bond and separately hides individual endpoint images',async()=>{
    const {createPeriodicVisibility}=await import('../web/structure/periodic-visibility.mjs');
    const controller=createPeriodicVisibility(),base=[0,0,0],positive=[1,0,0],negative=[-1,0,0];
    const frame={cell:[[4,0,0],[0,4,0],[0,0,4]],pbc:[true,true,true],atoms:[
        {id:1,element:'Si',position:[3.6,1,1]},{id:2,element:'O',position:[.4,1,1]},{id:3,element:'O',position:[5,1,1]}]};
    const bond={i:0,j:1,shift:positive};
    controller.setFrame(frame);
    assert.equal(controller.view(true).atom(2,base),false);
    controller.select(controller.bond(bond,base));controller.apply('keep');
    assert.equal(controller.view(true).bond(bond,base),true);
    assert.equal(controller.view(true).bond(bond,positive),false);
    assert.equal(controller.view(true).atom(1,positive),true);
    assert.equal(controller.view(true).atom(1,negative),false);
    controller.select(controller.atom(1,positive));controller.apply('hide');
    assert.equal(controller.view(true).atom(1,positive),false);
    assert.equal(controller.view(true).bond(bond,base),true);
    const restored=createPeriodicVisibility();restored.setFrame(frame);restored.restore(controller.entries());
    assert.equal(restored.view(true).atom(1,positive),false);
    assert.deepEqual(restored.view(true).images[0].delta,[4,0,0]);
});
test('visibility overrides retain safe shifts beyond the configured mirror radius',async()=>{
    const {createPeriodicVisibility}=await import('../web/structure/periodic-visibility.mjs');
    const frame={cell:[[8,0,0],[0,8,0],[0,0,8]],origin:[0,0,0],pbc:[true,false,false],
      atoms:[{id:1,element:'O',position:[39.1,4,4]}]};
    const original=createPeriodicVisibility();original.setFrame(frame);
    original.select(original.atom(0,[-5,0,0]));original.apply('hide');
    const restored=createPeriodicVisibility();restored.setFrame(frame);
    restored.restore(JSON.parse(JSON.stringify(original.entries())));
    assert.equal(restored.view(false).atom(0,[-5,0,0]),false);
    assert.equal(restored.view(false).atom(0,[-4,0,0]),true);
});

test('an inclined bond stops at its endpoints and splits behind an intervening atom', () => {
  const drawn = [];
  let path;
  const ctx = new Proxy({
    createRadialGradient:()=>({addColorStop(){}}),beginPath(){path=[];},
    moveTo(x,y){path.push([x,y]);},lineTo(x,y){path.push([x,y]);},
    arc(x,y,r){path.push([x,y,r]);},
    stroke(){if(this.strokeStyle === '#aa00fe')drawn.push({bond:path});},
    fill(){if(path[0]?.length===3)drawn.push({atom:path[0]});}
  },{get(target,key){return Reflect.has(target,key)?Reflect.get(target,key):()=>{};}});
  let draw;
  const win = {requestAnimationFrame(fn){draw=fn;return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
  const canvas = {ownerDocument:{defaultView:win},clientWidth:600,clientHeight:430,getContext:()=>ctx,addEventListener(){},removeEventListener(){}};
  const v=mountViewport(canvas,{onPick(){},onBondPick(){},onUnavailable(){}});
  const atoms=[{element:'Si',position:[-3,0,-1]},{element:'Si',position:[3,0,1]},{element:'C',position:[.15,0,.25]}];
  v.update({atoms},-1,[],{renderMode:'ball-stick',projection:'orthographic',lighting:{material:'flat'},
    bondStyle:{material:'solid',scheme:'uniform',color:'#aa00fe'},bonds:[{i:0,j:1,shift:[0,0,0],delta:[6,0,2],length:Math.hypot(6,2)}]});
  v.lookAlong([0,0,1]); draw();
  const [back,middle,front] = drawn.filter(e=>e.atom).map(e=>e.atom);
  const segments = drawn.filter(e=>e.bond).map(e=>e.bond);
  assert.ok(segments.length >= 3);
  const values = segments.flat().map(p=>p[0]);
  assert.ok(Math.min(...values) >= back[0]+back[2]-1e-8);
  assert.ok(Math.max(...values) <= front[0]-front[2]+1e-8);
  const between = drawn.findIndex(e=>e.atom===middle);
  assert.ok(drawn.slice(0,between).some(e=>e.bond));
  assert.ok(drawn.slice(between+1).some(e=>e.bond));
  v.dispose();
});
