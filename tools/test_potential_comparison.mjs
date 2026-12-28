import {test} from 'node:test';
import {relativeEnergies,relativeTable,staticEnergySets} from '../web/structure/potential-comparison-energy.mjs';
import assert from 'node:assert/strict';
import {createQueue} from '../web/structure/potential-queue.mjs';
import {runPotentialTask} from '../web/structure/potential-engine.mjs';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {readTask} from '../web/structure/potential-tasks.mjs';
import {summarizeComparison,forceRms,prepareComparison} from '../web/structure/potential-comparison.mjs';
import {comparisonArchive,openResultOrComparison,openResultOrComparisonFolder,writeComparisonFolder,
  saveComparison} from '../web/structure/potential-comparison-output.mjs';
import {openResult,resultDigest,resultArchive,resultDat,resultTables} from '../web/structure/potential-results.mjs';
import {batchArchive,readStoredArchive} from '../web/structure/batch.mjs';
import {overlayData} from '../web/structure/potential-comparison-traces.mjs';
import {comparisonWindows} from '../web/structure/potential-comparison-window.mjs';

const decode=b=>new TextDecoder().decode(b),parse=b=>JSON.parse(decode(b));
const bytes=async b=>new Uint8Array(await b.arrayBuffer());
const ids=['nep89','mattersim'];
const md={task:'md',ensemble:'nve',steps:4,dt:0.5,seed:813,temperature:300};
async function run(settings=md,{output,data,failSecond=false,frame=checkFrame('nep89'),frames=[frame]}={}){
  frame.title='private folder';frame.filename='private-data.xyz';
  frame.atoms[0].position[0]+=0.021;
  const executor=async input=>{
    if(failSecond&&input.settings.model===ids[1])throw Error('C:/private/failed.xyz');
    return runPotentialTask(input.frame,input.settings,{frames:input.frames});
  };
  const q=createQueue({executor}),jobs=q.enqueueGroup({frame,settings:ids.map(model=>readTask({...settings,model},frame,{frames,data})),extra:{output,frames}});
  await new Promise(resolve=>q.subscribe(()=>{if(jobs.every(j=>['done','failed'].includes(j.state)))resolve();}));
  assert.equal(jobs[0].state,'done',jobs[0].error?.stack);
  if(!failSecond)assert.equal(jobs[1].state,'done',jobs[1].error?.stack);
  return q.comparison(jobs[0].group.id);
}
const mockFolder=()=>{
  const written=new Map(),dirs=new Set();
  function folder(prefix){
    return {
      async getDirectoryHandle(key,options){
        const path=prefix+key+'/';
        if(!options?.create&&!dirs.has(path))throw new DOMException('Not found','NotFoundError');
        dirs.add(path);return folder(path);
      },
      async getFileHandle(key){
        return {async createWritable(){return {write(data){written.set(prefix+key,data);},close(){}};}};
      }
    };
  }
  return {root:folder(''),dirs,files:()=>[...written].map(([webkitRelativePath,data])=>Object.assign(new Blob([data]),{webkitRelativePath}))};
};
const rewrite=files=>batchArchive([...files].map(([name,bytes])=>({name,bytes})));
let base;
test('real NVE group has independent runs, shared starting velocities, user-selected output copies and reopenable model results',async()=>{
  const batch=base=await run(md,{output:{level:'custom',format:'poscar',scope:'ends',forces:true,stress:true}});
  const {rows,initialVelocities}=summarizeComparison(batch);
  assert.equal(rows[0].frames,5);
  assert.equal(rows[1].timeFs,2);
  assert.equal(rows[0].initialForceRms,0);
  assert.ok(rows[1].initialForceRms>0);
  assert.ok(initialVelocities.length>0);
  assert.notDeepEqual(batch.entries[0].packet.rows.at(-1).frame.atoms,batch.entries[1].packet.rows.at(-1).frame.atoms);
  const packed=await comparisonArchive(batch),data=await bytes(packed),files=readStoredArchive(data);
  assert.doesNotMatch(decode(data),/private folder|private-data.xyz/);
  const manifest=parse(files.get('manifest.json'));
  assert.equal(manifest.members.length,files.size-1);
  assert.equal(manifest.recordedVelocities,'matched');
  assert.equal(parse(files.get('shared/input.json')).settings.seed,813);
  assert.ok(files.has('shared/structure-001.extxyz')&&files.has('shared/velocities.dat'));
  assert.equal(decode(files.get('comparison.tsv')).trim().split('\n').length,3);
  assert.equal(decode(files.get('compare/series.tsv')).trim().split('\n').length,11);
  const forces=decode(files.get('compare/first-forces.tsv')).trim().split('\n').slice(1);
  assert.equal(forces.length,initialVelocities.length);
  const rms=Math.sqrt(forces.reduce((s,line)=>s+Number(line.split('\t').at(-1))**2,0)/forces.length);
  assert.ok(Math.abs(rows[1].initialForceRms-rms)<1e-10);
  for(const [i,e] of manifest.modelIndex.entries()){
    assert.match(e.directory,new RegExp('^models/0'+(i+1)+'-'));
    const name=e.directory+'/';
    const packet=await openResult(files.get(name+'result.mhresult'));
    assert.equal(packet.id,batch.entries[i].packet.id);
    assert.deepEqual(await openResultOrComparison(files.get(name+'result.mhresult')),packet);
    assert.equal(packet.settings.comparison.inputDigest,manifest.inputDigest);
    assert.deepEqual(parse(files.get(name+'output/export.json')).structureFrames,[0,4]);
    assert.ok(files.has(name+'output/frame-00001.vasp')&&files.has(name+'output/frame-00005.vasp'));
    assert.ok(!files.has(name+'output/frame-00002.vasp'));
  }
  const back=await openResultOrComparison(packed);
  assert.deepEqual(summarizeComparison(back),summarizeComparison(batch));
  assert.deepEqual(await bytes(await comparisonArchive(back)),data);
});
test('custom comparison archives verify native units and frame coverage and still reopen legacy exports',async()=>{
  const output={level:'custom',format:'data',units:'metal',every:2,thermo:false,convergence:false,properties:false};
  const batch=await run(md,{output}),zip=await comparisonArchive(batch);
  const files=readStoredArchive(await bytes(zip)),manifest=parse(files.get('manifest.json')),enc=new TextEncoder();
  assert.equal(manifest.version,4);
  assert.equal((await openResultOrComparison(zip)).entries.length,2);
  const update=async(name,text)=>{
    const b=enc.encode(text);
    files.set(name,b);
    Object.assign(manifest.members.find(m=>m.name===name),{bytes:b.length,sha256:await resultDigest(b)});
  };
  const restore=version=>{
    files.set('manifest.json',enc.encode(JSON.stringify({...manifest,version},null,2)+'\n'));
    return openResultOrComparison(rewrite(files));
  };
  const originals=manifest.modelIndex.map(m=>m.directory+'/output/');
  const index=originals[0]+'export.json',first=parse(files.get(index));
  assert.deepEqual(first.structureFrames,[0,2,4]);assert.deepEqual(first.statisticsFrames,[]);
  assert.equal(first.structureUnits.velocity,'Å/ps');
  await update(index,JSON.stringify({...first,structureUnits:{...first.structureUnits,velocity:'Å/fs'}},null,2)+'\n');
  await assert.rejects(restore(4));
  await update(index,JSON.stringify({...first,statisticsFrames:[0,1,2,3,4]},null,2)+'\n');
  await assert.rejects(restore(4));
  // Old custom bundles indexed both channels even when only geometry was requested.
  for(const [i,root] of originals.entries()){
    const old=parse(files.get(root+'export.json'));
    old.version=1;delete old.structureUnits;old.statisticsFrames=[0,1,2,3,4];
    await update(root+'export.json',JSON.stringify(old,null,2)+'\n');
    await update(root+'frames.dat',resultDat(resultTables(batch.entries[i].packet).frames));
  }
  await assert.rejects(restore(4));
  const old=await restore(2),again=await comparisonArchive(old);
  assert.deepEqual(await bytes(again),await bytes(zip));
  await assert.rejects(restore(5));
});
test('members must carry the shared dynamics parameters even when their group link and coordinates match',async()=>{
  const original=base??await run();
  const batch=structuredClone(original),s=batch.entries[1].packet.settings;
  batch.entries[1].packet.settings=Object.fromEntries(Object.entries({...s,charge:0,multiplicity:1}).reverse());
  assert.deepEqual(summarizeComparison(batch),summarizeComparison(original));
  for(const change of [v=>v.dt=.8,v=>v.seed++,v=>v.steps--,v=>delete v.temperature,v=>v.charge=-1,v=>v.multiplicity=3]){
    const copy=structuredClone(batch);
    change(copy.entries[1].packet.settings);
    const mismatch=e=>/共同输入/.test(e.message)&&/shared input/i.test(e.english);
    assert.throws(()=>summarizeComparison(copy),mismatch);
    await assert.rejects(comparisonArchive(copy),mismatch);
  }
  assert.equal((await openResultOrComparison(await comparisonArchive(batch))).entries[1].packet.settings.dt,.5);
});
test('changes to constraint site order or strength cannot be reported as the same optimization',async()=>{
  const batch=await run({task:'relax',steps:3,rules:[{kind:'distance',ids:[2,1],mode:'spring',target:1.9,k:2}]});
  assert.equal((await openResultOrComparison(await comparisonArchive(batch))).entries[1].packet.settings.rules[0].k,2);
  for(const change of [s=>s.rules[0].k=7,s=>s.rules[0].ids.reverse(),s=>s.rules=[],s=>s.frozen.push(2),s=>s.optimizer='cg']){
    const copy=structuredClone(batch);
    change(copy.entries[1].packet.settings);
    assert.throws(()=>summarizeComparison(copy),/共同输入/);
    await assert.rejects(comparisonArchive(copy),/共同输入/);
  }
});
function referenceData(){
  const sample=(group,x)=>['1','Lattice="5 0 0 0 5 0 0 0 5" Properties=species:S:1:pos:R:3:forces:R:3 '+
    'config_type="'+group+'" pressure_GPa=1 temperature_K=300 energy='+x,'Si '+x+' 0 0 0 0 0'].join('\n');
  return [sample('private:/label',.1),sample('other',.2),sample('other',.3)].join('\n');
}
test('reference groups agree on the supplied data and export only the numbered held-out sample',async()=>{
  const data=referenceData();
  const frame=checkFrame('nep89');
  const inputs=ids.map(model=>readTask({task:'referenceRegions',model,holdoutGroup:'private:/label',verified:true},frame,{data}));
  for(const change of [s=>s.holdoutGroup='other',s=>s.payload+='\n']){
    const bad=structuredClone(inputs);
    change(bad[1]);
    assert.throws(()=>prepareComparison(bad,[frame]),/参数/);
  }
  const batch=await run({task:'referenceRegions',holdoutGroup:'private:/label',verified:true},{data});
  const digest=await resultDigest(new TextEncoder().encode(data));
  const archive=await comparisonArchive(batch,'results');
  assert.doesNotMatch(decode(await bytes(archive)),/private:\/label|holdoutGroup|config_type=/);
  const back=await openResultOrComparison(archive);
  for(const s of [back.shared.settings,...back.entries.map(e=>e.packet.settings)]){
    assert.equal(s.heldGroupId,1);
    assert.equal(s.dataDigest,digest);
  }
  for(const change of [s=>s.heldGroupId=2,s=>s.dataDigest='a'.repeat(64),s=>delete s.dataDigest]){
    const copy=structuredClone(back);
    change(copy.entries[1].packet.settings);
    assert.throws(()=>summarizeComparison(copy),/共同输入/);
  }
  // Legacy shared settings stored a label, and only the results held a digest.
  delete back.shared.settings.dataDigest;
  delete back.shared.settings.heldGroupId;
  back.shared.settings.holdoutGroup='old-label';
  assert.equal(summarizeComparison(back).rows.length,2);
  back.entries[1].packet.settings.dataDigest='b'.repeat(64);
  assert.throws(()=>summarizeComparison(back),/共同输入/);
});
test('a thermal electronic observation adopts the same supplementary data digest for both models',async()=>{
  const data=JSON.stringify([{T:300,Te:0,EF:5,electrons:2,states:[[4,2,1],[6,2,0]]}]);
  const batch=await run({task:'electronicDos',intervals:16,verified:true},{data});
  const back=await openResultOrComparison(await comparisonArchive(batch,'results'));
  assert.match(back.shared.settings.dataDigest,/^[0-9a-f]{64}$/);
  assert.ok(back.entries.every(e=>e.packet.settings.dataDigest===back.shared.settings.dataDigest));
});
test('a failed member keeps its original slot without a result file or private diagnostic path',async()=>{
  const group=await run({task:'single'},{failSecond:true});
  const pack=await comparisonArchive(group),data=await bytes(pack),files=readStoredArchive(data);
  const m=parse(files.get('manifest.json')),root=m.modelIndex[1].directory;
  assert.equal(parse(files.get(root+'/status.json')).state,'failed');
  assert.ok(!files.has(root+'/result.mhresult')&&!files.has('compare/first-forces.tsv'));
  assert.doesNotMatch(decode(data),/failed.xyz|C:\/private/);
  const saved=await openResultOrComparison(pack);
  assert.equal(saved.entries[1].state,'failed');
  assert.equal(saved.entries[0].packet.id,group.entries[0].packet.id);
});
test('folder export writes the manifest last, refuses overwrite and reopens without the optional output copy',async()=>{
  const batch=base??await run(),parent=mockFolder();
  await writeComparisonFolder(batch,parent.root,'results');
  const list=parent.files();
  assert.match(list.at(-1).webkitRelativePath,/\/manifest.json$/);
  assert.ok(!list.some(f=>f.webkitRelativePath.includes('/output/')));
  assert.deepEqual(summarizeComparison(await openResultOrComparisonFolder(list)),summarizeComparison(batch));
  await assert.rejects(writeComparisonFolder(batch,parent.root),/已存在/);
  await assert.rejects(openResultOrComparisonFolder(list.slice(0,-1)));
  await assert.rejects(openResultOrComparisonFolder([...list,list[0]]));
});
test('a mismatched member or group link leaves no partial comparison files or empty destination',async()=>{
  const original=base??await run();
  for(const change of [s=>s.dt=.65,s=>s.comparison.inputDigest='e'.repeat(64)]){
    const batch=structuredClone(original),folder=mockFolder();
    change(batch.entries[1].packet.settings);
    await assert.rejects(writeComparisonFolder(batch,folder.root,'results'));
    assert.equal(folder.files().length,0);
    assert.equal(folder.dirs.size,0);
    await writeComparisonFolder(original,folder.root,'results');
    assert.equal((await openResultOrComparisonFolder(folder.files())).entries[1].packet.id,original.entries[1].packet.id);
  }
});
test('a valid single result with different inputs cannot replace a member inside a group package',async()=>{
  const batch=base??await run(),files=readStoredArchive(await bytes(await comparisonArchive(batch,'results')));
  const m=parse(files.get('manifest.json')),path=m.modelIndex[1].directory+'/result.mhresult';
  const member=await openResult(files.get(path));
  member.settings.dt=.8;
  files.set(path,await bytes(await resultArchive(member)));
  assert.equal((await openResult(files.get(path))).settings.dt,.8);
  await assert.rejects(openResultOrComparison(rewrite(files)),e=>e.code==='comparisonInput'&&/共同输入/.test(e.message));
});
test('reject damaged archives, swapped members and a false summary even if the TSV checksum was updated',async()=>{
  const b=base??await run(),data=await bytes(await comparisonArchive(b));
  const files=readStoredArchive(data);
  const m=parse(files.get('manifest.json')),paths=m.modelIndex.map(e=>e.directory+'/result.mhresult');
  const swapped=new Map(files);swapped.set(paths[1],files.get(paths[0]));
  await assert.rejects(openResultOrComparison(rewrite(swapped)));
  const bad=new Map(files),changed=new TextEncoder().encode('false\n');
  bad.set('comparison.tsv',changed);
  Object.assign(m.members.find(i=>i.name==='comparison.tsv'),{sha256:await resultDigest(changed),bytes:changed.length});
  bad.set('manifest.json',new TextEncoder().encode(JSON.stringify(m,null,2)+'\n'));
  await assert.rejects(openResultOrComparison(rewrite(bad)));
  const missing=new Map(files);missing.delete('shared/input.json');
  await assert.rejects(openResultOrComparison(rewrite(missing)));
  data[106]^=1;
  await assert.rejects(openResultOrComparison(data));
  const mismatch=structuredClone(b);mismatch.group.models[1].version+='X';
  await assert.rejects(comparisonArchive(mismatch));
  const tampered=structuredClone(b);tampered.shared.settings.seed++;
  await assert.rejects(comparisonArchive(tampered));
  const injection=structuredClone(b);injection.group.models[0].tag='../bad';
  await assert.rejects(comparisonArchive(injection));
});
test('force RMS requires identical coordinates and IDs, mismatched time-zero velocities stay separate',async()=>{
  const b=structuredClone(base??await run()),[a,c]=b.entries.map(e=>e.packet.rows[0]);
  assert.notEqual(forceRms(a,c),null);
  c.frame.atoms[0].velocity[1]+=0.01;
  assert.equal(summarizeComparison(b).velocityMismatch,true);
  c.frame.atoms[0].position[0]+=0.001;
  assert.equal(forceRms(a,c),null);
  const info=summarizeComparison(b);
  assert.equal(info.initialVelocities,undefined);
  assert.equal(info.rows[1].initialForceRms,null);
});
test('full load exports revalidate against the matching DAT convention, including archived v2 files',async()=>{
  const batch=await run({...md,task:'load',steps:8,barostatInterval:2,startPressure:0,endPressure:10});
  const archive=await comparisonArchive(batch),files=readStoredArchive(await bytes(archive));
  const m=parse(files.get('manifest.json')),enc=new TextEncoder();
  const targets=m.members.filter(x=>x.name.endsWith('/output/analysis-displacement.dat'));
  assert.equal(targets.length,2);
  for(const t of targets){
    const source=decode(files.get(t.name));
    assert.match(source.split('\n')[0],/\btarget_GPa\b/);
    const old=enc.encode(source.replace('target_GPa','pressure_GPa'));
    files.set(t.name,old);
    Object.assign(t,{bytes:old.length,sha256:await resultDigest(old)});
  }
  const restore=version=>{
    files.set('manifest.json',enc.encode(JSON.stringify({...m,version},null,2)+'\n'));
    return openResultOrComparison(rewrite(files));
  };
  const back=await restore(2);
  assert.equal(m.version,3);
  assert.deepEqual(back.entries[0].packet.tables.displacement,batch.entries[0].packet.tables.displacement);
  await assert.rejects(restore(3));
  await assert.rejects(restore(4));
  const current=await openResultOrComparison(archive);
  assert.deepEqual(current.entries[1].packet.tables.displacement,back.entries[1].packet.tables.displacement);
  const fresh=readStoredArchive(await bytes(await comparisonArchive(back)));
  assert.match(decode(fresh.get(targets[0].name)),/\btarget_GPa\b/);
});
test('missing or altered time zero cannot silently rebase a reopened model comparison',async()=>{
  for(const damage of ['missing','moved','bothMoved']){
    const b=structuredClone(base??await run());
    const p=b.entries[1].packet;
    if(damage==='missing'){
      p.rows.shift();
      p.rows.forEach((r,i)=>r.index=i);
      p.segments[0].count--;
    }else{
      p.rows[0].frame.atoms[0].position[0]+=.2;
      if(damage==='bothMoved')b.entries[0].packet.rows[0].frame.atoms[0].position[0]+=.2;
    }
    const back=await openResultOrComparison(await comparisonArchive(b,'results'));
    assert.equal(back.entries[1].packet.rows[0].step,damage==='missing'?1:0);
    const d=overlayData(back);
    assert.throws(()=>comparisonWindows(back,d,'delta',d.series('delta'),(_,en)=>en),/initial conditions|Check time/);
    assert.equal(d.startMismatch,true);
    assert.ok(!d.metrics.some(([k])=>k==='delta'||k==='drift'));
    assert.ok(d.series('temperature').length>=2);
  }
});
test('input velocities, atom order, independent cancellation and invalid output fallback',async()=>{
  const frame=checkFrame('nep89');
  frame.velocityUnit='angstrom/fs';
  frame.atoms.forEach((a,i)=>a.velocity=[(i+1)*0.001,-0.002,0.003]);
  await assert.rejects(run({...md,start:'velocities',removeDrift:false},{frame:structuredClone(frame)}),/质心平动/);
  const batch=await run({...md,start:'velocities',removeDrift:true},{frame,output:{level:'custom',scope:'range',first:800}});
  assert.deepEqual(batch.shared.velocities,frame.atoms.map(a=>a.velocity));
  const actual=summarizeComparison(batch).initialVelocities;
  assert.ok(actual?.length===frame.atoms.length);
  assert.notDeepEqual(actual,batch.shared.velocities);
  await assert.rejects(comparisonArchive(batch),/仅结果包/);
  const back=await openResultOrComparison(await comparisonArchive(batch,'results'));
  assert.deepEqual(back.shared.velocities,batch.shared.velocities);
  const bridge={saveCp2kArchive:async(name,body,kind)=>{
    assert.match(name,/^MatHPC-compare-.*-results.zip$/);assert.equal(kind,'potential-output');
    assert.ok(body instanceof ArrayBuffer);return {cancelled:true};
  }};
  assert.equal(await saveComparison(batch,'results',{rdtNative:bridge}),false);
  assert.throws(()=>prepareComparison([{model:ids[0],mode:'nve',seed:1},{model:ids[1],mode:'nve',seed:2}],[frame]));
});

