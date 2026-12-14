const assert=require('node:assert/strict');
const {test}=require('node:test');
const api=import('../web/structure/lammps-context.mjs');
const settings=import('../web/structure/lammps-settings.mjs');

const input='units metal\nread_data original.data\ndump t all custom 10 traj.dump id type x y z\ndump_modify t element Si O\n';
const atom={id:1,type:1,element:'X',position:[1,2,3]};
const raw={units:'native',atoms:[atom],origin:[0,0,0]};

function remote(files) {
  const calls=[];
  return {calls, async rpc(action,data) {
    calls.push([action,data.path ?? data.source]);
    if(action==='list')return {entries:Object.keys(files).map(name=>({name}))};
    if(action==='structureClose')return {};
    const name=data.path.split('/').at(-1), bytes=Buffer.from(files[name]);
    if(action==='structureStat')return {size:bytes.length,mtime:1,source:name};
    assert.equal(action,'structureChunk');
    return {base64:bytes.subarray(data.offset,data.offset+data.length).toString('base64')};
  }};
}
const options=rpc=>({rpc,server:'fixture',folder:'/synthetic',target:'traj.dump',format:'lammps-dump',signal:new AbortController().signal,join:(dir,name)=>dir+'/'+name});

test('only a literal matching input supplies automatic units and elements',async()=>{
  const {readLammpsCompanions}=await api,{applyLammpsSettings}=await settings;
  const r=remote({'in.lammps':input,'in.other':input.replace('traj.dump','elsewhere.dump').replace('metal','nano')});
  const companion=await readLammpsCompanions(options(r.rpc));
  assert.deepEqual(companion.names,['in.lammps']);
  assert.equal(companion.units,'metal');
  assert.deepEqual(companion.typeMap,{1:'Si',2:'O'});
  assert.equal(applyLammpsSettings(raw,{companion}).atoms[0].element,'Si');
  const explicit=applyLammpsSettings({...raw,sourceUnits:'nano',atoms:[{...atom,element:'C'}]},{companion});
  assert.equal(explicit.atoms[0].element,'C');
  assert.deepEqual(explicit.atoms[0].position,[10,20,30]);
  assert.equal(applyLammpsSettings(raw,{companion,typeMap:{1:'H'}}).atoms[0].element,'H');
  assert.equal(raw.units,'native');
  assert.equal(raw.atoms[0].element,'X');
  assert.equal(r.calls.filter(([action])=>action==='structureClose').length,2);
});

test('conflicts, variable targets and dynamic input are not guessed',async()=>{
  const {lammpsCompanionEvidence,readLammpsCompanions,massElementCandidates}=await api;
  assert.equal(lammpsCompanionEvidence('include other.in\n'+input,'traj.dump','lammps-dump'),null);
  assert.equal(lammpsCompanionEvidence(input.replace('traj.dump','$'+'{name}'),'traj.dump','lammps-dump'),null);
  const r=remote({'in.first':input,'in.second':input.replace('metal','nano').replace('Si O','C H')});
  const context=await readLammpsCompanions(options(r.rpc));
  assert.equal(context.conflict,true);
  assert.equal(context.units,undefined);
  assert.deepEqual(context.typeMap,{});
  assert.deepEqual(massElementCandidates(15.999,'metal'),['O']);
  assert.deepEqual(massElementCandidates(15.999,'lj'),[]);
});

test('a data file is not read unless its name is explicitly linked from matching input',async()=>{
  const {readLammpsCompanions}=await api;
  const data=['LAMMPS data','','1 atoms','1 atom types','','0 10 xlo xhi','0 10 ylo yhi','0 10 zlo zhi','','Masses','','1 15.999','','Atoms # atomic','','1 1 0 0 0',''].join('\n');
  const r=remote({'in.linked':input.replace('dump_modify t element Si O\n',''),'original.data':data,'another.data':data});
  const context=await readLammpsCompanions(options(r.rpc));
  assert.deepEqual(context.masses,{1:15.999});
  assert.deepEqual(context.typeMap,{});
  assert.ok(!r.calls.some(([,name])=>String(name).includes('another.data')));
});

test('does not reuse mappings from another dump lifetime or a truncated candidate list',async()=>{
  const {lammpsCompanionEvidence,readLammpsCompanions}=await api;
  const redefined=input+'undump t\ndump t all custom 10 next.dump id type x y z\ndump_modify t element C H\n';
  assert.equal(lammpsCompanionEvidence(redefined,'traj.dump','lammps-dump'),null);
  assert.equal(lammpsCompanionEvidence(input+'dump t all custom 10 next.dump id type x y z\n','traj.dump','lammps-dump'),null);
  const entries=Object.fromEntries(Array.from({length:9},(_,i)=>['in.'+(i+1),i===0?input:i===8?input.replace('metal','nano'):input.replace('traj.dump','elsewhere.dump')]));
  const r=remote(entries);
  assert.equal(await readLammpsCompanions(options(r.rpc)),null);
  assert.ok(r.calls.every(([action])=>action==='list'));
});
