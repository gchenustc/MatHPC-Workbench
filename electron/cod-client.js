'use strict';
// https://wiki.crystallography.net/RESTful_API/  (search and single-entry access)
// No Electron session, cookies, credentials, caller-supplied URL or redirects.
const https=require('node:https');
const {randomBytes}=require('node:crypto');
const ROOT='https://www.crystallography.net/cod/';
const ID=/^[1-9]\d{6}$/;
const elements=new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr '+
    'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu '+
    'Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt '+
    'Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' '));
const issue=code=>{throw Object.assign(new Error(code),{cod:code});};

function searchTerm(value){
    if(typeof value!=='string'||value.length>96||/[^a-zA-Z0-9 ₀-₉]/u.test(value))issue('query');
    const text=value.normalize('NFKC').trim();
    if(ID.test(text))return ['id',text];
    const counts=new Map(),token=/([A-Z][a-z]?)([1-9]\d{0,2})? */gy;
    for(let offset=0;offset<text.length;){
        const m=token.exec(text);
        if(!m||!elements.has(m[1]))issue('query');
        const count=(counts.get(m[1])||0)+Number(m[2]||1);
        if(count>999)issue('query');
        counts.set(m[1],count);offset=token.lastIndex;
    }
    if(!counts.size||counts.size>16)issue('query');
    // Hill order: C then H first only when carbon is present.
    const first=counts.has('C')?['C','H'].filter(x=>counts.has(x)):[];
    const order=first.concat([...counts.keys()].filter(x=>!first.includes(x)).sort());
    return ['formula',order.map(x=>x+(counts.get(x)===1?'':counts.get(x))).join(' ')];
}

function requestPlan(payload){
    if(!payload || typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length!==2 ||
        !Object.hasOwn(payload,'op'))issue('query');
    if(payload.op==='search' && Object.hasOwn(payload,'query')){
        const [key,value]=searchTerm(payload.query);
        const url=new URL('result',ROOT);
        url.searchParams.set(key,value);url.searchParams.set('format','json');
        return {url,limit:4*1024*1024,type:'search',id:key==='id'?value:null,term:value};
    }
    if(payload.op==='cif' && Object.hasOwn(payload,'id') && typeof payload.id==='string' && ID.test(payload.id))
        return {url:new URL(payload.id+'.cif',ROOT),limit:1024*1024,type:'cif',id:payload.id};
    issue('query');
}

function getText(plan,{get=https.get,signal}={}){
    return new Promise((resolve,reject)=>{
        let req,ended=false;
        const timer=setTimeout(()=>fail('timeout'),15000);
        const cancel=()=>fail('cancel');
        function done(){
            ended=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
        }
        function fail(code){
            if(ended)return;
            done();req?.destroy();
            reject(Object.assign(new Error(code),{cod:code}));
        }
        if(signal?.aborted)return cancel();
        signal?.addEventListener('abort',cancel,{once:true});
        try{
            req=get(plan.url,{agent:false,rejectUnauthorized:true,headers:{
                Accept:plan.type==='search'?'application/json, text/plain':'chemical/x-cif, text/plain, application/octet-stream',
                'Accept-Encoding':'identity','User-Agent':'MatHPC-Workbench (COD structure lookup)'
            }},response=>{
                response.on('error',()=>fail('network'));
                response.on('aborted',()=>fail('network'));
                if(ended){response.destroy();return;}
                if(response.statusCode!==200)return fail(response.statusCode===404?'missing':response.statusCode===429?'rate':'network');
                if(/html|xml/i.test(response.headers['content-type']||'')||
                    (response.headers['content-encoding']||'identity')!=='identity')return fail('response');
                if(Number(response.headers['content-length'])>plan.limit)return fail('size');
                let size=0;
                const chunks=[];
                response.on('data',chunk=>{
                    if(ended)return;
                    size+=chunk.length;
                    if(size>plan.limit)return fail('size');
                    chunks.push(chunk);
                });
                response.on('end',()=>{
                    if(ended)return;
                    if(!size||response.complete===false)return fail('response');
                    try{
                        const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
                        if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))return fail('response');
                        done();resolve(text);
                    }catch{fail('response');}
                });
            });
            req.on('error',()=>fail('network'));
        }catch{fail('network');}
    });
}