test('the same pair of geometries cancels additive reference offsets and has an independently checkable table',async()=>{
  const frame=checkFrame('nep89'),b=structuredClone(frame),c=structuredClone(frame);
  b.atoms[1].position[1]-=.1;
  c.atoms[1].element='Si';
  const batch=await run({task:'batch'},{frame,frames:[frame,b,c]});
  const archive=await comparisonArchive(batch),files=readStoredArchive(await bytes(archive));
  const sets=staticEnergySets(await openResultOrComparison(archive));
  assert.equal(sets.length,1);
  assert.deepEqual(sets[0].samples.map(s=>s.index),[0,1]);
  assert.throws(()=>relativeEnergies(sets[0],0,2));
  const values=relativeEnergies(sets[0],0,1),swapped=relativeEnergies(sets[0],1,0);
  assert.equal(values.length,2);
  for(const [i,v] of values.entries()){
    const [a,b]=batch.entries[i].packet.rows;
    assert.equal(v.meV,(b.energy-a.energy)*500);
    assert.equal(swapped[i].meV,-v.meV);
  }
  assert.equal(decode(files.get('compare/relative-energies.tsv')),relativeTable(sets));
  assert.equal(relativeTable(sets,{a:1,b:0}).trim().split('\n').length,3);
  const changed=structuredClone(batch);
  for(const r of changed.entries[0].packet.rows)r.energy+=123*r.frame.atoms.length;
  const after=relativeEnergies(staticEnergySets(changed)[0],0,1);
  assert.ok(Math.abs(after[0].meV-values[0].meV)<1e-9);
  changed.entries[0].packet.rows[1].frame.atoms[0].position[0]+=.001;
  assert.deepEqual(staticEnergySets(changed),[]);
  assert.deepEqual(staticEnergySets(base??await run()),[]);
});
test('static scan observation indices and actual volume fractions survive a group round trip',async()=>{
  const b=await run({task:'scan',points:3,minPercent:98,maxPercent:102,externalGPa:3});
  const after=await openResultOrComparison(await comparisonArchive(b,'results'));
  const [set]=staticEnergySets(after);
  assert.deepEqual(set.samples.map(x=>x.percent),[98,100,102]);
  assert.ok(relativeEnergies(set,1,2).every(r=>Number.isFinite(r.meV)));
  after.entries[1].packet.rows[2].percent=101;
  assert.deepEqual(staticEnergySets(after),[]);
});
test('fixed bulk supercells compare per atom, respecting boundary, charge and spin',()=>{
  const f={atoms:[{element:'Si',id:1,position:[0,0,0]}],pbc:[true,true,true],origin:[0,0,0],cell:null};
  const g=structuredClone(f);g.atoms.push({element:'Si',id:2,position:[1,1,1]});
  const packet={rows:[{frame:f,energy:-4},{frame:g,energy:-7.75}]};
  const data={group:{mode:'batch',models:ids.map(id=>({id}))},shared:{frames:[f,g]},entries:ids.map(()=>({state:'done',packet}))};
  const [set]=staticEnergySets(data);
  assert.equal(relativeEnergies(set,0,1)[0].meV,125);
  packet.rows[1].charge=1;
  assert.deepEqual(staticEnergySets(data),[]);
  packet.rows[1].charge=0;packet.rows[1].multiplicity=2;
  assert.deepEqual(staticEnergySets(data),[]);
  packet.rows[1].multiplicity=1;f.pbc[1]=false;
  assert.deepEqual(staticEnergySets(data),[]);
  g.pbc[1]=false;
  assert.deepEqual(staticEnergySets(data),[]);
});
test('nested pressure optimizers carry the enclosing model only, real settings must still agree',()=>{
  const frame=checkFrame('nep89');
  const settings=ids.map(model=>readTask({model,task:'screen',steps:2,tolerance:.1,pressureGPa:1},frame,{frames:[frame,frame]}));
  const {shared}=prepareComparison(settings,[frame,frame]);
  assert.equal(shared.settings.optimizers[0].model,undefined);
  settings[1].optimizers[0].steps++;
  assert.throws(()=>prepareComparison(settings,[frame,frame]));
});

