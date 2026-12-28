// Small, independently soluble controls. Injected energy functions are
// synthetic, never model validation or evidence for a real phase transition.
import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue,settings,run,previewGeometry} from '../web/structure/potential-materials.mjs';
import {fingerprint} from '../web/structure/potential-materials-search.mjs';
import {minimumMixture} from '../web/structure/potential-materials-hull.mjs';
import {intersectBrackets,refineBrackets} from '../web/structure/potential-materials-bracket.mjs';
import {integrateLine,slopeOf} from '../web/structure/potential-materials-line.mjs';
import {replicate,periodicSpacing,shellSites} from '../web/structure/potential-materials-defects.mjs';
import {layers} from '../web/structure/potential-materials-slip.mjs';
import {materialsFacts,noticeTitles,plotChoices,studyAxes,studyTableNames,studyColumnNames,warningText} from '../web/structure/potential-materials-labels.mjs';
import {archivedShape} from '../web/structure/potential-materials-shape.mjs';
import {columnLabel,tableLines,xColumn} from '../web/structure/potential-data-view.mjs';
import {resultFromRun,resultFiles,openResultFiles} from '../web/structure/potential-results.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';

const GPa=160.2176634;
const near=(x,y,eps=1e-9)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<eps,x+' ≠ '+y);
const bilingual=e=>typeof e?.english==='string'&&e.english.length>0&&/[\u3400-\u9fff]/.test(e.message);
function crystal(names=['Al','Al','Al','Al'],a=4){
  const points=[[0,0,0],[0,a/2,a/2],[a/2,0,a/2],[a/2,a/2,0]];
  return {units:'angstrom',origin:[0,0,0],pbc:[true,true,true],cell:[[a,0,0],[0,a,0],[0,0,a]],
    atoms:names.map((element,i)=>({id:i+1,element,position:points[i]}))};
}
const fcc=crystal(),cube={symmetry:'cubic',planes:'1 0 0 1'};
const read=(task,values={},frames=[fcc])=>settings(frames[0],{model:'nep89',task,...values},{frames});
const rows=(result,key)=>result.tables[key].rows;
function prediction(f,s,energy=0,forces=f.atoms.map(()=>[0,0,0])){
  const m=potentials[s.model],p=-(s.pressureGPa??0)/GPa;
  const magnitudes=forces.map(v=>Math.hypot(...v)),maxForce=Math.max(...magnitudes);
  return {frame:f,energy,energies:f.atoms.map(()=>energy/f.atoms.length),modelId:s.model,model:m.name,modelDigest:m.digest,
    forces,maxForce,maxIndex:magnitudes.indexOf(maxForce),rmsForce:Math.sqrt(magnitudes.reduce((a,x)=>a+x*x,0)/magnitudes.length),
    stress:f.pbc.every(Boolean)?[[p,0,0],[0,p,0],[0,0,p]]:null,warnings:[]};
}
const simulate=(task,values,frames,evaluate=prediction)=>run(frames[0],read(task,values,frames),{evaluate});
const force=f=>f.atoms.map((_,i)=>[i===0?1:i===1?-1:0,0,0]);

test('T07 distance spectrum respects translations, periodic images, rotations and species assignments',()=>{
  const f=crystal(['Al','Mg','Mg','Al']);f.atoms[1].position[1]=1.75;
  const alt=structuredClone(f);
  alt.atoms.reverse();
  for(const a of alt.atoms){
    const [x,y,z]=a.position;
    a.position=[z+4*a.id+1,x-4,y+3];
  }
  const before=fingerprint(f);
  assert.deepEqual(fingerprint(alt),before);
  // Reassign inequivalent sites without changing any coordinates.
  [alt.atoms[2].element,alt.atoms[3].element]=[alt.atoms[3].element,alt.atoms[2].element];
  assert.notDeepEqual(fingerprint(alt),before);
});

