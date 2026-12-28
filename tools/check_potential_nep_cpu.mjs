// Optional independent check. Build tests/api/driver.cpp from
// https://github.com/brucefan1983/NEP_CPU and pass its executable and tests/api/data.
// With g++ in the NEP_CPU checkout, compile with -std=c++17 -O2 -I src and link
// src/{nep_model_file,nep,ewald_nep,neighbor_nep}.cpp. No runtime dependency.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {decodeCustom} from '../web/structure/potential-custom.mjs';
import {useCustomSources} from '../web/structure/potential-files.mjs';
import {calculate} from '../web/structure/energy-calculator.mjs';

const [driver,data]=process.argv.slice(2);
assert(driver&&data,'node tools/check_potential_nep_cpu.mjs <NEP_CPU test driver> <tests/api/data>');
function fixture(name,sha){
  const text=readFileSync(join(data,name,'nep.txt'),'utf8').replace(/\r\n/g,'\n');
  assert.equal(createHash('sha256').update(text).digest('hex'),sha,'Unexpected NEP_CPU fixture '+name);
  return text;
}
const carbon=fixture('dftd3','97ae2010f2130aa85efbbc3867df651838a5115d7f2909fe172a61c7a299183b');
const binary=fixture('nep','9861ded33fd716ae5e1c7b620486e4ffa6825f352c28a07ce6f5f019b82987d1');
// Deliberately perturb the input metadata to check the algebra, not accuracy.
// "full" on a model of type nep is plain NEP, with no D3 correction.
const models=[['C',carbon],['Te-Pb',binary],['Te-Pb-shift',binary.replace('energy_reference 0 0','energy_reference 1.25 -0.75')]];
for(const order of [1,2,3,4]){
  models.push(['Te-Pb-ZBL-'+order,binary.replace('cutoff 8 4 74 10','cutoff 8 4 7 3.75 74 10\nsmooth_cutoff '+order+'\nzbl 1 2')]);
}
const inputs=[
  {cell:[[8,0,0],[0,8,0],[0,0,8]],xyz:[[.35,.3,.1],[1.9,.3,.5],[2.65,2.23,.7],[3.3,1.34,2.75]]},
  {cell:[[6.2,.2,.1],[1.5,6.3,-.3],[-.8,1.7,6.7]],xyz:[[.21,.17,.19],[5.54,.4,.21],[2.65,2.23,.7],[3.3,1.34,2.75],[3.1,4.88,2.16]]},
  {cell:[[10,0,0],[.5,9,0],[0,1,10]],xyz:[[.1,.3,.5],[2.8,1.4,1.1],[4.8,3.4,2.1],[1.3,4.5,3.5],[6,6,5],[8,8,8]]}
];
const work=mkdtempSync(join(tmpdir(),'mathpc-nep-'));
const modelFile=join(work,'nep.txt'),input=join(work,'input.dat'),output=join(work,'reference.jsonl');
const peaks={energy_eV:0,site_eV:0,force_eV_A:0,stress_eV_A3:0};
let samples=0;
const fixtures=[];
process.env.RDT_MODEL_FIXTURES=work;
function check(actual,expected,key,label){
  assert.equal(actual.length,expected.length);
  for(let i=0;i<actual.length;i++){
    const diff=Math.abs(actual[i]-expected[i]);
    assert(diff<=2e-9*Math.max(1,Math.abs(expected[i])),[label,key,i,actual[i],expected[i]].join(' '));
    peaks[key]=Math.max(peaks[key],diff);
  }
}
try{
  for(const [name,text] of models){
    const {source}=await decodeCustom(new TextEncoder().encode(text)),{id}=source;
    const local=join(work,id+'.dat');
    fixtures.push(local);
    writeFileSync(local,text);
    await useCustomSources([source]);
    const frames=inputs.map(({cell,xyz})=>({units:'angstrom',pbc:[true,true,true],cell,atoms:xyz.map((position,i)=>({
      element:source.elements[i%source.elements.length],position
    }))}));
    writeFileSync(modelFile,text);
    writeFileSync(input,frames.map(({atoms,cell})=>[
      'full',atoms.length,...[0,1,2].flatMap(j=>cell.map(v=>v[j])),
      ...atoms.flatMap(a=>[source.elements.indexOf(a.element),...a.position])
    ].join(' ')).join('\n')+'\n');
    execFileSync(resolve(driver),[modelFile,input,output,'1'],{cwd:work,windowsHide:true,timeout:30000});
    const ref=readFileSync(output,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));
    assert.equal(ref.length,frames.length);
    for(const [i,frame] of frames.entries()){
      const result=await calculate(frame,{model:id}),target=ref[i],label=name+' #'+(i+1);
      check([result.energy],[target.total_energy],'energy_eV',label);
      check(result.energies,target.energy.flat(),'site_eV',label);
      check(result.forces.flat(),target.force.flat(),'force_eV_A',label);
      const stress=target.virial[0].map((_,k)=>-target.virial.reduce((s,v)=>s+v[k],0)/result.volume);
      check(result.stress.flat(),stress,'stress_eV_A3',label);
      samples++;
    }
    console.log(name,frames.length,'matched');
  }
  console.log({samples,maximumAbsoluteErrors:peaks});
}finally{
  for(const path of [modelFile,input,output,...fixtures]){
    try{unlinkSync(path);}catch(error){if(error.code!=='ENOENT')throw error;}
  }
  rmdirSync(work);
}
