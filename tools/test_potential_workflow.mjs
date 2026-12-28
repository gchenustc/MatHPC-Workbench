import test from 'node:test';
import assert from 'node:assert/strict';
import {frameParent,compatibleRevision,frozenPair,segmentDiagnostics,checkDiagnostic} from '../web/structure/potential-workflow.mjs';
import {potentials} from '../web/structure/energy-calculator.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';

function make(mode='nve',id='nep89'){
  const {name,version,tag,digest:sha256}=potentials[id];
  const frame=checkFrame(id);
  frame.atoms.forEach((a,i)=>Object.assign(a,{id:i+1,velocity:[1,0,0],force:[0,0,1]}));
  const rows=[0,1,2,3,4].map(index=>({
    frame:structuredClone(frame),modelId:id,index,segment:index<3?0:1,step:index%3,timeFs:.5*(index%3),
    charge:null,multiplicity:null,warnings:index===1?['close']:[],minDistance:2-index*.1,
    volume:22+index,energy:-4-index,totalEnergy:[-2,-1.998,-2.001,-18,-18.2][index],
    temperature:index===2?null:300+index,forces:[[3,4,0],[-3,-4,0]]
  }));
  return {id:crypto.randomUUID(),settings:{mode},models:[{id,name,version,tag,sha256}],
    rows,segments:[{segment:0,start:0,count:3,status:'completed'},{segment:1,start:3,count:2,status:'step-limit'}]};
}
test('a frame link records model identity, step and segment but no path, private settings or velocities',()=>{
  const p=make();
  p.file='C:/scratch/sensitive';p.settings.path='sensitive';
  assert.deepEqual(frameParent(p,3),{job:p.id,mode:'nve',scope:'frame',frame:4,segment:2,step:0,timeFs:0,
    status:'step-limit',model:'nep89',sha256:potentials.nep89.digest});
  assert.throws(()=>frameParent(p,-1));assert.throws(()=>frameParent(p,1,'file'));
  assert.equal(compatibleRevision(p.models[0]),true);
  for(const [key,value] of [['id','toString'],['version','unknown'],['sha256','0'.repeat(64)],['tag','other']])
    assert.equal(compatibleRevision({...p.models[0],[key]:value}),false);
});
test('two independently evolved trajectories can supply fresh static A/B inputs without changing originals',()=>{
  const p=make(),q=make('nve','mattersim');
  q.rows[4].frame.atoms[1].position[0]+=.13;
  const l={packet:p,index:0},r={packet:q,index:4},snapshot=structuredClone(q);
  const pair=frozenPair(l,r);
  assert.deepEqual(pair.map(x=>x.parent.job),[p.id,q.id]);
  assert.deepEqual(pair.map(x=>x.parent.model),['nep89','mattersim']);
  assert.ok(pair.every(x=>x.frame.atoms.every(a=>!a.velocity&&!a.force&&!a.siteEnergy)));
  pair[1].frame.atoms[0].position[2]=8;
  assert.deepEqual(q,snapshot);
  assert.throws(()=>frozenPair(l,l));
  for(const change of [o=>o.charge=-1,o=>o.multiplicity=2,o=>o.frame.pbc[0]=false,o=>o.frame.atoms[1].element='N']){
    q.rows[4]=structuredClone(snapshot.rows[4]);change(q.rows[4]);assert.throws(()=>frozenPair(l,r));
  }
});
test('segment-local NVE envelope, minima, maxima, available samples and limits stay tied to source frames',()=>{
  const p=make(),d=segmentDiagnostics(p,2),m=k=>d.metrics.find(m=>m.key===k);
  assert.deepEqual(d.warnings,[1]);assert.equal(d.uncertain,false);
  assert.equal(m('force').max.value,5);assert.equal(m('net').max.value,0);
  assert.equal(m('temperature').count,2);assert.equal(m('temperature').mean,300.5);
  assert.equal(m('minimum').min.index,2);
  assert.ok(Math.abs(m('energy').max.value-1)<1e-11);
  assert.deepEqual(checkDiagnostic(m('minimum'),1.9),{exceeded:true,index:2});
  assert.deepEqual(checkDiagnostic(m('force'),5),{exceeded:false,index:0});
  assert.equal(checkDiagnostic(m('net'),''),null);
  assert.throws(()=>checkDiagnostic(m('force'),NaN));assert.throws(()=>checkDiagnostic(m('force'),-1));
  const next=segmentDiagnostics(p,3);
  assert.equal(next.uncertain,true);assert.deepEqual(next.warnings,[]);
  assert.ok(Math.abs(next.metrics.find(x=>x.key==='energy').max.value-100)<1e-10);
});
test('do not use fixed-cell NVE drift when the ensemble, samples or state do not permit it',()=>{
  for(const alter of [p=>p.settings.mode='npt',p=>p.rows[1].totalEnergy=null,p=>p.rows[2].timeFs=.5,
      p=>p.rows[2].frame.cell[0][1]+=.05,p=>p.rows[2].charge=1,p=>p.rows[1].frame.atoms[0].element='N']){
    const p=make();alter(p);
    assert.ok(!segmentDiagnostics(p,1).metrics.some(m=>m.key==='energy'));
  }
});