test('T07 short NVE flights lead to actual quenches, merge repeats and retain separate candidates at strict distance tolerance',async()=>{
  const v={hops:3,escapeSteps:2,kick:30,seed:137,dt:.1,matchDistance:.1};
  const visits=await simulate('minimaHopping',v,[fcc]);
  const steps=rows(visits,'escape_steps'),attempts=rows(visits,'escape_attempts');
  assert.equal(steps.length,9);assert.equal(attempts.length,4);
  assert.equal(rows(visits,'low_candidates')[0][3],4);
  assert.deepEqual(attempts.slice(1).map(r=>r[3]),[30,37.5,46.875]);
  assert.equal(new Set(attempts.slice(1).map(r=>r[4])).size,3);
  assert.ok(steps.every(r=>Math.abs(r[6])<1e-9));
  assert.deepEqual((await simulate('minimaHopping',v,[fcc])).tables,visits.tables);
  const strict=await simulate('minimaHopping',{...v,matchDistance:0},[fcc]);
  assert.equal(rows(strict,'low_candidates').length,4);
  const blocked=await simulate('minimaHopping',{...v,steps:1},[fcc],(f,s)=>prediction(f,s,0,force(f)));
  assert.equal(rows(blocked,'escape_attempts').length,1);
  assert.deepEqual(rows(blocked,'escape_steps'),[]);assert.deepEqual(rows(blocked,'low_candidates'),[]);
  assert.equal(rows(blocked,'escape_attempts')[0][8],null);
});

test('T08 pressurized Al–Ni hull gives hand-computed products, absolute and relative enthalpies and invariant excess',async()=>{
  const phases=[crystal(['Al']),crystal(['Ni']),crystal(['Al','Ni']),crystal(['Al','Ni','Ni','Ni'])];
  const h=[1,3,1,2.25],v={pressureGPa:2,expected:'NiAl AlNi Al3Ni'};
  const build=(x,y)=>simulate('pressureHull',v,phases,(f,s)=>{
    const n=f.atoms.length,offset=f.atoms.reduce((sum,a)=>sum+(a.element==='Al'?x:y),0);
    const i=n===1?+(f.atoms[0].element==='Ni'):n===2?2:3;
    return prediction(f,s,n*h[i]+offset-2*64/GPa);
  });
  for(const [shiftA,shiftB] of [[0,0],[14,-19]]){
    const trial=await build(shiftA,shiftB),data=rows(trial,'hull_phases');
    const target=data.find(r=>r[1]===4);
    near(target[4],2.25+.25*shiftA+.75*shiftB);near(target[5],-.25);
    near(target[6],-.5);near(target[7],.25);assert.equal(target[8],0);
    assert.equal(data.filter(x=>x[8]===1).length,3);
    // Half the atoms come from Ni, half from AlNi. Per AlNi3 cell this
    // requires two one-atom cells of Ni and one two-atom cell of AlNi.
    assert.deepEqual(rows(trial,'hull_products').map(r=>[r[2],r[4],r[5]]),[[2,.5,2],[3,.5,1]]);
    assert.deepEqual(rows(trial,'hull_missing').map(r=>r.slice(1)),[[3,1,1,0,2,1],[3,3,1,0,1,0]]);
  }
  const missing=await simulate('pressureHull',v,phases.slice(1));
  assert.ok(rows(missing,'hull_phases').every(r=>r[4]!=null&&r.slice(5,9).every(x=>x===null)));
  assert.equal(rows(missing,'hull_products').length,0);
  assert.ok(rows(missing,'hull_missing').some(r=>r[1]===1));
});

test('T08 ternary barycentric minimum also handles edges, collinear phases and polymorphs',()=>{
  const vertices=[{x:[1,0,0],h:0},{x:[0,1,0],h:1},{x:[0,0,1],h:2}];
  const interior=minimumMixture(vertices,[.25,.5,.25]);
  near(interior.h,1);assert.deepEqual(interior.parts.map(p=>p.weight),[.25,.5,.25]);
  const edge=[...vertices,{x:[.5,.5,0],h:-.5},{x:[.5,.5,0],h:-.75}];
  const low=minimumMixture(edge,[.75,.25,0]);
  near(low.h,-.375);assert.equal(low.parts.length,2);
  assert.equal(minimumMixture(edge.filter(p=>!p.x[2]),[.25,.25,.5]),null);
  for(let i=0;i<=16;i++)for(let j=0;j<=16-i;j++){
    const target=[i/16,j/16,(16-i-j)/16];
    near(minimumMixture(edge,target).h,target[1]+2*target[2]-2.5*Math.min(target[0],target[1]));
  }
});

