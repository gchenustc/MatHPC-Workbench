// Intervals use measured X/Y pairs, before display clipping, log scaling or
// thinning. Indexed runs are disjoint, even at a turning point.
function sweepBreak(gaps,i,sign,direction){
    return gaps?.[i]?'gap':!sign?'repeat':direction&&sign!==direction?'turn':null;
}

export function indexInterval(curve,lo,hi){
    const {x,y,gaps}=curve;
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>=hi)throw Error('intervalRange');
    if(!x||!y||x.length!==y.length)throw Error('intervalSeries');
    let spans=new Uint32Array(16),runs=0,count=0,missing=0,outside=0,direction=0,open=false;
    const breaks={gap:0,repeat:0,turn:0,invalid:0,outside:0};
    let pending;
    for(let i=0;i<x.length;i++){
        const a=x[i],b=y[i];
        if(!Number.isFinite(a)||!Number.isFinite(b)){
            missing++;open=false;pending='invalid';continue;
        }
        if(a<lo||a>hi){outside++;open=false;pending??='outside';continue;}
        const sign=open?Math.sign(a-x[i-1]):0;
        const reason=!open?pending:sweepBreak(gaps,i,sign,direction);
        if(!open||reason){
            if(runs)breaks[reason]++;
            if(2*runs===spans.length){
                const next=new Uint32Array(spans.length*2);
                next.set(spans);spans=next;
            }
            spans[runs*2]=i;runs++;direction=0;open=true;pending=null;
        }else direction=sign;
        spans[2*runs-1]=i+1;
        count++;
    }
    return {curve,lo,hi,spans:spans.subarray(0,2*runs),runs,count,missing,outside,breaks};
}

// A binary scale changes the exponent only. Dividing by a measured maximum
// can discard an entire low bit before the compensated sum ever sees it.
function binaryScale(v){
    return v ? 2**Math.min(1023,Math.ceil(Math.log2(v))) : 1;
}

// Dekker's two-product remainder. Balance the operands before splitting
// when the splitter itself would overflow.
export function productTail(a,b,product){
    if(!product||!Number.isFinite(product))return 0;
    // Rounded high factors can multiply to infinity even when the full
    // product is finite. Both operands are comfortably normal in this case.
    if(Math.abs(product)>2**1022)return 4*productTail(a,b*.25,product*.25);
    if(Math.abs(a)>2**996){a*=2**-28;b*=2**28;}
    else if(Math.abs(b)>2**996){a*=2**28;b*=2**-28;}
    const ca=134217729*a,cb=134217729*b;
    const ah=ca-(ca-a),bh=cb-(cb-b),al=a-ah,bl=b-bh;
    return (((ah*bh-product)+ah*bl)+al*bh)+al*bl;
}
export const differenceTail=(a,b,d)=>Math.abs(a)>=Math.abs(b)?(a-d)-b:(-b-d)+a;

// If subtraction swallowed most of a coordinate, even dividing a saved
// low bit by the rounded span can change a zero into a nonzero area. Only
// for this rare case, express each axis in common binary units, evaluate
// the determinant exactly and round the final ratio once.
function exactOffset(x0,y0,x1,y1,x,y){
    const bits=new DataView(new ArrayBuffer(8));
    function units(values){
        const parts=values.map(v=>{
            bits.setFloat64(0,Math.abs(v));
            const word=bits.getBigUint64(0),e=Number(word>>52n);
            const mantissa=(word&((1n<<52n)-1n))+(e?1n<<52n:0n);
            return [v<0?-mantissa:mantissa,Math.max(e,1)-1075];
        });
        const scale=Math.min(...parts.map(([m,e])=>m?e:1024));
        return [...parts.map(([m,e])=>m<<BigInt(e-scale)),scale];
    }
    const [a,b,u]=units([x0,x1,x]),[c,d,v,scale]=units([y0,y1,y]);
    let den=b-a,num=(v-c)*den-(u-a)*(d-c);
    if(!num)return 0;
    const sign=(num<0n)===(den<0n)?1:-1;
    if(num<0n)num=-num;
    if(den<0n)den=-den;
    let power=num.toString(2).length-den.toString(2).length;
    if(power>=0?num<(den<<BigInt(power)):(num<<BigInt(-power))<den)power--;
    const step=Math.max(-1074,power+scale-52);
    if(step<scale)num<<=BigInt(scale-step);
    else den<<=BigInt(step-scale);
    let q=num/den;
    const twice=(num%den)*2n;
    if(twice>den||twice===den&&(q&1n))q++;
    return sign*Number(q)*2**step;
}

