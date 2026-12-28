// A comparison is a set of independent standard results. Hashes bind each
// member to its slot and its common input, even after the model is uninstalled.
import {batchArchive,readStoredArchive} from './batch.mjs';
import {resultLimit,resultArchive,resultDigest,resultSettings,resultUnits,openResult,openResultFolder,legacyUnloading} from './potential-results.mjs';
import {outputFiles,outputOptions,saveOutputArchive} from './potential-output.mjs';
import {summarizeComparison,sharedFrame,sharedDigest,checkSharedLink,pendingLimit} from './potential-comparison.mjs';
import {comparisonTable,seriesTable,firstForces,velocityTable} from './potential-comparison-tables.mjs';
import {staticEnergySets,relativeTable} from './potential-comparison-energy.mjs';
import {writeXyz} from './md.mjs';
import {fail} from './potential-study.mjs';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const format='MatHPC model comparison',currentVersion=4;
const maxEntries=pendingLimit*(128+2)+80;
const json=v=>JSON.stringify(v,null,2)+'\n';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const token=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_.-]{0,62}$/.test(s)&&!s.endsWith('.');
const label=s=>typeof s==='string'&&s.length>0&&s.length<150&&!/[\u0000-\u001f<>\\]/.test(s);
const number=(i,n=2)=>String(i+1).padStart(n,'0');
const reasons={
  done:'',cancelled:'Cancelled before completion',failed:'Calculation failed. Check the job in the original queue.',
  interrupted:'Application closed before completion',removed:'Member removed or unavailable',unreadable:'Result could not be verified'
};
function verify(valid){
  if(!valid)fail('对比包缺失文件或内容不一致，请使用保存时的完整包。','Incomplete or inconsistent comparison. Choose the complete saved package.');
}
function limit(valid){
  if(!valid)fail('对比 ZIP 超过 64 MiB。请选择保存目录，或单独导出各势结果。','Comparison ZIP exceeds 64 MiB. Save to a folder or export each model separately.');
}
function checkGroup(group,shared,entries){
  const {id,created,models,mode}=group;
  verify(typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id)&&token(mode)&&
    typeof created==='string'&&Number.isFinite(Date.parse(created))&&new Date(created).toISOString()===created&&
    Array.isArray(models)&&models.length>=2&&models.length<=pendingLimit&&Array.isArray(entries)&&
    models.length===entries.length&&new Set(models.map(m=>m.id)).size===models.length);
  for(const [i,m] of models.entries()){
    verify(token(m.id)&&token(m.tag)&&label(m.name)&&label(m.version)&&/^[a-f0-9]{64}$/.test(m.sha256)&&
      equal(m,{id:m.id,name:m.name,version:m.version,sha256:m.sha256,tag:m.tag})&&
      Object.hasOwn(reasons,entries[i].state)&&(entries[i].state==='done')===!!entries[i].packet);
  }
  verify(equal(group,{id,created,models,mode}));
  checkComparisonInput(group,shared);
}
export function checkComparisonInput({mode},shared){
  verify(mode===shared?.settings?.mode&&
    Array.isArray(shared.frames)&&shared.frames.length>=1&&shared.frames.length<=64&&
    shared.frames.every(f=>equal(f,sharedFrame(f)))&&equal(shared.settings,resultSettings(shared.settings))&&
    equal(shared.output,resultSettings(shared.output))&&Object.keys(shared).every(k=>['frames','settings','velocities','output'].includes(k)));
  outputOptions(shared.output);
  const vel=shared.velocities;
  verify(shared.settings.start==='velocities'?Array.isArray(vel)&&vel.length===shared.frames[0].atoms.length&&
    vel.every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)):vel===undefined);
}
export function comparisonName(group){
  return 'MatHPC-compare-'+group.mode+'-'+group.created.slice(0,10)+'-'+group.id.slice(0,8);
}
function directory(model,i){
  const tag=model.tag.slice(0,42).replace(/[.]+$/,'');
  return 'models/'+number(i)+'-'+tag;
}
function readme(profile,version,relative){
  return [
    'MatHPC · 多势对比 / Model comparison',
    '用通用势工作台打开完整对比 ZIP 或目录。单势结果也可以单独打开。',
    'Open the complete ZIP or folder in the potential workbench. Each result.mhresult also opens separately.',
    '',
    'comparison.tsv   各势汇总，按选择顺序排列 / Summary in selection order',
    'manifest.json    版本、成员状态、单位、逐文件 SHA-256 / Versions, status, units and digests',
    'shared/          共用结构、设置和适用时的初速度 / Inputs and initial velocities when available',
    'compare/         每段各自的时间序列与首帧力差（如适用） / Per-segment series and matched first-frame forces where available',
    'models/          各势独立的状态和完整结果包 / Individual status and complete results',
    profile==='full'?'output/          每个势的自选输出，详见对应 export.json / Selected outputs per model, indexed by export.json':
      '未另附自选输出。可以从结果包重新导出。 / No extra copies of selected outputs. Re-export from each result.',
    '',
    '根层和 compare 中序号从 1 开始。各势内部表格遵循各自清单。NA 表示无数据或不适用。',
    'Member, frame, segment and row numbers in the comparison start at 1. Member exports use their own manifest. NA means unavailable.',
    '各势能量零点可能不同。势能变化按同一势、同一段、相同位点顺序的首帧计算。压力正值为压缩。',
    'Energy references can differ. Potential-energy changes are relative to each segment start with the same site order. Compression is positive.',
    ...(version>=2?[
      '各势独立演化后，步号或时间相同不代表构型相同。请勿据轨迹能量变化判断结构稳定性或模型精度。',
      'An equal time or step does not imply equal geometry. Trajectory changes cannot rank stability or model accuracy.',
      ...(relative?[
        'compare/relative-energies.tsv  按组成和边界分组，各势共用每组首个固定构型 A。ΔE = 1000 × (E_B/N_B − E_A/N_A)，单位 meV/原子。',
        'Fixed geometries share the first reference A per composition and boundary group. Each model reports its own B minus A in meV/atom.',
        '重开时可切换 A、B 并另存所选结构对。整包始终保留每组的默认参照。',
        'Reopen to choose A and B and save the selected pair. The full package keeps the default references.'
      ]:[])
    ]:[]),
    '力差为各势减 01 主势，仅比较构型和位点顺序完全一致的首帧。RMS 为逐原子力差矢量的均方根。',
    'Force differences subtract member 01 on identical first-frame geometries and site order. RMS uses vector norms per atom.',
    '输入速度保存在 shared/input.json。零时刻实测速度一致时另存 shared/velocities.dat。单位为 Å/fs。',
    'Imported velocities are in shared/input.json. Matching recorded time-zero velocities are in shared/velocities.dat. Both use Å/fs.',
    ''].join('\n');
}

