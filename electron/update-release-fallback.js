'use strict';
// Only the same public project, without credentials, HTML parsing or a second hop.
// A validated redirect proves a tag, not which files may be downloaded.
const origin='https://github.com';
const releases='/gchenustc/MatHPC-Workbench/releases/';
const latest=origin+releases+'latest';
const prefix=releases+'tag/';

function retryDeadline(headers,now){
    const get=key=>headers?.get?.(key)?.trim()||'';
    const after=get('retry-after'),reset=get('x-ratelimit-reset'),remaining=get('x-ratelimit-remaining');
    // GitHub gives relative seconds, or a UTC epoch for the primary window.
    // An HTTP-date also works for Retry-After. Compensate for large clock skew.
    const date=Date.parse(get('date'));
    const reference=Number.isFinite(date)&&Math.abs(date-now)>60000?date:now;
    const delays=[];
    if(/^\d+$/.test(after))delays.push(Number(after)*1000);
    else if(/^[A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT$/.test(after))
        delays.push(Date.parse(after)-reference);
    // With a remaining allowance the primary reset time is not a secondary ban.
    if((remaining==='0'||!remaining)&&/^\d+$/.test(reset))delays.push(Number(reset)*1000-reference);
    const valid=delays.filter(ms=>Number.isSafeInteger(ms)&&ms>0&&now+ms<=8640000000000000);
    return now+(valid.length?Math.max(...valid):60000);
}

function releaseTag(location) {
    if(typeof location!=='string'||location.length>200)return null;
    // Match the raw header before any URL normalization; reject alternate hosts,
    // dot segments, escaped separators, query strings and fragments alike.
    const path=location.startsWith(origin+prefix)?location.slice(origin.length):location;
    if(!path.startsWith(prefix))return null;
    const label=path.slice(prefix.length);
    const tag=label.replace(/%2[Bb]/g,'+');
    if(tag.length>80||!/^(?:v)?\d+\.\d+\.\d+(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(tag))return null;
    return tag;
}

// Called only on GitHub REST 403/429. Cache the public result until retryAt
// (epoch ms), including when the tag was found. There is no background retry.
async function limitedRelease(current,request,headers,parseRelease,now=Date.now()){
    const retryAt=retryDeadline(headers,now);
    const limited={status:'limited',source:'rate-limit',retryAt};
    try{
        const response=await request(latest,{
            method:'GET',redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
            headers:{'User-Agent':'MatHPC-Workbench',Accept:'text/html','Accept-Encoding':'identity'},
            signal:AbortSignal.timeout(8000)
        });
        try{
            if(response.redirected||response.url&&response.url!==latest)return limited;
            if(response.status===403||response.status===429){
                limited.retryAt=Math.max(retryAt,retryDeadline(response.headers,now));
                return limited;
            }
            if(![301,302,303,307,308].includes(response.status))return limited;
            const tag=releaseTag(response.headers.get('location'));
            if(!tag)return limited;
            // Reuse the updater's stable SemVer comparison. No asset metadata is
            // supplied or returned, even if its parser grows other capabilities.
            const {status}=parseRelease({tag_name:tag,html_url:origin+prefix+tag,
                draft:false,prerelease:false,assets:[]},current);
            if(status==='current')return {status,tag,source:'github-latest',retryAt};
            if(status==='available')return {status,tag,source:'github-latest',retryAt,file:null,zip:null};
            return limited;
        }finally{
            try{await response.body?.cancel();}catch{/* Never consume a response body. */}
        }
    }catch{return limited;}
}

module.exports={limitedRelease};
