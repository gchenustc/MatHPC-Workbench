const fail=code=>{throw Error(code);};
const equal=(x,y)=>x===y || Number.isNaN(x) && Number.isNaN(y);
export function sameSamples(a,b){
    return !!(b && a.x.length===b.x.length && a.x.every((v,i)=>equal(v,b.x[i])));
}

// Compare declared units only. A free-text label is not evidence of a unit.
// A missing declaration cannot erase a conflict between two other columns.
function commonUnit(axis,values){
    let unit='',complete=true;
    for(const value of values){
        const u=typeof value==='string'?value.trim().normalize('NFC'):'';
        if(!u||/^unknown$/i.test(u)){complete=false;continue;}
        if(unit&&u!==unit)throw Object.assign(Error('errorUnit'),{axis,units:[unit,u]});
        unit=u;
    }
    return complete?unit:'';
}

// Store absolute lengths, independent of later overlay renaming and removal.
// The source/meaning is kept beside the values for the export manifest.
export function errorColumn(curve,axis,{kind,amount,lower,upper,label}){
    const base=curve[axis],n=base.length,values=new Float64Array(n).fill(NaN);
    const pair=kind==='asymmetric' || kind==='bounds';
    const fixed=kind==='fixed' || kind==='relative';
    if(!['x','y'].includes(axis) || !fixed && !pair && kind!=='symmetric')fail('errors');
    if(fixed){
        if(!(Number.isFinite(amount) && amount>=0))fail('errorValue');
    }else{
        const sources=pair?[lower,upper]:[lower];
        if(!sources.every(c=>sameSamples(curve,c)))fail('errorGrid');
        commonUnit('X',[curve.xUnit,...sources.map(c=>c.xUnit)]);
        commonUnit(axis.toUpperCase(),[axis==='x'?curve.xUnit:curve.unit,...sources.map(c=>c.unit)]);
    }
    const second=pair?new Float64Array(n).fill(NaN):values;
    let count=0;
    for(let i=0;i<n;i++){
        if(!Number.isFinite(curve.x[i]) || !Number.isFinite(curve.y[i]))continue;
        let a=fixed?(kind==='relative'?Math.abs(base[i])*(amount/100):amount):lower.y[i];
        let b=pair?upper.y[i]:a;
        if(!fixed && (Number.isNaN(a) || Number.isNaN(b)))continue;
        if(kind==='bounds'){a=base[i]-a;b-=base[i];}
        if(!Number.isFinite(a) || !Number.isFinite(b) || a<0 || b<0 ||
           !Number.isFinite(base[i]-a) || !Number.isFinite(base[i]+b))
            fail((kind==='bounds'?'errorBounds:':'errorRow:')+(i+1));
        values[i]=a;second[i]=b;count++;
    }
    if(!count)fail('errorEmpty');
    return {minus:values,plus:second,count,kind,label:String(label || '').slice(0,240),
        ...(fixed?{amount}:{sources:(pair?[lower,upper]:[lower]).map(c=>String(c.label).slice(0,180))})};
}
export function errorStyle({stride=1,cap=5}={}){
    if(!Number.isInteger(stride)||stride<1||stride>1000000||!Number.isFinite(cap)||cap<0||cap>40)fail('errorStyle');
    return {stride,cap};
}

// Legacy figures stored sample names on the bars. Preserve that evidence
// independently when the user replaces or clears the Y uncertainties.
export function meanSources(c){
    const bars=c.errors?.y;
    return bars?.kind==='sd'||bars?.kind==='sem'?bars.sources??[]:c.meanOf;
}
export function meanName(n,kind){
    return 'Mean'+(kind?' ± '+kind.toUpperCase():'')+' (n='+n+')';
}

// Add the rounding residue of each sum back as a separate partial. Keeping
// these partials across cancellations preserves small signed measurements
// even when the first/last two values are many orders of magnitude larger.
function rowMean(values,partials,magnitude){
    const divisor=magnitude>2**1016?64:1;
    let used=0,remainder=0;
    for(let j=0;j<values.length;j++){
        let term=values[j]/divisor,next=0;
        if(divisor!==1)remainder+=values[j]-term*divisor;
        for(let k=0;k<used;k++){
            let other=partials[k];
            if(Math.abs(term)<Math.abs(other)){const tmp=term;term=other;other=tmp;}
            const sum=term+other,small=other-(sum-term);
            if(small)partials[next++]=small;
            term=sum;
        }
        partials[next]=term;used=next+1;
    }
    let total=0;
    for(let j=0;j<used;j++)total+=partials[j];
    const restored=total*divisor;
    return Number.isFinite(restored)?(restored+remainder)/values.length:total/values.length*divisor;
}

// Work on differences near zero. An exact power-of-two scale keeps the
// sum of squared differences representable for up to 64 finite measurements.
function rowSpread(values,magnitude,method){
    const factor=magnitude>2**480?2**-600:magnitude<2**-440?2**630:1;
    const origin=values[0]*factor;
    let offset=0;
    for(let j=0;j<values.length;j++){
        values[j]=values[j]*factor-origin;
        offset+=values[j];
    }
    offset/=values.length;
    let sum=0,carry=0;
    for(let j=0;j<values.length;j++){
        const d=values[j]-offset;
        const square=d*d-carry,next=sum+square;
        carry=(next-sum)-square;sum=next;
    }
    return Math.sqrt(sum/(values.length-1)/(method==='sem'?values.length:1))/factor;
}

