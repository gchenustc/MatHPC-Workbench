// The desktop queries these fixed public records only on request. Treat their
// contents as advisory text. They never supply a file URL, code or trust anchor.
const gh='https://raw.githubusercontent.com/', hub='https://huggingface.co/api/models';
const feeds=[
  [['nep89'],'zenodo','https://zenodo.org/api/records/19536370/versions'],
  [['mattersim','ms5'],'matter',gh+'microsoft/mattersim/main/MODEL_CARD.md'],
  [['macemp','macempa','maceomat','macematpes'],'mace','https://github.com/ACEsuit/mace-foundations/releases.atom'],
  [['csp6','csp12','csp24'],'csp',hub+'/Carrotkingdom/OpenCSP-models?blobs=true'],
  [['dpa33omat','dpa33csp','dpa32omat','dpa32csp'],'dpa',hub+'?author=deepmodelingcommunity&search=DPA-&limit=40'],
  [['chgnet'],'chg',gh+'CederGroupHub/chgnet/main/chgnet/model/model.py'],
  [['tuga3d','tuga','tugamp'],'tuga',gh+'ppdebreuck/tuga-ff/main/README.md'],
  [['orbmpa','orbomat','orbmol'],'orb',gh+'orbital-materials/orb-models/main/orb_models/forcefield/pretrained.py']
];
const records=Object.fromEntries(feeds.flatMap(([ids,kind,url])=>ids.map(id=>[id,{kind,url}])));
export const upstreamRecord=id=>Object.hasOwn(records,id)?records[id].url:null;
const known={
  nep89:'19536370',mattersim:'mattersim-v1.0.0-1m',ms5:'mattersim-v1.0.0-5m',
  macemp:'mace_mp_0',macempa:'mace_mpa_0',maceomat:'mace_omat_0',macematpes:'mace_matpes_0',
  dpa33omat:'DPA-3.3-1M',dpa33csp:'DPA-3.3-1M',dpa32omat:'DPA-3.2-5M',dpa32csp:'DPA-3.2-5M',
  chgnet:'0.3.0',tuga:'v1-matpes-all',tuga3d:'v1-matpes-3d',tugamp:'v1-mp',
  orbmpa:'orb-v3-conservative-inf-mpa-20250404',orbomat:'orb-v3-conservative-inf-omat-20250404',
  orbmol:'orb-v3-conservative-omol-20250820'
};
// Same training target, separate model and checkpoint. Other sizes, heads
// and training sets are alternatives, never represented as newer versions.
const lines=[['dpa32omat','dpa33omat'],['dpa32csp','dpa33csp']];
export const releaseLine=id=>lines.find(line=>line.includes(id))?.slice()??[id];
const tags=(text,pattern)=>Array.from(text.matchAll(pattern),m=>m[1]);
export function releaseNotes(id,text){
  if(!upstreamRecord(id))return {ok:false,error:'missing'};
  const kind=records[id].kind;
  let tokens;
  try{
    switch(kind){
      case 'zenodo':
        tokens=JSON.parse(text).hits.hits.filter(r=>String(r.conceptrecid)==='19440423'&&/^\d{5,15}$/.test(String(r.id))).map(r=>String(r.id));
        break;
      case 'mace':
        tokens=tags(text,/<id>\s*tag:github\.com,2008:Repository\/741903654\/(mace_[a-z0-9_.-]{1,55})\s*<\/id>/gi);
        break;
      case 'matter':
        tokens=tags(text,/\b(mattersim-v\d+\.\d+\.\d+-\d+m)\b/gi);
        break;
      case 'tuga':
        tokens=tags(text,/\b(v\d+(?:\.\d+)*-(?:mp|matpes-3d|matpes-all))\b/gi);
        break;
      case 'chg':
        tokens=tags(text,/["'](\d+\.\d+\.\d+)["']\s*:\s*["']\.\.\/pretrained\/\d+\.\d+\.\d+\/chgnet_/gi);
        break;
      case 'orb':
        tokens=tags(text,/\/forcefields\/(?:orb[a-z\d_.-]+\/)?(orb[a-z\d_-]{1,72}[-_]\d{8})\.ckpt\b/gi);
        break;
      case 'dpa':
        tokens=JSON.parse(text).map(x=>/^deepmodelingcommunity\/(DPA-\d+(?:\.\d+)*-\d+(?:\.\d+)?[mkb])$/i.exec(x?.id)?.[1]).filter(Boolean);
        break;
      case 'csp':{
        const repo=JSON.parse(text);
        if(!/^Carrotkingdom\/OpenCSP-models$/i.test(repo?.id)||!/^[a-f0-9]{40}$/i.test(repo.sha))throw Error();
        // The official download is a different ZIP on AI². This revision
        // identifies the companion repository, not the downloaded archive.
        return {ok:true,kind,entries:[{version:repo.sha,scope:'revision'}]};
      }
    }
  }catch{return {ok:false,error:'format'};}
  const normalize=v=>v.toLowerCase().replaceAll('_','-');
  const current=normalize(known[id]),supported=new Set(recordsOf(kind).map(k=>normalize(known[k])));
  const unique=new Map();
  for(const v of tokens){
    if(typeof v!=='string'||!/^[a-z0-9_.-]{1,80}$/i.test(v))continue;
    const key=normalize(v);
    unique.set(key,{version:v,scope:key===current?'listed':supported.has(key)?'catalog':'unverified'});
  }
  if(!unique.size)return {ok:false,error:'format'};
  return {ok:true,kind,entries:[...unique.values()].slice(0,40)};
}
function recordsOf(kind){return feeds.find(([,k])=>k===kind)[0];}

const limit=512*1024;
export async function queryReleases(id,fetcher,signal){
  const url=upstreamRecord(id);
  if(!url)return {ok:false,error:'missing'};
  let reader;
  try{
    const resp=await fetcher(url,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
      headers:{Accept:'application/json, application/atom+xml, text/plain, */*'},signal});
    if(resp.status===429||resp.status===403)return {ok:false,error:'limited'};
    if(resp.status!==200||!resp.body?.getReader)return {ok:false,error:'network'};
    reader=resp.body.getReader();
    if(Number(resp.headers?.get?.('content-length'))>limit)return {ok:false,error:'limit'};
    let size=0,text='';
    const decoder=new TextDecoder('utf-8',{fatal:true});
    while(true){
      signal?.throwIfAborted();
      const {done,value}=await reader.read();
      if(done)break;
      if(!(value instanceof Uint8Array)||(size+=value.byteLength)>limit)return {ok:false,error:'limit'};
      text+=decoder.decode(value,{stream:true});
    }
    return releaseNotes(id,text+decoder.decode());
  }catch{return {ok:false,error:signal?.aborted?'cancelled':'network'};}
  finally{try{await reader?.cancel();}catch{}}
}
