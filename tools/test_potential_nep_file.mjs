import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readNep} from '../web/structure/potential-nep-file.mjs';
import {checkCustom,decodeCustom} from '../web/structure/potential-custom.mjs';
import {customProfile} from '../web/structure/potential-custom-view.mjs';
import {useCustomSources} from '../web/structure/potential-files.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {calculate} from '../web/structure/energy-calculator.mjs';
import {loadNEP89,supported} from '../web/structure/nep89.mjs';

const near=(a,b,tol=2e-9)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),[a,b,tol].join(' / '));
// Unequal radial and angular strides, two different center networks, four
// directed element pairs. Build both layouts directly from the same numbers.
function synthetic({old=false,zbl=false,smooth=1,order=3,cubic=2,quartic=1}={}){
  const features=2+(order+Number(!!cubic)+quartic)*3;
  const seq=(n,offset=0)=>Array.from({length:n},(_,i)=>.31*Math.sin((i+offset+1)*.47));
  const weights=seq(2*4*(features+2)+1);
  for(const width of [2*4,3*2]){
    const entries=Array.from({length:4},(_,i)=>seq(width,7*i+width));
    weights.push(...(old?entries[0].flatMap((_,i)=>entries.map(pair=>pair[i])):entries.flat()));
  }
  const scales=seq(features,11).map(x=>1+x);
  return [old?(zbl?'nep4_zbl':'nep4')+' 2 C Si':'nep 2 C Si\nformat_version 1\nmodel nep',
    zbl?'zbl 1 2':'','cutoff 5 4 60 40','n_max 1 2','basis_size 3 1',
    'l_max '+[order,cubic,quartic].join(' '),'ANN 4 0',
    old?'':'smooth_cutoff '+smooth+'\nenergy_reference 0 0\n@ parameters '+weights.length,
    weights.join('\n'),old?'':'@ q_scaler '+features,scales.join('\n')].filter(Boolean).join('\n')+'\n';
}
const fixture={units:'angstrom',cell:[[5.3,.3,0],[.2,5,.4],[.7,.3,5.4]],pbc:[true,true,true],
  atoms:[[.33,.18,.1],[1.87,.4,.72],[2.55,2.47,1],[3.54,.21,1.95]].map((position,i)=>({element:i%2?'Si':'C',position}))};