// Matched rows only. Missing repeats never silently change the sample size.
export function replicateMean(curves,method='sd'){
    if(curves.length<2 || curves.length>64 || !['sd','sem'].includes(method))fail('replicates');
    if(new Set(curves).size!==curves.length||curves.some(meanSources))fail('replicateSource');
    const base=curves[0];
    if(!curves.every(c=>sameSamples(c,base)))fail('errorGrid');
    const xUnit=commonUnit('X',curves.map(c=>c.xUnit)),unit=commonUnit('Y',curves.map(c=>c.unit));
    const n=base.x.length,y=new Float64Array(n).fill(NaN),err=new Float64Array(n).fill(NaN),gaps=new Uint8Array(n);
    const values=new Float64Array(curves.length),partials=new Float64Array(curves.length);
    let count=0;
    for(let i=0;i<n;i++){
        let complete=Number.isFinite(base.x[i]),magnitude=0,constant=true,positive=false,negative=false;
        // Most data are all positive or all negative. Accumulate these in
        // the same pass as the finite-value and gap checks.
        let sum=0,correction=0;
        for(let j=0;j<curves.length;j++){
            const c=curves[j],v=c.y[i];
            if(c.gaps?.[i])gaps[i]=1;
            if(!Number.isFinite(v))complete=false;
            if(j&&v!==values[0])constant=false;
            if(v>0)positive=true;
            if(v<0)negative=true;
            values[j]=v;magnitude=Math.max(magnitude,Math.abs(v));
            const term=v-correction,next=sum+term;
            correction=(next-sum)-term;sum=next;
        }
        if(!complete)continue;
        let center=values[0],spread=0;
        if(!constant&&curves.length===2){
            // For a pair SD is |a-b|/sqrt(2) and SEM is |a-b|/2.
            // Fall back to halving first only if the sum or difference overflows.
            const a=values[0],b=values[1],difference=a-b;
            center=Number.isFinite(sum)?sum/2:a/2+b/2;
            spread=Number.isFinite(difference)?Math.abs(difference)*(method==='sem'?0.5:Math.SQRT1_2):
                Math.abs(a/2-b/2)*(method==='sem'?1:Math.SQRT2);
        }else if(!constant){
            center=(positive&&negative)||!Number.isFinite(sum)?rowMean(values,partials,magnitude):sum/values.length;
            spread=rowSpread(values,magnitude,method);
        }
        if((!constant&&!spread)||!Number.isFinite(center-spread)||!Number.isFinite(center+spread))fail('replicateRange:'+(i+1));
        y[i]=center;err[i]=spread;count++;
    }
    if(!count)fail('errorEmpty');
    const label=meanName(curves.length,method);
    const sources=curves.map(c=>String(c.label).slice(0,180));
    return {label,meanOf:sources,x:base.x,y,xUnit,unit,gaps,visible:true,imported:true,
        ...(base.yAxis==='right'?{yAxis:'right'}:{}),
        errors:{stride:1,cap:5,y:{minus:err,plus:err,count,kind:method,label,sources}}};
}

export function validateErrors(c){
    const data=c.errors;
    if(!data)return 0;
    const {stride}=errorStyle(data);
    let bars=0;
    for(const key of ['x','y']){
        const pair=data[key];
        if(!pair)continue;
        const {minus,plus}=pair;
        if(minus?.length!==c.x.length || plus?.length!==c.x.length)fail('errors');
        for(let i=0;i<c.x.length;i++){
            if(Number.isNaN(minus[i]) && Number.isNaN(plus[i]))continue;
            if(!Number.isFinite(minus[i]) || !Number.isFinite(plus[i]) || minus[i]<0 || plus[i]<0 ||
                !Number.isFinite(c[key][i]-minus[i]) || !Number.isFinite(c[key][i]+plus[i]))fail('errors');
            if(i%stride===0 && (minus[i] || plus[i]))bars++;
        }
    }
    return bars;
}
const at=(a,i)=>Number.isFinite(a?.[i])?a[i]:0;
export function extents(c,axis,i){
    const data=c.errors?.[axis],value=c[axis][i];
    return [value-at(data?.minus,i),value+at(data?.plus,i)];
}
export function uncertaintySvg(c,px,py,color,lineWidth){
    if(!c.errors)return '';
    const {stride,cap}=errorStyle(c.errors);
    const commands=[];
    const p=x=>Number(x.toFixed(2));
    const bar=(vertical,center,start,end)=>{
        if(start===end)return;
        const at=vertical?'V':'H',across=vertical?'H':'V';
        const move=(a,b)=>'M'+(vertical?p(a)+' '+p(b):p(b)+' '+p(a));
        commands.push(move(center,start)+at+p(end));
        if(cap>0)for(const v of [start,end])commands.push(move(center-cap,v)+across+p(center+cap));
    };
    for(let i=0;i<c.x.length;i+=stride){
        const x=c.x[i],y=c.y[i];
        if(!Number.isFinite(x) || !Number.isFinite(y))continue;
        if(c.errors.x){
            const [lo,hi]=extents(c,'x',i);
            bar(false,py(y),px(lo),px(hi));
        }
        if(c.errors.y){
            const [lo,hi]=extents(c,'y',i);
            bar(true,px(x),py(lo),py(hi));
        }
    }
    if(!commands.length)return '';
    return '<path class="uncertainty" d="'+commands.join('')+'" fill="none" stroke="'+color+'" stroke-width="'+
        Math.max(.7,lineWidth*.7)+'" stroke-opacity=".86"/>';
}