function velocityPair(){
  const f=checkFrame('nep89');f.velocityUnit='angstrom/fs';
  f.atoms.forEach((a,i)=>{a.id=String(i+1);a.velocity=[.001*i,-.002,.003];});
  return f;
}
test('reject one stale member before registering a group, including protocol and projected ensemble payloads',()=>{
  const f=velocityPair();
  for(const custom of [{},{task:'ensembleRun',saveEvery:1,equilibration:0},
      {task:'protocol',stages:[1,2].map(()=>({ensemble:'nve',temperature:300,steps:2}))}]){
    const settings=ids.map(model=>readTask({...md,...custom,model,start:'velocities',removeDrift:true},structuredClone(f)));
    const {shared}=prepareComparison(settings,[f]);
    assert.deepEqual(shared.velocities,f.atoms.map(a=>a.velocity));
    for(const change of [g=>g.atoms[0].velocity[0]+=.1,g=>g.atoms[0].id='808',g=>g.atoms.reverse(),
        g=>g.cell[1][0]+=.1,g=>g.velocityUnit='angstrom/ps',g=>delete g.atoms[0].velocity]){
      const invalid=structuredClone(settings);
      change(invalid[1].payload.frame);
      const q=createQueue({executor:()=>assert.fail('no member may run')});
      assert.throws(()=>q.enqueueGroup({frame:f,settings:invalid}),/初速度/);
      assert.equal(q.jobs.length,0);
    }
  }
});
test('group input uses normalized units and individual packets attest the same raw values before drift correction',async()=>{
  const f=velocityPair();
  f.velocityUnit='angstrom/ps';
  f.atoms.forEach(a=>a.velocity=a.velocity.map(x=>1000*x));
  const batch=await run({...md,task:'ensembleRun',saveEvery:1,equilibration:0,start:'velocities',removeDrift:true},{frame:f});
  assert.deepEqual(batch.shared.velocities,velocityPair().atoms.map(a=>a.velocity));
  for(const e of batch.entries)
    assert.deepEqual(e.packet.tables.input_velocities.rows.map(a=>a.slice(1)),batch.shared.velocities);
  assert.notDeepEqual(summarizeComparison(batch).initialVelocities,batch.shared.velocities);
  assert.deepEqual(f.atoms[1].velocity,[1,-2,3]);
  const stored=await openResultOrComparison(await comparisonArchive(batch));
  assert.deepEqual(stored.shared.velocities,batch.shared.velocities);
  for(const change of [p=>p.tables.input_velocities.rows[0][1]+=.001,p=>p.settings.removeDrift=false,
      p=>p.settings.start='fresh']){
    const wrong=structuredClone(stored);
    change(wrong.entries[1].packet);
    assert.throws(()=>summarizeComparison(wrong),/初速度/);
    await assert.rejects(comparisonArchive(wrong),/初速度/);
  }
  const legacy=structuredClone(batch);
  for(const e of legacy.entries)delete e.packet.tables.input_velocities;
  const back=await openResultOrComparison(await comparisonArchive(legacy));
  assert.deepEqual(summarizeComparison(back).initialVelocities,summarizeComparison(batch).initialVelocities);
});
test('velocity selection suppresses per-model derived output while the full comparison remains reproducible',async()=>{
  const frame=velocityPair();
  const batch=await run({...md,start:'velocities',removeDrift:true},{frame,output:{level:'custom',velocity:false,atomTable:true}});
  const archive=await comparisonArchive(batch);
  const files=readStoredArchive(await bytes(archive));
  assert.ok(files.has('shared/velocities.dat'));
  for(const e of parse(files.get('manifest.json')).modelIndex){
    const root=e.directory+'/output/';
    assert.equal(files.has(root+'analysis-input_velocities.dat'),false);
    assert.doesNotMatch(decode(files.get(root+'atoms.dat')),/v[x-z]_A_fs/);
    assert.doesNotMatch(decode(files.get(root+'trajectory.extxyz')),/velocity:R:3/);
  }
  const back=await openResultOrComparison(archive);
  assert.ok(back.entries.every(e=>e.packet.tables.input_velocities));
});

