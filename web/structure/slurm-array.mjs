// Job arrays share their allocation and run one existing Bash script per
// folder. The array index is a foreign key, not an offset in the retry list.
const fail=(key,line)=>{throw Object.assign(Error(key),{array:key,line});};
function integer(raw,max,min=1){
    const n=Number(raw);
    if(!/^(0|[1-9]\d*)$/.test(String(raw))||!Number.isSafeInteger(n)||n<min||n>max)fail('number');
    return n;
}
const schema='mathpc.slurm-array/1';
const safe=s=>typeof s==='string'&&!/[\u0000-\u001f\u007f|\\]/.test(s)&&s.length<=512;
function checked(cases){
    if(!Array.isArray(cases)||!cases.length||cases.length>4096)fail('size');
    const ids=new Set(),paths=new Set();
    return cases.map((row,i)=>{
        const {index,folder,parameter=''}=row??{};
        if(!Number.isInteger(index)||index<0||index>4000000||!safe(folder)||
           folder!==folder.trim()||folder.split('/').some(x=>!x||x==='..'||x==='.')||
           /^[a-z]:/i.test(folder)||!safe(parameter))fail('case',i+1);
        if(ids.has(index)||paths.has(folder))fail('duplicate',i+1);
        ids.add(index);paths.add(folder);
        return {index,folder,parameter};
    });
}
export function readCases(text){
    if(typeof text!=='string'||text.length>3000000)fail('size');
    return checked(text.replace(/^\uFEFF/,'').split(/\r?\n/).map((line,i)=>{
        if(!line.trim())return null;
        const cols=line.split(/[|\t]/).map(s=>s.trim());
        if(cols.length<2||cols.length>3||!/^(0|[1-9]\d*)$/.test(cols[0]))fail('case',i+1);
        return {index:Number(cols[0]),folder:cols[1],parameter:cols[2]||''};
    }).filter(Boolean));
}

const retryable=new Set(['CANCELLED','TIMEOUT','FAILED','NODE_FAIL','BOOT_FAIL','OUT_OF_MEMORY','DEADLINE','REVOKED']);
export function reviewCases(cases,job,rows){
    if(!/^[1-9]\d{0,15}$/.test(String(job)))fail('job');
    const byId=new Map();
    for(const [id,state,exit] of rows){
        const match=/^(\d+)_(\d+)$/.exec(String(id).trim());
        if(!match||match[1]!==String(job))continue;
        const k=Number(match[2]),s=String(state||'').trim().toUpperCase().replace(/^CANCELLED by \d+$/i,'CANCELLED');
        const info={state:s,exit:String(exit||'').trim(),retry:retryable.has(s)};
        const old=byId.get(k);
        if(old&&(old.state!==s||old.exit!==info.exit))byId.set(k,{state:'CONFLICT',exit:'',retry:false});
        else byId.set(k,info);
    }
    return checked(cases).map(c=>({...c,...(byId.get(c.index)||{state:'UNKNOWN',exit:'',retry:false})}));
}
export function retryCases(cases,job,rows){
    const chosen=new Set(reviewCases(cases,job,rows).filter(c=>c.retry).map(c=>c.index));
    return checked(cases).filter(c=>chosen.has(c.index));
}
function compact(indices){
    const runs=[];
    let a,b;
    for(const n of indices.slice().sort((a,b)=>a-b)){
        if(n===b+1)b=n;
        else{if(a!==undefined)runs.push(a===b?String(a):a+'-'+b);a=b=n;}
    }
    runs.push(a===b?String(a):a+'-'+b);
    return runs.join(',');
}
function quoted(s){return "'"+s.replaceAll("'","'\\''")+"'";}
export function arrayPackage(options,subset){
    const {script='run.sh',after='',partition=''}=options;
    const cases=checked(options.cases),ids=checked(subset??cases).map(c=>c.index);
    const kept=new Set(ids),run=cases.filter(c=>kept.has(c.index));
    if(run.length!==ids.length)fail('case');
    const parallel=integer(options.parallel??4,4096),tasks=integer(options.tasks??1,1000000),hours=integer(options.hours??1,9999);
    if(typeof script!=='string'||!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(script))fail('script');
    if(typeof partition!=='string'||(partition&&!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(partition)))fail('partition');
    if(typeof after!=='string'||(after&&!/^[1-9]\d{0,15}(?::[1-9]\d{0,15}){0,15}$/.test(after)))fail('dependency');
    const spec=compact(ids)+'%'+Math.min(parallel,ids.length);
    const lines=['#!/usr/bin/env bash','#SBATCH --array='+spec,'#SBATCH --ntasks='+tasks,
        '#SBATCH --time='+hours+':00:00','#SBATCH --output=slurm-%A_%a.out'];
    if(partition)lines.push('#SBATCH --partition='+partition);
    if(after)lines.push('#SBATCH --dependency=afterok:'+after);
    lines.push('set -eu','cd -- "$SLURM_SUBMIT_DIR"','case "$SLURM_ARRAY_TASK_ID" in');
    for(const c of run)lines.push('  '+c.index+') work='+quoted(c.folder)+'; export WB_PARAMETER='+quoted(c.parameter)+' ;;');
    lines.push('  *) exit 64 ;;','esac','cd -- "./$work"','exec bash -- '+quoted('./'+script),'');
    const text=lines.join('\n');
    if(new TextEncoder().encode(text).length>512*1024)fail('size');
    return {script:text,map:{schema,cases,script,partition,after,tasks,hours,parallel,submittedIndices:ids},spec};
}
export function loadArrayMap(text){
    if(typeof text!=='string'||text.length>4000000)fail('size');
    let data;
    try{data=JSON.parse(text);}catch{fail('map');}
    if(data?.schema!==schema||!Array.isArray(data.submittedIndices)||!Array.isArray(data.cases))fail('map');
    const chosen=new Set(data.submittedIndices);
    const {map}=arrayPackage(data,data.cases.filter(c=>chosen.has(c?.index)));
    if(map.submittedIndices.length!==data.submittedIndices.length)fail('map');
    return map;
}
