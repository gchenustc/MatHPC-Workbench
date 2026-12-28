import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {calculate,potentials,pressureFactor} from '../web/structure/energy-calculator.mjs';
import {checkCustom,decodeCustom,loadCustom} from '../web/structure/potential-custom.mjs';
import {pairExample} from '../web/structure/potential-pair.mjs';
import {useCustomSources} from '../web/structure/potential-files.mjs';
import {sourceFor,sources} from '../web/structure/potential-sources.mjs';
import {modelReason} from '../web/structure/potential-model-match.mjs';
import {presets,runCalculator} from '../web/structure/energy-plan.mjs';
import {openResult,resultArchive,resultFromRun} from '../web/structure/potential-results.mjs';
import {compatibleRevision} from '../web/structure/potential-workflow.mjs';

const text=x=>new TextEncoder().encode(typeof x==='string'?x:JSON.stringify(x));
const read=x=>decodeCustom(text(x));
const near=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol,[a,b,tol].join(' / '));
const frame=(element,r=3.5)=>({units:'angstrom',pbc:[false,false,false],atoms:[0,r].map(x=>({element,position:[x,0,0]}))});
const pair=family=>pairExample(family);
async function fixtures(t,params){
  const dir=await mkdtemp(join(tmpdir(),'rdt-local-')),previous=process.env.RDT_MODEL_FIXTURES,files=[];
  process.env.RDT_MODEL_FIXTURES=dir;
  t.after(async()=>{
    if(previous===undefined)delete process.env.RDT_MODEL_FIXTURES;else process.env.RDT_MODEL_FIXTURES=previous;
    await useCustomSources([]);
    for(const file of files)await unlink(file);
    await rmdir(dir);
  });
  const catalogue=[];
  for(const p of params){
    const {source}=await read(p),file=join(dir,source.id+'.dat');
    files.push(file);await writeFile(file,text(p));catalogue.push(source);
  }
  await useCustomSources(catalogue);
  return catalogue;
}

test('force-shifted LJ and Morse independently calculated dimers, both signs and endpoints',async t=>{
  const [lj,morse]=await fixtures(t,[pair('lj'),pair('morse')]);
  for(const [source,sym,u,force] of [[lj,'Ar',-.004768404936,.040521165847],[morse,'Cu',-.088556307645,-.111417015775]]){
    const model=source.id,f=frame(sym),result=await calculate(f,{model});
    near(result.energy,u);near(result.forces[1][0],force);near(result.forces[0][0],-force);
    near(result.energies[0],u/2);near(result.energies[1],u/2);
    for(const dr of [-1e-6,0,1e-6]){
      const end=await calculate(frame(sym,source.cutoff+dr),{model});
      near(end.energy,0);near(end.maxForce,0,1e-7);
    }
    assert.ok(!Object.hasOwn(sources,model));assert.throws(()=>sourceFor(model));
    assert.equal(modelReason(model,f),null);assert.ok(modelReason(model,frame('Ne')));
    assert.ok(modelReason(model,f,{task:'magnetic'}));
    assert.ok(modelReason(model,f,{charge:1}));
    assert.equal(result.modelDigest,source.sha256);
    assert.equal(result.modelTag,source.tag);
  }
});

test('self-image pressure is the strain derivative and isolated atoms have no pair self-energy',async t=>{
  const [{id:model}]=await fixtures(t,[pair('lj')]);
  const compute=a=>calculate({units:'angstrom',cell:[[a,0,0],[0,a,0],[0,0,a]],pbc:[true,true,true],
    atoms:[{element:'Ar',position:[0,0,0]}]},{model});
  const a=5.1,h=1e-5,p=await compute(a),plus=await compute(a+h),minus=await compute(a-h);
  near(p.pressure,-pressureFactor*(plus.energy-minus.energy)/(6*h*a*a),1e-7);
  near(p.maxForce,0);assert.notEqual(p.energy,0);near((await compute(12)).energy,0);
});

test('revisions coexist, ordered cross pairs work, missing model leaves archives readable but not restartable',async t=>{
  const one=pair('lj'),two=structuredClone(one);
  two.pairs[0].epsilon*=2;
  const mixed=structuredClone(one);
  mixed.pairs.push({elements:['Cu','Ar'],sigma:3.4,epsilon:.0103},{elements:['Cu','Cu'],sigma:3.2,epsilon:.006});
  const [d1,d2,d3]=await fixtures(t,[one,two,mixed]);
  assert.notEqual(d1.id,d2.id);assert.notEqual(potentials[d1.id].name,potentials[d2.id].name);
  const f=frame('Ar'),a=await calculate(f,{model:d1.id}),b=await calculate(f,{model:d2.id});
  near(b.energy,2*a.energy);
  const cross=frame('Ar');cross.atoms[0].element='Cu';near((await calculate(cross,{model:d3.id})).energy,a.energy);
  const run=await runCalculator(f,{...presets.quick,model:'both',firstModel:d1.id,secondModel:d2.id});
  const packet=resultFromRun(run,f),archive=new Uint8Array(await (await resultArchive(packet)).arrayBuffer());
  await useCustomSources([]);
  assert.deepEqual((await openResult(archive)).models,packet.models);
  assert.ok(!compatibleRevision(packet.models[0]));
  await assert.rejects(calculate(f,{model:d1.id}));
  await useCustomSources([d2,d1]);assert.ok(compatibleRevision(packet.models[0]));
  await assert.rejects(loadCustom({...d1,cutoff:11}),/索引/);
  await writeFile(join(process.env.RDT_MODEL_FIXTURES,d1.id+'.dat'),text(two));
  await assert.rejects(loadCustom(d1),/版本/);
});

test('reject unexpected text, units, fields, escaped duplicate keys, inconsistent pairs and invalid ranges before registration',async()=>{
  const lj=pair('lj'),p=lj.pairs[0];
  for(const x of ['#!/bin/bash','null','{"oops":',JSON.stringify(lj).replace('{','{"\\u006eame":"hidden",'),
    {...lj,name:'<script>'},{...lj,version:'../path'},{...lj,source:'eval()'},{...lj,units:{energy:'kJ/mol',length:'angstrom'}},
    {...lj,smoothing:'none'},{...lj,cutoff:.3},{...lj,pairs:[{...p,epsilon:-1}]},{...lj,pairs:[{...p,sigma:20}]},
    {...lj,pairs:[{...p,elements:['Ar','Cu']}]},{...lj,pairs:[{...p,elements:['X','X']}]},{...lj,pairs:[p,p]},
    {...lj,pairs:[{...p,epsilon:'1'}]},{...lj,pairs:[{...p,alpha:2}]}])await assert.rejects(read(x),e=>e.code==='custom-model');
  await assert.rejects(decodeCustom(new Uint8Array([0xff,0x80])),/UTF-8/);
  await assert.rejects(decodeCustom(new ArrayBuffer(0)));
  await assert.rejects(decodeCustom(new ArrayBuffer(16*1024*1024+1)));
});

test('disposable worker check compares the production energy and force before accepting bytes',async t=>{
  t.after(()=>useCustomSources([]));
  const source=pair('lj'),file=new Blob([text(source)]),progress=[];
  await assert.rejects(checkCustom(file,undefined,'local-'+'0'.repeat(32)),/版本/);
  const receipt=await checkCustom(file,v=>progress.push(v));
  assert.equal(receipt.sha256,(await read(source)).source.sha256);
  assert.ok(receipt.residual<1e-7);assert.equal(progress.at(-1),1);
});