function plain(value,max=180){
    return ['string','number'].includes(typeof value)?String(value).replace(/[\u202a-\u202e\u2066-\u2069]/g,'')
        .replace(/\s+/g,' ').trim().slice(0,max):'';
}
function resultRows(text,plan){
    let rows;
    try{rows=JSON.parse(text);}catch{issue('response');}
    if(!Array.isArray(rows)||rows.length>20000)issue('response');
    const list=[],seen=new Set();
    for(const value of rows){
        const id=plain(value?.file??value?.id);
        if(!ID.test(id)||plan.id&&plan.id!==id)issue('response');
        if(seen.has(id))continue;
        seen.add(id);
        if(list.length>=40)continue;
        list.push({id,formula:plain(value.formula||value.calcformula).replace(/^- | -$/g,''),
            spacegroup:plain(value.sg,60),title:plain(value.title,300),authors:plain(value.authors,400),
            year:plain(value.year,10),journal:plain(value.journal),doi:plain(value.doi),
            disorder:/has disorder/i.test(plain(value.flags)),
            flagged:/error|retracted/i.test(plain(value.status))});
    }
    return {rows:list,total:seen.size,term:plan.term};
}

async function queryCod(payload,options){
    const plan=requestPlan(payload);
    const text=await getText(plan,options);
    if(plan.type==='search')return resultRows(text,plan);
    const header=text.split(/\r\n?|\n/).find(line=>line.trim()&&!line.trimStart().startsWith('#'));
    if(!header || header.trim().split(/\s+/)[0].toLowerCase()!=='data_'+plan.id ||
        !/^\s*_cell_length_a\s/im.test(text)||!/^\s*_atom_site[._]/im.test(text))issue('response');
    return {id:plan.id,cif:text};
}

function registerCodIpc(ipcMain,trusted,options={}){
    const active=new Set();
    ipcMain.handle('rdt-cod',async(ev,payload)=>{
        if(!trusted(ev))return {error:'denied'};
        const sender=ev.sender;
        if(active.has(sender))return {error:'busy'};
        const controller=new AbortController(),abort=()=>controller.abort();
        active.add(sender);sender.once('destroyed',abort);
        try{return await queryCod(payload,{...options,signal:controller.signal});}
        catch(error){return {error:error.cod||'network'};}
        finally{active.delete(sender);sender.removeListener('destroyed',abort);}
    });
}

