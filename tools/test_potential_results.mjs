import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkFrame} from '../web/structure/potential-check.mjs';
import {presets,runCalculator} from '../web/structure/energy-plan.mjs';
import {
  openResult,openResultFiles,openResultFolder,resultArchive,resultDat,resultDigest,resultFiles,
  resultFromRun,resultPrediction,resultTables,saveResult,writeResultFolder
} from '../web/structure/potential-results.mjs';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const created='2026-12-26T00:00:00.000Z';
const fresh=()=>checkFrame('nep89');
const archiveBytes=async p=>new Uint8Array(await (await resultArchive(p)).arrayBuffer());
const copyFiles=files=>new Map(files.map(x=>[x.name,x.bytes.slice()]));
const copyRun=run=>structuredClone(run);

test('SHA-256 digest and six public calculator presets create reopenable result packets',async()=>{
  assert.equal(await resultDigest(new TextEncoder().encode('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const frame=fresh(),packets=[];
  for(const [i,[name,preset]] of Object.entries(presets).entries()){
    const cfg=preset.mode==='scan'?{...preset,steps:3}:preset;
    const run=await runCalculator(frame,cfg);
    const packet=resultFromRun(run,frame,{id:id(i+1),created});
    assert.equal(packet.settings.model,cfg.model,name);
    assert.equal(packet.models.length,cfg.model==='both'?2:1,name);
    assert.equal(packet.rows.length,cfg.model==='both'?run.series[0].length*2:run.series[0].length,name);
    const opened=await openResult(await archiveBytes(packet));
    assert.deepEqual(opened,packet,name);
    packets.push({name,run,packet});
  }
  // A second dual-model run exercises a multi-frame comparison and its join keys.
  const dualRun=await runCalculator(frame,{...presets.compare,mode:'scan',steps:3,minPercent:95,maxPercent:105});
  const dual=resultFromRun(dualRun,frame,{id:id(20),created});
  assert.equal(dual.models.length,2);
  assert.equal(dual.rows.length,6);
  assert.deepEqual((await openResult(await archiveBytes(dual))).rows,dual.rows);
  globalThis.__potentialResultsFixture={frame,packets,dual};
});

test('runCalculator single, scan, relax, nve, nvt and npt modes preserve actual API results',async()=>{
  const frame=fresh(),cases=[
    {mode:'single',model:'nep89',minPercent:90,maxPercent:110,steps:3,externalGPa:0},
    {mode:'scan',model:'nep89',minPercent:95,maxPercent:105,steps:3,externalGPa:0},
    {mode:'relax',model:'nep89',steps:1},
    {mode:'nve',model:'nep89',steps:1,dt:.2,temperature:0},
    {mode:'nvt',model:'nep89',steps:1,dt:.2,temperature:1,tauFs:10},
    {mode:'npt',model:'nep89',steps:1,dt:.2,temperature:1,tauFs:10,barostatInterval:1,volumeStep:.01}
  ];
  for(const [i,cfg] of cases.entries()){
    const run=await runCalculator(frame,cfg);
    assert.equal(run.settings.mode,cfg.mode);
    const packet=resultFromRun(run,frame,{id:id(40+i),created});
    assert.equal(packet.settings.mode,cfg.mode);
    assert.ok(packet.rows.length>=1);
    if(['nve','nvt','npt'].includes(cfg.mode)){
      assert.ok(packet.rows.every(row=>row.timeFs!==null&&row.frame.atoms.every(a=>Array.isArray(a.velocity))));
      assert.equal(packet.rows.at(-1).timeFs,run.summaries[0].points.at(-1).timeFs);
    }
    const opened=await openResult(await archiveBytes(packet));
    assert.deepEqual(opened,packet,cfg.mode);
  }
});

test('missing site energies stay absent, and imported results open without model access',async()=>{
  const {frame,packets}=globalThis.__potentialResultsFixture;
  const source=packets.find(x=>x.name==='quick');
  const run=copyRun(source.run);
  for(const series of run.series)for(const r of series)delete r.energies;
  const packet=resultFromRun(run,frame,{id:id(30),created});
  const prediction=resultPrediction(packet,0);
  assert.ok(packet.rows.every(row=>row.energies===null));
  assert.ok(prediction.frame.atoms.every(atom=>!Object.hasOwn(atom,'siteEnergy')));
  const files=await resultFiles(packet),savedFetch=globalThis.fetch;
  globalThis.fetch=()=>{throw new Error('offline archive read attempted network access');};
  try{
    const opened=await openResultFiles(copyFiles(files));
    assert.deepEqual(opened,packet);
  }finally{globalThis.fetch=savedFetch;}
});

test('initial frame, observed frame mapping, pressure/stress signs and DAT tables remain explicit',async()=>{
  const {frame,packets}=globalThis.__potentialResultsFixture;
  const scan=packets.find(x=>x.name==='volume');
  assert.deepEqual(scan.packet.initial.cell,frame.cell);
  assert.deepEqual(scan.packet.initial.atoms.map(a=>a.position),frame.atoms.map(a=>a.position));
  assert.notDeepEqual(scan.packet.initial.cell,scan.packet.rows[0].frame.cell);
  const packet=packets.find(x=>x.name==='quick').packet;
  const tables=resultTables(packet);
  assert.deepEqual(tables.frames.rows.map(r=>r[0]),packet.rows.map(r=>r.index));
  assert.deepEqual(tables.thermo.rows.map(r=>r[0]),packet.rows.map(r=>r.index));
  assert.equal(tables.stress.rows.length,packet.rows.filter(r=>r.stress).length);
  for(const row of packet.rows.filter(r=>r.stress)){
    const stressRow=tables.stress.rows.find(r=>r[0]===row.index);
    const meanTension=(stressRow[1]+stressRow[2]+stressRow[3])/3;
    assert.ok(Math.abs(meanTension+row.pressure)<1e-8,`${meanTension} vs ${row.pressure}`);
  }
  for(const table of Object.values(tables)){
    const text=resultDat(table);
    assert.ok(text.startsWith('# '+table.columns.join('\t')));
    assert.equal(text.trimEnd().split('\n').length,table.rows.length+1);
  }
  assert.deepEqual(frame.pbc,[true,true,true]);
});

test('folder and .mhresult import, folder export and all native save outcomes',async()=>{
  const {packets}=globalThis.__potentialResultsFixture,packet=packets.find(x=>x.name==='quick').packet;
  const files=await resultFiles(packet),zip=await archiveBytes(packet);
  const folderFiles=files.map(({name,bytes})=>({
    webkitRelativePath:'sample-result/'+name,size:bytes.length,
    async arrayBuffer(){return bytes.slice().buffer;}
  }));
  assert.deepEqual(await openResultFolder(folderFiles),packet);
  assert.deepEqual(await openResult(zip),packet);
  const writes=[];
  function dir(){
    const entries=new Map();
    return {entries,
      async getDirectoryHandle(name,{create=false}={}){
        let value=entries.get(name);
        if(!value){if(!create){const e=Error('missing');e.name='NotFoundError';throw e;}value=dir();entries.set(name,value);}
        assert.ok(value.entries,'directory handle expected');return value;
      },
      async getFileHandle(name){
        let bytes;
        return {async createWritable(){return {
          async write(value){bytes=value.slice();},async close(){entries.set(name,{bytes});writes.push(name);},async abort(){}
        };}};
      }
    };
  }
  const parent=dir(),folderName=await writeResultFolder(packet,parent);
  assert.equal(writes.at(-1),'manifest.json');
  assert.deepEqual(await openResultFolder([...flatten(parent.entries.get(folderName),folderName).values()]),packet);
  await assert.rejects(writeResultFolder(packet,parent),e=>e.message.includes('目录已存在'));
  const calls=[];
  assert.equal(await saveResult(packet,{rdtNative:{async saveCp2kArchive(...args){calls.push(args);return {cancelled:true};}}}),false);
  assert.equal(await saveResult(packet,{rdtNative:{async saveCp2kArchive(...args){calls.push(args);return {ok:true};}}}),true);
  await assert.rejects(saveResult(packet,{rdtNative:{async saveCp2kArchive(){return {error:'write failed'};}}}),/write failed/);
  assert.equal(calls.length,2);
  assert.equal(calls[0][2],'potential-result');
  assert.ok(calls[0][1] instanceof ArrayBuffer);
  const bridge=answer=>({rdtNative:{saveCp2kArchive:async()=>answer}});
  assert.equal(await saveResult(packet,bridge({canceled:true,path:'old'})),false);
  await assert.rejects(saveResult(packet,bridge({path:'x',error:'disk full'})),/disk full/);
  await assert.rejects(saveResult(packet,bridge(null)),/未确认/);
  const browser={downloadRequested:true,path:'proposed.mhresult'};
  assert.deepEqual(await saveResult(packet,bridge(browser)),browser);
  const chosen={path:'chosen.mhresult'};
  assert.deepEqual(await saveResult(packet,bridge(chosen)),chosen);
});

function flatten(directory,prefix){
  const out=new Map();
  for(const [name,value] of directory.entries){
    if(value.entries){for(const [k,v] of flatten(value,prefix+'/'+name))out.set(k,v);}
    else out.set(prefix+'/'+name,{webkitRelativePath:prefix+'/'+name,size:value.bytes.length,
      async arrayBuffer(){return value.bytes.slice().buffer;}});
  }
  return out;
}

test('CRC, SHA member mismatch, missing payloads, damaged metadata, unsafe paths and invalid packets reject',async()=>{
  const {packets}=globalThis.__potentialResultsFixture,packet=packets.find(x=>x.name==='quick').packet;
  const files=await resultFiles(packet),zip=await archiveBytes(packet);
  // Flip a payload byte in the first local member; the Stored reader must reject its CRC.
  const damaged=zip.slice(),nameLength=damaged[26]|(damaged[27]<<8),extraLength=damaged[28]|(damaged[29]<<8);
  damaged[30+nameLength+extraLength]^=1;
  await assert.rejects(openResult(damaged));
  const missing=copyFiles(files);missing.delete('final.extxyz');
  await assert.rejects(openResultFiles(missing));
  const altered=copyFiles(files);altered.get('summary.json')[0]^=1;
  await assert.rejects(openResultFiles(altered));
  const badManifest=copyFiles(files),manifest=JSON.parse(new TextDecoder().decode(badManifest.get('manifest.json')));
  manifest.members[0].sha256='0'.repeat(64);
  badManifest.set('manifest.json',new TextEncoder().encode(JSON.stringify(manifest)+'\n'));
  await assert.rejects(openResultFiles(badManifest));
  const unsafe=copyFiles(files);unsafe.set('../escape',new Uint8Array([1]));
  await assert.rejects(openResultFiles(unsafe));
  const invalid=structuredClone(packet);invalid.rows[0].energy=Number.NaN;
  await assert.rejects(resultFiles(invalid));
  const duplicateRoot=files.map(({name,bytes})=>({webkitRelativePath:'one/'+name,size:bytes.length,
    async arrayBuffer(){return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);}}));
  duplicateRoot.push(duplicateRoot[0]);
  await assert.rejects(openResultFolder(duplicateRoot));
  const splitRoot=duplicateRoot.slice(0,-1).map((file,i)=>i===0?{...file,webkitRelativePath:'two/'+file.webkitRelativePath.split('/').slice(1).join('/')}:file);
  await assert.rejects(openResultFolder(splitRoot));
});