// Evaluate y minus the line through two measured endpoints. Close to the
// line use the scaled determinant, retaining the tails of both products and
// coordinate differences. A fixed epsilon cutoff can erase a real peak.
export function endpointLine(x0,y0,x1,y1){
    const span=x1-x0,dy=y1-y0;
    if(!dy)return {at:()=>y0,residual:(_x,y)=>y-y0};
    if(x0===y0&&x1===y1)return {at:x=>x,residual:(x,y)=>y-x};
    if(x0===-y0&&x1===-y1)return {at:x=>-x,residual:(x,y)=>y+x||0};
    const sx=binaryScale(Math.abs(span)),sy=binaryScale(Math.abs(dy));
    const width=span/sx,rise=dy/sy;
    const widthLo=differenceTail(x1,x0,span)/sx,riseLo=differenceTail(y1,y0,dy)/sy;
    const left=x=>(x-x0)/span<.5;
    function shift(dx){
        const ratio=dx/span;
        return dx&&Math.abs(ratio)<2**-1022?rescaleSlope(dx,dy,span)??0:dy*ratio;
    }
    function at(x){
        if(x===x0)return y0;
        if(x===x1)return y1;
        const value=left(x)?y0+shift(x-x0):y1+shift(x-x1);
        // An interpolation which crosses zero can lose the entire value,
        // including a representable offset in X. Reuse the determinant.
        if(Math.abs(value)>=1e-6*Math.abs(dy)||!Number.isFinite(x))return value;
        return -exactOffset(x0,y0,x1,y1,x,0)||0;
    }
    function residual(x,y){
        const first=left(x),u=first?x0:x1,v=first?y0:y1;
        const dx=x-u,height=y-v,drift=shift(dx),net=height-drift;
        if(!dx)return height;
        if(!Number.isFinite(height)||Math.abs(dx/span)<2**-1022)
            return exactOffset(x0,y0,x1,y1,x,y);
        if(Math.abs(net)>1e-6*Math.abs(drift))return net;
        const a=height/sy,b=dx/sx,p=a*width,q=b*rise;
        const dxLo=differenceTail(x,u,dx),heightLo=differenceTail(y,v,height);
        // Losing more than half the significand in one subtraction leaves
        // too few bits to resolve a one-ULP change in the small coordinate.
        if((dxLo&&Math.abs(x)<2**-26*Math.abs(u))||(heightLo&&Math.abs(y)<2**-26*Math.abs(v))||
            (!a&&height)||!b)return exactOffset(x0,y0,x1,y1,x,y);
        const low=a===b&&width===rise?0:productTail(a,width,p)-productTail(b,rise,q);
        // Cancel the two endpoint tails before applying the point offsets.
        // Combining a tiny X offset with either tail can round it away on
        // a line crossing zero between asymmetric, very distant endpoints.
        const tail=a*widthLo-b*riseLo;
        const pointLo=heightLo-(dxLo?rescaleSlope(dxLo,dy,span)??0:0);
        const corrected=(((p-q)+low)+tail)/width*sy+pointLo;
        return Number.isFinite(corrected)?corrected:net;
    }
    return {at,residual};
}

// Scale relative to the low end for data with a large common offset. Use zero
// if the interval straddles it, so even opposite finite extremes are safe.
function coordinate(min,max){
    const base=min<0&&max>0?0:min;
    const scale=binaryScale(Math.max(Math.abs(max-base),Math.abs(min-base)));
    return {scale,norm:v=>(v-base)/scale,raw:t=>base+scale*t};
}
// Share the methods across runs. A fresh getter closure for each sum
// is particularly costly when reading the cumulative area at every row.
class CompensatedSum {
    sum=0;
    correction=0;
    add(v){
        const sum=this.sum,next=sum+v;
        this.correction+=Math.abs(sum)>=Math.abs(v)?sum-next+v:v-next+sum;
        this.sum=next;
    }
    get value(){return this.sum+this.correction;}
}
export function accumulator(){return new CompensatedSum();}
function rescaleSlope(slope,dy,dx){
    if(slope===0)return 0;
    for(const value of [slope*(dy/dx),(slope*dy)/dx,(slope/dx)*dy]){
        if(Number.isFinite(value)&&value!==0)return value;
    }
}
const finite=n=>Number.isFinite(n)?n:null;

