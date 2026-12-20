import test from 'node:test';
import assert from 'node:assert/strict';
import {water,periodic,input,main} from './cp2k-lab-cases.mjs';
import {frameOf} from '../web/structure/cp2k-lab-source.mjs';
import {analyzeSyntax} from '../web/structure/cp2k-lab-language.mjs';
import {reparse} from '../web/structure/cp2k-lab-experiments.mjs';
import {nearestImageSolver,sub} from '../web/structure/periodic-distance.mjs';
import * as m from '../web/structure/cp2k-lab-materials.mjs';
async function verify(p,sets){
  for(const a of sets){
    const q=await reparse(p,a.files);
    assert.deepEqual(analyzeSyntax(q).issues.map(x=>x.key),[]);
    assert.equal(frameOf(q).atoms.length,a.frame.atoms.length);
    assert.ok(q.expanded.includes(a.id));
  }
}
test('16 · U series preserves units and reads spin-resolved shell totals without inventing gaps',async()=>{
  const p=await input(water),series=m.uSeries(p,{kind:'O',l:1,us:'0 1',gap:true});
  await verify(p,series);
  assert.match(series[1].files.get(main),/U_MINUS_J \[eV\] 1/);
  assert.throws(()=>m.uSeries(p,{kind:'Na'}));
  const text='1. Atomic kind: O\n Angular quantum momentum number L: 1\n U(eff) = (U - J) value in [eV]: 1.000\n HOMO - LUMO gap [eV] : 11.007675\n DFT+U occupations of spin 1 for the atoms of atomic kind 1: O\n\n Atom Shell py pz px Trace\n 1 1 0.682 0.853 0.502 2.037\n 1 2 0.004 0.001 0.003 0.007\n Total 0.685 0.854 0.505 2.045';
  assert.deepEqual(m.orbitals(text).gaps,[11.007675]);
  assert.equal(m.orbitals(text).shells[0].trace,2.045);
  const a=series[1],log={text,run:{project:a.id,ok:true,single:true,cell:a.frame.cell,energy:-15,geometry:a.frame.atoms}};
  assert.equal(m.materialReview([a],[log])[0].state,'success');
  assert.equal(m.materialReview([a],[log,log])[0].state,'duplicate');
  assert.equal(m.materialReview([a],[{...log,text:''}])[0].state,'settings');
});
test('17 · signed starts use distinct atom kinds and require disjoint indices',async()=>{
  const p=await input(water);
  const s=await m.magneticSeries(p,{sites:'1 2 3',moments:'1 2',max:10});
  assert.equal(new Set(s.map(x=>x.signs)).size,4);
  assert.equal(s.length,8);
  await verify(p,s);
  await verify(p,await m.magneticSeries(p,{sites:'1'}));
  assert.match(s.find(q=>q.signs==='++−').files.get(main),/MAGNETIZATION -1/);
  await assert.rejects(()=>m.magneticSeries(p,{sites:'2 2'}));
});
test('18 · preserve upper termination, skip frozen slabs, account for vacuum and geometry runs',async()=>{
  const p=await input(periodic.replace('7.00 6.207 6.0','7.00 6.207 4.0'));
  const s=m.surfaceSeries(p,{layers:'1 2',fixed:'0 1',vacua:'10 15',dipole:'both'});
  assert.equal(s.cases.length,12);assert.deepEqual(s.skipped,[[1,1]]);
  await verify(p,s.cases);
  assert.deepEqual(s.cases[0].sourceIds,[2,3]);
  assert.equal(s.cases.at(-1).frame.cell[2][2],17);
  assert.match(s.cases.at(-1).files.get(main),/LIST 1/);
  assert.throws(()=>m.surfaceSeries(p,{axis:1,tolerance:0}));
  const old=await input(periodic+'\n&MOTION\n &CONSTRAINT\n &END CONSTRAINT\n&END MOTION\n');
  assert.throws(()=>m.surfaceSeries(old,{axis:0}));
});
test('19 · density, integer concentrations, neutrality, rigid solvent and minimum images',async()=>{
  const p=await input(periodic),frame=frameOf(p),s=m.solutionPlan(frame,m.formula('H2O 0 *\nNa 1 1\nCl -1 1'));
  assert.equal(s.charge,0);assert.ok(Math.abs(s.density-1)<.01);assert.equal(s.composition[1].count,1);
  const a=m.packSolution(frame,s);
  assert.deepEqual(a,m.packSolution(frame,s));assert.equal(a.frame.atoms.length,s.n);
  const solve=nearestImageSolver(frame.cell,frame.pbc),atoms=a.frame.atoms;
  for(const g of a.groups)for(let i=g.start-1;i<g.end;i++)for(let j=0;j<g.start-1;j++)
    assert.ok(solve(sub(atoms[i].position,atoms[j].position)).length>=1.65);
  assert.throws(()=>m.solutionDraft(p,a,s));
  const w=m.solutionPlan(frame,m.formula('H2O 0 *'),{density:.08}),r=m.packSolution(frame,w);
  assert.equal(frameOf(await reparse(p,m.solutionDraft(p,r,w))).atoms.length,w.n);
  assert.throws(()=>m.solutionDraft(p,r,{...w,charge:1}));
  assert.equal(m.formula('CO 0 *','2\nCO\nC 0 0 0\nO 1.14 0 0')[0].atoms.length,2);
  assert.throws(()=>m.formula('CO 0 *','2\nCO\nC 0 0 0'));
});
test('20 · bonded regions, sensitivity and invalid PSF',async()=>{
  const p=await input(periodic),frame=frameOf(p),t={atoms:frame.atoms.map(a=>({...a,charge:.2,mass:1})),bonds:[[1,2]]};
  const o={centers:'1',radii:'0.2 2'};
  const s=m.proposeRegions(frame,t,o);
  assert.deepEqual(s[0].sites,[1,2]);assert.deepEqual(s[1].added,[3]);assert.equal(s[0].charge,.4);
  assert.deepEqual(m.proposeRegions(frame,t,{...o,whole:false})[0].cuts,[[1,2]]);
  assert.throws(()=>m.proposeRegions(frame,{...t,bonds:[[1,4]]},o));
});
