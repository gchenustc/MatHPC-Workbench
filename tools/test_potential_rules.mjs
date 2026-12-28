import {test} from 'node:test';
import assert from 'node:assert/strict';
import {geometrySpace} from '../web/structure/potential-constraints.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {optimizerSettings,relaxGeometry} from '../web/structure/potential-optimization.mjs';
import {describeRule,compileRules} from '../web/structure/potential-rules.mjs';
import {dot,norm,sub} from '../web/structure/periodic-distance.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const atom=(x,y=0,z=0)=>({element:'Si',position:[x,y,z]});
const base={origin:[0,0,0],units:'angstrom',pbc:[false,false,false],cell:null};
const f={...base,atoms:[atom(0),atom(1),atom(1,1),atom(1,1,1)]};
const c={...base,atoms:[atom(0),atom(1,1,1)],cell:[[4,0,0],[0,4,0],[0,0,4]],pbc:[true,true,true]};
const si={...c,cell:[[0,2.715,2.715],[2.715,0,2.715],[2.715,2.715,0]],atoms:[atom(0),atom(1.3575,1.3575,1.3575)]};
const close=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
function projection(input,rules,cellMode='fixed'){
  return geometrySpace(input,{mode:'relax',cellMode,rules});
}
const value=(frame,r)=>describeRule(frame,r).value;
const fix=(...ids)=>({kind:'position',ids});
const d=(a,b)=>({kind:'distance',ids:[a,b]});
const theta={kind:'angle',ids:[1,2,3]},phi={kind:'torsion',ids:[1,2,3,4]};
const target=(r,x)=>({...r,mode:'target',target:x});
const spring=(r,x,k)=>({...r,mode:'spring',target:x,k});
const combo=formula=>({kind:'combo',formula});
const harmonic=frame=>({frame,energy:frame.atoms.reduce((s,a)=>s+dot(a.position,a.position),0),
  forces:frame.atoms.map(a=>a.position.map(v=>-2*v))});

