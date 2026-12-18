// VASP spin evidence is metadata, never a moment, direction or occupancy.
const bool=/^(?:T|F|TRUE|FALSE|\.(?:T|F|TRUE|FALSE)\.)$/i;
const value=(tag,raw)=>tag==='ISPIN'?/^[12]$/.test(raw)?+raw:null:
    bool.test(raw)?raw.replaceAll('.','').toLowerCase().startsWith('t'):null;
const tags=['ISPIN','LNONCOLLINEAR','LSORBIT'];
export function readVaspSpinTags(input,{output=false}={}){
    const found={},issues=[];
    let line=0;
    for(const raw of String(input).split(/\r\n|\n|\r/)){
        line++;
        if(output && /^\s*-+\s*Iteration\b/i.test(raw))break;
        const text=raw.split(/[!#]/,1)[0];
        if(output && !/^\s*(?:ISPIN|LNONCOLLINEAR|LSORBIT)\s*=/i.test(text))continue;
        const matcher=output?/\b(ISPIN|LNONCOLLINEAR|LSORBIT)\s*=\s*([^\s;]*)/gi:
            /(?:^|;)\s*(ISPIN|LNONCOLLINEAR|LSORBIT)\s*=\s*([^\s;]*)/gi;
        for(const [,key,v] of text.matchAll(matcher)){
            const tag=key.toUpperCase(),parsed=value(tag,v);
            if(parsed===null || found[tag]?.value!==undefined && found[tag].value!==parsed)issues.push(tag);
            else found[tag]={value:parsed,line};
        }
    }
    return {found,issues:[...new Set(issues)],output};
}
function mode(source){
    if(!source)return null;
    const s=source.found;
    if(source.issues.length)return 'conflict';
    if(source.output && !tags.every(tag=>s[tag]))return null;
    // An empty file, or a random text file, is not input evidence.
    if(!Object.keys(s).length)return null;
    if(s.LSORBIT?.value===true)return s.LNONCOLLINEAR?.value===false?'conflict':'soc';
    if(s.LNONCOLLINEAR?.value===true)return 'noncollinear';
    if(s.ISPIN?.value===2)return 'collinear';
    return 'scalar';
}
export function auditVaspSpin({input,output,channels,projectionComponents,associated=false}={}){
    const requested=mode(input), observed=mode(output);
    const reasons=[];
    if(!associated)reasons.push('association');
    if(requested==='conflict')reasons.push('inputTags');
    if(observed==='conflict')reasons.push('outputTags');
    if(!requested)reasons.push('inputMissing');
    if(!observed)reasons.push('outputMissing');
    if(requested && observed && requested!==observed)reasons.push('modeMismatch');
    if(channels!==1 && channels!==2)reasons.push('channelsMissing');
    else if(observed && observed!=='conflict' && channels!==(observed==='collinear'?2:1))reasons.push('channelMismatch');
    const energyVerified=!reasons.length;
    let projectionStatus='withheld';
    if(energyVerified) {
        if(![1,4].includes(projectionComponents))projectionStatus='missing';
        else if(projectionComponents===(['soc','noncollinear'].includes(observed)?4:1))projectionStatus='matched';
        else{projectionStatus='mismatch';reasons.push('projectionMismatch');}
    }
    return {requested,observed,channels,projectionComponents,projectionStatus,energyVerified,reasons,verified:!reasons.length};
}

// PROCAR charge and spinor tables are separate blocks, not ordinary spin
// channels. Ignore phase headers here; only complete ion + total blocks
// with one scalar per named orbital count as table evidence.
export function readVaspProjectionLayout(text,nions){
    if(!Number.isSafeInteger(nions)||nions<1)return {tables:undefined};
    let bands=0,table=null,first,consistent=true,complete=0;
    const value=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
    const finish=()=>{
        if(!bands)return;
        if(table)consistent=false;
        if(first===undefined)first=complete;
        else if(first!==complete)consistent=false;
    };
    for(const line of String(text).split(/\r\n|\n|\r/)){
        if(/^\s*band\s+\d+\s+#/i.test(line)){finish();bands++;table=null;complete=0;continue;}
        if(!bands || !line.trim())continue;
        const row=line.trim().split(/\s+/);
        if(row[0].toLowerCase()==='ion'){
            if(table)consistent=false;
            table=row.at(-1).toLowerCase()==='tot'&&row.length>2?{width:row.length,rows:0}:null;
        }else if(table){
            const whole=row.length===table.width&&row.slice(1).every(x=>value.test(x)&&Number.isFinite(Number(x.replace(/[dD]/g,'e'))));
            if(whole && row[0]==='tot'&&table.rows===nions){complete++;table=null;}
            else if(whole && /^\d+$/.test(row[0])&&+row[0]===table.rows+1&&table.rows<nions)table.rows++;
            else{consistent=false;table=null;}
        }
    }
    finish();
    return {tables:bands&&consistent&&[1,4].includes(first)?first:undefined,bands};
}
