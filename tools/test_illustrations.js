import assert from 'node:assert/strict';
import test from 'node:test';
import {coordinateTransform} from '../web/structure/geometry-edit.mjs';
import {structureSection,restrictLayer,sectionConfig,defaultSectionStyle} from '../web/structure/visual/section.mjs';
import {PRIMARY_IMAGE,bondImagePlacement} from '../web/structure/visual/viewport.mjs';
import {createVectorContext} from '../web/structure/visual/vector-context.mjs';
import {noteTargets,atomAnchor,noteAngle,checkedNote,paintNotes} from '../web/structure/visual/illustration.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b);
const cell=[[5,0,0],[1,4,0],[-1,2,6]],origin=[2,3,-4];
const {toCartesian,toFractional}=coordinateTransform(cell,origin);
const atoms=[[.1,.1,.2],[.2,.2,.3],[.2,.1,.4],[.7,.7,.5]].map((p,i)=>({id:i+1,element:'C',position:toCartesian(p)}));
const frame={cell,origin,atoms};
test('Section style is independent of geometry and safely restores legacy sessions',()=>{
    const raw={basis:'axis-range',axis:'z',min:-4,max:1,enabled:true};
    assert.deepEqual(sectionConfig(raw).style,defaultSectionStyle());
    assert.deepEqual(sectionConfig({...raw,style:{line:'invalid',width:Infinity,opacity:-1,color:'url(bad)'}}).style,defaultSectionStyle());
    const styled=sectionConfig({...raw,style:{line:'solid',width:3,opacity:0,color:'#A030B0'}});
    const original=structureSection(frame,raw),changed=structureSection(frame,JSON.parse(JSON.stringify(styled)));
    assert.deepEqual(changed.style,{line:'solid',width:3,opacity:0,color:'#a030b0'});
    assert.deepEqual(changed.matching,original.matching);
    assert.deepEqual(changed.polygons,original.polygons);
    assert.deepEqual(changed.clipEdge([0,0,-10],[0,0,10]),original.clipEdge([0,0,-10],[0,0,10]));
});
test('Miller sections use reciprocal normals, two separate contours and a translated origin',()=>{
    const slab=structureSection(frame,{vector:[1,1,0],side:'slab',offset:.3,width:.8});
    assert.deepEqual([...slab.matching],[0,1,2]);near(slab.at(atoms[1].position),.4);
    assert.equal(slab.polygons.length,2);
    for(const [i,poly] of slab.polygons.entries())for(const p of poly){
        const f=toFractional(p);
        near((f[0]+f[1]-.3)*slab.spacing,i?.4:-.4);
    }
    const opposite=structureSection(frame,{vector:[-1,-1,0],offset:-.3,side:'below'});
    assert.deepEqual([...opposite.matching],[1,2,3]);
    assert.deepEqual([...restrictLayer({...opposite,isolate:true},slab).matching],[1,2]);
});
test('Molecular slices accept a Cartesian normal. Degenerate or unavailable planes fail explicitly',()=>{
    const mol={atoms,origin};
    const sect=structureSection(mol,{vector:[0,0,7],basis:'normal',side:'above',offset:1.8});
    assert.deepEqual([...sect.matching],[1,2,3]);assert.equal(sect.polygons[0].length,4);
    assert.throws(()=>structureSection(mol,{}),/cell/);
    for(const v of [{vector:[0,0,0]},{vector:[0,1,.2]},{offset:NaN},{side:'slab',width:0}])assert.throws(()=>structureSection(frame,v));
});
test('Sections filter bonds that generate implicit periodic endpoints, even when the original site is inside',()=>{
    const f={...frame,atoms:[...atoms.slice(0,2)]};
    const b={i:0,j:1,shift:[1,0,0],delta:[5.5,.6,.6]};
    const scene={layer:restrictLayer(null,structureSection(f,{vector:[1,0,0],offset:.9}))};
    const at=s=>s.every(x=>!x)?PRIMARY_IMAGE:undefined;
    assert.equal(bondImagePlacement(f,b,PRIMARY_IMAGE,scene,at),null);
    assert.ok(bondImagePlacement(f,b,PRIMARY_IMAGE,{},at).implicitEndpoint);
    assert.equal(f.atoms.length,2);
});
test('Annotations resolve stable atoms and periodic copies independently, while their angle is independent of projection',()=>{
    const pts=[{x:2,y:0,world:[1,0,0]},{x:0,y:0,world:[0,0,0]},{x:1,y:1,world:[0,1,1]}];
    near(noteAngle(pts,20,p=>({x:p[0],y:p[1]}),10).degrees,90);
    near(noteAngle(pts.map(({x,y})=>({x,y})),20).degrees,45);
    const copy=atomAnchor(atoms[1],[1,0,0]);
    const tar=noteTargets([{points:[copy],visible:true}],[],[...atoms].reverse());
    tar.register({x:20,y:10,index:2},[1,2,3]);
    assert.equal([...tar.keys.values()][0],null);
    tar.register({x:25,y:20,index:2,shift:[1,0,0]},[6,2,3]);
    assert.equal([...tar.keys.values()][0].x,25);
});
test('Vector annotations keep text escaped, scale calibrated, dashed paths and a self-contained magnifier',()=>{
    const ctx=createVectorContext({width:500,height:500,crop:{x:0,y:0,width:500,height:500}});
    const a={u:.2,v:.3},b={u:.8,v:.3};
    const base={color:'#ffd130',stroke:2,font:15,points:[a,b]};
    const items=['lens','dash','arrow','text','scale'].map(kind=>checkedNote({...base,kind,
        points:['text','scale'].includes(kind)?[a]:[a,b],label:kind==='text'?'<test>':undefined}));
    assert.ok(items.every(Boolean));assert.equal(checkedNote({...items[0],color:'red'}),undefined);
    ctx.fillStyle='#3366cc';ctx.fillRect(50,50,100,100);
    paintNotes(ctx,{items,w:500,h:500,pxPerUnit:50,angstrom:true,projection:'orthographic'});
    const svg=ctx.finish();
    assert.match(svg,/clipPath/);assert.match(svg,/scale\(2\)/);assert.match(svg,/stroke-dasharray/);
    assert.match(svg,/&lt;test&gt;/);assert.match(svg,/1 Å/);assert.match(svg,/M75 150L125 150/);
    assert.doesNotMatch(svg,/data:image|<image|<test>|NaN/);
});

