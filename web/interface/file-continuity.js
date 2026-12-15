// Directory state is session-only. Receipts outlive the page, never file contents or credentials.
'use strict';
(() => {
    const key=(server,folder)=>JSON.stringify([server,folder]);
    const signature=e=>JSON.stringify([!!e.dir,!!e.link,e.size,e.modified]);
    const retryable=r=>['failed','unstarted','cancelled'].includes(r.status);
    const note=e=>String(e?.message||e||'').slice(0,500);
    function directoryViews(){
        const cache=new Map();
        function remember(server,folder,entries,options,paths,join){
            const checked=new Map();
            if(options.multi)for(const e of entries){
                const p=join(folder,e.name);
                if(paths.has(p))checked.set(p,signature(e));
            }
            const k=key(server,folder);
            cache.delete(k);
            cache.set(k,{...options,checked});
            if(cache.size>24)cache.delete(cache.keys().next().value);
        }
        function restore(server,folder,entries,join){
            const state=cache.get(key(server,folder));
            if(!state)return;
            const selected=new Set();
            if(state.checked.size)for(const e of entries){
                const p=join(folder,e.name);
                if(state.checked.get(p)===signature(e))selected.add(p);
            }
            return {...state,selected,dropped:state.checked.size-selected.size};
        }
        return {remember,restore,clear:()=>cache.clear()};
    }

    // Each operation has a separate record. No RPC token, password, byte buffer,
    // local absolute filename or previous overwrite approval is saved here.
    function receipts(storage,kind,max=16){
        const prefix='rdt.receipts.v1.'+kind+'.', values=new Map();
        let durable=!!storage;
        try{
            for(let n=0;n<storage.length;n++){
                const k=storage.key(n);
                if(!k?.startsWith(prefix))continue;
                try{
                    const batch=JSON.parse(storage.getItem(k));
                    if(batch && k===prefix+batch.id && Number.isFinite(batch.time) &&
                        Array.isArray(batch.rows) && batch.rows.every(r=>r&&typeof r.path==='string'&&typeof r.status==='string'))
                        values.set(batch.id,batch);
                }catch{}
            }
        }catch{durable=false;}
        const all=()=>[...values.values()].sort((a,b)=>b.time-a.time);
        function remove(batch){
            values.delete(batch.id);
            try{storage.removeItem(prefix+batch.id);}catch{durable=false;}
        }
        function save(batch){
            values.set(batch.id,batch);
            const ordered=all();
            for(const b of ordered.slice(max))if(b!==batch&&!b.rows.some(r=>['queued','running','paused','sending'].includes(r.status)))remove(b);
            try{storage.setItem(prefix+batch.id,JSON.stringify(batch));durable=true;}
            catch{
                // An old "failed" row must not survive a retry whose outcome
                // could not be stored, e.g. after a quota error.
                try{storage?.removeItem(prefix+batch.id);}catch{}
                durable=false;
            }
            return batch;
        }
        return {all,remove,save,has:b=>values.get(b.id)===b,get durable(){return durable;}};
    }

    function ledger(storage){
        const db=receipts(storage,'transfer'),early=new Map(),active=new Map(),busy=new Set();
        // A missing response is not evidence of failure. Only an identified
        // failure or an item not dispatched can be safely offered for retry.
        for(const b of db.all())for(const r of b.rows){
            if(['queued','running','sending','paused'].includes(r.status))r.status='unknown';
            if(r.id&&r.status==='unknown')active.set(r.id,[b,r]);
        }
        function start(direction,server,folder,files,target='default'){
            const rows=files.map(f=>direction==='upload'?
                {path:f.name,size:f.size,modified:f.lastModified,status:'unstarted'}:
                {path:f,status:'unstarted'});
            return db.save({id:crypto.randomUUID(),time:Date.now(),server,folder,target,direction,rows});
        }
        function change(b,r,status,error=''){
            if(r.status===status&&(r.error||'')===error)return;
            r.status=status;r.error=note(error);
            if(status==='sending'){active.delete(r.id);delete r.id;}
            if(['failed','cancelled','completed','skipped'].includes(status))active.delete(r.id);
            db.save(b);
        }
        function event(t){
            if(!t?.id||t.method==='drag'||!['queued','running','completed','failed','cancelled','paused'].includes(t.status))return;
            const ref=active.get(t.id);
            if(!ref){
                early.set(t.id,{id:t.id,status:t.status,error:note(t.error),server:t.server,direction:t.direction});
                if(early.size>512)early.delete(early.keys().next().value);
                return;
            }
            const [b,r]=ref;
            if(!db.has(b)){active.delete(t.id);return;}
            if((t.server&&t.server!==b.server)||(t.direction&&t.direction!==b.direction))return;
            if(t.status==='queued'&&r.status==='running')return;
            change(b,r,t.status,t.error||'');
        }
        function bind(b,rows,ids){
            if(!Array.isArray(ids)||ids.length!==rows.length||new Set(ids).size!==ids.length||
                ids.some(id=>typeof id!=='string'||!id)){
                for(const r of rows)r.status='unknown';
                db.save(b);return;
            }
            rows.forEach((r,i)=>{
                active.delete(r.id);
                r.id=ids[i];r.error='';r.status='queued';active.set(r.id,[b,r]);
                const buffered=early.get(r.id);
                if(buffered){early.delete(r.id);event(buffered);}
            });
            db.save(b);
        }
        function reconcile(live,history){
            for(const t of live)if(active.has(t.id))event(t);
            for(const t of history)if(active.has(t.id))event({...t,status:t.status||'completed'});
        }
        async function dispatch(b,fn){
            if(busy.has(b.id))return;
            busy.add(b.id);
            try{return await fn();}finally{busy.delete(b.id);}
        }
        return {db,start,bind,event,reconcile,change,dispatch,busy};
    }
    function retryRows(rows,failedOnly=false){
        // A namesake may already be complete or pending. Never use a retry to
        // decide which original was meant, even if their file sizes differ.
        const counts=new Map();
        for(const r of rows)counts.set(r.path,(counts.get(r.path)||0)+1);
        return rows.filter(r=>counts.get(r.path)===1&&(failedOnly?r.status==='failed':retryable(r)));
    }
    function matchingFiles(rows,files,allowed=retryRows(rows)){
        // The browser cannot recover a File handle on restart. Re-pick explicitly
        // and disallow ambiguous matches instead of silently using a namesake.
        const matching=(f,r)=>f.name===r.path&&f.size===r.size&&f.lastModified===r.modified;
        const selected=[];
        for(const file of files){
            const found=rows.filter(r=>matching(file,r));
            if(found.length!==1||!allowed.includes(found[0])||!retryable(found[0])||selected.some(p=>p.row===found[0]))return null;
            selected.push({file,row:found[0]});
        }
        return selected;
    }
    const api={directoryViews,receipts,ledger,retryable,retryRows,matchingFiles,note};
    if(typeof module!=='undefined')module.exports=api;
    if(typeof window!=='undefined')window.rdtFiles=api;
})();
