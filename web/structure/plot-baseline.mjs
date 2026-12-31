import {endpointLine,intervalStart} from './plot-interval.mjs';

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
    if(baseline==='ends'&&stats.trend)
        return {stats,baseline,left,right,sample,...stats.trend};
    const {at,residual}=endpointLine(x[low],left,x[high],right);
    const corrected=i=>residual(x[i],y[i]);
    return {stats,baseline,left,right,sample,at,corrected};
}