test('T09 strict crossings refine around near ties, never across a failed initial or inserted sample',async()=>{
  const v={grid:[0,2,4,6,8],tie:1e-6,width:.02,rounds:18};
  const sample=async(fn,s=v)=>refineBrackets(s,async p=>({gap:fn(p)}));
  const good=await sample(p=>(p-2)*(p-5.6));
  assert.equal(good.brackets.length,2);
  for(const [i,p] of [2,5.6].entries()){
    const r=good.brackets[i];
    assert.ok(r.left.p<p&&p<r.right.p&&r.met);assert.equal(r.left.sign,-r.right.sign);
  }
  assert.ok(good.samples.some(x=>x.sign===0));
  assert.equal((await sample(p=>p===2?null:p-2)).brackets.length,0);
  assert.equal((await sample(p=>p===3?null:p-2.7)).brackets.length,0);
  assert.equal((await sample(p=>(p-2)**2)).brackets.length,0);
  assert.equal((await sample(p=>p)).brackets.length,0);
  const interval=(lo,hi,sign=1)=>({left:{p:lo,sign},right:{p:hi,sign:-sign},met:true});
  const a=[interval(1,4)],b=[interval(2,5)],c=[interval(3,6)];
  assert.deepEqual(intersectBrackets([a,b,c]),[interval(3,4)]);
  assert.deepEqual(intersectBrackets([a,[interval(2,3,-1)]]),[]);
  assert.deepEqual(intersectBrackets([a,[interval(4,7)]]),[]);
  assert.deepEqual(intersectBrackets([a,b,[]]),[]);
});

test('T09 two per-atom enthalpy curves retain their own model offsets and pressure grid',async()=>{
  const phases=[crystal(['Al'],4),crystal(['Al','Al'],4)];
  const evaluate=(f,s)=>{
    const n=f.atoms.length;
    const offset=s.model==='nep89'?500:-30;
    return prediction(f,s,n*(offset+(n===1?0:32*(s.model==='nep89'?4.1:4.2)/GPa)));
  };
  const trial=await simulate('phaseBracket',{pressures:'0 10',width:.4,rounds:8,tie:0},phases,evaluate);
  const bounds=rows(trial,'pressure_bounds');
  assert.equal(bounds.length,2);assert.equal(rows(trial,'pressure_overlap').length,1);
  for(const [i,root] of [4.1,4.2].entries()){
    assert.ok(bounds[i][3]<root&&root<bounds[i][4]);
    for(const r of rows(trial,'pressure_gaps').filter(r=>r[2]===i+1)){
      near(r[4],32*(root-r[3])/GPa);near(r[5],-32);
    }
  }
});

test('T10 independently known Clapeyron slope and volume/error/acceptance guards',()=>{
  const state=(v,h)=>({v,h,accepted:1,seV:0,bH:Array(4).fill(h),bV:Array(4).fill(v)});
  const a=state(10,3),b=state(12,3.6);
  const good=slopeOf(a,b,300,.01);
  near(good.slope,.001*GPa);near(good.seSlope,0);
  near(slopeOf(b,a,300,.01).slope,good.slope);
  for(const [code,x,prev] of [[1,state(10.005,4)],[2,{...b,accepted:0}],[3,{...b,seV:1}],[4,b,-1]]){
    const result=slopeOf(a,x,300,.01,prev);
    assert.equal(result.stop,code);assert.equal(result.slope,null);assert.equal(result.seSlope,null);
  }
});

test('T10 predictor and corrector recover a quadratic line in both directions and reject invalid future steps',async()=>{
  for(const dir of [1,-1]){
    const curve=T=>.0002*T*T-5,anchorT=dir===1?300:340;
    const v={anchorT,anchorP:curve(anchorT),advanceT:dir*10,intervals:4};
    const calls=[],sample=async(T,P,step,stage)=>{
      calls.push([T,P,step,stage]);
      return {T,P,step,slope:.0004*T,dV:3,resolved:stage!==1,stop:0};
    };
    const out=await integrateLine(v,sample,assert.fail);
    assert.equal(out.length,5);assert.equal(calls.length,9);
    for(const r of out){near(r.P,curve(r.T));assert.equal(r.resolved,r.step===0);}
    for(const r of out.slice(1))near(r.correction,.02);
  }
  const stops=[],v={anchorT:300,anchorP:1,advanceT:10,intervals:4};
  const stopped=await integrateLine(v,async(T,P,step,stage)=>({T,P,slope:step/10,dV:2,stop:stage===2?3:0}),x=>stops.push(x));
  assert.equal(stopped.length,1);assert.deepEqual(stops,[3]);
  const limit=await integrateLine(v,async(T,P)=>({T,P,slope:200,stop:0}),x=>stops.push(x));
  assert.equal(limit.length,1);assert.deepEqual(stops,[3,5]);
});