async function install(t,texts){
  const previous=process.env.RDT_MODEL_FIXTURES;
  const dir=await mkdtemp(join(tmpdir(),'mathpc-nep-test-')),files=[],catalog=[];
  t.after(async()=>{
    if(previous===undefined)delete process.env.RDT_MODEL_FIXTURES;else process.env.RDT_MODEL_FIXTURES=previous;
    await useCustomSources([]);
    for(const f of files)await unlink(f);
    await rmdir(dir);
  });
  for(const text of texts){
    const raw=new TextEncoder().encode(text),{source}=await decodeCustom(raw);
    const file=join(dir,source.id+'.dat');
    await writeFile(file,raw,{flag:'wx'});files.push(file);catalog.push(source);
  }
  process.env.RDT_MODEL_FIXTURES=dir;
  await useCustomSources(catalog);
  return catalog.map(s=>s.id);
}
test('NEP file layouts agree on energies, forces and stress for a mixed periodic cell',async t=>{
  const inputs=[];
  for(const settings of [{order:2,cubic:0,quartic:0},{order:3,cubic:2,quartic:0},{order:4,cubic:0,quartic:1},{zbl:true}]){
    for(const old of [false,true])inputs.push(synthetic({...settings,old}));
  }
  const ids=await install(t,inputs);
  for(let k=0;k<ids.length;k+=2){
    const a=await calculate(fixture,{model:ids[k]}),b=await calculate(fixture,{model:ids[k+1]});
    assert.notEqual(a.modelDigest,b.modelDigest);
    for(const key of ['energy','energies','forces','stress','pressure'])assert.deepEqual(a[key],b[key]);
    assert.ok(a.maxForce>1e-7);
  }
});
test('NEP forces follow energy derivatives with ZBL and all cutoff orders',async t=>{
  for(const model of await install(t,[1,2,3,4].map(smooth=>synthetic({smooth,zbl:true})))){
    const result=await calculate(fixture,{model});
    const h=1e-5;
    for(const [i,j] of [[0,0],[1,1],[2,2],[3,0]]){
      const trial=async dx=>{
        const f=structuredClone(fixture);f.atoms[i].position[j]+=dx;
        return (await calculate(f,{model})).energy;
      };
      near(result.forces[i][j],(await trial(-h)-await trial(h))/(2*h),2e-7);
    }
    near(Math.hypot(...result.netForce),0);
  }
});
test('a per-element energy reference shifts the origin only and cannot make a new model more stable',async t=>{
  const base=synthetic(),shift=base.replace('energy_reference 0 0','energy_reference 8 -3');
  const [a,b]=await install(t,[base,shift]);
  const A=await calculate(fixture,{model:a}),B=await calculate(fixture,{model:b});
  near(B.energy-A.energy,10);
  assert.deepEqual(A.forces,B.forces);
  assert.deepEqual(A.stress,B.stress);
  const bad=structuredClone(fixture);bad.atoms[1].element='N';
  await assert.rejects(calculate(bad,{model:a}),/N/);
  assert.match(customProfile((await decodeCustom(new TextEncoder().encode(base))).source).system[0],/format_version 1/);
});
test('reject unknown fields, broken dimensions, malformed numbers and unsupported model families',()=>{
  const good=synthetic();
  const wrong=[
    ['nep 2 C Si','nep 2 C C'],['nep 2 C Si','nep 2 C Xx'],['nep 2 C Si','nep 3 C Si'],
    ['format_version 1','format_version 2'],['model nep','model qnep1'],['model nep','model nep_spin'],
    ['model nep','model dipole'],['model nep','model nep\nmodel nep'],['model nep','model nep\ninclude other.txt'],
    ['energy_reference 0 0','energy_reference 0'],['energy_reference 0 0','energy_reference 1e400 0'],
    ['cutoff 5 4','cutoff 3 4'],['smooth_cutoff 1','smooth_cutoff 5'],['basis_size 3','basis_size 3.1'],
    ['ANN 4 0','ANN 4 8'],['ANN 4 0','ANN 4 0\nzbl 0 0'],['ANN 4 0','ANN 4 0\nzbl 1 4.1'],
    ['l_max 3 2 1','l_max 5 2 1'],['l_max 3 2 1','l_max 3 2 1 1'],['l_max 3 2 1','l_max 3 1 1'],
    ['@ parameters','@ parameters 13\nNaN\n'],['@ parameters','@ q_scaler'],['@ q_scaler 17','@ q_scaler 18'],
    ['@ q_scaler 17','@ q_scaler 999999999'],['n_max 1 2','n_max 1 3']
  ];
  for(const [key,value] of wrong){
    assert.ok(good.includes(key),key);
    assert.throws(()=>readNep(good.replace(key,value)),{code:'custom-model'},value);
  }
  const legacy=synthetic({old:true});
  for(const f of [legacy+'5',legacy.trim().split('\n').slice(0,-1).join('\n'),good+'@ extra 1\n0',good+'2\n',good.slice(0,-30)]){
    assert.throws(()=>readNep(f),{code:'custom-model'});
  }
  const lines=good.replace(/\n/g,' # ok\r\n');
  assert.deepEqual(readNep(lines).weights,readNep(good).weights);
});
test('full legacy NEP4_ZBL text round-trips the pinned 89-element model at original precision',async t=>{
  const w=await loadNEP89(),header='nep4_zbl 89 '+supported.join(' ')+'\nzbl 1 2\ncutoff 6 5 274 158\nn_max 4 4\nbasis_size 8 8\nl_max 4 2 1\nANN 80 0\n';
  const blocks=[header];
  for(let k=0;k<w.length;k+=4096)blocks.push(Array.from(w.subarray(k,k+4096),x=>x.toExponential(7)).join('\n')+'\n');
  const reference=await calculate(checkFrame('nep89'),{model:'nep89'});
  t.after(()=>useCustomSources([]));
  const result=await checkCustom(new Blob(blocks));
  assert.equal(result.source.elements.length,89);
  assert.equal(result.source.family,'nep4_zbl');
  const local=await calculate(checkFrame('nep89'),{model:result.id});
  for(const key of ['energy','forces','stress','pressure'])assert.deepEqual(local[key],reference[key]);
});