// Locate one continuous sweep when A is pinned. Keep only its boundaries:
// choosing many B samples then takes constant time, even for long scans.
export function pinSample(curve,from){
    const {x,y,gaps}=curve;
    const valid=i=>Number.isSafeInteger(i)&&i>=0&&i<x.length&&Number.isFinite(x[i])&&Number.isFinite(y[i]);
    if(!valid(from))return;
    let lo=0,hi=x.length,dir=0,before,after;
    for(let i=0;i<x.length;i++){
        if(!valid(i)){
            if(i>from){hi=i;after='missing';break;}
            lo=i+1;before='missing';dir=0;continue;
        }
        if(i===lo)continue;
        const sign=Math.sign(x[i]-x[i-1]),reason=sweepBreak(gaps,i,sign,dir);
        if(!reason){dir=sign;continue;}
        if(i>from){hi=i;after=reason;break;}
        lo=i;before=reason;dir=0;
    }
    function compare(to){
        if(!valid(to))return;
        const dx=finite(x[to]-x[from]),dy=finite(y[to]-y[from]);
        const reason=to===from?'same':dx===0?'vertical':to<lo?before:to>=hi?after:null;
        const k=reason||dx===null||dy===null?null:finite(dy/dx);
        const slope=k===0?(dy===0?0:null):k;
        return {from,to,dx,dy,slope,reason:reason||(slope===null?'precision':null)};
    }
    return {from,compare};
}

// A shared endpoint is a view of one run, never a change to the run index.
// Require two consecutive return steps. A one-step counter reset or a
// reversal across a source boundary must never become a fitted bridge.
export function previousTurnSample(index,run){
    const {curve:{x,gaps,sourceGaps},spans,runs}=index;
    if(!Number.isSafeInteger(run)||run<2||run>runs)return null;
    const j=2*(run-1),i=spans[j],prior=spans[j-2];
    if(spans[j-1]!==i||i-prior<2||spans[j+1]-i<2)return null;
    const hard=sourceGaps?.length===x.length?sourceGaps:gaps;
    if(hard?.[i])return null;
    const step=k=>Math.sign(x[k]-x[k-1]);
    const before=step(i-1);
    if(!before||step(i)!==-before||step(i+1)!==-before)return null;
    // If a two-point run itself followed a turn, its entry step must
    // agree with it. Otherwise it was an isolated back-and-forth jump.
    if(i-prior===2&&j>=4&&spans[j-3]===prior&&!hard?.[prior]&&step(prior)===-before)return null;
    return i-1;
}

export function intervalStart(stats,j){
    return j===stats.start&&stats.sharedTurn!=null?stats.sharedTurn:stats.index.spans[j];
}

