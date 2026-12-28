import test from 'node:test';
import {plotChoices,studyTableNames} from '../web/structure/potential-research-plots.mjs';
import {chartOptions,primaryCurve} from '../web/structure/potential-curves.mjs';
import {tableLines} from '../web/structure/potential-data-view.mjs';
import {potentialReport} from '../web/structure/potential-report.mjs';
import assert from 'node:assert/strict';
import {run,settings} from '../web/structure/potential-reference.mjs';
import {methods,methodSettings,runStudy} from '../web/structure/potential-research.mjs';
import {potentials,pressureFactor} from '../web/structure/energy-calculator.mjs';
import {resultFromRun,resultArchive,openResult} from '../web/structure/potential-results.mjs';

const cube=x=>[[x,0,0],[0,x,0],[0,0,x]],model='nep89';
const frame=(x=0)=>({units:'angstrom',cell:cube(5),pbc:[true,true,true],atoms:[{id:1,element:'Si',position:[x,0,0]}]});
const near=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b);
const evaluate=async(f,{model:id})=>{
  const x=f.atoms[0].position[0],offset=id==='nep89'?0:id==='mattersim'?1:2;
  return {frame:f,modelId:id,model:potentials[id].name,modelDigest:potentials[id].digest,
    forces:f.atoms.map(()=>[2,offset*x,0]),energy:3*x+offset*(100+x),stress:cube(-1/pressureFactor),
    pressure:1,volume:125,warnings:[]};
};
const base=frame(),setup=(task,data,opts={})=>methodSettings(base,{model,task,verified:true,...opts},{data});
async function check(task,data,opts={}){
  const s=setup(task,data,opts),r=await runStudy(base,s,{evaluate});
  const p=resultFromRun(r,base),result=await openResult(await resultArchive(p));
  assert.ok(!('payload' in result.settings));
  assert.match(result.settings.dataDigest,/^[\da-f]{64}$/);
  return {...result,t:Object.fromEntries(Object.entries(result.tables).map(([k,v])=>[k,v.rows]))};
}
const sample=(x,force,group='source1',extra='')=>[
  '1','Lattice="5 0 0 0 5 0 0 0 5" Properties=species:S:1:pos:R:3:forces:R:3 config_type="'+group+'" '+extra,
  ['Si',x,0,0,force,0,0].join(' ')].join('\n');