// Only the catalogued GitHub release and Hugging Face checkpoints use a
// signed delivery URL. Validate the hop synchronously in the main process.
// Neither a renderer nor a catalog entry may supply an arbitrary redirect.
function deliveryRoute(url,digest){
    const origin=new URL(url);
    if(origin.origin==='https://github.com'&&origin.pathname.startsWith('/ACEsuit/mace-foundations/releases/download/'))
        return target=>target.origin==='https://release-assets.githubusercontent.com'&&
            /^\/github-production-release-asset\/741903654\/[a-f0-9-]+$/i.test(target.pathname);
    if(origin.origin==='https://modelscope.cn'&&/^[0-9a-f]{64}$/.test(digest)&&
        /^\/models\/DeepModelingCommunity\/(DPA-3\.[23]-[15]M)\/resolve\/master\/\1\.pt$/.test(origin.pathname))
        return target=>target.origin==='https://cdn-lfs-cn-1.modelscope.cn'&&
            target.pathname==='/prod/lfs-objects/'+digest.slice(0,2)+'/'+digest.slice(2,4)+'/'+digest.slice(4);
    if(origin.origin==='https://huggingface.co'&&
        /^\/deepmodelingcommunity\/(DPA-3\.[23]-[15]M)\/resolve\/[0-9a-f]{40}\/\1\.pt$/.test(origin.pathname))
        return target=>['https://cas-bridge.xethub.hf.co','https://us.aws.cdn.hf.co',
            'https://cdn-lfs.hf.co','https://cdn-lfs-us-1.hf.co'].includes(target.origin)&&
            /^\/(?:xet-bridge-us\/|repos\/|[0-9a-f]{24}\/)/.test(target.pathname);
    return null;
}
function fetchPotentialFile(net,url,options,digest){
    const allows=deliveryRoute(url,digest);
    if(!allows)return net.fetch(url,options);
    const {method,headers,signal}=options;
    // Electron net.fetch cancels manual redirects without exposing Location.
    // net.request gives us one opportunity to check the actual destination.
    return new Promise((resolve,reject)=>{
        signal.throwIfAborted();
        const req=net.request({url,method,redirect:'manual',credentials:'omit',useSessionCookies:false});
        let redirected=false;
        const cleanup=()=>signal.removeEventListener('abort',cancel);
        const cancel=()=>{cleanup();reject(Error('Model request cancelled'));req.abort();};
        signal.addEventListener('abort',cancel,{once:true});
        req.once('close',cleanup);
        req.on('error',error=>{cleanup();reject(error);});
        req.once('abort',()=>{cleanup();reject(Error('Model request aborted'));});
        req.on('redirect',(status,nextMethod,next)=>{
            try{
                const target=new URL(next);
                if(!redirected&&[301,302,303,307,308].includes(status)&&nextMethod===method&&
                    !target.username&&!target.password&&!target.hash&&allows(target)){
                    redirected=true;
                    req.followRedirect();
                    return;
                }
            }catch{}
            cancel();
        });
        req.once('response',res=>{
            const head=method==='HEAD';
            const result={status:res.statusCode,headers:{get:key=>{
                const value=res.headers[key.toLowerCase()];
                return Array.isArray(value)?value.join(', '):value??null;
            }}};
            if(head){res.on('error',()=>{});res.resume();}
            else result.body=require('node:stream').Readable.toWeb(res);
            resolve(result);
        });
        for(const [key,value] of Object.entries(headers))req.setHeader(key,value);
        req.end();
    });
}
const POTENTIAL_LIMIT=1024*1024*1024,CHUNK_LIMIT=1024*1024,REQUEST_TIMEOUT=120000,ACTIVE_LIMIT=2;
function registerPotentialIpc({ipcMain,trusted,fetchFile,loadSources,checkPublications}){
    const examining=new Set();
    const sessions=new Map(),bySender=new Map();
    const result=error=>({ok:false,error});
    const dispose=(session,reason='cancelled')=>{
        if(!session||session.closed)return;
        session.endReason=reason;
        session.closed=true;clearTimeout(session.timer);session.controller.abort();
        try{session.reader?.cancel()?.catch?.(()=>{});}catch{}
        sessions.delete(session.token);
        if(bySender.get(session.sender)===session.token)bySender.delete(session.sender);
        session.sender.removeListener('destroyed',session.abort);
    };
    const validSource=source=>{
        if(!source||typeof source!=='object'||typeof source.url!=='string'||!Number.isSafeInteger(source.bytes)||
            source.bytes<1||source.bytes>POTENTIAL_LIMIT)return false;
        try{const url=new URL(source.url);return url.protocol==='https:'&&!url.username&&!url.password&&!url.hash;}catch{return false;}
    };
    const exactPayload=(payload,action)=>payload&&typeof payload==='object'&&!Array.isArray(payload)&&
        Object.keys(payload).every(k=>['action','id','token'].includes(k))&&payload.action===action&&
        typeof payload.id==='string'&&/^[a-z0-9-]{1,32}$/.test(payload.id);
    ipcMain.handle('rdt-potential',async(ev,payload)=>{
        if(!trusted(ev))return result('denied');
        const sender=ev.sender;
        if(payload?.action==='publications'){
            if(!exactPayload(payload,'publications')||Object.hasOwn(payload,'token'))return result('invalid');
            if(!checkPublications)return result('missing');
            if(examining.has(sender))return result('busy');
            const controller=new AbortController(),stop=()=>controller.abort();
            const timer=setTimeout(stop,15000);
            examining.add(sender);sender.once('destroyed',stop);
            try{
                const sources=await loadSources();
                if(!Object.hasOwn(sources,payload.id))return result('missing');
                if(sender.isDestroyed?.()||!trusted(ev))return result('denied');
                return await checkPublications(payload.id,controller.signal);
            }catch{return result('network');}
            finally{clearTimeout(timer);sender.removeListener('destroyed',stop);examining.delete(sender);}
        }
        if(payload?.action==='head'){
            if(!exactPayload(payload,'head')||Object.hasOwn(payload,'token'))return result('invalid');
            try{
                const sources=await loadSources(),source=sources?.[payload.id];
                if(!validSource(source))return result(source?'invalid':'missing');
                const response=await fetchFile(source.url,{method:'HEAD',redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000),
                    headers:{Accept:'application/octet-stream','Accept-Encoding':'identity'}});
                if(response.status===404)return result('missing');
                if(response.status!==200||(response.headers?.get?.('content-encoding')||'identity')!=='identity')return result('network');
                const length=response.headers?.get?.('content-length');
                if(length&&Number(length)!==source.bytes)return result('invalid');
                return {ok:true,bytes:source.bytes,etag:response.headers?.get?.('etag')||'',modified:response.headers?.get?.('last-modified')||''};
            }catch{return result('network');}
        }
        if(payload?.action==='start'||payload?.action==='start-alt'){
            if(!exactPayload(payload,payload.action)||Object.hasOwn(payload,'token'))return result('invalid');
            if(bySender.has(sender)||sessions.size>=ACTIVE_LIMIT)return result('busy');
            let session;
            try{
                const sources=await loadSources(),source=sources?.[payload.id];
                if(!validSource(source))return result(source?'invalid':'missing');
                if(sender.isDestroyed?.()||!trusted(ev))return result('denied');
                if(bySender.has(sender)||sessions.size>=ACTIVE_LIMIT)return result('busy');
                const controller=new AbortController();session={sender,id:payload.id,bytes:source.bytes,controller,closed:false,readBusy:false};
                const abort=()=>dispose(session,'cancelled');session.abort=abort;
                session.timer=setTimeout(()=>dispose(session),REQUEST_TIMEOUT);
                session.token=randomBytes(24).toString('hex');sessions.set(session.token,session);bySender.set(sender,session.token);
                sender.once('destroyed',abort);
                const url=payload.action==='start-alt'?source.alternate:source.url;
                if(!validSource({url,bytes:source.bytes})){dispose(session,'invalid');return result('invalid');}
                const response=await fetchFile(url,{method:'GET',redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,
                    headers:{Accept:'application/octet-stream','Accept-Encoding':'identity'}},source.sha256);
                if(session.closed)return result(session.endReason);
                if(response.status!==200||!response.body?.getReader||
                    (response.headers?.get?.('content-encoding')||'identity')!=='identity'){
                    dispose(session,response.status===404?'missing':'network');return result(session.endReason);
                }
                if(Number(response.headers?.get?.('content-length')||source.bytes)!==source.bytes){dispose(session,'invalid');return result('invalid');}
                session.reader=response.body.getReader();session.buffer=new Uint8Array(0);session.offset=0;session.total=0;
                return {ok:true,token:session.token,bytes:session.bytes};
            }catch{if(session)dispose(session,session.endReason||'network');return result(session?.endReason||'network');}
        }
        if(!exactPayload(payload,payload?.action)||!['read','cancel'].includes(payload.action)||typeof payload.token!=='string')return result('invalid');
        const session=sessions.get(payload.token);
        if(!session||session.sender!==sender||session.id!==payload.id)return result('invalid');
        if(payload.action==='cancel'){dispose(session,'cancelled');return result('cancelled');}
        if(session.readBusy)return result('busy');
        session.readBusy=true;session.timer.refresh?.();
        try{
            if(session.offset>=session.buffer.length){
                const next=await new Promise((resolve,reject)=>{
                    const signal=session.controller.signal;
                    const stop=()=>reject(Object.assign(new Error('cancelled'),{cod:session.endReason||'cancelled'}));
                    if(signal.aborted)return stop();
                    signal.addEventListener('abort',stop,{once:true});
                    session.reader.read().then(value=>{signal.removeEventListener('abort',stop);resolve(value);},error=>{
                        signal.removeEventListener('abort',stop);reject(error);
                    });
                });
                if(next.done){
                    const ok=session.total===session.bytes;dispose(session);
                    return ok?{ok:true,done:true,bytes:session.bytes}:result('invalid');
                }
                const chunk=next.value instanceof Uint8Array?next.value:new Uint8Array(next.value);
                session.total+=chunk.byteLength;
                if(session.total>session.bytes){dispose(session);return result('invalid');}
                session.buffer=chunk;session.offset=0;
            }
            const end=Math.min(session.buffer.length,session.offset+CHUNK_LIMIT),chunk=session.buffer.slice(session.offset,end);
            session.offset=end;
            return {ok:true,chunk,done:false,bytes:session.total};
        }catch{dispose(session,session.endReason||'network');return result(session.endReason);}
        finally{session.readBusy=false;}
    });
}

module.exports={registerCodIpc,queryCod,registerPotentialIpc,fetchPotentialFile};
