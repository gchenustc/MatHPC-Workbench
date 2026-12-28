// LAMMPS aligns regular output to multiples of the absolute step. A run
// may add off-grid endpoints, but an on-grid endpoint is never counted twice.
// Keep this O(1) even for a workflow approaching the 32-bit step limit.
export function sampledSteps(start,end,stride,{first=false,last=false}={}){
    if(!Number.isSafeInteger(stride)||stride<=0||end<start)return null;
    const a=Math.ceil(start/stride),b=Math.floor(end/stride);
    const begin=first&&start%stride!==0;
    const finish=last&&end%stride!==0&&(!begin||start!==end);
    const count=b-a+1+Number(begin)+Number(finish);
    if(!count)return null;
    return {count,first:begin?start:a<=b?a*stride:end,last:finish?end:a<=b?b*stride:start};
}
