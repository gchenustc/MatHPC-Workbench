import {intervalStart} from './plot-interval.mjs';

// A baseline belongs to one measured run. Nominal limits of the X band
// are never used to invent endpoint samples.
export function runBaseline(stats,{baseline='zero',value}={}){
    const {index:{curve:{x,y},spans},start,end,n}=stats;
    if(!n)return {reason:'empty'};
    if(end-start!==2)return {reason:'split'};
    if(n<2)return {reason:'short'};
    const a=intervalStart(stats,start),b=spans[start+1]-1;
    const [low,high]=x[a]<x[b]?[a,b]:[b,a];
    const order=low===a?1:-1;
    if(!['zero','fixed','ends'].includes(baseline))return {reason:'baseline'};
    if(baseline==='fixed'&&!Number.isFinite(value))return {reason:'baseline'};
    const left=baseline==='ends'?y[low]:baseline==='fixed'?value:0;
    const right=baseline==='ends'?y[high]:left;
    const span=x[high]-x[low],dy=right-left;
    if(!(span>0)||!Number.isFinite(span)||!Number.isFinite(dy))return {reason:'precision'};
    const sample=k=>low+order*k;
    const t=v=>(v-x[low])/span;
    const at=v=>{
        if(!dy)return left;
        return t(v)<.5?left+dy*t(v):right-dy*((x[high]-v)/span);
    };
    // Subtract before interpolating so a large common offset does not
    // consume the significant digits of a small local feature.
    const corrected=i=>{
        if(!dy)return y[i]-left;
        const near=t(x[i])<.5;
        const d=near?y[i]-left:y[i]-right;
        const drift=near?dy*t(x[i]):dy*((x[i]-x[high])/span);
        const net=d-drift;
        return Math.abs(net)<=4*Number.EPSILON*Math.abs(drift)?0:net;
    };
    return {stats,baseline,left,right,sample,at,corrected};
}