test('ordered primitives and dimensionally consistent linear combinations',()=>{
  close(value(f,theta),90);close(value(f,phi),90);
  close(value(f,{kind:'height',ids:[4],refs:[1,2,3]}),1);
  close(value(f,combo('2*d(1,2) - d(2,3) + h(4,1,2,3)')),2);
  close(value(f,combo('angle(1,2,3)-phi(1,2,3,4)')),0);
  close(value(f,combo('comx(1,2) + comy(2,3) - comz(3,4)')),0.5);
  close(value(f,combo('p(4,1,1,0)+x(1)-z(4)')),Math.SQRT2-1);
  close(value(f,combo('g(1,2|3,4)')),Math.sqrt(1.5));
  const shifted=projection(f,[fix(1),target(combo('d(1,2)-d(2,3)'),.2)]).satisfy(f);
  close(value(shifted,combo('d(1,2)-d(2,3)')),.2);
  for(const text of ['x(1) - phi(1,2,3,4)','d(1,2);file(1)','1/0','x(1)z(3)','foo(2)','2*d(1,1)','d(1,2)+','h(1,2,3)','x(1 2)'])
    assert.throws(()=>value(f,combo(text)),e=>!!e.english);
});
test('locks through a periodic image use a continuous branch including a half-cell crossing',()=>{
  const input={...c,atoms:[atom(.2),atom(3.8)]};
  close(value(input,d(1,2)),.4);
  const space=projection(input,[fix(1),target(d(1,2),2.25)]);
  const moved=space.satisfy(input);
  close(moved.atoms[1].position[0],1.95);
  close(space.project(moved).observations.at(-1).value,2.25);
  close(value(input,{kind:'center',ids:[1,2],axis:'x'}),0);
});
test('target distance, bend and signed torsion coexist with a frozen site',async()=>{
  for(const torsion of [83,-75]){
    const rules=[fix(1),target(d(1,2),1.12),target(theta,93),target(phi,torsion)];
    const s=optimizerSettings(f,{rules,steps:15});
    const out=await relaxGeometry(f,s,{evaluate:harmonic});
    for(const r of out.series[0]){
      close(norm(r.frame.atoms[0].position),0);
      close(value(r.frame,d(1,2)),1.12);close(value(r.frame,theta),93);close(value(r.frame,phi),torsion);
    }
  }
});
test('line and plane through each selected site, signed height from the starting plane',()=>{
  const rules=[{kind:'line',ids:[1],refs:[1,2]},{kind:'plane',ids:[2,3],vector:[0,0,1]},
    target({kind:'height',ids:[4],refs:[1,2,3]},1.5)];
  const space=projection(f,rules);
  const g=space.satisfy(space.move(f,Array(12).fill(.35)));
  const [[x,y,z],b,c,d]=g.atoms.map(a=>a.position);
  close(x,.35);close(y,0);close(z,0);close(b[2],0);close(c[2],0);close(d[2],1.5);
  const more=projection(f,[{kind:'plane',ids:[4],refs:[1,2,3]}]);
  close(more.satisfy(more.move(f,Array(12).fill(.5))).atoms[3].position[2],1);
});
test('rigid linear, planar and 3D groups permit translations and rotations without deformations',()=>{
  for(const input of [f,{...f,atoms:[atom(0),atom(1),atom(2),atom(3)]},{...f,atoms:[atom(0),atom(1),atom(1,1),atom(0,1)]}]){
    const g=projection(input,[{kind:'rigid',ids:[1,2,3,4]}]);
    const moved=g.satisfy(g.move(input,[.2,.01,.2,.2,.2,0,.2,.2,.2,.1,.2,.2]));
    assert.ok(norm(moved.atoms[0].position)>.05);
    for(let i=0;i<4;i++)for(let j=0;j<i;j++){
      const length=m=>norm(sub(m.atoms[i].position,m.atoms[j].position));
      close(length(moved),length(input));
    }
    assert.equal(g.project(input).orth.length,input.atoms[2].position[1]?6:7);
  }
});
test('angular spring uses radians and restores energy derivative without overwriting the model',async()=>{
  const g=projection(f,[spring(theta,60,4)]);
  const p=g.project(f);
  close(p.penalty,2*(Math.PI/6)**2);
  for(let j=0;j<12;j++){
    const energy=a=>g.project(g.move(f,Array.from({length:12},(_,k)=>k===j?a:0))).penalty;
    close(p.restoring[j],-(energy(.0001)-energy(-.0001))/.0002);
  }
  const input={...base,atoms:[atom(2)]};
  const settings=optimizerSettings(input,{tolerance:.0001,rules:[spring({...fix(1),axis:'x'},1,2)]});
  const out=await relaxGeometry(input,settings,{evaluate:harmonic});
  const r=out.series[0].at(-1);
  close(r.frame.atoms[0].position[0],.5);close(r.forces[0][0],-1);close(r.energy,.25);
  close(out.tables.restraints.rows.at(-1)[2],.25);
  close(out.tables.restraint_forces.rows.at(-1)[2],1);
  close(out.tables.relaxation.rows.at(-1)[3],.5);
});
test('range restraint has no cost inside and restores towards the nearest limit outside',()=>{
  const space=projection(f,[{...d(1,2),mode:'range',lo:.8,hi:1.2,k:5}]);
  close(space.project(f).penalty,0);
  for(const v of [-.3,.3]){
    const x=space.project(space.move(f,[0,0,0,v,0,0,0,0,0,0,0,0]));
    close(x.penalty,.025);close(x.restoring[3],-Math.sign(v)*.5);
  }
});
test('fractional, ratio, angle, length, volume and group distance constraints',()=>{
  const q={...fix(2),basis:'lattice',axis:'xyz'};
  const rules=[q,target({kind:'length',axis:'a'},4.1),target({kind:'volume'},65),
    {kind:'cellAngle',axis:'alpha'},target({kind:'ratio',axis:'bc'},1.1)];
  const space=projection(c,rules,'full'),m=space.satisfy(c);
  for(const [r,v] of rules.slice(1).map((r,i)=>[r,[4.1,65,90,1.1][i]]))close(value(m,r),v);
  for(const axis of 'xyz')close(value(m,{...q,axis}),.25);
  const z=target({kind:'groupGap',ids:[1,2],other:[3,4]},1.5);
  close(value(projection(f,[z]).satisfy(f),z),1.5);
});
test('diamond symmetry permits hydrostatic strain and rejects internal symmetry breaking',()=>{
  const g=projection(si,[{kind:'symmetry'}],'full');
  assert.ok(g.rules.symmetryCount>=24);
  const shifted=g.satisfy(g.move(si,[.03,-.01,.03,.07,.06,.1,.1,.01,.05,.004,.001,.009]));
  const a=shifted.cell.map(norm);
  close(a[0],a[1]);close(a[1],a[2]);assert.ok(a[0]>norm(si.cell[0]));
  close(norm(shifted.atoms[0].position),0);
  close(shifted.atoms[1].position[0],shifted.cell[1][0]/2);
});
test('invalid, duplicate, contradictory and irrelevant rules fail before evaluation',()=>{
  for(const rules of [[fix(0)],[fix(4,4)],[target(fix(1),3)],[fix(1),fix(1)],[fix(1,2),target(d(1,2),2)],
    [target(theta,180)],[spring(theta,100,0)],[target(phi,270)],[{kind:'plane',ids:[1],refs:[1,1,1]}],
    [{kind:'length',axis:'a'}],[{kind:'symmetry'}],[{kind:'line',ids:[1],vector:[0,0,0]}],
    [{kind:'groupGap',ids:[1,2],other:[2,3]}],[{kind:'combo',formula:'x(1);bad()'}]])
    assert.throws(()=>optimizerSettings(f,{rules}),e=>!!e.english);
  const r={...d(1,2),mode:'scan',points:4,lo:1,hi:1.4};
  assert.throws(()=>optimizerSettings(f,{task:'search',rules:[r]}));
  assert.throws(()=>optimizerSettings(f,{rules:[r,{...r,hi:1.5}]}));
  assert.throws(()=>compileRules(f,Array(65).fill(r)));
});
test('real NEP89 diamond Si decreasing bond scan preserves anchors, segment indices and energy tables offline',async()=>{
  const input=structuredClone(si),rules=[fix(1),{...d(1,2),mode:'scan',points:4,lo:2.39,hi:2.32}];
  const s=readTask({task:'relax',model:'nep89',steps:25,tolerance:.002,rules},input);
  const out=await runPotentialTask(input,s),decoded=await openResult(await resultArchive(resultFromRun(out,input)));
  const t=decoded.tables.constraint_scan;
  assert.deepEqual(input,si);assert.equal(t.rows.length,4);assert.equal(decoded.segments.length,4);
  for(const [i,row] of t.rows.entries()){
    const o=decoded.rows[row[0]];
    close(norm(o.frame.atoms[0].position),0);
    close(norm(o.frame.atoms[1].position),row[1]);
    assert.equal(o.segment,i);close(row[1],2.39-.07*i/3);close(row[2],o.energy);
    assert.ok(row[6]?row[5]>=0:row[5]===null);
    assert.ok(decoded.tables.constraint_a.rows.some(r=>r[0]===row[0]&&r[1]===2&&Math.abs(r[5])<1e-6));
  }
});