test('a common drift hidden by projection cannot change the shared import or the retry of one member',async()=>{
  const f=velocityPair();
  const shifted=structuredClone(f);
  for(const a of shifted.atoms)a.velocity[2]*=-1;
  const settings=ids.map(model=>readTask({...md,model,task:'ensembleRun',saveEvery:1,equilibration:0,start:'velocities',removeDrift:true},f));
  const q=createQueue({executor:()=>assert.fail('no member may run')});
  assert.throws(()=>q.enqueueGroup({frame:f,settings,extra:{frames:[shifted]}}),/初速度/);
  assert.equal(q.jobs.length,0);
  const [one,two]=q.enqueueGroup({frame:f,settings});
  q.cancel(one);q.cancel(two);
  for(const a of one.input.frame.atoms)a.velocity[2]*=-1;
  await assert.rejects(q.resume(one),/初速度/);
  assert.equal(one.state,'cancelled');
});

test('a cancelled variable-cell path rejects stale endpoint mapping and keeps the original slot runnable',async()=>{
  const frame=checkFrame('nep89'),last=structuredClone(frame);
  last.atoms[0].position[0]+=.21;
  const extra={frames:[frame,last]};
  const settings=ids.map(model=>readTask({task:'variableCellPath',model,steps:0,images:3},frame,extra));
  let calls=0;
  const q=createQueue({executor:input=>{
    calls++;
    return runPotentialTask(input.frame,input.settings,{frames:input.frames});
  }});
  const [one,two]=q.enqueueGroup({settings,frame,extra});q.cancel(one);q.cancel(two);
  two.input.settings.payload.target[0]+=.5;
  await assert.rejects(q.resume(two),/共同输入/);
  assert.equal(calls,0);
  two.input.settings.payload.target=structuredClone(settings[1].payload.target);
  await q.resume(two);
  await new Promise(resolve=>q.subscribe(()=>{if(['done','failed'].includes(two.state))resolve();}));
  assert.equal(two.state,'done',two.error?.message);
  assert.equal(calls,1);
  assert.equal(one.state,'cancelled');
});
test('supplementary data and anonymized holdout are rechecked on a journal retry before using a model',async()=>{
  const data=referenceData();
  const frame=checkFrame('nep89');
  const settings=ids.map(model=>readTask({task:'referenceRegions',model,holdoutGroup:'private:/label',verified:true},frame,{data}));
  const saved=new Map();
  const store={put:async(row,body)=>saved.set(row.id,structuredClone({row,body})),
    list:async()=>[...saved.values()].map(e=>structuredClone(e.row)),read:async id=>structuredClone(saved.get(id).body)};
  let calls=0;
  const executor=i=>{calls++;return runPotentialTask(i.frame,i.settings);};
  const q=createQueue({store,executor}),[one,two]=q.enqueueGroup({frame,settings,keep:true});
  q.cancel(one);q.cancel(two);await Promise.all([one.writing,two.writing]);
  assert.match(saved.get(two.id).body.shared.settings.dataDigest,/^[a-f0-9]{64}$/);
  const next=createQueue({store,executor});await next.restore();
  const member=next.jobs.find(j=>j.id===two.id),s=saved.get(two.id).body.input.settings;
  s.payload+='\n';
  await assert.rejects(next.resume(member),/共同输入/);
  s.payload=data;s.holdoutGroup='other';
  await assert.rejects(next.resume(member),/共同输入/);
  assert.equal(calls,0);
  s.holdoutGroup='private:/label';await next.resume(member);
  await new Promise(resolve=>next.subscribe(()=>{if(['done','failed'].includes(member.state))resolve();}));
  assert.equal(member.state,'done',member.error?.message);
  assert.equal(calls,1);
});