test('T10 independent NPT streams store paired production block means and identify the stopping phase',async()=>{
  const v={steps:24,burn:8,block:4,intervals:1,barostatInterval:1,volumeStep:.01,verified:true,seed:47};
  const phases=[fcc,crystal(undefined,5)];
  const result=await simulate('coexistenceLine',v,phases);
  const runs=rows(result,'clapeyron_phases'),states=rows(result,'clapeyron_samples'),blocks=rows(result,'clapeyron_blocks');
  assert.equal(rows(result,'coexistence_line').length,2);
  assert.equal(runs.length,states.length*2);
  assert.equal(blocks.length,4*runs.length);
  assert.equal(new Set(runs.map(r=>r[3])).size,runs.length);
  for(const r of runs){
    assert.equal(r[8],16);assert.equal(r[9],16);assert.ok(r[10]>0);
    const b=blocks.filter(x=>x[0]===r[0]);
    near(b.reduce((s,x)=>s+x[4]/4,0),r[11]);near(b.reduce((s,x)=>s+x[5]/4,0),r[12]);
  }
  for(const x of states){
    near(x[10],GPa*x[7]/(x[5]*x[8]));assert.equal(x[12],0);
  }
  const stopped=await simulate('coexistenceLine',{...v,volumeFloor:1},[fcc,fcc]);
  assert.equal(rows(stopped,'clapeyron_samples')[0][12],1);
  assert.equal(rows(stopped,'coexistence_line').length,1);
  assert.ok(stopped.summaries[0].points[0].warnings.includes('matVolumeFloor'));
});

test('T11 compare frozen and relaxed neutral vacancies with a single largest-cell chemical potential',async()=>{
  const two=crystal(['Al','Al']),v={sizes:'1 1 1\n2 1 1\n3 1 1',steps:20,tolerance:1e-5,sizeTolerance:.04};
  const evaluate=(f,s)=>{
    const n=f.atoms.length,vacancy=n%2===1;
    const shift=vacancy?.1:.05,dist=f.atoms[0].position[0]-shift;
    // Each structure has its own analytical 1D harmonic well.
    const e=-3*n+(vacancy?1+1/(n+1):0)+.5*dist**2;
    const forces=f.atoms.map((_,i)=>[i?0:-dist,0,0]);
    return prediction(f,s,e,forces);
  };
  const result=await simulate('defectConvergence',v,[two],evaluate);
  const sizes=rows(result,'size_series'),observed=rows(result,'cell_relaxations');
  assert.deepEqual(sizes.map(r=>r[6]),[2,4,6]);
  assert.equal(observed.length,6);assert.ok(observed.every(r=>r[8]<0));
  for(const [i,r] of sizes.entries()){
    near(r[8],-3);assert.equal(r[9],null);near(r[10],1+1/r[6]+.00375);
    near(r[11],1+1/r[6]);near(r[7],4);assert.equal(r[14],1);
    if(i)near(r[12],1/(r[6]-2)-1/r[6]);else assert.equal(r[12],null);
  }
  const guarded=await simulate('defectConvergence',{...v,driftLimit:.075},[two],evaluate);
  assert.ok(rows(guarded,'size_series').every(r=>r[10]!=null&&r[11]===null&&r[14]===0));
  assert.ok(guarded.summaries[0].points[0].warnings.includes('matDrift'));
});

test('T11 substitution signs, hidden parameters, nonconvergence gaps and skew cell replica distance',async()=>{
  const sizes='1 1 1\n2 1 1\n3 1 1',two=crystal(['Al','Al']);
  const doped=await simulate('defectConvergence',{sizes,change:'substitution',element:'Mg',muHost:'-4.5',muGuest:'-2',
    reservoir:'bulk'},[two],(f,s)=>prediction(f,s,f.atoms.some(a=>a.element==='Mg')?4:1));
  assert.ok(!Object.hasOwn(doped.settings,'reservoir'));
  assert.ok(rows(doped,'size_series').every(r=>r[11]===.5));
  const uncertain=await simulate('defectConvergence',{sizes,steps:1},[two],
    (f,s)=>prediction(f,s,0,f.atoms.length===3?force(f):undefined));
  const a=rows(uncertain,'size_series');
  assert.deepEqual(a.map(r=>r[14]),[1,0,1]);assert.ok(a.every(r=>r[12]===null));
  const failBulk=await simulate('defectConvergence',{sizes,steps:1},[two],
    (f,s)=>prediction(f,s,0,f.atoms.length===6?force(f):undefined));
  assert.ok(rows(failBulk,'size_series').every(r=>r[8]===null&&r[10]===null&&r[11]===null));
  const skew={...fcc,cell:[[4,0,0],[7.9,1,0],[0,0,4]]};
  near(periodicSpacing(skew),Math.sqrt(1.01));
});