// run=0 requests all points. The summary can span runs, the fit cannot.
export function intervalStats(index,run=0,{shareTurn=false}={}){
    const {curve:{x,y},spans,runs}=index;
    if(!Number.isSafeInteger(run)||run<0||run>runs)throw Error('intervalRun');
    const start=run?2*(run-1):0,end=run?2*run:spans.length;
    const sharedTurn=shareTurn?previousTurnSample(index,run):null;
    const out={index,run,start,end,n:0,fit:null,mean:null,sd:null,sharedTurn};
    if(!end)return {...out,reason:'empty'};
    let xmin=Infinity,xmax=-Infinity,min=Infinity,max=-Infinity,n=0;
    for(let j=start;j<end;j+=2){
        const first=intervalStart(out,j);
        n+=spans[j+1]-first;
        for(let i=first;i<spans[j+1];i++){
            xmin=Math.min(xmin,x[i]);xmax=Math.max(xmax,x[i]);
            min=Math.min(min,y[i]);max=Math.max(max,y[i]);
        }
    }
    const ax=coordinate(xmin,xmax),ay=coordinate(min,max);
    const sx=accumulator(),sy=accumulator();
    // Mixed signs can cancel almost completely. Leave the origin at zero
    // and reserve just enough headroom for n terms, so a tiny remainder
    // survives even when dividing by the whole Y range would erase it.
    const mixed=min<0&&max>0;
    const divisor=mixed&&Math.max(-min,max)>=Number.MAX_VALUE/n?binaryScale(n):1;
    for(let j=start;j<end;j+=2){
        for(let i=intervalStart(out,j);i<spans[j+1];i++){
            sx.add(ax.norm(x[i]));sy.add(mixed?y[i]/divisor:ay.norm(y[i]));
        }
    }
    const mx=sx.value/n,meanY=sy.value/(n/divisor),my=mixed?meanY/ay.scale:meanY;
    const xx=accumulator(),xy=accumulator(),yy=accumulator();
    for(let j=start;j<end;j+=2){
        for(let i=intervalStart(out,j);i<spans[j+1];i++){
            const dx=ax.norm(x[i])-mx,dy=ay.norm(y[i])-my;
            xx.add(dx*dx);xy.add(dx*dy);yy.add(dy*dy);
        }
    }
    Object.assign(out,{n,xmin,xmax,min,max,mean:finite(mixed?meanY:ay.raw(my)),
        sd:n>1?finite(Math.sqrt(yy.value/(n-1))*ay.scale):null});
    if(end-start>2)return {...out,reason:'split'};
    if(n<3)return {...out,reason:'short'};
    if(!(xx.value>0))return {...out,reason:'precision'};
    const k=xy.value/xx.value,slope=rescaleSlope(k,ay.scale,ax.scale);
    const r2=yy.value>0?Math.min(1,Math.max(0,xy.value**2/(xx.value*yy.value))):null;
    const first=intervalStart(out,start),last=first+n-1;
    let residualScale=ay.scale;
    let at=v=>ay.raw(my+k*(ax.norm(v)-mx));
    let residual=i=>(ay.norm(y[i])-my)-k*(ax.norm(x[i])-mx);
    // Removing a straight trend does not change OLS residuals. For almost
    // linear runs fit the small deviations instead of subtracting two
    // near-equal fitted and measured heights at full scale.
    if(r2>.999999 && Number.isFinite(xmax-xmin) && Number.isFinite(y[last]-y[first])){
        const low=x[first]<x[last]?first:last,high=low===first?last:first;
        const line=endpointLine(xmin,y[low],xmax,y[high]);
        // Leave headroom for the sums without necessarily scaling small
        // deviations all the way down to the size of the original trend.
        const scale=Math.min(ay.scale,Math.max(1,ay.scale*2**-960));
        // Reuse the same measured offsets for diagnostics, peak/area
        // analysis and thinning. Keep the streaming path beyond 2 MiB.
        const offsets=n>=128&&n<=262144?new Float64Array(n):null;
        const sum=accumulator(),covariance=accumulator();
        for(let i=first;i<=last;i++){
            const v=line.residual(x[i],y[i]);
            if(offsets)offsets[i-first]=v;
            const z=v/scale;
            if(z!==0){sum.add(z);covariance.add(z*(ax.norm(x[i])-mx));}
        }
        const corrected=offsets?i=>offsets[i-first]:i=>line.residual(x[i],y[i]);
        out.trend={at:line.at,corrected};
        const offset=sum.value/n,tilt=covariance.value/xx.value;
        if(Number.isFinite(offset)&&Number.isFinite(tilt)){
            const adjustment=v=>offset+tilt*(ax.norm(v)-mx);
            residualScale=scale;
            at=v=>line.at(v)+adjustment(v)*scale;
            residual=i=>corrected(i)/scale-adjustment(x[i]);
        }
    }
    if(![slope,at(xmin),at(xmax)].every(Number.isFinite))return {...out,reason:'precision'};
    let diagnostics;
    const diagnose=()=>diagnostics??=fitErrors(first,n,residual,xx.value,ax.scale,residualScale,ay.scale/residualScale);
    out.fit={slope,r2,origin:xmin,intercept:at(xmin),at,
        residualAt(i){
            const value=residual(i),raw=value*residualScale;
            return Number.isFinite(raw)&&(raw!==0||value===0)?raw:NaN;
        },
        get errors(){return diagnose().errors;},
        get maxResidual(){return diagnose().maxResidual;}};
    return out;
}

// Only requested by diagnostics, the residual view or numeric export. Accumulate
// scaled squares directly, avoiding subtraction of almost equal total and
// explained sums of squares when the fit is close to perfect.
function fitErrors(first,n,residual,xx,dx,dy,reference){
    let scale=0,squares=0;
    for(let i=first;i<first+n;i++){
        const a=Math.abs(residual(i));
        if(a>scale){
            squares=1+squares*(scale/a)**2;
            scale=a;
        }else if(a)squares+=(a/scale)**2;
    }
    const df=n-2;
    const root=scale*Math.sqrt(squares);
    const inY=value=>rescaleSlope(value,dy,1)??null;
    const errors={df,rmse:inY(root/Math.sqrt(n)),residualSD:inY(root/Math.sqrt(df)),
        slopeSE:rescaleSlope(root/Math.sqrt(df*xx),dy,dx)??null};
    let peak;
    return {errors,get maxResidual(){
        if(peak===undefined)peak=locateResiduals(first,n,residual,scale,dy,reference);
        return peak;
    }};
}