test('model comparison is a fresh calculation with three independent energy zeros and correct site and frame indices',async()=>{
  const packet={id:'input-segment',segments:[{start:0,count:1},{start:1,count:3}],rows:[0,1,2,3].map(x=>({frame:frame(x),energy:9e8}))};
  const s=settings(base,{model,task:'modelSpread',segment:2,third:'ms5',stride:2},{packet});
  const p=resultFromRun(await run(base,s,{evaluate}),base);
  assert.deepEqual(p.segments.map(r=>r.count),[2,2,2]);
  const {review_rank:r,review_sites:sites,review_models:detail}=p.tables;
  assert.equal(r.rows[0][0],1);assert.equal(r.rows[0][7],6);assert.equal(r.rows[0][10],4);
  assert.equal(r.rows[0][11],null);
  assert.deepEqual(detail.rows.map(row=>row[6]),[0,0,0,6,8,10]);
  assert.deepEqual(sites.rows[1].slice(-2),[1,3]);
  assert.equal(p.settings.packetId,packet.id);
  assert.ok(p.rows[0].warnings.includes('ref_unverified'));
});
test('independent force labels catch shared bias, false alarms, misses, and support virial sign',async()=>{
  const v=125/pressureFactor,tensor=cube(v).flat().join(' ');
  const data=[sample(0,1,'training','energy=2 virial="'+tensor+'" pressure_GPa=1'),
    sample(1,2,'training','energy=5'),sample(0,2,'private:/a'),sample(1,1,'private:/a')].join('\n');
  const p=await check('modelCalibration',data,{holdoutGroup:'private:/a'});
  assert.ok(!JSON.stringify(p).includes('private:/a'));
  assert.deepEqual(p.t.review_groups,[[1,0,2,0,1,1,0,0,0],[2,1,2,1,0,0,1,1,1]]);
  near(p.t.review_models[0].at(-1),0);near(p.t.review_models.find(r=>r[0]===1)[8],0);
  assert.equal(p.t.review_models.find(r=>r[0]===2)[8],null);
  assert.equal(p.t.review_rank.find(row=>row[1]===1)[14],1);
  assert.equal(p.t.review_rank.find(row=>row[1]===2)[15],1);
  assert.equal(p.t.review_rank.find(row=>row[1]===3)[14],0);
});
test('a reference with one missing energy cannot shift the group baseline',async()=>{
  const p=await check('modelCalibration',[sample(0,1),sample(1,2,'source1','energy=4')].join('\n'));
  assert.ok(p.t.review_models.every(r=>r[8]===null));
  assert.ok(p.rows[0].warnings.includes('ref_baseline'));
});
test('reject duplicate selections, malformed labels, reversed sign and partially held groups before first evaluation',async()=>{
  assert.ok(methods.modelCalibration);
  assert.throws(()=>setup('modelCalibration','x',{partner:model}));
  assert.throws(()=>setup('modelCalibration','x',{verified:false}));
  assert.throws(()=>setup('electronicDos','[]',{upper:-8}));
  const a=sample(1,2);
  const mixed=[a,sample(2,3,'ref'),sample(3,4,'ref')].join('\n');
  let calls=0;
  for(const [raw,opts] of [[a+'\n3'],[a.replace('forces','velocity')],[a+'?'],[sample(1,2,'A','force_units=hartree')],
    [sample(1,2,'A','stress="1 0 0 0 1 0 0 0 1" pressure_GPa=1')],[sample(1,2,'A','energy=2 energy=1')],
    [mixed,{holdoutGroup:'ref',take:2}],[mixed,{holdoutGroup:'missing'}],[mixed,{skip:4}]]){
    await assert.rejects(run(base,setup('modelCalibration',raw,opts),{evaluate:()=>{calls++;throw Error();}}));
  }
  assert.equal(calls,0);
});
const discrete={T:300,Te:0,EF:5,electrons:2,states:[[4,2,1],[6,2,0]]};
test('thermal DOS aligns Fermi and common zeros, counts electrons, reports gaps only from resolved occupations',async()=>{
  const data=JSON.stringify([discrete,{...discrete,states:[[3,2,1],[7,2,0]]},{...discrete,T:600,Te:300,states:[[4,2,.9],[6,2,.1]]}]);
  const p=await check('electronicDos',data,{intervals:1000});
  assert.deepEqual(p.t.electronic_gaps[0].slice(0,4),[300,2,2,3]);
  near(p.t.electronic_gaps[0][4],Math.sqrt(2));
  assert.deepEqual(p.t.electronic_gaps[1],[600,1,0,null,null]);
  near(p.t.electronic_dos.slice(0,1001).reduce((a,r)=>a+r[2]*.01,0),4);
  assert.ok(p.rows[0].warnings.includes('ref_fractional'));
  const common=await check('electronicDos',JSON.stringify([{...discrete,zero:4}]),{alignment:'common'});
  assert.deepEqual(common.t.electronic_snapshots[0].slice(-3),[0,2,2]);
  for(const d of [[],[null],['xyz'],[{...discrete,electrons:3}],[{...discrete,dos:[[0,0],[1,1]]}],
    [discrete,{...discrete,Te:700}]]){
    await assert.rejects(check('electronicDos',JSON.stringify(d)));
  }
});
test('incomplete DOS windows stay blank, exact endpoints included, DOS alone never implies a gap',async()=>{
  const a={T:300,Te:0,EF:.2,electrons:2,dos:[[.1,2],[.3,4]]};
  const p=await check('electronicDos',JSON.stringify([a,{...a,dos:[[.2,6],[.3,6]]}]),{intervals:8,lower:-.1,upper:.1});
  assert.deepEqual(p.t.electronic_dos[0].slice(2),[null,null,1,2]);
  near(p.t.electronic_dos[4][2],4.5);near(p.t.electronic_dos[8][2],5);
  assert.equal(p.t.electronic_gaps[0][3],null);
  assert.ok(p.rows[0].warnings.includes('ref_coverage'));
});
const block=(kind,signal,n=256)=>['@ '+kind+' 300',...Array.from({length:n},(_,i)=>[i*2,...signal(Math.sin(Math.PI*i/8))].join(' '))].join('\n');
test('IR missing units and irregular time are rejected; fixed dipole is silent; monochromatic peak agrees with the sample clock',async()=>{
  const raw=block('dipole_D',v=>[v,0,0]),silent=block('dipole_D',()=>[5,-3,1]);
  const p=await check('opticalSpectra',raw+'\n'+silent,{window:'rect'});
  near(p.t.optical_peaks[0][6],31.25);
  assert.equal(p.t.optical_peaks[1][6],null);
  assert.ok(p.rows[0].warnings.includes('ref_silent'));
  for(const data of [raw.replace('dipole_D','alpha_A3'),raw.replace('\n4 ','\n4.2 '),raw.split('\n').slice(0,9).join('\n')])
    await assert.rejects(check('opticalSpectra',data));
});
test('Raman tensor correlation is invariant under 45° rotation; purely anisotropic depolarization is 3/4',async()=>{
  const a=block('alpha_A3',v=>[v,-v,0,0,0,0]),b=block('alpha_A3',v=>[0,0,0,v,0,0]);
  const p=await check('opticalSpectra',a+'\n'+b,{response:'raman',window:'rect'});
  const [x,y]=p.t.raman.filter(r=>r[2]===31.25);
  x.slice(2).forEach((v,i)=>near(v,y[i+2],1e-13));near(x[7]/x[6],.75);
  const iso=await check('opticalSpectra',block('alpha_A3',v=>[v,v,v,0,0,0]),{response:'raman',window:'rect'});
  assert.equal(iso.t.raman.find(r=>r[2]===31.25)[7],0);
});

