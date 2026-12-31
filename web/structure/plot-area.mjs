import {accumulator,differenceTail,measurementDat,productTail} from './plot-interval.mjs';
import {runBaseline} from './plot-baseline.mjs';

// Integrate the piecewise linear signal from lower X to higher X. A return
// scan is a separate run. Its cumulative values are reversed on export so
// sample numbers remain those of the original table.
function halfProduct(dx,y){
    if(!y)return 0;
    const v=dx*y;
    return Number.isFinite(v)?v/2:(dx/2)*y;
}

// Compensate both the rounded sum of heights and multiplication by the
// measured width. A compensated running total alone cannot recover a bit
// that vanished inside a single trapezoid.
function addTrapezoid(net,dx,widthTail,a,b,raw,signed){
    const half=dx/2;
    net.add(signed);
    if(!Number.isFinite(raw)){
        // The heights overflow together, but their average and the
        // resulting trapezoid can both be finite. Keep the rounding
        // remainder in this same halved scale through cancellation.
        const mean=a/2+b/2,lost=differenceTail(a/2,-b/2,mean);
        net.add(productTail(dx,mean,signed));
        if(lost)net.add(dx*lost);
        if(widthTail){
            net.add(widthTail*mean);
            if(lost)net.add(widthTail*lost);
        }
        return;
    }
    const lost=Math.abs(a)>=Math.abs(b)?a-raw+b:b-raw+a;
    // Multiplying by one or one half has no recoverable product tail.
    if(dx!==1&&dx!==2&&half*2===dx)net.add(productTail(half,raw,signed));
    if(lost)net.add(halfProduct(dx,lost));
    if(widthTail){
        net.add(halfProduct(widthTail,raw));
        if(lost)net.add(halfProduct(widthTail,lost));
    }
}

function triangle(dx,fraction,y){
    // A very short interval can round to zero when split before scaling
    // by Y. Conversely, a whole-width triangle can overflow before scaling.
    const full=halfProduct(dx,y);
    return Number.isFinite(full)?full*fraction:halfProduct(dx*fraction,y);
}

export function areaProfile(stats,options={}){
    const base=runBaseline(stats,options);
    if(base.reason)return base;
    const {index:{curve:{x}},n}=stats;
    const {sample,corrected}=base;
    const start=Math.min(sample(0),sample(n-1));
    const sums=new Float64Array(n);
    const net=accumulator(),positive=accumulator(),negative=accumulator();
    let previousX=x[sample(0)],a=corrected(sample(0));
    const fail={reason:'precision'};
    if(!Number.isFinite(a))return fail;
    for(let k=1;k<n;k++){
        const i=sample(k),dx=x[i]-previousX,b=corrected(i);
        if(!(dx>0)||!Number.isFinite(b))return fail;
        const raw=a+b;
        const signed=Number.isFinite(raw)?halfProduct(dx,raw):dx*(a/2+b/2);
        if(!Number.isFinite(signed)||(signed===0&&raw!==0))return fail;
        addTrapezoid(net,dx,differenceTail(x[i],previousX,dx),a,b,raw,signed);
        if((a>0&&b<0)||(a<0&&b>0)){
            // Split at the zero crossing. Computing the two fractions
            // independently avoids losing the smaller lobe to 1 - t.
            const p=Math.max(a,b),m=-Math.min(a,b);
            const t=p>=m?1/(1+m/p):(p/m)/(1+p/m);
            const u=m>=p?1/(1+p/m):(m/p)/(1+m/p);
            const up=triangle(dx,t,p),down=triangle(dx,u,-m);
            if(!(up>0&&down<0))return fail;
            positive.add(up);negative.add(down);
        }else if(signed>=0)positive.add(signed);
        else negative.add(signed);
        const cumulative=net.value;
        if(!Number.isFinite(cumulative))return fail;
        sums[i-start]=cumulative;
        previousX=x[i];a=b;
    }
    if(!Number.isFinite(positive.value)||!Number.isFinite(negative.value))return fail;
    const absolute=positive.value-negative.value;
    return {base,net:net.value,positive:positive.value,negative:negative.value,
        absolute:Number.isFinite(absolute)?absolute:null,cumulative:i=>sums[i-start]};
}

export function areaUnit(curve){
    return curve.unit&&curve.xUnit?curve.unit+' · '+curve.xUnit:'';
}

export function areaDat(area){
    if(!area.base)throw Error('areaUnavailable');
    const {base:{stats,baseline,left,right,at,corrected},net,positive,negative,absolute,cumulative}=area;
    const curve=stats.index.curve;
    return measurementDat(stats,{
        comments:[
            '# trapezoidal integral | piecewise linear | integrated from lower to higher X',
            '# baseline='+baseline+' y_at_x_min='+left+' y_at_x_max='+right+' corrected_y=y-baseline',
            '# net='+net+' positive='+positive+' negative='+negative+' absolute='+(absolute??'NA'),
            '# Signed lobes split at interpolated zeros. Units are Y times X. Original rows and 1-based sample IDs retained.'
        ],
        columns:['baseline','corrected_y','cumulative_area'],
        units:[curve.unit,curve.unit,areaUnit(curve)],
        extra:i=>[at(curve.x[i]),corrected(i),cumulative(i)]
    });
}