// Full comparisons include byte-verified copies of user-facing DAT exports.
// v3 also carries corrected pressure labels, branches and sampling statistics.
// v4 distinguishes structure units and selected channels in custom output.
// Retain earlier versions whenever the derived bytes are unchanged.
function archiveVersion({entries,shared},profile){
  if(profile!=='full')return 2;
  const o=outputOptions(shared.output);
  if(o.level==='custom'&&entries.some(e=>e.packet))return currentVersion;
  return o.properties&&entries.some(({packet:p})=>
    p&&(legacyUnloading(p)||['displacement','ensemble_stats','ensemble_blocks','thermal_states'].some(key=>p.tables[key])))?3:2;
}
async function* members(batch,profile,version=archiveVersion(batch,profile)){
  const {group,shared,entries}=batch;
  verify(['full','results'].includes(profile));
  checkGroup(group,shared,entries);
  const summary=summarizeComparison(batch),digest=await sharedDigest(shared);
  // Check all links before yielding even the first file in a streaming export.
  for(const {packet} of entries)if(packet)checkSharedLink(packet,digest);
  const modelIndex=[],members=[];
  const text=(name,s)=>({name,bytes:encoder.encode(s)});
  async function* content(){
    yield text('comparison.tsv',comparisonTable(summary.rows));
    const relative=version>=2?relativeTable(staticEnergySets(batch)):null;
    yield text('README.txt',readme(profile,version,relative));
    yield text('shared/input.json',json(shared));
    for(const [i,f] of shared.frames.entries()){
      yield text('shared/structure-'+number(i,3)+'.extxyz',writeXyz(f,'extxyz'));
    }
    if(summary.initialVelocities)yield text('shared/velocities.dat',velocityTable(entries.find(e=>e.packet).packet.rows[0].frame,summary.initialVelocities));
    const forces=firstForces(entries),series=seriesTable(entries);
    if(forces)yield text('compare/first-forces.tsv',forces);
    if(series)yield text('compare/series.tsv',series);
    if(relative)yield text('compare/relative-energies.tsv',relative);
    for(const [i,{state,packet:p}] of entries.entries()){
      const model=group.models[i],root=directory(model,i);
      const status={member:i+1,modelId:model.id,directory:root,state,reason:reasons[state],resultId:p?.id??null};
      modelIndex.push(status);
      yield text(root+'/status.json',json({...status,model}));
      if(!p)continue;
      yield {name:root+'/result.mhresult',bytes:new Uint8Array(await (await resultArchive(p)).arrayBuffer())};
      if(profile==='full'){
        let files;
        try{files=outputFiles(p,shared.output,{legacyTables:version<3,legacyExport:version<4});}
        catch(e){
          fail(model.name+' · '+e.message+' 可改选「仅结果包与对比」。',
            model.name+' · '+(e.english??e.message)+' Try “Results and comparison only”.');
        }
        for(const f of files)yield text(root+'/output/'+f.name,f.text);
      }
    }
  }
  for await(const f of content()){
    verify(f.name.length<=140);
    members.push({name:f.name,bytes:f.bytes.length,sha256:await resultDigest(f.bytes)});
    yield f;
  }
  yield text('manifest.json',json({format,version,group,profile,units:resultUnits,firstMember:1,inputDigest:digest,
    recordedVelocities:summary.velocityMismatch?'different':summary.initialVelocities?'matched':'unavailable',modelIndex,members}));
}
export async function comparisonArchive(batch,profile='full'){
  const files=[];let size=22;
  for await(const f of members(batch,profile)){
    size+=76+f.name.length*2+f.bytes.length;
    limit(size<=resultLimit&&files.length<maxEntries);
    files.push(f);
  }
  return batchArchive(files);
}
export async function saveComparison(batch,profile,win=window){
  const name=comparisonName(batch.group)+(profile==='results'?'-results':'')+'.zip';
  return saveOutputArchive(name,await comparisonArchive(batch,profile),win);
}

