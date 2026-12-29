// A zoom changes only the view. Do not filter samples or recompute the
// limits of either ordinate from the selected subset. A tick interval from
// the wider view could leave a narrow log range without a major tick.
export function zoomXSettings(config,{lo,hi}){
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>=hi)throw Error('range');
    return {...config,xmin:lo,xmax:hi,xstep:''};
}

// The SVG sits inside an object-fit:contain preview. The measured X domain
// may have extra pixel padding for capped error bars at either end.
export function rangeProjection({geometry:g,config:cfg},rect){
    const scale=Math.min(rect.width/cfg.width,rect.height/cfg.height);
    if(!Number.isFinite(scale)||!(scale>0))return;
    const x0=rect.left+(rect.width-scale*cfg.width)/2;
    const y0=rect.top+(rect.height-scale*cfg.height)/2;
    const a=x0+scale*g.px(g.xmin),b=x0+scale*g.px(g.xmax);
    const left=Math.min(a,b),right=Math.max(a,b);
    const top=y0+scale*g.top,bottom=top+scale*g.h;
    if(![left,right,top,bottom].every(Number.isFinite)||left===right||!(top<bottom))return;
    const lo=g.xmin,hi=g.xmax,log=cfg.xScale==='log10';
    const span=hi-lo,ratio=span/lo;
    const clamp=x=>Math.max(left,Math.min(right,x));
    function value(x){
        const t=(clamp(x)-a)/(b-a);
        if(t<=0)return lo;
        if(t>=1)return hi;
        // Use the nearest endpoint where possible. A high common offset
        // must not collapse the entire log range into one coordinate.
        const v=!log?(t<=.5?lo+t*span:hi-(1-t)*span):
            ratio<.5?lo+lo*Math.expm1(t*Math.log1p(ratio)):
            Math.exp((1-t)*Math.log(lo)+t*Math.log(hi));
        return Math.min(hi,Math.max(lo,v));
    }
    function range(x1,x2){
        const p=value(x1),q=value(x2);
        if(p<q)return {lo:p,hi:q};
        if(p>q)return {lo:q,hi:p};
    }
    function contains(x,y){
        return x>=left&&x<=right&&y>=top&&y<=bottom;
    }
    // At most one CSS pixel on release. The inverse of log(10) can be
    // 10.000000000000002, which would silently exclude a measured 10.
    // Scan once on release. Pointer moves never loop over the source rows.
    function measuredRange(x1,x2,curves){
        const edges=[clamp(x1),clamp(x2)].map(at=>({
            at,low:Math.min(value(at-1),value(at+1)),high:Math.max(value(at-1),value(at+1)),
            best:Infinity,v:value(at)
        }));
        const [u,v]=edges;
        if(![u.v,v.v].every(Number.isFinite)||u.at===v.at)return;
        function consider(side,x){
            const gap=Math.abs(x0+scale*g.px(x)-side.at);
            if(gap<=1&&(gap<side.best||gap===side.best&&x<side.v)){
                side.best=gap;side.v=x;
            }
        }
        for(const c of curves){
            if(c.visible===false)continue;
            const {x,y}=c;
            for(let i=0;i<x.length;i++){
                const val=x[i];
                if(val>=u.low&&val<=u.high&&Number.isFinite(y[i]))consider(u,val);
                if(val>=v.low&&val<=v.high&&Number.isFinite(y[i]))consider(v,val);
            }
        }
        if(u.v!==v.v)return {lo:Math.min(u.v,v.v),hi:Math.max(u.v,v.v)};
    }
    return {left,right,top,bottom,clamp,contains,range,value,measuredRange};
}
