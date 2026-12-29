import {fail} from './spectra-core.mjs';

// Keep band boundaries as real path breaks. One editable series represents a
// spin/projection/source, even in a calculation with several hundred bands.
export function spectraFigure(model){
    const groups=new Map();
    for(const c of model.curves){
        const key=c.band?JSON.stringify([c.origin,c.label,c.color,c.dash,!!c.radii,c.xUnit||'',c.unit||'',c.energyReference]):c;
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(c);
    }
    let circles=0;
    const curves=[...groups.values()].map(group=>{
        const first=group[0],n=group.reduce((s,c)=>s+c.x.length,0);
        if(first.pointsOnly||first.radii)circles+=n;
        if(circles>120000)fail('plotLimit');
        if(group.length===1)return {...first};
        const x=new Float64Array(n),y=new Float64Array(n),gaps=new Uint8Array(n);
        const radii=first.radii?new Float32Array(n):undefined;
        let i=0;
        for(const c of group){
            x.set(c.x,i);y.set(c.y,i);if(c.gaps)gaps.set(c.gaps,i);
            if(i)gaps[i]=1;
            if(radii)radii.set(c.radii,i);
            i+=c.x.length;
        }
        return {label:first.label,color:first.color,markers:first.markers,dash:first.dash,x,y,gaps,radii,
            ...(first.energyReference?{energyReference:first.energyReference}:{}),
            ...(first.xUnit?{xUnit:first.xUnit}:{}),...(first.unit?{unit:first.unit}:{})};
    });
    const {xLabel,yLabel,title,note,xTicks,vlines,hlines,xlim,ylim}=model;
    return {kind:'materials',xLabel,yLabel,title,note,curves,axisAnnotations:{xTicks,vlines,hlines},
        initialAxes:{...(xlim&&{xmin:xlim[0],xmax:xlim[1]}),...(ylim&&{ymin:ylim[0],ymax:ylim[1]})}};
}
