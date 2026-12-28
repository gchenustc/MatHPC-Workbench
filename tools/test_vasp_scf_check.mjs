import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseOutcar} from '../web/structure/vasp-output.mjs';
import {auditScf} from '../web/structure/output-audit-scf.mjs';
import {auditFrame} from '../web/structure/output-audit-frame.mjs';
import {confirmedBlock,ediffSetting,scfChange} from '../web/structure/vasp-scf-check.mjs';

const fixture=name=>readFileSync(new URL('./fixtures/wb30-h2-'+name+'.txt',import.meta.url),'utf8');
const cp=fixture('force'),out=fixture('outcar');
const marker='aborting loop because EDIFF is reached';
const change=pair=>'total energy-change (2. order) : '+pair;
const iteration=n=>'----- Iteration 1( '+n+') -----';
const sample=(delta,ediff='1D-7',max=1)=>out.replace(marker,[
  'NELM = '+max+'; EDIFFG = -0.02; EDIFF = '+ediff,iteration(1),'free energy TOTEN = -3.00 eV',
  ...delta?[change(delta)]:[],marker
].join('\n'))+'\n FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)\n free energy TOTEN = -3.00 eV\n LOOP+: cpu time 1.0\n';
async function converged(text){
  const data=Buffer.from(text);
  const {records}=await parseOutcar({size:data.length,read:async(start,n)=>data.subarray(start,start+n)});
  assert.equal(records.length,1);
  return records[0].scfConverged;
}

test('OUTCAR at NELM requires both absolute changes below EDIFF, including a misleading VASP 5.4.4 exit message',async()=>{
  for(const [pair,expected] of [
    ['0.4329563E+01  (-0.2772145E+03)',false],['1.0e-8 ( -2.0E-7 )',false],
    ['-1.0D-7 (1.0d-9)',false],['-1.0D-8 (1.0d-9)',true],['0 (0)',true],
    ['*** ( 0 )',false],['1e-8',false],['',false]
  ]){
    const text=sample(pair);
    assert.equal(await converged(text),expected,pair);
    assert.equal(auditScf(text).cycles[0].status,expected?'converged':'limit',pair);
    if(expected)assert.doesNotThrow(()=>auditFrame(cp,text));
    else assert.throws(()=>auditFrame(cp,text),/EDIFF/,pair);
  }
});

test('fixed iteration, invalid tolerance and a fresh iteration never inherit an earlier positive marker',async()=>{
  for(const tolerance of ['0','-1e-5','NaN','1e999']){
    const text=sample('0 (0)',tolerance,10);
    assert.equal(await converged(text),false,tolerance);
    assert.notEqual(auditScf(text).cycles[0].status,'converged');
    assert.throws(()=>auditFrame(cp,text),/EDIFF/);
  }
  const first=sample('1e-10 (1e-10)','1e-6',2);
  for(const text of [first.replace('EDIFF = 1e-6','EDIFF = 1e-6; EDIFF = 1e-7'),
      first.replace(marker,'aborting loop because NELM was reached\n'+marker),
      first.replace(marker,marker+'\nThe electronic self-consistency was not achieved')]){
    assert.equal(await converged(text),false);
    assert.notEqual(auditScf(text).cycles[0].status,'converged');
    assert.throws(()=>auditFrame(cp,text),/EDIFF/);
  }
  for(const second of [iteration(2),iteration(2)+'\n'+marker,iteration(2)+'\n'+change('1e-8 (2e-7)')]){
    const text=first.replace(marker,marker+'\n'+second);
    assert.equal(await converged(text),false);
    assert.notEqual(auditScf(text).cycles[0].status,'converged');
    assert.throws(()=>auditFrame(cp,text),/EDIFF/);
  }
});

test('short log excerpts keep uncontradicted markers but do not treat missing changes at the limit as success',()=>{
  assert.equal(ediffSetting('EDIFFG = -0.02'),undefined);
  assert.deepEqual(scfChange(change('+.1D-8 ( -.2e-8 )')),[1e-9,-2e-9]);
  assert.equal(confirmedBlock([iteration(1),marker],'NELM = 60'),true);
  assert.equal(confirmedBlock([iteration(1),marker],'NELM = 1'),false);
  assert.equal(confirmedBlock([iteration(1),change('0 (0)'),marker],'NELM = 1; EDIFF=1e-6; EDIFF=1e-7'),false);
  assert.equal(confirmedBlock([iteration(2),change('0 (0)'),marker],'NELM = 1; EDIFF=1e-6'),false);
});