test('Axis ranges use inclusive absolute Cartesian bounds and clip only display edges',()=>{
    const original={cell:[[4,0,0],[0,4,0],[1,0,8]],origin:[0,0,-1],units:'angstrom',
        atoms:[0,1,3,5,6].map((z,i)=>({id:i+1,element:'C',position:[2,2,z]}))};
    const untouched=structuredClone(original);
    const cut=structureSection(original,{basis:'axis-range',axis:'z',min:1,max:5,enabled:true});
    assert.deepEqual([...cut.matching],[1,2,3]);
    assert.equal(cut.at([0,0,1]),1);
    assert.ok(cut.contains([2,2,1])&&cut.contains([2,2,5]));
    assert.equal(cut.contains([2,2,0.99]),false);
    assert.deepEqual(cut.clipEdge([0,0,0],[8,0,8]),[[1,0,1],[5,0,5]]);
    assert.deepEqual(cut.clipEdge([8,0,8],[0,0,0]),[[5,0,5],[1,0,1]]);
    assert.equal(cut.clipEdge([0,0,0],[4,0,0]),null);
    assert.deepEqual(cut.clipEdge([0,0,3],[4,0,3]),[[0,0,3],[4,0,3]]);
    assert.deepEqual(cut.polygons.map(poly=>[...new Set(poly.map(p=>p[2]))]),[[1],[5]]);
    assert.deepEqual(original,untouched);
    assert.deepEqual([...structureSection({atoms:original.atoms},{basis:'axis-range',axis:'x',min:1,max:3}).matching],[0,1,2,3,4]);
    for(const v of [{min:5,max:5},{min:6,max:1},{min:NaN,max:5},{axis:'abc'}])
        assert.throws(()=>structureSection(original,{basis:'axis-range',axis:'z',min:1,max:5,...v}));
});
