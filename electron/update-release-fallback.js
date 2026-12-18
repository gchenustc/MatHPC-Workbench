'use strict';
// Only the same public project, without credentials, HTML parsing or a second hop.
// A validated redirect proves a tag, not which files may be downloaded.
const origin='https://github.com';
const releases='/gchenustc/MatHPC-Workbench/releases/';
const latest=origin+releases+'latest';
const prefix=releases+'tag/';

const noHeaderBackoff=60000;
const header=(headers,key)=>{
    const value=headers?.get?.(key);
    return typeof value==='string'?value.trim():'';
};
function retryAfterDelay(after,reference){
    if(/^\d+$/.test(after))return Number(after)*1000;
    if(/^[A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT$/.test(after))
        return Date.parse(after)-reference;
    return NaN;
}
function isRateLimited(status,headers){
    if(status===429)return true;
    if(status!==403)return false;
    const now=Date.now(),delay=retryAfterDelay(header(headers,'retry-after'),now);
    // A reset header by itself occurs even on ordinary forbidden responses.
    return header(headers,'x-ratelimit-remaining')==='0'||
        Number.isSafeInteger(delay)&&Math.abs(now+delay)<=8640000000000000;
}
function retryDeadline(headers,now){
    const after=header(headers,'retry-after'),reset=header(headers,'x-ratelimit-reset'),
        remaining=header(headers,'x-ratelimit-remaining');
    // GitHub gives relative seconds, a UTC epoch, or an HTTP-date.
    const date=Date.parse(header(headers,'date'));
    const reference=Number.isFinite(date)&&Math.abs(date-now)>60000?date:now;
    const delays=[retryAfterDelay(after,reference)];
    // With a remaining allowance the primary reset time is not a secondary ban.
    if((remaining==='0'||!remaining)&&/^\d+$/.test(reset))delays.push(Number(reset)*1000-reference);
    const valid=delays.filter(ms=>Number.isSafeInteger(ms)&&ms>0&&now+ms<=8640000000000000);
    return now+(valid.length?Math.max(...valid):noHeaderBackoff);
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

// Called only on an HTTP response with rate-limit evidence. Cache the public
// result until retryAt, including when the tag was found. No background retry.
async function limitedRelease(current,request,headers,parseRelease,now){
    const clock=()=>now??Date.now();
    const retryAt=retryDeadline(headers,clock());
    const limited={status:'limited',source:'rate-limit',retryAt};
    try{
        const response=await request(latest,{
            method:'GET',redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
            headers:{'User-Agent':'MatHPC-Workbench',Accept:'text/html','Accept-Encoding':'identity'},
            signal:AbortSignal.timeout(8000)
        });
        try{
            if(response.redirected||response.url&&response.url!==latest)return limited;
            if(isRateLimited(response.status,response.headers)){
                limited.retryAt=Math.max(retryAt,retryDeadline(response.headers,clock()));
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

module.exports={limitedRelease,isRateLimited,retryDeadline,noHeaderBackoff};