test('research tasks have a matching default chart and both languages name each result table',()=>{
  assert.deepEqual(Object.keys(plotChoices).sort(),Object.keys(methods).sort());
  for(const [id,choices] of Object.entries(plotChoices)){
    assert.ok(choices.length,id);
    for(const name of choices){
      const [key,y]=name.split('.');
      if(y)assert.ok(studyTableNames[key]?.every(Boolean),id+' '+name);
      else{
        const record={rows:[{temperature:300,totalEnergy:5}],settings:{mode:id},segments:[{count:1}],tables:{}};
        assert.ok(chartOptions({tr:(_,en)=>en},record,{}).some(o=>o.key===name),id+' '+name);
      }
    }
  }
});
test('temperature series do not bridge missing samples, and an offline report keeps its secondary chart',async()=>{
  const tr=(_,en)=>en;
  const p=await check('electronicDos',JSON.stringify([discrete,{...discrete,T:500}]),{intervals:16});
  const opts=chartOptions({tr},p,p.tables);
  const opt=opts.find(o=>o.key===primaryCurve(p,opts));
  assert.equal(opt.metric,'electronic_dos.states_per_eV');
  const t=structuredClone(p.tables.electronic_dos);
  t.rows[6][opt.y]=null;
  const lines=tableLines(t,opt,tr);
  assert.deepEqual(lines.map(l=>[l.label,l.y.length]),[['300 K',6],['300 K',10],['500 K',17]]);
  const html=potentialReport(p,{english:true});
  assert.match(html,/Electronic DOS/);assert.match(html,/Mean gap/);
  assert.ok((html.match(/<svg/g)??[]).length>=2);
  assert.doesNotMatch(html,/<script|NaN|undefined/i);
});
