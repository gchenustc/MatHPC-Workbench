'use strict';
// https://wiki.crystallography.net/RESTful_API/  (search and single-entry access)
// No Electron session, cookies, credentials, caller-supplied URL or redirects.
const https=require('node:https');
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

module.exports={registerCodIpc,queryCod};