test('T12 FCC first and second shells, four-state binding sign, independent site energies and gauge cancellation',async()=>{
  const large=replicate(fcc,[2,2,2]);
  const shells=shellSites(large,{site:1,shells:2,shellTolerance:.01,vacancySpecies:'Al'});
  // In a 2×2×2 cell each +a second neighbour is the same site as -a.
  assert.deepEqual(shells.map(x=>x.length),[12,3]);
  assert.ok(shells[0].every(x=>Math.abs(x.d-2*Math.SQRT2)<1e-10));
  assert.ok(shells[1].every(x=>x.d===4));
  const larger=replicate(fcc,[3,3,3]);
  assert.deepEqual(shellSites(larger,{site:1,shells:2,shellTolerance:0,vacancySpecies:'Al'}).map(x=>x.length),[12,6]);
  const neighbours=new Set(shells[0].map(x=>x.site));
  const trial=async shift=>simulate('vacancyBinding',{element:'Mg',shells:2},[large],(f,s)=>{
    const doped=f.atoms.some(a=>a.element==='Mg');
    const removed=large.atoms.find(a=>!f.atoms.some(b=>b.id===a.id));
    const e=100+(doped?1:0)+(removed?3:0)+(doped&&removed?(neighbours.has(removed.id)?-.25:.125):0);
    return prediction(f,s,e+shift*(f.atoms.length+(doped?2:0)));
  });
  const result=await trial(0),gauged=await trial(90);
  assert.deepEqual(rows(result,'binding_pairs'),rows(gauged,'binding_pairs'));
  assert.equal(rows(result,'cell_relaxations').length,32);
  for(const r of rows(result,'binding_pairs')){
    assert.equal(r[7],neighbours.has(r[5])?.25:-.125);
    assert.equal(r[7],r[8]);assert.equal(r[9],1);
  }
  assert.deepEqual(rows(result,'binding_shells').map(r=>[r[4],r[5],r[7],r[9]]),[[12,12,.25,null],[3,3,-.125,null]]);
});

test('T13 distinguish cube, octahedron, truncation and hidden families. Areas are scale invariant as fractions',()=>{
  const geom=(planes,other={})=>previewGeometry(fcc,{...cube,planes,...other}).geometry;
  const initial=geom(cube.planes);
  near(initial.area,24);near(initial.volume,8);
  assert.equal(initial.faces.length,6);assert.equal(initial.missing.length,2);
  for(const face of initial.faces){
    assert.equal(face.points.length,4);near(face.area,4);near(face.fraction,1/6);
    assert.ok(face.points.every(v=>v.every(x=>Math.abs(x)===1)));
  }
  const oct=geom('1 1 1 1');
  near(oct.volume,4*Math.sqrt(3));near(oct.area,12*Math.sqrt(3));
  const truncate=geom('1 0 0 1\n1 1 1 1.2'),scaled=geom('1 0 0 2\n1 1 1 2.4');
  assert.equal(truncate.faces.length,14);assert.equal(truncate.families[1].active,8);
  const side=3-1.2*Math.sqrt(3);
  near(truncate.volume,8-8*side**3/6);
  near(truncate.area,24-12*side**2+4*Math.sqrt(3)*side**2);
  near(scaled.volume,8*truncate.volume);near(scaled.area,4*truncate.area);
  near(scaled.families[0].fraction,truncate.families[0].fraction);
  const hidden=geom('1 0 0 1\n1 1 1 2');
  assert.equal(hidden.families[1].fraction,0);assert.equal(hidden.families[1].active,0);
  near(hidden.area,24);near(hidden.volume,8);
});

test('T13 reciprocal normals and termination-specific signed energies do not assume cubic symmetry',()=>{
  const polar={symmetry:'explicit',planes:'1 0 0 1\n-1 0 0 2\n0 1 0 1\n0 -1 0 1\n0 0 1 1\n0 0 -1 1'};
  const a=previewGeometry(fcc,polar).geometry;
  near(a.volume,12);near(a.area,32);
  const skew={...fcc,cell:[[3,0,0],[1,2,0],[0,0,3]]};
  const b=previewGeometry(skew,polar).geometry;
  near(b.faces[0].normal[0],2/Math.sqrt(5));near(b.faces[0].normal[1],-1/Math.sqrt(5));
  near(b.volume,6*Math.sqrt(5));
  for(const bad of [{...polar,planes:polar.planes.split('\n').slice(1).join('\n')},
    {symmetry:'cubic',planes:'1 0 0 1\n0 2 0 1'},{planes:'0 0 0 1'},{planes:'1 0 0 -1'},{...cube,planes:'0 1e999 0 1'}])
    assert.throws(()=>previewGeometry(fcc,bad),bilingual);
  assert.throws(()=>previewGeometry(skew,cube),bilingual);
});