test('synchronized scans vary distance and angle together alongside a frozen site and a torsion',async()=>{
  const a={...d(1,2),mode:'scan',points:3,lo:1,hi:1.05};
  const b={...theta,mode:'scan',points:3,lo:94,hi:89};
  const rules=[fix(1),a,b,target(phi,82),spring(d(3,4),1,10)];
  const s=optimizerSettings(f,{steps:4,rules});
  const out=await relaxGeometry(f,s,{evaluate:harmonic});
  assert.equal(out.series.length,3);
  assert.equal(out.tables.constraint_scan.columns[7],'target_3_deg');
  for(const [i,block] of out.series.entries()){
    const row=out.tables.constraint_scan.rows[i];
    close(row[1],1+i*.025);close(row[7],94-2.5*i);
    for(const r of block){
      close(norm(r.frame.atoms[0].position),0);
      close(value(r.frame,d(1,2)),row[1]);
      close(value(r.frame,theta),row[7]);close(value(r.frame,phi),82);
    }
  }
  assert.throws(()=>optimizerSettings(f,{rules:[a,{...b,points:5}]}),e=>/Rule #2/.test(e.english));
  assert.throws(()=>optimizerSettings(f,{rules:[a,d(2,1)]}),e=>/#1.*#2/.test(e.english));
  assert.throws(()=>optimizerSettings(f,{rules:[fix(1,2),target(d(1,2),1.1)]}),e=>/Rule #2/.test(e.english));
});

test('two scan axes, a fixed site and a soft restraint survive real NEP89 and archive roundtrip',async()=>{
  const input=structuredClone(si);
  const rules=[fix(1),{...d(1,2),mode:'scan',lo:2.36,hi:2.33,points:3},
    {...fix(2),axis:'x',mode:'scan',lo:1.35,hi:1.37,points:3},spring({...fix(2),axis:'y'},1.36,1)];
  const s=readTask({task:'relax',model:'nep89',steps:8,tolerance:.01,rules},input);
  const out=await runPotentialTask(input,s),decoded=await openResult(await resultArchive(resultFromRun(out,input)));
  assert.equal(decoded.settings.rules.length,4);
  assert.deepEqual(input,si);
  assert.equal(decoded.tables.constraint_scan.rows.length,3);
  for(const [i,row] of decoded.tables.constraint_scan.rows.entries()){
    const e=decoded.rows[row[0]],v=e.frame.atoms[1].position;
    close(v[0],1.35+i*.01);close(norm(v),2.36-.015*i);
    close(norm(e.frame.atoms[0].position),0);close(row[7],v[0]);
    close(decoded.tables.restraints.rows[row[0]][2],.5*(v[1]-1.36)**2);
  }
});
