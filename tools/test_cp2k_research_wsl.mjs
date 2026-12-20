// Opt in with RDT_CP2K_RESEARCH_WSL=1. Only synthetic, small local calculations.
// No saved project, login, external machine or third-party potential file is used.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {engine} from './cp2k-research-engine.mjs';
import {input,water,periodic,md,main,fromMap,stringOf} from './cp2k-lab-cases.mjs';
import {checkCp2kInWsl as check} from '../electron/cp2k-check.js';
import {frameOf} from '../web/structure/cp2k-lab-source.mjs';
import {runTarget} from '../web/structure/cp2k-lab-target.mjs';
import {recovery,stageStatus,solverSeries,seriesRun,benchmark,measuredSamples,jointDesign,experimentInput,experimentReview} from '../web/structure/cp2k-lab-experiments.mjs';
import {magneticSeries,uSeries,surfaceSeries,materialReview} from '../web/structure/cp2k-lab-materials.mjs';
import {collective,collectiveDraft,trajectoryFrames,variableCoordinates,quality,pathMaximum,vibrationDraft,checkModes} from '../web/structure/cp2k-lab-reaction.mjs';
import {labelBatch} from '../web/structure/cp2k-lab-labels.mjs';
import {referenceLabel} from '../web/structure/cp2k-lab-validation.mjs';
import {gridDesign} from '../web/structure/cp2k-lab-convergence.mjs';
import {cp2kProbeTables} from '../web/structure/cp2k-output.mjs';

const real=(name,fn)=>test(name,{skip:process.env.RDT_CP2K_RESEARCH_WSL!=='1'&&'RDT_CP2K_RESEARCH_WSL=1'},fn);
async function run(files){
  const out=await engine(files);
  assert.equal(out.code,0,out.text.slice(-2200));
  assert.match(out.text,/PROGRAM ENDED AT/);
  return out;
}