test('T14 correct slip period, Miller area and energy per interface in 3D vs open surface slab',async()=>{
  const evaluate=(f,s)=>prediction(f,s,2*Math.sin(Math.PI*f.atoms[1].position[0]/4)**2);
  for(const pbc of [[true,true,true],[true,true,false]]){
    const result=await simulate('slipBarrier',{points:5,plane:'0 0 2'},[{...fcc,pbc}],evaluate);
    const curve=rows(result,'fault_line'),peak=rows(result,'fault_peak')[0];
    const count=pbc[2]?2:1;
    assert.equal(peak[9],count);near(peak[7],16);near(peak[8],4);near(peak[11],2);
    near(peak[12],2*16.02176634/(16*count));near(peak[14],0);
    assert.equal(curve.length,5);near(curve.at(-1)[2],4);
    assert.ok(curve.every(r=>r[6]>0));
    assert.deepEqual(rows(result,'fault_sites').map(r=>r[2]),[0,1,1,0]);
  }
  const v={plane:'1 1 0',direction:'1 -1 0',cut:.5,offset:0};
  const oblique=layers(fcc,v);
  near(oblique.area,16*Math.SQRT2);near(oblique.spacing,4/Math.SQRT2);
  assert.deepEqual(oblique.translation,[4,-4,0]);
  const a=await simulate('slipBarrier',{...v,points:5,fraction:.5},[fcc],evaluate);
  assert.equal(rows(a,'fault_peak')[0][14],null);
  const alias=structuredClone(fcc);alias.atoms[0].position=[8,-4,4];
  assert.deepEqual(layers(alias,v).select,oblique.select);
});

test('Materials reject mismatched inputs and invalid controls before the first evaluation',async()=>{
  const alloy=crystal(['Al','Ni','Ni','Ni']);
  const cases=[
    ['minimaHopping',{escapeSteps:0}],['minimaHopping',{hops:64,escapeSteps:500}],
    ['minimaHopping',{},[crystal(['Al'])]],
    ['pressureHull',{expected:'Al2Nix'},[fcc,alloy]],['pressureHull',{expected:'Si AlNi'},[fcc,alloy]],
    ['pressureHull',{pressureGPa:1001},[fcc,alloy]],['pressureHull',{},[fcc,fcc]],
    ['phaseBracket',{partner:'nep89'},[fcc,fcc]],['phaseBracket',{third:'mattersim'},[fcc,fcc]],
    ['phaseBracket',{pressures:'1 1'},[fcc,fcc]],['phaseBracket',{pressures:'1 0 2'},[fcc,fcc]],
    ['phaseBracket',{},[fcc,alloy]],['phaseBracket',{},[fcc,fcc,fcc]],
    ['coexistenceLine',{},[fcc,fcc]],['coexistenceLine',{verified:'yes'},[fcc,fcc]],
    ['coexistenceLine',{verified:true,advanceT:0},[fcc,fcc]],
    ['coexistenceLine',{verified:true,anchorT:1,advanceT:-1},[fcc,fcc]],
    ['coexistenceLine',{verified:true,steps:7,burn:5,barostatInterval:5},[fcc,fcc]],
    ['coexistenceLine',{verified:true,dt:1,tauFs:.2},[fcc,fcc]],
    ['defectConvergence',{sizes:'2 1'}],['defectConvergence',{sizes:'1 1 1\n1 1 1'}],
    ['defectConvergence',{sizes:'2 1 1\n1 2 1'}],['defectConvergence',{sizes:'1 2.5'}],
    ['defectConvergence',{sizes:'1 4'}],['defectConvergence',{},[alloy]],
    ['defectConvergence',{change:'substitution',element:'Mg',muHost:'1',muGuest:'NaN'}],
    ['vacancyBinding',{element:'Al'}],['vacancyBinding',{element:'Mg',vacancySpecies:'C'}],
    ['vacancyBinding',{site:5,element:'Mg'}],['vacancyBinding',{element:'Qq'}],
    ['wulffShape',{...cube,conditions:'C:\\sample'}],['wulffShape',{...cube,conditions:'<tag>'}],
    ['wulffShape',{...cube,conditions:'https://example.test'}],['wulffShape',{...cube,conditions:'\n'}],
    ['wulffShape',cube,[{...fcc,pbc:[false,false,false]}]],
    ['slipBarrier',{cut:1}],['slipBarrier',{plane:'0 0 0'}],['slipBarrier',{direction:'0 0 1'}],
    ['slipBarrier',{plane:'1 0 0',direction:'0 1 0'},[{...fcc,pbc:[true,true,false]}]],
    ['slipBarrier',{},[crystal(['Al'])]],['slipBarrier',{},[{...fcc,pbc:[true,false,false]}]]
  ];
  for(const [mode,v,frames=[fcc]] of cases){
    let entered=false;
    await assert.rejects(run(frames[0],{mode,model:'nep89',...v,payload:{frames}},{evaluate:()=>{
      entered=true;throw Error('unexpected model evaluation');
    }}),bilingual,mode+' '+JSON.stringify(v));
    assert.equal(entered,false);
  }
  const fixed=structuredClone(fcc);fixed.atoms[2].movable=[true,true,false];
  assert.throws(()=>read('minimaHopping',{},[fixed]),bilingual);
  assert.throws(()=>settings(fcc,{task:'phaseBracket',model:'nep89'},{frames:[alloy,fcc]}),bilingual);
  assert.doesNotThrow(()=>read('defectConvergence',{change:'vacancy',muHost:'invalid hidden value',element:'Qq'}));
});

