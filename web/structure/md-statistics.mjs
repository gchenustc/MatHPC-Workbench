import {makeLagAccumulator} from './msd-fft.mjs';

const fail=msg=>{throw Error(msg);};
const mean=a=>a.reduce((m,v,i)=>m+(v-m)/(i+1),0);
function deviation(values,avg){
    return Math.sqrt(values.reduce((s,v)=>s+(v-avg)**2,0)/(values.length-1));
}
function regular(x){
    const n=x.length,dt=(x[n-1]-x[0])/(n-1);
    if(!(dt>0 && Number.isFinite(dt)))return;
    for(let i=1;i<n;i++){
        const delta=x[i]-x[i-1];
        if(!(delta>0) || Math.abs(delta-dt)>Math.max(1e-5*dt,32*Number.EPSILON*Math.abs(x[i])))return;
    }
    return dt;
}
function fit(x,y,avg){
    const center=mean(x);
    let xx=0,xy=0;
    for(let i=0;i<y.length;i++){
        const a=x[i]-center;
        xx+=a*a;xy+=a*(y[i]-avg);
    }
    return {center,slope:xy/xx};
}
// A missing sample or an explicit break ends both windows. Keep the global
// mean and fit, but never turn separated records into a contiguous block.
function windowed(y,slots,gaps,width,length){
    const rolling=new Float64Array(y.length).fill(NaN),blocks=[];
    let sum=0,first=0,blockStart=0,interruptions=0;
    for(let i=0;i<y.length;i++){
        if(i && (slots[i]!==slots[i-1]+1 || gaps?.[slots[i]])){
            sum=0;first=blockStart=i;interruptions++;
        }
        const ref=y[first];
        sum+=y[i]-ref;
        if(i-first>=width)sum-=y[i-width]-ref;
        if(i-first+1>=width)rolling[i]=ref+sum/width;
        if(i-blockStart+1===length){
            const from=slots[blockStart],to=slots[i];
            const breakBefore=blocks.length>0 && (from!==blocks.at(-1).to+1 || !!gaps?.[from]);
            blocks.push({from,to,avg:mean(y.subarray(blockStart,i+1)),breakBefore});
            blockStart=i+1;
        }
    }
    const means=blocks.map(r=>r.avg);
    const sem=means.length>=2?deviation(means,mean(means))/Math.sqrt(means.length):undefined;
    return {rolling,blocks,sem,interruptions,remainder:y.length-blocks.length*length};
}
// Integrate the initial positive part of the normalized autocorrelation.
// A non-decaying series supplies no reliable candidate or effective count.
function correlation(y){
    const n=y.length;
    const acf=makeLagAccumulator(n,{correlation:true})(y,0,new Float64Array((n>>1)+1));
    if(!Number.isFinite(acf[0]))return {acf,constant:true};
    let g=1,k=1;
    while(k<acf.length && acf[k]>0)g+=2*acf[k++];
    if(k===acf.length)return {acf,unresolved:true};
    return {acf,g,lag:k,effective:n/g};
}
export function mdStatistics(input,{start=0,stop=input.x.length-1,window=0,block=0,recommend=true,driven=false,cumulative=false}={},progress){
    const {x,y}=input;
    if(x.length!==y.length || ![start,stop,window,block].every(Number.isInteger) || start<0 || stop>=x.length ||
       start>stop || window<0 || block<0)fail('统计范围或窗口无效。');
    const slots=[];
    for(let i=start;i<=stop;i++)if(Number.isFinite(y[i])){
        if(!Number.isFinite(x[i]) || slots.length && x[i]<=x[slots.at(-1)])
            fail('横轴重复或回退，请按运行段选择连续区间。');
        slots.push(i);
    }
    const n=slots.length;
    if(n<3)fail('选定区间内至少需要 3 个有效数值。');
    if(n>1000000)fail('单次统计最多处理 100 万个采样点，请缩小区间。');
    const a=Float64Array.from(slots,i=>x[i]),b=Float64Array.from(slots,i=>y[i]);
    const width=window||Math.max(2,Math.round(Math.sqrt(n)));
    const length=block||Math.max(1,Math.floor(Math.sqrt(n)));
    if(width>n || length*2>n)fail('滑动窗口不能超过有效点数，分块至少需要两个完整块。');
    const avg=mean(b),sd=deviation(b,avg),dt=regular(a),trend=fit(a,b,avg);
    if(![avg,sd,trend.slope].every(Number.isFinite))fail('数值范围过大，请先核对单位。');
    const result={n,start,stop,slots,width,length,avg,sd,trend,dt,
        ...windowed(b,slots,input.gaps,width,length),missing:stop-start+1-n,
        change:trend.slope*(a[n-1]-a[0])};
    // Running integrals and driven trajectories have no stationary-window
    // interpretation. Keep the trace, trend and raw block means.
    if(driven||cumulative){
        result.sem=undefined;result.reason=driven?'driven':'cumulative';return result;
    }
    // Keep observed statistics for irregular samples, but do not interpret
    // lag numbers as physical time or optimize a start on an uneven grid.
    if(!dt || n<8 || result.missing || result.interruptions){
        result.reason=!dt?'irregular':result.missing || result.interruptions?'gap':'short';return result;
    }
    const full=correlation(b);
    Object.assign(result,full);
    if(full.g)result.tau=full.g*dt/2;
    if(full.constant || full.unresolved || n<32){
        result.reason=full.constant?'constant':full.unresolved?'unresolved':'short';
        return result;
    }
    if(!recommend)return result;
    // Inspired by Chodera's maximum effective sample size rule. Sample a
    // grid of suffixes, then check drift and early/late mean displacement.
    // These screening thresholds do not establish thermodynamic equilibrium.
    const min=Math.max(32,Math.ceil(n/4),length*2,width);
    const trials=Math.min(n-min,n>200000?10:24);
    let best;
    for(let k=0;k<=trials;k++){
        const i=trials?Math.round((n-min)*k/trials):0;
        progress?.(k/(trials+1));
        const tail=b.subarray(i),cx=a.subarray(i),stats=i?correlation(tail):full;
        if(!stats.effective || stats.effective<12)continue;
        const m=mean(tail),sigma=deviation(tail,m),half=tail.length>>1;
        const diff=Math.abs(mean(tail.subarray(0,half))-mean(tail.subarray(half)));
        const drift=fit(cx,tail,m).slope*(cx.at(-1)-cx[0]);
        const se=sigma/Math.sqrt(stats.effective);
        if(!(sigma>0) || Math.abs(drift)>Math.sqrt(12)*2.5*se || diff>5*se)continue;
        if(!best || stats.effective>best.effective)
            best={start:slots[i],stop:slots.at(-1),effective:stats.effective,n:tail.length,drift,diff};
    }
    progress?.(1);
    result.candidate=best;
    if(!best)result.reason='unstable';
    return result;
}
