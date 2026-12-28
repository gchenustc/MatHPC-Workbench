// Case records stay in this browser profile. Never persist raw lines, input
// text, credentials, environment variables, absolute OS paths or RPC tokens.
const base='rdt.case.events.v1:';
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const engines=['VASP','CP2K','LAMMPS'];
const types=new Set(['input','structure','restart','submitted','observed','output','point','figure','data','batch','model']);
export const caseName=value=>typeof value==='string' && value.length<=255 && !!value.trim() &&
    !/[\\/\x00-\x1f]/.test(value) && !['.','..'].includes(value);
export const shortFile=value=>String(value ?? '').split(/[/\\]/).at(-1);
const prefix=(server,folder)=>base+JSON.stringify([server,folder])+':';
const number=v=>Number.isFinite(v)?v:undefined;
const keys=new Set(['ENCUT','EDIFF','EDIFFG','ISMEAR','SIGMA','IBRION','NSW','NELM','ISIF','ISPIN','POTIM','TEBEG','TEEND',
    'KSPACING','ISTART','ICHARG','ISYM','LREAL','PREC','GGA','NCORE','KPAR','ALGO','ISPIN','LASPH','LORBIT',
    'RUN_TYPE','CUTOFF','REL_CUTOFF','EPS_SCF','MAX_SCF','NGRIDS','EPS_DEFAULT','STEPS','TIMESTEP','ENSEMBLE',
    'TEMPERATURE','STEP_START_VAL','TIME_START_VAL','UKS','MULTIPLICITY','CHARGE','SCHEME',
    'UNITS','ATOM_STYLE','BOUNDARY','RUN','MINIMIZE','THERMO','RESET_TIMESTEP','DIMENSION','PAIR_STYLE']);
