import {canCopy} from './sync-pairs.mjs';

// Identify a view by its actual endpoints, not the short-lived backend handles.
export function comparisonKey(left,right,deep){
    const endpoint=s=>[s.serverSelect.value,s.room.root,s.sub];
    return JSON.stringify([endpoint(left),endpoint(right),!!deep]);
}
const origin=way=>way==='right'?'left':'right';
export const unfinished=r=>['failed','cancelled','unstarted'].includes(r.status);
export function startSync(scope,work,byPath,previous){
    const rows=work.map(({path,way,sourceHash})=>{
        const {kind,size,modified}=byPath.get(path)[origin(way)];
        return {path,way,kind,size,modified,sourceHash,status:'unknown'};
    });
    // A retry is still part of the original report. A manually changed plan
    // (different path/direction/source) instead gets its own report.
    if(previous?.scope===scope){
        const old=new Map(previous.rows.filter(unfinished).map(r=>[r.path,r]));
        if(rows.every(r=>old.get(r.path)?.way===r.way&&old.get(r.path).sourceHash===r.sourceHash)){
            const replacements=new Map(rows.map(r=>[r.path,r]));
            return {...previous,time:Date.now(),issue:'',rows:previous.rows.map(r=>replacements.get(r.path)||r)};
        }
    }
    return {id:crypto.randomUUID(),time:Date.now(),scope,rows};
}
export function recordApply(report,work,result){
    const completed=new Set(result.completed.map(r=>r.path)),planned=new Set(work.map(r=>r.path));
    const interrupted=planned.has(result.stoppedAt);
    // The backend may create folders before files. Never infer completion
    // from an array offset or from the number of items reported as done.
    for(const r of report.rows){
        if(!planned.has(r.path))continue;
        if(completed.has(r.path))r.status='completed';
        else if(r.path===result.stoppedAt){
            r.status=result.cancelled?'cancelled':'failed';
            r.error=String(result.reason||'').slice(0,500);
        }else r.status=interrupted?'unstarted':'unknown';
    }
}
export function reselectSync(report,scope,byPath,shown){
    const selected=new Map();
    if(report.scope!==scope)return selected;
    for(const r of report.rows){
        if(!unfinished(r))continue;
        const p=byPath.get(r.path);
        if(!p||!shown(p)||!canCopy(p,r.way))continue;
        const side=origin(r.way),current=p[side];
        if(current.kind!==r.kind||current.size!==r.size||current.modified!==r.modified)continue;
        // Preview rechecks this digest even when timestamps and sizes match.
        if(current.kind==='file'&&r.sourceHash)p[side+'Hash']=r.sourceHash;
        selected.set(r.path,r.way);
    }
    return selected;
}