real('WSL · trial runner enforces isolation for OT and diagonalization, measures costs, reuses verified successes',async()=>{
  const config={mode:'wsl',directory:'/tmp',executable:process.env.RDT_CP2K_LAB_EXE||'auto',dataDirectory:process.env.RDT_CP2K_LAB_DATA||''};
  const profile=await runTarget(check,config,'profile');
  const p=await input(water,{},profile.schema);
  const {candidates}=await solverSeries(p);
  const rows=await seriesRun({preflight:{check},profile,config},candidates,{seconds:90,total:540});
  assert.equal(rows.length,5);
  assert.ok(rows.every(r=>r.result.state==='success'),rows.map(r=>[r.id,r.result.state,r.result.context]));
  assert.equal(measuredSamples(rows).length,5);
  const score=benchmark(rows);
  assert.ok(score.allAgree&&score.best);
  const reused=await seriesRun({preflight:{check:()=>assert.fail('Unexpected rerun')},profile,config},candidates,{}, {previous:rows});
  assert.deepEqual(reused,rows);
});
real('WSL · two printed cutoffs, observable conditions, k meshes and missing-grid exclusion',async()=>{
  const p=await input(periodic.replace('14.0','9.0').replace('13.0','9.0').replace('12.0','9.0'));
  const design=jointDesign(p,{cutoff:'90 110',relative:'25',eps:'1e-5',mesh:'1x1x1 2x1x1',basis:'keep'});
  const files=[],runs=new Map();
  for(const q of design.cases){
    const {text}=await run(await experimentInput(p,q,true));
    files.push({name:q.id+'.out',text});
    if(q.kmesh==='1x1x1')runs.set('C'+q.cutoff+'_R25',cp2kProbeTables(text));
  }
  const a=experimentReview(design,files,{stress:0.01});
  assert.equal(a.valid.length,4,a.records.map(r=>r.state).join(' '));
  const review=()=>gridDesign([90,110],[25],runs,{energy:1});
  assert.equal(review().recommend?.id,'C90_R25');
  const old=runs.get('C90_R25');
  runs.set('C90_R25',{...old,grid:{relative:25}});
  assert.equal(review().recommend,undefined);
  runs.set('C90_R25',runs.get('C110_R25'));
  assert.equal(review().recommend,undefined);
});
real('WSL · measured U occupations and gaps, spin patterns and surface dipole properties',async()=>{
  const p=await input(water.replace('&DFT\n','&DFT\n    UKS T\n'));
  const u=uSeries(p,{kind:'O',l:1,us:'0 1',gap:true});
  const m=await magneticSeries(p,{sites:'2 3',parallel:3,other:1});
  const {cases:s}=surfaceSeries(await input(periodic),{vacua:'12',dipole:'both'});
  const cases=[...u,...m,...s],logs=[];
  for(const c of cases)logs.push({name:c.id+'.out',text:(await run(c.files)).text});
  const results=materialReview(cases,logs);
  assert.equal(results.length,6);
  for(const r of results)assert.equal(r.state,'success',r.id);
  assert.ok(results[1].shells.length&&results[1].gaps.length);
  assert.notEqual(results[0].gaps[0],results[1].gaps[0]);
  assert.equal(results[3].spins.length,2);
});
real('WSL · CP2K CV values match runtime columns and peak vibration data match the emitted geometry',async()=>{
  const src=md.replace('STEPS 100','STEPS 2');
  const p=await input(src),frame=frameOf(p);
  const cvs=[{cvtype:'coord',a:'2 3',b:'1',r0:1.1},{cvtype:'com',a:'1 2',b:'3'},{cvtype:'linear',terms:'1 2 1\n1 3 -1'}]
    .map(o=>collective(frame,o));
  let q=p;
  for(const cv of cvs)q=await fromMap(collectiveDraft(q,cv));
  const fields=cvs.map((_,i)=>'&METAVAR\nSCALE 0.1\nCOLVAR '+(i+1)+'\n&END METAVAR').join('\n');
  const sample=stringOf(q.files).replace('&END MOTION',[
    '&FREE_ENERGY','&METADYN','DO_HILLS F',fields,'&PRINT','&COLVAR ON','FILENAME =cv.dat','&EACH','MD 1',
    '&END EACH','&END COLVAR','&END PRINT','&END METADYN','&END FREE_ENERGY',
    '&PRINT','&CELL ON','&EACH','MD 1','&END EACH','&END CELL','&END PRINT','&END MOTION'].join('\n'));
  const {files}=await run(new Map([[main,sample]]));
  const restart={name:'prior.restart',text:files['demo-1.restart']};
  const resume=await recovery(await input(md.replace('STEPS 100','STEPS 4')),{restart});
  assert.deepEqual(resume.steps,{last:2,goal:4,remaining:2});
  const continued=cp2kProbeTables((await run(new Map([...resume.files,[restart.name,restart.text]]))).text);
  assert.deepEqual(continued.steps,[3,4]);
  assert.equal(stageStatus(continued),'complete');
  const frames=trajectoryFrames(frame,files['demo-pos-1.xyz'],{steps:true});
  const reported=files['cv.dat'].trim().split(/\r?\n/).map(s=>s.trim().split(/\s+/).map(Number));
  assert.equal(frames.length,3);assert.equal(reported.length,3);
  assert.equal(quality(frame,files['demo-1.ener'],frames).rows.length,3);
  for(const [i,cv] of cvs.entries()){
    const values=variableCoordinates(frames,files['demo-1.cell'],cv);
    assert.ok(values.complete);
    for(const [k,r] of values.rows.entries()){
      const expected=reported[k][i+1];
      assert.ok(Math.abs(r.value*cv.factor-expected)<1e-5,cv.type+' step '+k+' '+r.value*cv.factor+' vs '+expected);
    }
  }
  // Artificial ordering only tests the handoff, not identification of a real saddle.
  const peak=pathMaximum(frames,[-2,-1,-2]);
  const vib=await run(vibrationDraft(p,peak));
  const result=checkModes(peak,vib.files['wb-ts.mol'],vib.text);
  assert.equal(result.rows.length,3);
});
real('WSL · analytical stress and atomic forces from a labeled triclinic example',async()=>{
  const p=await input(periodic),f=frameOf(p);f.cell[1][0]=1.1;
  const {jobs:[j],sets:[[id,files]]}=await labelBatch(p,[f]);
  assert.equal(j.id,id);
  const r=referenceLabel(j,(await run(files)).text);
  assert.ok(r.forces.length===3&&r.forces.flat().every(Number.isFinite));
  assert.ok(r.stress?.length===3&&r.stress.flat().every(Number.isFinite));
});
