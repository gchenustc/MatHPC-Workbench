// Output numbers can be rounded. Compare the small interval implied by the
// printed mantissa, including ties, never a percentage of the input cutoff.
export function printedRadius(token,scale=1){
    const match=/^[+-]?\d*(?:\.(\d*))?(?:[EeDd]([+-]?\d+))?$/.exec(token);
    if(!match)return 0;
    const d=+(match[2] || 0)-(match[1]?.length || 0);
    const radius=.5*scale*10**d;
    return Number.isFinite(radius)?radius:0;
}
export function withinPrint(value,reported,radius=0){
    return Number.isFinite(value) && Number.isFinite(reported) && Number.isFinite(radius) && radius>=0 &&
        Math.abs(value-reported)<=radius+Math.max(Math.abs(value),Math.abs(reported),1)*Number.EPSILON*8;
}
export function reportedGridIssues(expected,reported,{axis,peers=[],required=true}={}){
    const issues=[];
    if(reported.conflictingHeader)issues.push('conflict');
    for(const key of ['cutoff','relativeCutoff']){
        if(expected[key]==null || !required && reported[key]==null)continue;
        const actual=reported[key],radius=reported[key+'Radius'];
        if(!withinPrint(expected[key],actual,radius))issues.push(key);
        else if(axis===key && peers.some(v=>v!==expected[key] && withinPrint(v,actual,radius)))issues.push('rounded');
    }
    return issues;
}
