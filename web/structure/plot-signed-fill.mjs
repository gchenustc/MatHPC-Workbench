// Fill a single continuous series relative to a line in the rendered plot.
// Use projected coordinates for the split so the shading follows the drawn
// segments even when the preview is thinned. Numeric integration uses all rows.
export function signedAreaSvg(curve,baseline,{px,py}){
    const {x,y}=curve;
    if(!py||x.length!==y.length||x.length<2)return '';
    const plus=[],minus=[];
    const point=(x,y)=>Number(x.toFixed(3))+' '+Number(y.toFixed(3));
    let prev,open,parts;
    function close(){
        if(!open)return;
        parts.push('L'+point(prev.x,prev.base)+'Z');
        open=false;
    }
    for(let i=0;i<x.length;i++){
        const p={x:px(x[i]),y:py(y[i]),base:py(baseline(x[i]))};
        if(![p.x,p.y,p.base].every(Number.isFinite))return '';
        p.d=p.base-p.y;
        if(prev){
            const side=prev.d||p.d;
            if(!side){close();prev=p;continue;}
            if(!open){
                open=true;
                parts=side>0?plus:minus;
                parts.push('M'+point(prev.x,prev.base)+'L'+point(prev.x,prev.y));
            }
            if(p.d*prev.d<0){
                const f=prev.d/(prev.d-p.d);
                const cross=point(prev.x+(p.x-prev.x)*f,prev.base+(p.base-prev.base)*f);
                parts.push('L'+cross+'Z');
                parts=p.d>0?plus:minus;
                parts.push('M'+cross);
            }
            parts.push('L'+point(p.x,p.y));
        }
        prev=p;
        if(!p.d)close();
    }
    close();
    return [[plus,'positive','#039b86'],[minus,'negative','#df691d']].map(([path,sign,color])=>
        path.length?'<path data-area="'+sign+'" fill="'+color+'" fill-opacity=".25" d="'+path.join('')+'"/>':''
    ).join('');
}