const valuePattern=/^[a-z0-9+\-_*.\s[\]/,]{1,60}$/i;
function sanitizeParams(fields){
    const out={};
    for(const [key,value] of Object.entries(fields || {})){
        if(keys.has(key) && typeof value==='string' && valuePattern.test(value) && !/[\r\n]/.test(value))out[key]=value;
    }
    return out;
}
export function inputSummary(text){
    const params={},repeated=new Set();
    let continuation=false,includes=false,unfinished=false;
    for(const raw of String(text).split(/\r\n?|\n/)){
        const content=raw.replace(/[#!].*$/,'').trim();
        if(/^@(?:INCLUDE|IF)\b/i.test(content)||/^include\s+/i.test(content))includes=true;
        if(/^&EXT_RESTART\b|^(?:read_restart|WFN_RESTART_FILE_NAME|RESTART_FILE_NAME)\s+/i.test(content))continuation=true;
        for(const line of content.split(';')){
            const m=/^\s*([a-z]\w*)\s*(?:=\s*|\s+)(.+?)\s*$/i.exec(line);
            if(!m)continue;
            const key=m[1].toUpperCase(),value=m[2].replace(/\s+/g,' ').trim();
            if(!keys.has(key))continue;
            if(!valuePattern.test(value)){unfinished=true;continue;}
            if(key==='ISTART' && /^[123]$/.test(value))continuation=true;
            if(key in params && params[key]!==value)repeated.add(key);
            params[key]=value;
        }
    }
    return {params,continuation,includes,unfinished,repeated:[...repeated]};
}
export function changedParameters(before,after){
    const a=sanitizeParams(before),b=sanitizeParams(after);
    return [...new Set([...Object.keys(a),...Object.keys(b)])].sort().filter(k=>a[k]!==b[k])
        .map(key=>({key,before:a[key],after:b[key]}));
}

// Link by run and record ordinal, then check actual row evidence. A step
// number alone cannot select a restart unambiguously.
export function casePoint(value){
    if(!value || !engines.includes(value.engine) || !integer(value.run) || value.run<1 || !integer(value.index))return;
    const v={kind:'case-record',engine:value.engine,run:value.run,index:value.index};
    for(const name of ['line','offset','size','mtime'])if(integer(value[name]))v[name]=value[name];
    for(const name of ['step','time','value'])if(number(value[name])!=null)v[name]=value[name];
    if(typeof value.metric==='string' && /^[a-zA-Z][\w.-]{0,40}$/.test(value.metric))v.metric=value.metric;
    if(value.evaluations===true && v.engine==='CP2K')v.evaluations=true;
    if(typeof value.signature==='string' && /^[a-f0-9]{64}$/.test(value.signature))v.signature=value.signature;
    if(v.step==null && v.line==null && v.offset==null && v.value==null)return;
    return v;
}
export function rowPoint(engine,run,index,row,info={}){
    if(!row)return;
    const ref=engine==='VASP'?row.refs?.step:engine==='CP2K'?(row.logRef ?? row.evalRef):null;
    let metric=info.metric,value;
    if(engine==='VASP'){metric??='toten';value=row.data?.[metric];}
    if(engine==='CP2K'){metric??='potential';value=row[metric];}
    if(engine==='LAMMPS'){
        const cols=info.columns || [];
        metric??=cols.find(c=>['pe','etotal','temp'].includes(c.key))?.key;
        value=row.values?.[cols.findIndex(c=>c.key===metric)];
    }
    return casePoint({...info,engine,run,index,step:row.step,time:engine==='CP2K'?row.time:undefined,
        line:ref?.line ?? row.line,offset:ref?.start ?? row.lineOffset,metric,value});
}
export function matchesPoint(asked,actual){
    const a=casePoint(asked),b=casePoint(actual);
    if(!a || !b || !!a.evaluations!==!!b.evaluations)return false;
    for(const k of ['engine','run','index','step','line','offset','time','size','mtime','signature'])
        if(a[k]!=null && a[k]!==b[k])return false;
    return a.value==null || (a.metric===b.metric && a.value===b.value);
}
export function classifyCaseItem(name){
    if(!caseName(name))return;
    if(/(?:\.restart(?:[.-]\d+)?|\.restart\.bak-\d+|\.wfn(?:\.bak-\d+)?|\.rst|\.checkpoint|\.chk)$|^(?:WAVECAR|TMPCAR|TAUCAR|vaspwave\.h5|restart(?:\..*)?)$/i.test(name))return 'restart';
    if(/^(?:INCAR|KPOINTS|POTCAR)(?:[._-].*)?$|^in(?:\.|$)|\.(?:inp|inc|lmp|in)$/i.test(name))return 'input';
    if(/^(?:POSCAR|CONTCAR|XDATCAR)(?:[._-].*)?$|\.(?:xyz|extxyz|pdb|cif|vasp|data|dump|lammpstrj|xdatcar|traj|dcd)$/i.test(name))return 'structure';
    if(/^(?:OUTCAR|OSZICAR|PROCAR|DOSCAR|CHGCAR|ELFCAR|LOCPOT|EIGENVAL|log\.lammps|cp2k|stdout|stderr|output)(?:[._-].*)?$|\.(?:out|err|log|ener|cell|cube|pdos|o\d+|e\d+)$/i.test(name))return 'output';
    if(/\.(?:sbatch|pbs|slurm|sh|job)$/i.test(name))return 'script';
    if(/\.(png|tiff?|pdf|svg)$/i.test(name))return 'figure';
}
function safeEvent(row){
    if(!row || !types.has(row.type) || !integer(row.at) || row.at>8640000000000000)return;
    const v={type:row.type,at:row.at};
    for(const k of ['name','artifact','script'])if(caseName(row[k]))v[k]=row[k];
    if(engines.includes(row.engine))v.engine=row.engine;
    for(const k of ['run','size','mtime','count','frame','atoms','start'])if(integer(row[k]))v[k]=row[k];
    for(const k of ['step','time'])if(Number.isFinite(row[k]))v[k]=row[k];
    if(/^\d[\w.\[\]_-]{0,100}$/.test(row.job || '') && ['slurm','pbs'].includes(row.scheduler)){
        v.job=String(row.job);v.scheduler=row.scheduler;
        if(typeof row.state==='string' && /^[A-Z_+]{1,36}$/i.test(row.state))v.state=row.state;
    }
    if(row.params)v.params=sanitizeParams(row.params);
    if(row.continuation)v.continuation=true;
    if(row.incomplete)v.incomplete=true;
    if(row.failed)v.failed=true;
    if(row.ended)v.ended=true;
    if(row.point && row.name===v.name && v.name)v.point=casePoint(row.point);
    if(!v.name && !v.job && !v.artifact)return;
    return v;
}
function list(storage,key){
    const out=[];
    for(let i=0;i<storage.length;i++){
        const id=storage.key(i);
        if(!id?.startsWith(key))continue;
        try{
            const value=safeEvent(JSON.parse(storage.getItem(id)));
            if(value)out.push({...value,id});
        }catch{}
    }
    return out.sort((a,b)=>b.at-a.at || b.id.localeCompare(a.id));
}
export function caseHistory(storage,server,folder){
    try{return list(storage,prefix(server,folder));}catch{return [];}
}
export function recordCase(storage,server,folder,data){
    if(!storage || !server || !folder)return false;
    const v=safeEvent({at:Date.now(),...data});
    if(!v)return false;
    const key=prefix(server,folder);
    try{
        const prior=list(storage,key);
        const last=prior.find(p=>p.type===v.type && p.name===v.name && p.run===v.run && p.job===v.job);
        if(last && !['figure','data','submitted','batch','model'].includes(v.type)){
            const {at,id,...prev}=last;
            const {at:ignore,...now}=v;
            if(JSON.stringify(prev)===JSON.stringify(now))return true;
        }
        // One key per event prevents detached windows overwriting each other's records.
        const id=key+v.at+'-'+Math.random().toString(36).slice(2);
        storage.setItem(id,JSON.stringify(v));
        for(const stale of prior.slice(99))storage.removeItem(stale.id);
        if(storage.length>1200){
            for(const stale of list(storage,base).slice(1200))storage.removeItem(stale.id);
        }
        return true;
    }catch{return false;}
}
export function clearCaseHistory(storage,server,folder){
    const key=prefix(server,folder);
    const ids=[];
    for(let i=0;i<storage.length;i++)if(storage.key(i)?.startsWith(key))ids.push(storage.key(i));
    for(const id of ids)storage.removeItem(id);
}
export function timelineRows(entries,records){
    const files=entries.flatMap(entry=>{
        const type=!entry.dir && !entry.link && classifyCaseItem(entry.name);
        return type ? [{name:entry.name,type,file:true,size:entry.size,at:entry.modified||0}] : [];
    });
    return [...files,...records].sort((a,b)=>b.at-a.at || Number(!!a.file)-Number(!!b.file) ||
        (b.run||0)-(a.run||0) || (a.name||'').localeCompare(b.name||''));
}

export function curvePoint(run,index){
    const c=run.curve,loc=c?.locator;
    if(!loc || !integer(index) || index>=c.x.length || !Number.isFinite(c.y[index]))return;
    return casePoint({engine:run.engine,run:run.segment,index,step:loc.steps[index],time:run.engine==='CP2K'?loc.times[index]:undefined,
        line:loc.lines[index],offset:loc.offsets[index],size:run.size,mtime:run.mtime,
        signature:run.caseSignature,metric:loc.metric,value:c.y[index],evaluations:run.evaluations});
}
const metricNamesByKey=new Map(Object.entries({
    toten:'energy',potential:'energy',pe:'energy',etotal:'energy',volume:'volume',vol:'volume',
    pressure:'pressure',press:'pressure',temperature:'temperature',temp:'temperature',
    magTotal:'moment',magNorm:'moment',mullikenMax:'moment',hirshfeldMax:'moment',
    forceMax:'force',maxForce:'force',fmax:'force'
}));
export const pointQuantity=point=>metricNamesByKey.get(point?.metric);
export function pointOnCurve(run,bookmark){
    const point=casePoint(bookmark);
    if(!point || point.run!==run.segment)return;
    const actual=curvePoint(run,point.index);
    if(!actual)return;
    // A deliberate change of plotted quantity can keep the same row if
    // the source digest and its physical record locator still agree.
    if(point.metric!==actual.metric){
        if(!point.signature || (!point.line && point.offset==null && point.step==null))return;
        delete point.value;
    }
    return matchesPoint(point,actual)?point.index:undefined;
}
export function runWarnings(row,previous){
    const warnings=[];
    if(!row.count)warnings.push('empty');
    if(row.failed || row.outside?.length)warnings.push('failed');
    if(!row.ended)warnings.push('open');
    if(row.partial || row.pending)warnings.push('partial');
    if(['limit','unconverged'].includes(row.scf) || row.unpaired)warnings.push('scf');
    if(row.optimization && row.optimization!=='converged')warnings.push('relax');
    if(previous?.name===row.name && row.firstStep!=null && previous?.step>=row.firstStep)warnings.push('overlap');
    return warnings;
}
