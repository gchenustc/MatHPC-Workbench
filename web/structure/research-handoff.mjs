// Local-only projection. Do not serialize API objects, directory entries, parsed
// runs, or history directly: even a case-history "id" contains server and path.
import {caseName,classifyCaseItem} from './case-ledger.mjs';
import {thermoColumnUnit} from './lammps-thermo.mjs';

const engines=['VASP','CP2K','LAMMPS'];
const kinds=['input','structure','restart','submitted','observed','output','point','figure','data','batch','model'];
const metrics=['toten','potential','pe','etotal','volume','vol','pressure','press','temperature','temp',
    'magTotal','magNorm','mullikenMax','hirshfeldMax','forceMax','maxForce','fmax'];
const states=('PENDING RUNNING COMPLETED CANCELLED FAILED TIMEOUT OUT_OF_MEMORY NODE_FAIL SUSPENDED PREEMPTED '+
    'COMPLETING CONFIGURING BOOT_FAIL DEADLINE REQUEUED RESIZING REVOKED SPECIAL_EXIT STAGE_OUT STOPPED '+
    'PD R CG CD CA F TO NF OOM S Q H W T E B X C').split(' ');
const numeric=new Set(('ENCUT EDIFF EDIFFG ISMEAR SIGMA IBRION NSW NELM ISIF ISPIN POTIM TEBEG TEEND KSPACING ISTART '+
    'ICHARG ISYM NCORE KPAR LORBIT CUTOFF REL_CUTOFF EPS_SCF MAX_SCF NGRIDS EPS_DEFAULT STEPS TIMESTEP TEMPERATURE '+
    'STEP_START_VAL TIME_START_VAL MULTIPLICITY CHARGE RUN THERMO RESET_TIMESTEP DIMENSION').split(' '));
