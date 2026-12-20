import test from 'node:test';
import assert from 'node:assert/strict';
import {md,input} from './cp2k-lab-cases.mjs';
import {frameOf} from '../web/structure/cp2k-lab-source.mjs';
import {analyzeSyntax} from '../web/structure/cp2k-lab-language.mjs';
import {reparse} from '../web/structure/cp2k-lab-experiments.mjs';
import {frameText} from '../web/structure/cp2k-lab-paths.mjs';
import * as r from '../web/structure/cp2k-lab-reaction.mjs';
import {windowsFromRows,wham} from '../web/structure/cp2k-lab-wham.mjs';
const p=await input(md),f=frameOf(p);
const energy='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n';
const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
const cell='# Step Time [fs] Ax [Angstrom] Ay Az Bx By Bz Cx Cy Cz [Angstrom] Volume [Angstrom^3]\n';
const simple=n=>({cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],atoms:Array.from({length:n},(_,i)=>({element:'H',position:[i,0,0],id:i+1}))});
test('21 · short contacts, time and temperature outliers, segment-aware conserved-energy drift',()=>{
  const a=simple(2);a.atoms[1].position[0]=9.7;
  const data=energy+'0 0 1 300 -3 -2 1\n1 1 1 1000 -3 -1 1\n2 2 1 300 -3 0 1\n1 0 1 300 -3 -2 1\n';
  const q=r.quality(a,data,[{...a,step:0,time:0}],{max:900});
  assert.equal(q.metrics.length,2);assert.equal(q.metrics[1].slope,null);
  close(q.metrics[0].slope,27.211386245988*1e6/2);
  assert.deepEqual(q.rows[0].flags,['contact']);close(q.rows[0].nearest,.3);
  assert.deepEqual(q.rows[1].flags,['time','temperature','duplicate']);
  assert.ok(q.rows[3].flags.includes('restart'));
  assert.throws(()=>r.quality(a,data.replace('[fs]','[s]')));
});
test('22 · coordination limit, mass-weighted periodic center, signed combinations and generated restraints',async()=>{
  const s=simple(3);
  const opt=[{cvtype:'coord',a:'1',b:'2',r0:1},{cvtype:'com',a:'1 2',b:'3'},
    {cvtype:'difference',sites:'1 2 3'},{cvtype:'linear',terms:'1 2 3\n1 3 -1'}];
  const expect=[.5,1.5,0,1];
  for(const [i,o] of opt.entries()){
    close(r.collective(s,o).current,expect[i]);
    const v=r.collective(f,o),out=await reparse(p,r.collectiveDraft(p,v,{bias:true,k:.1,target:v.current}));
    assert.deepEqual(analyzeSyntax(out).issues.map(x=>x.key),[]);
  }
  s.atoms[1].position[0]=9;
  close(r.collective(s,opt[1]).current,2.5);
  assert.throws(()=>r.collective(s,{...opt[3],terms:'1 2 1\n2 1 -1'}));
});
test('23 · symmetric two-window solution agrees with normalization and a closed-form energy difference',()=>{
  const t=[0,1].flatMap(c=>Array.from({length:160},(_,i)=>c+' 1 '+[0,1/3,2/3,1][i%4])).join('\n');
  const w=windowsFromRows(t),q=wham(w,{temperature:300,bins:4,kUnit:'kj',blocks:4});
  assert.equal(q.replicates,4);close(q.probability.reduce((s,x)=>s+x),1);
  close(q.pmf[0],q.pmf[3]);close(q.pmf[1],q.pmf[2]);close(q.rows[1].error,0);
  const rt=.00831446261815324*300,den=x=>Math.exp(-x*x/rt)+Math.exp(-((1-x)**2)/rt);
  close(q.pmf[0]-q.pmf[1],rt*Math.log(den(.125)/den(.375)));
  const bad=wham(windowsFromRows('0 3 0\n2 3 2'));
  assert.equal(bad.connected,false);assert.equal(bad.pmf,undefined);assert.equal(bad.edges[0].suggest,1);
  assert.throws(()=>windowsFromRows('0 1 1\n0 2 3'));
  assert.equal(wham(w,{limit:1}).converged,false);
});
test('24 · unique interior peak, logged Molden geometry and signed path correlation',async()=>{
  const a=simple(1),b=simple(1),c=simple(1);
  a.atoms[0].position[0]=-.1;c.atoms[0].position[0]=.1;
  const path=r.pathMaximum([a,b,c],[0,2,0]);
  const modes='[Molden Format]\n[FREQ]\n-60\n150\n[FR-COORD]\nH 0 0 0\n[FR-NORM-COORD]\nvibration 1\n-1 0 0\nvibration 2\n0 1 0';
  assert.equal(r.checkModes(path,modes).aligned,true);
  assert.equal(r.checkModes(path,modes.replace('-1 0 0','0 0 1')).aligned,false);
  assert.equal(r.checkModes(path,modes.replace('150','-150')).aligned,false);
  assert.throws(()=>r.checkModes(path,modes.replace('H 0','H 2')));
  assert.throws(()=>r.pathMaximum([a,b,c],[2,2,0]));
  const q=await reparse(p,r.vibrationDraft(p,{frame:f}));
  assert.deepEqual(analyzeSyntax(q).issues.map(x=>x.key),[]);
  assert.ok(!q.expanded.includes('&MOTION'));
});
test('25 · missing or mismatched dynamic cells are never replaced by the starting box',()=>{
  const a=simple(2);a.atoms[1].position[0]=9;
  const xyz=[0,1,3].map(i=>frameText(a).replace('Coordinates [angstrom]','i = '+i+', time = '+i)).join('');
  const frames=r.trajectoryFrames(a,xyz,{steps:true}),cv=r.collective(a,{sites:'1 2'});
  const mat=cell+'0 0 10 0 0 0 10 0 0 0 10 1000\n3 3 12 0 0 0 10 0 0 0 10 1200\n';
  const q=r.variableCoordinates(frames,mat,cv);
  assert.deepEqual(q.rows.map(x=>x.state),['ok','missing','ok']);
  close(q.rows[0].value,1);close(q.rows[2].value,3);assert.equal(q.rows[2].gap,true);
  assert.equal(r.matchCells(frames,mat.replace('3 3','3 4')).rows[2].state,'time');
  assert.equal(r.matchCells(frames,mat.replace('1200','1000')).rows[2].state,'invalid');
  assert.equal(r.matchCells(frames,mat+mat).rows[0].state,'duplicate');
  assert.throws(()=>r.trajectoryFrames(a,xyz.trim().slice(0,-3)));
});