test('Stale, malformed and cancelled predictions cannot populate result tables',async()=>{
  const config=read('wulffShape',cube);
  const corrupt=[
    r=>{r.modelId='mattersim';},r=>{r.modelDigest='0'.repeat(64);},r=>{delete r.modelId;},
    r=>{r.frame.atoms[0].position[0]=.125;},r=>{r.frame.atoms.reverse();},
    r=>{r.volume=0;},r=>{r.stress[0][1]=1;},r=>{r.forces.pop();},r=>{r.forces[0]=[0,,0];},
    r=>{r.energy=Infinity;},r=>{r.energies[0]=NaN;}
  ];
  for(const alter of corrupt){
    await assert.rejects(run(fcc,config,{evaluate:(f,s)=>{
      const r=prediction(f,s);alter(r);return r;
    }}),bilingual);
  }
  assert.deepEqual(fcc,crystal());
  const controller=new AbortController();
  const evaluate=(f,s)=>{controller.abort();return prediction(f,s);};
  await assert.rejects(run(fcc,config,{evaluate,signal:controller.signal}),{name:'AbortError'});
  await assert.rejects(run(fcc,config,{evaluate,signal:controller.signal}),{name:'AbortError'});
});

test('Offline geometry and every Wulff table agree. Incomplete or altered derivatives are rejected',async()=>{
  const raw={...cube,planes:'1 0 0 1\r\n1 1 1 1.2',conditions:'300 K Ar',sourcePath:'do-not-save',payloadMarker:'do-not-save'};
  const packet=resultFromRun(await simulate('wulffShape',raw,[fcc]),fcc);
  const files=new Map((await resultFiles(packet)).map(x=>[x.name,x.bytes]));
  const decoded=await openResultFiles(files);
  assert.equal(decoded.settings.planes,'1 0 0 1\n1 1 1 1.2');
  assert.equal(decoded.settings.conditions,raw.conditions);
  assert.doesNotMatch(JSON.stringify(decoded),/do-not-save/);
  assert.deepEqual(archivedShape(decoded),previewGeometry(fcc,raw));
  for(const key of Object.keys(packet.tables)){
    const path='properties/'+key+'.dat';
    const missing=new Map(files);missing.delete(path);
    await assert.rejects(openResultFiles(missing),bilingual);
    const altered=new Map(files);altered.set(path,files.get(path).slice(1));
    await assert.rejects(openResultFiles(altered),bilingual);
    const wrong=structuredClone(decoded);wrong.tables[key].rows[0][1]+=1;
    assert.equal(archivedShape(wrong),null,key);
    delete wrong.tables[key];
    assert.equal(archivedShape(wrong),null,key);
  }
});

