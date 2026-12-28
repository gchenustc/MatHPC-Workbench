import test from 'node:test';
import assert from 'node:assert/strict';
import {cp2kProbeTables,parseCp2k} from '../web/structure/cp2k-output.mjs';
import {input,md} from './cp2k-lab-cases.mjs';
import {trialOutcome,trialDraft,runTarget,layeredCheck} from '../web/structure/cp2k-lab-target.mjs';

const energy=(label,value)=>' ENERGY| Total FORCE_EVAL ( QS ) energy '+label+'    '+value;
const log=(...lines)=>[' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type    ENERGY',
  ' *** SCF run converged in 1 steps ***',...lines,' PROGRAM ENDED AT 10:01',''].join('\r\n');
const trial=text=>trialOutcome('ENERGY',{trial:{text,code:0}});

for(const label of ['[a.u.]:','[hartree]','[a.u.]','[hartree] :']) {
  test('CP2K · stream, study and trial agree for '+label,async()=>{
    const text=log(energy(label,'-1.089961524697846D+00')),e=-1.089961524697846;
    const bytes=new TextEncoder().encode(text);
    const file=await parseCp2k({size:bytes.length,read:async(i,n)=>bytes.slice(i,i+n)});
    assert.equal(file.runs[0].evaluations[0].potential,e);
    const snapshot=cp2kProbeTables(text);
    assert.deepEqual(snapshot.energies,[e]);
    assert.ok(snapshot.single);
    assert.deepEqual(trial(text).energies,[e]);
    assert.equal(trial(text).state,'success');
  });
}

test('CP2K · single-job energy checks keep all values and preserve failure signals',()=>{
  const full=energy('[a.u.]:','-2.5'),normal=log(full);
  assert.deepEqual(trial(log(full,energy('[hartree]','-2.4'))).energies,[-2.5,-2.4]);
  assert.equal(trial(normal.replace('run converged','run NOT converged')).state,'scf-failed');
  assert.equal(trial(normal.replace('PROGRAM ENDED','STOPPED')).state,'interrupted');
  for(const bad of [energy('[a.u.]:','*****'),energy('[hartree]','nan'),energy('[a.u.]:','1.0x'),
    energy('[a.u.]:','1e999'),energy('[a.u.]:',''),energy('[eV]','-2'),energy('[hartree]','-2 unexpected')]){
    assert.equal(cp2kProbeTables(log(bad)).ok,false,bad);
    assert.notEqual(trial(log(full,bad)).state,'success',bad);
  }
  assert.notEqual(trial(log(' ENERGY| kinetic energy [hartree] -8')).state,'success');
  for(const key of ['E','total'])assert.equal(trial(log(' ENERGY| '+key+' [hartree] -12')).state,'success');
});

const total=energy('[hartree]','-3.5');
const xyz=(step,time)=>'1\ni = '+step+', time = '+time+', E = -3.5\nO 0 0 0\n';
const tracks=(pos,vel=pos)=>({'WBPROBE-pos.xyz':pos,'WBPROBE-vel.xyz':vel});
const two=xyz(0,'0.000')+xyz(1,'0.500')+xyz(2,'1.000');
const mdLog=log(' GLOBAL| Project name WBPROBE',' MD_PAR| Number of time steps 2',
  ' MD_PAR| Time step [fs] 0.500000',total,' MD| Step number 1',' MD| Time [fs] 0.500',
  total,' MD| Step number 2',' MD| Time [fs] 1.000').replace('ENERGY','MD');
const mdTrial=(text=mdLog,outputs=tracks(two),expected={})=>trialOutcome('MD',{
  trial:{text,code:0},expected:{steps:2,elements:['O'],project:'WBPROBE',task:'MD',dt:.5,...expected},outputs
});

test('CP2K · trials reject a conflicting task or project even with a normal footer',()=>{
  const normal=log(total);
  for(const type of ['MD','GEO_OPT','ENERGY_FORCE']){
    const text=normal.replace('ENERGY',type),r=trial(text);
    assert.equal(r.state,'mismatch');
    assert.deepEqual(r.issue,{reason:'task',expected:'ENERGY',actual:type,line:2});
    assert.equal(r.log,text);
    assert.deepEqual(r.energies,[-3.5]);
  }
  assert.equal(trialOutcome('MYSTERY',{trial:{text:normal,code:0}}).state,'mismatch');
  assert.equal(trial(log(total,total)).issue.reason,'energy-count');
  assert.equal(trial(log('MD| Step number 1',total)).issue.reason,'task');
  assert.equal(trial(normal.replace(' GLOBAL|','GLOBAL| Run type MD\n GLOBAL|')).issue.line,2);
  assert.equal(mdTrial(mdLog.replace('type    MD','type    ENERGY')).issue.reason,'task');
  assert.equal(mdTrial(mdLog.replace('WBPROBE','OTHER')).issue.reason,'project');
  assert.equal(mdTrial(undefined,undefined,{task:'ENERGY'}).issue.reason,'task');
  assert.equal(mdTrial().state,'success');
  const bare=trial(normal.replace(' GLOBAL| Run type    ENERGY',''));
  assert.equal(bare.state,'success');
  assert.equal(bare.identity.task,false);
  assert.equal(mdTrial().identity.project,true);
  const wrong=normal.replace('ENERGY','MD');
  for(const [flags,state] of [[{diskLimit:true},'disk-limit'],[{timeout:true},'timeout'],[{code:1},'interrupted']])
    assert.equal(trialOutcome('ENERGY',{trial:{text:wrong,code:0,...flags}}).state,state);
  assert.equal(trial(wrong.replace('run converged','run NOT converged')).state,'scf-failed');
});

