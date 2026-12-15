import {caseName} from './case-ledger.mjs';
import {caseKey} from './case-overview.mjs';
import {metricNames} from './calculation-summary.mjs';

export const projectsKey='rdt.case.projects.v1';
export const limits={projects:40,refs:150,snapshots:30,results:100,chars:1024*1024};
const plain=(v,n)=>typeof v==='string' && v.length<=n && !/[\x00-\x1f\x7f]/.test(v);
const named=(v,n)=>plain(v,n) && !!v.trim();
const id=v=>named(v,128) && /^[\w.-]+$/.test(v);
const refKey=ref=>caseKey(ref.server,ref.path);
export function stableRef(server,path) {
    // Never persist a local workspace/source capability or a relative path.
    return id(server) && plain(path,2048) && path.startsWith('/') && !path.includes('\\') &&
        (path==='/' || path.split('/').slice(1).every(p=>p && p!=='.' && p!=='..'));
}
const assert=(ok,code='invalid')=>{if(!ok)throw Error(code);};
const only=(v,keys)=>v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).every(k=>keys.includes(k));
const unique=(rows,key)=>new Set(rows.map(key)).size===rows.length;
const bounded=(a,k)=>Array.isArray(a) && a.length<=limits[k];
const engines=['VASP','CP2K','LAMMPS'];
const textFields=['mode','scf','optimization','normalization','unitStyle'];
const numberFields=['step','atoms','dimension','size','mtime','count','scfReports','scfFailures'];
const flags=['ended','failed','partial','conflictingHeader','outside'];
const resultKeys=['server','path','name','engine','segment','metric','value','unit','quantity','signature',
    ...textFields,...numberFields,...flags];
function validResult(r) {
    return only(r,resultKeys) && stableRef(r.server,r.path) && caseName(r.name) && engines.includes(r.engine) &&
        Number.isSafeInteger(r.segment) && r.segment>0 && metricNames.includes(r.metric) && Number.isFinite(r.value) &&
        named(r.quantity,96) && named(r.unit,96) && (r.signature===null ||
            typeof r.signature==='string' && /^[a-f0-9]{64}$/i.test(r.signature)) &&
        textFields.every(k=>r[k]===null || plain(r[k],96)) &&
        numberFields.every(k=>r[k]===null || Number.isFinite(r[k])) && flags.every(k=>typeof r[k]==='boolean');
}

// Copy only reviewed scalars; never store request tokens, remote profiles or whole worker records.
export function reviewedResult(server,row,metric) {
    const m=row?.metrics?.[metric];
    if(!m || row.error || !Number.isFinite(m.value))return null;
    const r={server,path:row.folder,name:row.name,segment:row.segment,engine:row.engine,metric,
        value:m.value,unit:m.unit,quantity:m.quantity,signature:row.signature ?? null};
    for(const k of [...textFields,...numberFields])r[k]=row[k] ?? null;
    for(const k of flags)r[k]=Boolean(k==='outside' ? row.outside?.length : row[k]);
    return validResult(r) ? Object.freeze(r) : null;
}

function checkedState(data) {
    assert(only(data,['projects']) && bounded(data.projects,'projects'));
    for(const p of data.projects) {
        assert(only(p,['id','name','tags','refs','snapshots']) && id(p.id) && named(p.name,80) &&
            Array.isArray(p.tags) && p.tags.length<=12 && p.tags.every(t=>named(t,32)) &&
            bounded(p.refs,'refs') && p.refs.every(r=>only(r,['server','path']) && stableRef(r.server,r.path)) &&
            unique(p.refs,refKey) && bounded(p.snapshots,'snapshots'));
        for(const s of p.snapshots) {
            assert(only(s,['id','at','note','results']) && id(s.id) && Number.isSafeInteger(s.at) &&
                s.at>0 && s.at<=8640000000000000 && plain(s.note,240) && bounded(s.results,'results') &&
                s.results.length && s.results.every(validResult));
        }
        assert(unique(p.snapshots,s=>s.id));
    }
    assert(unique(data.projects,p=>p.id));
    function freeze(v) {
        if(v && typeof v==='object'){Object.freeze(v);for(const child of Object.values(v))freeze(child);}
    }
    freeze(data);
    return data;
}