test('All eight offline tasks keep bilingual legends, traceable plots, saved controls and reproducible tables',async()=>{
  const nickel=crystal(['Ni','Ni','Ni','Ni']);
  const jobs={
    minimaHopping:[{hops:2,escapeSteps:2},[fcc]],
    pressureHull:[{expected:'AlNi3 AlNi3 NiAl'},[fcc,nickel,crystal(['Al','Ni','Ni','Ni'])]],
    phaseBracket:[{pressures:'0 2 4'},[fcc,crystal(undefined,4.4)]],
    coexistenceLine:[{steps:24,burn:8,block:4,intervals:1,barostatInterval:1,volumeStep:.01,verified:true,seed:47},[fcc,crystal(undefined,5)]],
    defectConvergence:[{sizes:'1 1 1\n2 1 1'},[fcc]],
    vacancyBinding:[{element:'Mg',shells:1},[fcc]],
    wulffShape:[cube,[fcc]],
    slipBarrier:[{points:3},[fcc]]
  };
  assert.deepEqual(Object.keys(catalogue),Object.keys(jobs));
  assert.deepEqual(Object.keys(plotChoices),Object.keys(jobs));
  assert.deepEqual(Object.keys(warningText),Object.keys(noticeTitles));
  const zh=(cn,en)=>cn,en=(cn,en)=>en;
  const found=new Set();
  for(const [mode,[v,frames]] of Object.entries(jobs)){
    const result=await simulate(mode,v,frames);
    const packet=resultFromRun(result,frames[0]);
    const files=new Map((await resultFiles(packet)).map(r=>[r.name,r.bytes]));
    const replay=await openResultFiles(files);
    assert.deepEqual(replay.settings,JSON.parse(JSON.stringify(result.settings)));
    assert.equal('payload' in replay.settings,false);
    const repeat=await run(replay.initial,replay.settings,{frames,evaluate:prediction});
    assert.deepEqual(JSON.parse(JSON.stringify(repeat.tables)),replay.tables);
    for(const [key,{columns}] of Object.entries(replay.tables)){
      found.add(key);
      assert.equal(studyTableNames[key]?.length,2,key);
      for(const c of columns){
        // Standard Miller, direction and normal symbols are language-neutral.
        if(/^(?:[hkluvw]|n[xyz])$/.test(c)){
          assert.equal(columnLabel(c,zh),c);assert.equal(columnLabel(c,en),c);
        }else assert.equal(studyColumnNames[c]?.length,2,key+'.'+c);
      }
    }
    for(const tr of [zh,en]){
      const facts=[];
      materialsFacts(replay,0,tr,(k,val,u)=>facts.push([k,val,u]));
      assert.ok(facts.length>=2,mode);
      if(tr===en)assert.doesNotMatch(JSON.stringify(facts),/[\u3400-\u9fff]/u);
      if(mode==='pressureHull')assert.ok(facts.some(x=>x[1]==='AlNi3 × 1 · AlNi'));
      for(const key of plotChoices[mode]){
        const [name,quantity]=key.split('.'),t=replay.tables[name];
        const x=xColumn(name,t),y=t.columns.indexOf(quantity);
        assert.equal(t.columns[x],studyAxes[name],name);
        assert.ok(y>=0&&y!==x,key);
        const lines=tableLines(t,{table:name,x,y},tr);
        assert.ok(lines.length,key);
        for(const line of lines){
          assert.ok(line.x.every(Number.isFinite)&&line.y.every(Number.isFinite));
          assert.ok(line.refs.every(i=>replay.rows[i]));
        }
        if(name==='pressure_gaps'||name==='escape_steps')assert.equal(lines.length,2);
      }
    }
    for(const key of replay.rows[0].warnings.filter(v=>v.startsWith('mat'))){
      assert.ok(warningText[key][0]&&warningText[key][1],key);
      const [cn,english]=noticeTitles[key];
      assert.ok(cn.length<=20&&english.length<=52,key);
    }
  }
  assert.deepEqual([...found].sort(),Object.keys(studyTableNames).sort());
});

test('A skipped phase splits only its own pressure trace and leaves no path across an unconverged sample',async()=>{
  const frames=[fcc,crystal(undefined,5)];
  const run=await simulate('phaseBracket',{pressures:'0 1 2',steps:1},frames,(f,s)=>
    s.model==='nep89'&&s.pressureGPa===1?prediction(f,s,0,force(f)):prediction(f,s));
  const t=run.tables.pressure_gaps;
  const lines=tableLines(t,{table:'pressure_gaps',x:3,y:4},zh=>zh);
  assert.deepEqual(lines.map(l=>l.x),[[0],[2],[0,1,2]]);
  assert.equal(t.rows[1][4],null);
  assert.ok(run.summaries[0].points[0].warnings.includes('matPressureGap'));
});