const bool='TRUE FALSE .TRUE. .FALSE. T F';
const choices=new Map(Object.entries({
    LREAL:bool+' AUTO ON OFF',LASPH:bool,UKS:bool,PREC:'LOW MEDIUM HIGH NORMAL ACCURATE SINGLE',
    GGA:'PE PS RP RE 91 AM',ALGO:'NORMAL FAST VERYFAST ALL DAMPED EXACT NONE EIGENVAL',
    RUN_TYPE:'ENERGY ENERGY_FORCE MD GEO_OPT CELL_OPT BAND VIBRATIONAL_ANALYSIS',
    ENSEMBLE:'NVE NVT NPT_I NPT_F NPH_I NPH_F',SCHEME:'MONKHORST-PACK GAMMA',
    UNITS:'REAL METAL SI CGS ELECTRON MICRO NANO LJ',ATOM_STYLE:'ATOMIC CHARGE FULL MOLECULAR BOND ANGLE SPHERE',
    PAIR_STYLE:'REAXFF REAX/C DEEPMD HDNNP ZBL EAM EAM/ALLOY LJ/CUT'
}).map(([key,v])=>[key,v.split(' ')]));
function safeParameter(key,value){
    if(typeof value!=='string' || value.length>60 || /[\r\n\t]/.test(value))return;
    if(numeric.has(key) && /^(?:\[(?:Ry|Ha|eV|K|fs|ps|angstrom|bohr)\] )?[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[ed][+-]?\d{1,3})?$/i.test(value))return value;
    if(key==='BOUNDARY' && /^[pfsm]{1,2} [pfsm]{1,2} [pfsm]{1,2}$/.test(value))return value;
    if(choices.get(key)?.includes(value.toUpperCase()) && /^[a-z0-9./_-]+$/i.test(value))return value;
}
const quantities={
    energy:['TOTEN','Epot','Etot'],temperature:['T'],pressure:['Pext','P'],volume:['V','Area'],
    force:['max |F|','max |Fᵢ|'],moment:['M','|M|','Mulliken max |Mᵢ|','Hirshfeld max |Mᵢ|']
};
const units=new Set(['eV','Ha','Å³','kbar','bar','K','eV/Å','Ha/bohr','μB','?']);
for(const style of ['real','metal','si','cgs','electron','micro','nano','lj']){
    for(const key of ['pe','vol','press','temp','fmax']){
        for(const dim of [null,2,3])units.add(thermoColumnUnit(key,style,null,dim));
    }
    units.add(thermoColumnUnit('pe',style,'per-atom'));
}
const known=(list,v)=>list.includes(v)?v:undefined;
const natural=v=>Number.isSafeInteger(v) && v>=0?v:undefined;
const step=v=>Number.isSafeInteger(v)?v:undefined;
const maxEvents=100,maxRuns=100;
function aliases(prefix){
    const map=new Map();
    return key=>{
        if(!map.has(key))map.set(key,prefix+(map.size+1));
        return map.get(key);
    };
}
function project({entries=[],records=[],runs=[],truncated=false}){
    const files={},events=[],status=[],settings=[],tables=[],seen=new Set();
    const source=aliases('F'),job=aliases('J');
    let rejected=0,skippedMetrics=0;
    for(const e of entries){
        const type=!e?.dir && !e?.link && classifyCaseItem(e?.name);
        if(type)files[type]=(files[type] || 0)+1;
    }
    const addOutput=(r,file,run)=>{
        const key=file+':'+run;
        if(seen.has(key))return;
        seen.add(key);
        status.push({file,engine:known(engines,r.engine),run,step:step(r.step),
            state:r.failed===true?'error':r.ended===true?'end-marker':'unconfirmed',
            partial:r.partial===true || r.incomplete===true || undefined,
            scf:known(['converged','unconverged','limit','unknown'],r.scf),
            optimization:known(['converged','unconverged','limit','unknown'],r.optimization)});
    };
    // Only the explicitly opened log, never the full trace, raw lines, or its signature.
    for(const r of runs.slice(-maxRuns)){
        if(!engines.includes(r?.engine) || !caseName(r.name) || !natural(r.segment))continue;
        const file=source(r.name),run=r.segment;
        addOutput(r,file,run);
        for(const [key,valid] of Object.entries(quantities)){
            const m=r.metrics?.[key];
            if(!m)continue;
            if(!valid.includes(m.quantity) || typeof m.unit!=='string' || !units.has(m.unit) || !Number.isFinite(m.value)){
                skippedMetrics++;continue;
            }
            tables.push({file,engine:r.engine,run,step:step(r.step),quantity:m.quantity,value:m.value,unit:m.unit});
        }
    }
    // caseHistory is newest first. The latest observation is a snapshot, not a live queue query.
    for(const r of records.slice(0,maxEvents)){
        if(!kinds.includes(r?.type))continue;
        const file=caseName(r.name)?source(r.name):undefined;
        const scheduler=known(['slurm','pbs'],r.scheduler);
        const id=scheduler && typeof r.job==='string' && r.job?job(scheduler+':'+r.job):undefined;
        const p=r.point,engine=known(engines,p?.engine) || known(engines,r.engine);
        const run=natural(p?.run) || natural(r.run);
        events.push({event:events.length+1,type:r.type,file,job:id,engine,run,step:step(p?.step) ?? step(r.step),
            record:natural(p?.index)!=null?p.index+1:undefined,line:natural(p?.line),metric:known(metrics,p?.metric)});
        if(r.type==='output' && file)addOutput(r,file,run);
        if(id && (r.type==='submitted' || r.type==='observed') && !seen.has(id)){
            seen.add(id);
            status.push({job:id,scheduler,state:known(states,r.state) || (r.type==='submitted'?'submitted':'unknown')});
        }
        if(file && (r.type==='input' || r.type==='restart') && r.params){
            const params={};
            for(const [key,value] of Object.entries(r.params)){
                const safe=safeParameter(key,value);
                if(safe!=null)params[key]=safe;else rejected++;
            }
            if(Object.keys(params).length)settings.push({file,engine,params,partial:r.incomplete===true || undefined,
                restart:r.continuation===true || undefined});
        }
    }
    return {files,events,status,settings,tables,rejected,skippedMetrics,
        limited:truncated===true || records.length>maxEvents,runsLimited:runs.length>maxRuns};
}