export function projectLibrary(storage) {
    let raw=storage.getItem(projectsKey);
    assert(raw===null || raw.length<=limits.chars);
    let data=checkedState(raw===null ? {projects:[]} : JSON.parse(raw));
    function commit(projects) {
        const next=checkedState({projects}),json=JSON.stringify(next);
        assert(json.length<=limits.chars,'full');
        assert(storage.getItem(projectsKey)===raw,'stale');
        storage.setItem(projectsKey,json);
        data=next;raw=json;
    }
    function change(key,fn) {
        const p=data.projects.find(x=>x.id===key);
        assert(p);
        const updated=fn(p);
        commit(data.projects.map(x=>x===p ? updated : x));
    }
    function addRefs(p,refs) {
        const next=new Map(p.refs.map(r=>[refKey(r),r]));
        for(const {server,path} of refs)next.set(caseKey(server,path),{server,path});
        assert(next.size<=limits.refs,'full');
        return [...next.values()];
    }
    return {
        get projects(){return data.projects;},
        save(key,name,tags) {
            name=name.trim();
            tags=[...new Set(tags.split(/[,，]/).map(t=>t.trim()).filter(Boolean))];
            assert(named(name,80) && tags.length<=12 && tags.every(t=>named(t,32)),'name');
            assert(!data.projects.some(p=>p.name===name && p.id!==key),'duplicate');
            if(key){change(key,p=>({...p,name,tags}));return key;}
            assert(data.projects.length<limits.projects,'full');
            const created={id:crypto.randomUUID(),name,tags,refs:[],snapshots:[]};
            commit([...data.projects,created]);return created.id;
        },
        delete(key){commit(data.projects.filter(p=>p.id!==key));},
        add(key,ref){change(key,p=>({...p,refs:addRefs(p,[ref])}));},
        remove(key,ref){change(key,p=>({...p,refs:p.refs.filter(r=>refKey(r)!==refKey(ref))}));},
        freeze(key,results,note) {
            change(key,p=>{
                assert(bounded(results,'results') && results.length && p.snapshots.length<limits.snapshots,'full');
                const capture={id:crypto.randomUUID(),at:Date.now(),note:note.trim(),results:[...results]};
                return {...p,refs:addRefs(p,results),snapshots:[capture,...p.snapshots]};
            });
        }
    };
}

// Match by exact engine/run, never by last available row. A signature identifies
// the scanned block stream; for multi-block files this is NOT a full-file SHA.
export function compareResult(r,rows) {
    const matches=rows.filter(v=>v.folder===r.path && v.name===r.name && v.engine===r.engine && v.segment===r.segment);
    if(matches.length!==1)return {changes:['missing']};
    const current=reviewedResult(r.server,matches[0],r.metric);
    if(!current)return {changes:['unavailable']};
    const changes=[];
    if(!r.signature || !current.signature)changes.push('unverified');
    else if(r.signature!==current.signature)changes.push('signature');
    if(['size','mtime'].some(k=>r[k]!==current[k]))changes.push('file');
    if(['quantity','unit','normalization','unitStyle','dimension','atoms'].some(k=>r[k]!==current[k]))changes.push('basis');
    else if(r.unit==='?')changes.push('unknown');
    else if(r.value!==current.value)changes.push('value');
    if(['step','count','mode'].some(k=>r[k]!==current[k]))changes.push('run');
    if([...flags,'scf','optimization','scfReports','scfFailures'].some(k=>r[k]!==current[k]))changes.push('status');
    return {changes,current};
}

export async function verifySnapshot(snapshot,{hasServer,reader},signal,progress) {
    const groups=new Map(),out=[];
    for(const [i,r] of snapshot.results.entries()) {
        const key=JSON.stringify([r.server,r.path,r.name]);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(i);
    }
    let done=0;
    for(const indices of groups.values()) {
        signal.throwIfAborted();
        const {server,path,name,engine}=snapshot.results[indices[0]];
        progress?.(++done,groups.size,path,name);
        let source;
        try {
            if(!hasServer(server))throw Error('offline');
            source=reader(server);
            // Preserve the reviewed parser: neither a custom filename nor
            // the first 64 KiB of a scheduler log must identify the engine.
            const rows=await source.read({folder:path,name,engine},signal);
            signal.throwIfAborted();
            for(const i of indices)out[i]=compareResult(snapshot.results[i],rows);
        } catch {
            signal.throwIfAborted();
            for(const i of indices)out[i]={changes:['offline']};
        } finally {source?.stop();}
    }
    return out;
}