export async function writeComparisonFolder(batch,parent,profile='full'){
  const name=comparisonName(batch.group);
  checkGroup(batch.group,batch.shared,batch.entries);
  try{
    await parent.getDirectoryHandle(name);
    fail('此对比目录已存在，请另选位置。','Comparison folder exists. Choose another location.');
  }catch(e){if(e.name!=='NotFoundError')throw e;}
  // Resolve derived selections before writing anything, e.g. an XYZ-only
  // molecule requested as a periodic POSCAR or an out-of-range stride.
  if(profile==='full')for(const e of batch.entries)if(e.packet)outputFiles(e.packet,batch.shared.output);
  let root;
  // Write the manifest last. Interrupted folders cannot look complete.
  for await(const f of members(batch,profile)){
    root??=await parent.getDirectoryHandle(name,{create:true});
    const parts=f.name.split('/'),leaf=parts.pop();
    let dir=root;
    for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true});
    const file=await dir.getFileHandle(leaf,{create:true}),out=await file.createWritable();
    try{await out.write(f.bytes);await out.close();}catch(e){await out.abort().catch(()=>{});throw e;}
  }
  return name;
}

async function openComparison(files,m){
  verify([1,2,3,currentVersion].includes(m.version)&&m.format===format&&files.size<=maxEntries&&m.members?.length===files.size-1&&
    Array.isArray(m.modelIndex)&&Array.isArray(m.group?.models)&&m.modelIndex.length===m.group.models.length&&
    m.modelIndex.length>=2&&m.modelIndex.length<=pendingLimit);
  const read=async name=>{
    const file=files.get(name);
    verify(file!=null);
    return file instanceof Uint8Array?file:new Uint8Array(await file.arrayBuffer());
  };
  const shared=JSON.parse(decoder.decode(await read('shared/input.json'))),group=m.group,entries=[];
  verify(await sharedDigest(shared)===m.inputDigest);
  const ids=new Set();
  for(const [i,record] of m.modelIndex.entries()){
    const model=group.models[i];
    verify(token(model.tag)&&record.directory===directory(model,i)&&Object.hasOwn(reasons,record.state));
    const entry={state:record.state};
    if(entry.state==='done'){
      const packet=await openResult(await read(record.directory+'/result.mhresult'));
      verify(packet.id===record.resultId&&!ids.has(packet.id));
      ids.add(packet.id);entry.packet=packet;entry.id=packet.id;
    }
    entries.push(entry);
  }
  const batch={group,shared,entries};
  // Recompute tables, manifest and selected files. No trusted job IDs are
  // imported, and a modified TSV with a newly computed hash is still rejected.
  let count=0;
  for await(const derived of members(batch,m.profile,m.version)){
    const bytes=await read(derived.name);
    verify(derived.bytes.length===bytes.length&&derived.bytes.every((x,i)=>x===bytes[i]));
    count++;
  }
  verify(files.size===count);
  return batch;
}
function invalid(e){
  if(e?.english)throw e;
  verify(false);
}
export async function openResultOrComparison(source){
  limit(!(source?.size>resultLimit||source?.byteLength>resultLimit));
  try{
    const bytes=source instanceof Uint8Array?source:new Uint8Array(source instanceof ArrayBuffer?source:await source.arrayBuffer());
    const files=readStoredArchive(bytes,{limit:resultLimit,maxEntries});
    const m=JSON.parse(decoder.decode(files.get('manifest.json')));
    return m?.format===format?await openComparison(files,m):await openResult(bytes);
  }catch(e){invalid(e);}
}
export async function openResultOrComparisonFolder(selection){
  try{
    const files=new Map();let root=null,total=0;
    for(const file of selection){
      const [parent,...parts]=file.webkitRelativePath.split('/'),key=parts.join('/');
      root??=parent;
      verify(parent&&root===parent&&key&&key.length<=140&&!files.has(key)&&files.size<maxEntries&&
        file.size<=resultLimit&&(total+=file.size)<=resultLimit*(2*pendingLimit+2));
      files.set(key,file);
    }
    const m=JSON.parse(decoder.decode(await files.get('manifest.json').arrayBuffer()));
    return m?.format===format?await openComparison(files,m):await openResultFolder(selection);
  }catch(e){invalid(e);}
}