test('CP2K · short MD rejects off-grid times even when step lines are omitted or print precision is low',()=>{
  const bare=mdLog.replace(/ MD\| Step number \d+\r\n/g,'');
  assert.equal(mdTrial(bare).state,'success');
  assert.equal(mdTrial(bare.replace('[fs] 1.000','[fs] 3.000')).issue?.reason,'time');
  assert.equal(mdTrial(bare.replace('[fs] 1.000','[fs] 0.850')).issue?.reason,'time');
  assert.equal(mdTrial(mdLog.replace('0.500000','0.5'),tracks(two),{dt:.51}).issue?.reason,'timestep');
  assert.equal(mdTrial(mdLog.replace('0.500000','0.5'),tracks(two),{dt:.5}).state,'success');
  const rounded=mdLog.replace('0.500000','0.333333').replace('0.500','0.333').replace('1.000','0.667');
  assert.equal(mdTrial(rounded,tracks(xyz(1,'0.333')+xyz(2,'0.667')),{dt:1/3}).state,'success');
});

test('CP2K · short MD compares every reported step and time, allowing sparse print intervals',()=>{
  for(const [before,after,reason] of [
    ['steps 2','steps 3','step-count'],['steps 2','steps 2xyz','step-count'],
    ['number 1','number 1oops','step'],['number 1','number 2','step'],
    ['number 2','number 4','step'],['0.500000','0.600000','timestep'],
    ['0.500000','nan','timestep'],['[fs] 0.500\r','[fs] 0.700\r','time'],
    ['[fs] 1.000','[fs] 1.900','time']
  ]){
    const r=mdTrial(mdLog.replace(before,after));
    assert.equal(r.state,'mismatch',before+' -> '+after);
    assert.equal(r.issue.reason,reason);
    assert.ok(r.issue.line>0);
  }
  assert.equal(mdTrial(mdLog.replace(/ MD\| Step number 1\r\n MD\| Time \[fs\] 0.500\r\n/,'')).state,'success');
  const wrong=two.replace('0.500','0.400');
  assert.equal(mdTrial(undefined,tracks(wrong)).issue.reason,'time');
  assert.equal(mdTrial(undefined,tracks(two,wrong)).state,'incomplete');
  for(const changed of ['0.000','0.500xxx','0.500, time = 0.9','NaN','-0.500','1.000'])
    assert.equal(mdTrial(undefined,tracks(two.replace('0.500',changed))).state,'incomplete',changed);
  assert.equal(mdTrial(undefined,tracks(two.replace('i = 1','i = 1junk'))).state,'incomplete');
  assert.equal(mdTrial(undefined,tracks(two.replace('0.500','5.00D-01'))).state,'success');
});

test('CP2K · a prepared run cannot certify missing provenance or recycle its totals',async()=>{
  const p=await input(md);
  const text=mdLog.replace(' GLOBAL| Project name WBPROBE\r\n','');
  const bare=mdTrial(text);
  assert.equal(bare.state,'unverified-trial');
  assert.equal(bare.identity.project,false);
  assert.deepEqual(bare.energies,[-3.5,-3.5]);
  assert.equal(mdTrial(mdLog.replace(' GLOBAL| Run type    MD\r\n','')).state,'unverified-trial');
  assert.equal(layeredCheck(p,null,null,bare).at(-1).verified,false);
  assert.equal(layeredCheck(p,null,null,trial(log(total))).at(-1).verified,false);
  assert.equal(layeredCheck(p,null,null,mdTrial()).at(-1).verified,true);
  const log2=mdLog.replace('WBPROBE','OTHER\r\n GLOBAL| Project name WBPROBE');
  assert.equal(mdTrial(log2).issue.reason,'project');
  assert.equal(mdTrial(log2).identity.project,false);
  assert.equal(mdTrial(mdLog.replace('steps 2','steps 1\r\n MD_PAR| Number of time steps 2')).issue.reason,'step-count');
  assert.equal(mdTrial(mdLog.replace('0.500000','0.500000x')).issue.reason,'timestep');
  assert.equal(mdTrial(mdLog,tracks(two),{dt:.50000001}).state,'success');
});

test('CP2K · prepared trial retains the intended timestep in fs, ps and as',async()=>{
  for(const ticks of ['0.5','[fs] 0.5','[ps] 5.0D-4','[as] 500']){
    const project=await input(md.replace('[fs] 0.5',ticks)),copy=await trialDraft(project,'MD',2);
    const response=await runTarget(async()=>({target:'wsl',trial:{code:0,text:mdLog}}),{mode:'wsl'},'trial',copy,{seconds:15});
    assert.deepEqual(response.expected,{task:'MD',project:'WBPROBE',steps:2,dt:.5,elements:['O','H','H']});
  }
});