// Compare against a single maximum in normalized Y coordinates. A chain of
// pairwise comparisons can drift, especially on dense near-linear series.
// Scan ties in acquisition order without retaining an index per data point.
function locateResiduals(first,n,residual,scale,dy,reference){
    const tolerance=16*Number.EPSILON*Math.max(reference,scale);
    if(!(scale>tolerance)||!Number.isFinite(scale*dy)||scale*dy===0)return null;
    const end=first+n;
    const has=i=>Number.isSafeInteger(i)&&i>=first&&i<end&&scale-Math.abs(residual(i))<=tolerance;
    let index=-1,count=0;
    for(let i=first;i<end;i++){
        if(!has(i))continue;
        if(!count)index=i;
        count++;
    }
    return {index,count,has,next(i){
        if(has(i))for(let j=i+1;j<end;j++)if(has(j))return j;
        return index;
    }};
}

// Never copy arbitrary source paths, file names or multiline headers to DAT.
function unit(value){
    const clean=String(value??'').trim();
    return /^[\p{L}\p{N}°µÅÅ·⋅−⁻⁺%._()^*+\- /]{1,80}$/u.test(clean)&&
        !/(?:^\/|\/\/|\.\.)/.test(clean)?clean:'';
}
export function intervalDat(stats,marked=null){
    const {index:{curve},fit}=stats;
    const errors=fit?.errors;
    const peak=marked==null?null:fit?.maxResidual;
    return measurementDat(stats,{
        comments:[fit?'# unweighted OLS y=a+b*(x-x0) x0='+fit.origin+' a='+fit.intercept+' b='+fit.slope+' R2='+(fit.r2??'NA'):
            '# fit=none reason='+stats.reason,
            ...(errors?['# residual_df='+errors.df+' rmse='+(errors.rmse??'NA')+' residual_sd='+(errors.residualSD??'NA')+' slope_se='+(errors.slopeSE??'NA'),
                '# Centered residuals precede rounding of linear_fit. RMSE uses n. Residual SD uses n-2. Slope SE assumes independent errors with equal variance.']:[]),
            ...(peak?.has(marked)?['# max_abs_residual_sample='+(marked+1)+' signed_residual='+fit.residualAt(marked)+' tied_samples='+peak.count]:[]),
            '# sample and run start at 1. A break starts a new run. Residual = measured - fitted.'],
        columns:fit?['linear_fit','residual']:[],
        units:fit?[curve.unit,curve.unit]:[],
        extra:fit?i=>[fit.at(curve.x[i]),fit.residualAt(i)]:null
    });
}

// Derived columns stay aligned with the source row. Estimated positions
// belong in the metadata, never as additional measured data in the table.
export function measurementDat(stats,{comments,columns,units:derived,extra}){
    const {index:{curve,spans,runs,lo,hi},run,n,start,end,min,max,mean,sd,xmin,xmax}=stats;
    if(!n)throw Error('intervalEmpty');
    const {x,y}=curve,xUnit=unit(curve.xUnit),yUnit=unit(curve.unit);
    const cols=['x','y','break_before','sample','run',...columns];
    const units=[xUnit,yUnit,'','','',...derived.map(unit)];
    const lines=['# MatHPC | X interval | raw finite pairs | inclusive bounds',
        '# lower='+lo+' upper='+hi+' axis='+(curve.yAxis==='right'?'right':'left')+' runs='+runs+' selected='+(run||'all'),
        '# count='+n+' x_min='+xmin+' x_max='+xmax+' min='+min+' max='+max+' mean='+(mean??'NA')+' sample_sd='+(sd??'NA'),
        ...(stats.sharedTurn!=null?['# shared_turn_sample='+(stats.sharedTurn+1)+' from_run='+(run-1)+' counted once in selected run']:[]),
        ...comments,
        '# units: '+units.map(v=>v||'""').join('\t'),'# '+cols.join('\t')];
    const chunks=[lines.join('\n')+'\n'];
    let bytes=new TextEncoder().encode(chunks[0]).length,block='';
    for(let j=start;j<end;j+=2){
        if(!run&&j>start&&previousTurnSample(stats.index,j/2+1)!=null){
            // Keep break_before for older readers. Only a continuous sweep
            // may borrow its turning point after importing this summary.
            const note='# turn_before_sample='+(spans[j]+1)+'\n';
            bytes+=note.length;
            block+=note;
        }
        for(let i=intervalStart(stats,j);i<spans[j+1];i++){
            let line=x[i]+'\t'+y[i]+'\t'+Number(j>start&&i===spans[j])+'\t'+(i+1)+'\t'+(j/2+1);
            if(extra)for(const v of extra(i))line+='\t'+(finite(v)??'NA');
            bytes+=line.length+1;
            if(bytes>12*1024*1024)throw Error('fileSize');
            block+=line+'\n';
            if(block.length>=65536){chunks.push(block);block='';}
        }
    }
    return chunks.join('')+block;
}