const tableFields=['file','engine','run','step','quantity','value','unit'];
const tsv=rows=>[tableFields.join('\t'),...rows.map(row=>tableFields.map(k=>row[k] ?? '').join('\t'))].join('\n')+'\n';
const followupText={
    job:['重新核对队列或记账记录；本包不是实时查询。','Confirm queue or accounting status; this is not a live query.'],
    output:['检查报错、未结束的运行段及续算文件。','Review errors, incomplete runs and restart files.'],
    convergence:['核对收敛；结束标记不等于科学验收。','Check convergence; an end marker does not certify a result.'],
    input:['核对参数快照、包含文件及重复设置。','Check input snapshots, included files and duplicate settings.'],
    figure:['对照原始日志核实图表对应的运行段与记录。','Check figure run and record references against the source log.']
};
function followups(data){
    const tasks=[];
    if(data.status?.some(s=>s.job))tasks.push('job');
    if(data.status?.some(s=>s.file && (s.state!=='end-marker' || s.partial)))tasks.push('output');
    if(data.status?.some(s=>s.file) || data.tables)tasks.push('convergence');
    if(data.settings)tasks.push('input');
    if(data.evidence?.events.some(e=>e.type==='figure' || e.type==='data'))tasks.push('figure');
    return tasks;
}
function report(data,english){
    const tr=(zh,en)=>english?en:zh;
    const lines=['MatHPC Workbench  /  '+tr('科研交接包','Research handoff'),
        tr('本机快照，非实时查询。F 为匿名来源，J 为匿名作业。各组按最近记录优先；数值表按运行段排列。',
           'Local snapshot, not a live query. F = source, J = job. Newest observations first; table in run order.'),
        tr('不含主机、账号、路径、文件名、作业号、凭据、原文件或图片。','No host, account, path, filename, job ID, credentials, originals or images.')];
    const heading=(zh,en)=>lines.push('','## '+tr(zh,en));
    const fields=obj=>Object.entries(obj).filter(([,v])=>v!=null).map(([k,v])=>k+'='+v).join('  ');
    if(data.evidence){
        heading('证据与图表来源（record 从 1 起）','Evidence and figure provenance (one-based record)');
        const {files,events,limited}=data.evidence;
        if(Object.keys(files).length)lines.push(tr('目录分类：','File counts: ')+fields(files));
        if(limited)lines.push(tr('目录或历史列表有截断。','Listing or history truncated.'));
        for(const row of events)lines.push(fields(row));
    }
    if(data.status){
        heading('最近观测状态（结束标记不代表收敛）','Latest observations (end marker does not imply convergence)');
        for(const row of data.status)lines.push(fields(row));
    }
    if(data.settings){
        heading('参数摘录（非完整输入）','Settings excerpts (not full inputs)');
        for(const {params,...meta} of data.settings)lines.push(fields(meta)+'  |  '+fields(params));
    }
    if(data.tables){
        heading('当前输出各段末条记录（? 表示单位未知）','Final record per run from the current output (? = unit unknown)');
        if(data.runsLimited)lines.push(tr('仅列最近 100 段。','Only the last 100 runs are shown.'));
        lines.push(tsv(data.tables).trimEnd());
    }
    if(data.followups?.length){
        heading('待核对事项','Follow-up checks');
        for(const key of data.followups)lines.push('• '+tr(...followupText[key]));
    }
    return lines.join('\n')+'\n';
}

const encoder=new TextEncoder();
async function describe({name,text}){
    const bytes=encoder.encode(text);
    const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
    return {name,bytes:bytes.length,sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')};
}
async function archiveFiles(data,text){
    const files=[{name:'report.txt',text}];
    if(data.tables)files.push({name:'results.tsv',text:tsv(data.tables)});
    const hashes=await Promise.all(files.map(describe));
    const manifest={schema:'mathpc.handoff.v1',...data,files:hashes};
    const index={name:'manifest.json',text:JSON.stringify(manifest,null,2)+'\n'};
    const sums=[...hashes,await describe(index)].map(f=>f.sha256+'  '+f.name).join('\n')+'\n';
    return [...files,index,{name:'SHA256SUMS',text:sums}];
}

// No arbitrary attachment or metadata argument. Preview and save share the same projection.
export function handoffPreview(source,include={},english=false){
    const {files,events,status,settings,tables,rejected,skippedMetrics,limited,runsLimited}=project(source);
    const counts={evidence:Object.values(files).reduce((sum,n)=>sum+n,0)+events.length,
        status:status.length,settings:settings.length,tables:tables.length};
    const data={};
    if(counts.evidence && (include.evidence ?? true))data.evidence={files,events,limited};
    if(counts.status && (include.status ?? true))data.status=status;
    if(counts.settings && include.settings===true)data.settings=settings;
    if(counts.tables && include.tables===true){data.tables=tables;data.runsLimited=runsLimited;}
    const tasks=followups(data);
    counts.followups=tasks.length;
    if(tasks.length && (include.followups ?? true))data.followups=tasks;
    const empty=!Object.keys(data).length;
    const text=empty?'':report(data,english);
    return {counts,rejected,skippedMetrics,empty,text,files:async()=>{
        if(empty)throw Error('Empty handoff');
        return archiveFiles(data,text);
    }};
}
