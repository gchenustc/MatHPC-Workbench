import test from 'node:test';
import assert from 'node:assert/strict';
import {alignMovieFrame,planMovie,movieScene} from '../web/structure/visual/movie-scene.mjs';
import {movieEncoder,webpPayload} from '../web/structure/visual/movie-codec.mjs';
import {SINGLE_CELL_RANGE} from '../web/structure/geometry-edit.mjs';
import {createPeriodicVisibility} from '../web/structure/periodic-visibility.mjs';
const raw={mode:'both',fps:20,frames:60,axis:1,angle:360,magnification:1,width:320,height:240,
    first:2,last:41,stride:3,format:'webm',stamp:'frame-time',dt:.5};
const atom=(id,x)=>({element:'C',position:[x,0,0],id});
const f={cell:[[6,0,0],[0,6,0],[0,0,6]],pbc:[true,true,true],units:'angstrom',explicitIds:true,
    atoms:[atom(1,.5),atom(2,5.5)]};
test('Animation labels use the source interval. A full turn omits its duplicate endpoint',()=>{
    const movie=planMovie(raw,48);
    assert.equal(movie.count,14);
    assert.equal(movie.sample(13).index,40);
    assert.equal(movie.caption(1,{}),'Frame 5   ·   Δt = 1.5 fs');
    assert.equal(movie.sample(13).angle,Math.PI*2);
    const spin=planMovie({...raw,mode:'spin'},1,false);
    assert.equal(spin.seconds,3);
    assert.ok(spin.sample(59).angle<Math.PI*2);
    assert.equal(spin.caption(30,{}),'180°');
    for(const bad of [{fps:0},{last:50},{width:4096,height:4096},{mode:'spin',frames:4000},{dt:0}])
        assert.throws(()=>planMovie({...raw,...bad},48));
    assert.throws(()=>planMovie({...raw,stamp:'step-time'},48).caption(1,{step:99},100),/step/);
    assert.throws(()=>planMovie(raw,48,false),/range/);
});
test('Stable identity aligns reordered atoms without mutating frames. Assumed IDs require explicit confirmation',()=>{
    const later={...f,atoms:[atom(2,5),atom(1,2)]};
    assert.equal(alignMovieFrame(f,later).atoms[0].position[0],2);
    assert.equal(later.atoms[0].id,2);
    assert.throws(()=>alignMovieFrame(f,{...later,atoms:[atom(1,0),atom(1,1)]}),/identity/);
    assert.throws(()=>alignMovieFrame(f,{...later,units:'lj'}),/cell/);
    const xyz={...f,explicitIds:false};
    assert.throws(()=>alignMovieFrame(xyz,xyz),/order/);
    assert.equal(alignMovieFrame(xyz,xyz,true).atoms[1].id,2);
});
test('Every trajectory frame recomputes periodic bonds and sections, and drops stale overlays',()=>{
    const c={mic:true,uniform:1.5,outside:[],range:SINGLE_CELL_RANGE,cutoffs:new Map(),section:{enabled:true,basis:'normal',
        side:'slab',vector:[1,0,0],width:2,offset:0},hidden:new Set(),wet:{enabled:false},bondOpacity:new Map()};
    const periodic=createPeriodicVisibility();periodic.setFrame(f);
    assert.equal(periodic.view(),periodic.view(false));
    const base={renderMode:'ball-stick',analysisLines:[{}]};
    const s=movieScene(f,base,c).settings;
    assert.equal(s.bonds.length,1);assert.equal(s.bonds[0].shift[0],-1);assert.equal(s.analysisLines.length,0);
    assert.deepEqual([...s.layer.matching],[0]);
    const t=movieScene({...f,atoms:[atom(1,2),atom(2,5.5)]},base,c).settings;
    assert.equal(t.bonds.length,0);assert.equal(t.layer.matching.size,0);
});
test('Drawing-only section guides preserve atoms, bonds and periodic images across movie frames',()=>{
    const plane=(offset,color)=>({basis:'normal',vector:[1,0,0],side:'slab',offset,width:1,guide:true,enabled:false,
        style:{line:'solid',width:2,color,opacity:.4}});
    const current=plane(1,'#228844'),left=plane(2,'#aa2233'),right=plane(4,'#3344aa');
    const c={mic:true,uniform:1.5,outside:[],range:SINGLE_CELL_RANGE,cutoffs:new Map(),visualOnly:true,
        section:current,planes:[left,right,{...left,style:{...left.style,color:'#eeeeee'}},
            {...current,vector:[-2,0,0],offset:-1,style:{...current.style,color:'#eeeeee'}}],hidden:new Set(),
        wet:{enabled:false},bondOpacity:new Map()};
    const base={renderMode:'ball-stick'};
    const plain=movieScene(f,base,{...c,section:undefined,planes:[]}).settings;
    const drawn=movieScene(f,base,c).settings;
    assert.equal(drawn.layer,null);
    assert.equal(drawn.bonds.length,plain.bonds.length);
    assert.deepEqual(drawn.images.map(v=>v.shift),plain.images.map(v=>v.shift));
    assert.equal(drawn.sectionGuides.length,6);
    assert.deepEqual(drawn.sectionGuideStyles.map(v=>v.color),['#228844','#228844','#aa2233','#aa2233','#3344aa','#3344aa']);
    const cleared=movieScene(f,base,{...c,planes:c.planes.slice(0,3),section:{...current,suppressCurrentPlane:true}}).settings;
    assert.equal(cleared.sectionGuides.length,4);
    assert.deepEqual(cleared.sectionGuideStyles.map(v=>v.color),['#aa2233','#aa2233','#3344aa','#3344aa']);
});
test('WebM and APNG require a complete encoding and valid canvas data',()=>{
    const blank=new Uint8Array(100);
    assert.throws(()=>webpPayload(blank,320,240),/webp/);
    for(const format of ['webm','apng']){
        const codec=movieEncoder({...raw,format,count:5});
        assert.throws(()=>codec.finish(),/incomplete/);
        assert.throws(()=>codec.add(blank),/webp|png/);
    }
});
