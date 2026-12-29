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

// Scale relative to the low end for data with a large common offset. Use zero
// if the interval straddles it, so even opposite finite extremes are safe.
function coordinate(min,max){
    const base=min<0&&max>0?0:min;
    const scale=Math.max(Math.abs(max-base),Math.abs(min-base))||1;
    return {scale,norm:v=>(v-base)/scale,raw:t=>base+scale*t};
}
export function accumulator(){
    let sum=0,correction=0;
    return {
        add(v){
            const next=sum+v;
            correction+=Math.abs(sum)>=Math.abs(v)?sum-next+v:v-next+sum;
            sum=next;
        },
        get value(){return sum+correction;}
    };
}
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
    for(let j=start;j<end;j+=2){
        for(let i=intervalStart(out,j);i<spans[j+1];i++){
            sx.add(ax.norm(x[i]));sy.add(ay.norm(y[i]));
        }
    }
    const mx=sx.value/n,my=sy.value/n;
    const xx=accumulator(),xy=accumulator(),yy=accumulator();
    for(let j=start;j<end;j+=2){
        for(let i=intervalStart(out,j);i<spans[j+1];i++){
            const dx=ax.norm(x[i])-mx,dy=ay.norm(y[i])-my;
            xx.add(dx*dx);xy.add(dx*dy);yy.add(dy*dy);
        }
    }
    Object.assign(out,{n,xmin,xmax,min,max,mean:finite(ay.raw(my)),
        sd:n>1?finite(Math.sqrt(yy.value/(n-1))*ay.scale):null});
    if(end-start>2)return {...out,reason:'split'};
    if(n<3)return {...out,reason:'short'};
    if(!(xx.value>0))return {...out,reason:'precision'};
    const k=xy.value/xx.value,slope=rescaleSlope(k,ay.scale,ax.scale);
    const at=v=>ay.raw(my+k*(ax.norm(v)-mx));
    if(![slope,at(xmin),at(xmax)].every(Number.isFinite))return {...out,reason:'precision'};
    const r2=yy.value>0?Math.min(1,Math.max(0,xy.value**2/(xx.value*yy.value))):null;
    // Use an actual measured abscissa as the origin. A rounded mean X can
    // fall between adjacent representable values and shift the whole fit.
    // Subtract in centered coordinates. Rounding both Y values back to a
    // large common offset first can make every residual appear to be zero.
    const residual=i=>(ay.norm(y[i])-my)-k*(ax.norm(x[i])-mx);
    const first=intervalStart(out,start);
    let diagnostics;
    const diagnose=()=>diagnostics??=fitErrors(first,n,residual,xx.value,ax.scale,ay.scale);
    out.fit={slope,r2,origin:xmin,intercept:at(xmin),at,
        residualAt(i){
            const value=residual(i),raw=value*ay.scale;
            return Number.isFinite(raw)&&(raw!==0||value===0)?raw:NaN;
        },
        get errors(){return diagnose().errors;},
        get maxResidual(){return diagnose().maxResidual;}};
    return out;
}

// Only requested by diagnostics, the residual view or numeric export. Accumulate
// scaled squares directly, avoiding subtraction of almost equal total and
// explained sums of squares when the fit is close to perfect.
function fitErrors(first,n,residual,xx,dx,dy){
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
        if(peak===undefined)peak=locateResiduals(first,n,residual,scale,dy);
        return peak;
    }};
}

// Compare against a single maximum in normalized Y coordinates. A chain of
// pairwise comparisons can drift, especially on dense near-linear series.
// Scan ties in acquisition order without retaining an index per data point.
function locateResiduals(first,n,residual,scale,dy){
    const tolerance=16*Number.EPSILON*Math.max(1,scale);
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
