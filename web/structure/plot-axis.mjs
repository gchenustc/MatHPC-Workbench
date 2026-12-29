// Axis presentation is independent of the physical values in tables, selection
// metadata and annotations. Limits are always ordered in the original units.
export const defaultAxes={
    xScale:'linear',xReverse:false,xFormat:'auto',xDigits:2,
    yScale:'linear',yReverse:false,yFormat:'auto',yDigits:2
};
const rightFormat={rScale:'linear',rReverse:false,rFormat:'auto',rDigits:2};
export const defaultRightAxis={...rightFormat,rmin:'',rmax:'',rstep:'',rMinor:0};
const fail=code=>{throw Error(code);};
// Keep error codes stable for board and archive readers. The editor also
// needs the owning axis and the one draft it can safely reset.
export function tickError(axis,code,tickField='step'){
    return Object.assign(Error(code),{axis,tickField});
}
export function axisSettings(raw){
    const result={...defaultAxes,...rightFormat};
    for(const key of Object.keys(result)){
        const v=raw[key];
        if(v===undefined)continue;
        if(key.endsWith('Scale')&&!['linear','log10'].includes(v))fail('axisStyle');
        if(key.endsWith('Format')&&!['auto','fixed','scientific'].includes(v))fail('axisStyle');
        if(key.endsWith('Reverse')&&typeof v!=='boolean')fail('axisStyle');
        if(key.endsWith('Digits')&&(!Number.isInteger(v)||v<0||v>15))fail('axisDigits');
        result[key]=v;
    }
    for(const a of ['x','y','r'])if(result[a+'Format']==='auto')result[a+'Digits']=2;
    const n=raw.rMinor===undefined?0:raw.rMinor;
    if(!Number.isInteger(n)||n<0||n>9)fail('minorTicks');
    result.rMinor=n;
    return result;
}

export function checkAxis(cfg,a){
    const lo=cfg[a+'min'],hi=cfg[a+'max'],step=cfg[a+'step'];
    if(cfg[a+'Scale']==='log10'){
        if(lo!==''&&lo<=0||hi!==''&&hi<=0)fail(a+'LogDomain');
        if(step!==''&&(!Number.isInteger(step)||step<1||step>632))throw tickError(a,'logStep');
    }
    if(lo!==''&&hi!==''&&lo>=hi)fail('range');
}

// log(v/base) would overflow at wide ranges and lose low bits for close
// samples. Subtracting logs unconditionally also collapses adjacent doubles.
function logRatio(v,base){
    const delta=(v-base)/base;
    return Math.abs(delta)<.5?Math.log1p(delta):Math.log(v)-Math.log(base);
}

export function axisBounds(cfg,a,low,high,padding,constantPad){
    const log=cfg[a+'Scale']==='log10';
    if(log&&low<=0)fail(a+'LogDomain');
    const span=log?logRatio(high,low):high-low;
    const pad=low===high?(log?Math.LN10/2:constantPad):span*padding;
    let min=cfg[a+'min'],max=cfg[a+'max'];
    if(min==='')min=log?Math.max(Number.MIN_VALUE,low*Math.exp(-pad)):low-pad;
    if(max==='')max=log?Math.min(Number.MAX_VALUE,high*Math.exp(pad)):high+pad;
    if(min>high||max<low)throw Object.assign(Error('outside'),{axis:a});
    if(!(min<max&&Number.isFinite(min)&&Number.isFinite(max)))fail('range');
    const total=log?logRatio(max,min):max-min;
    if(!(total>0&&Number.isFinite(total)))fail('range');
    // At large offsets the requested padding can round away, or only one
    // endpoint can move. Measure each actual margin after rounding.
    const start=(log?logRatio(low,min):low-min)/total;
    const end=(log?logRatio(max,high):max-high)/total;
    return {min,max,start,end};
}

// A screen coordinate fraction measured from the physical minimum, or from
// the maximum for a reversed mapping. Preserve endpoint and near-origin bits.
export function axisFraction(cfg,a,lo,hi){
    const down=a==='x'?cfg.xReverse:!cfg[a+'Reverse'];
    if(cfg[a+'Scale']==='log10'){
        const span=logRatio(hi,lo);
        return down?v=>logRatio(hi,v)/span:v=>logRatio(v,lo)/span;
    }
    return down?v=>(hi-v)/(hi-lo):v=>(v-lo)/(hi-lo);
}

function logTicks(lo,hi,step,count,linear,axis){
    const ends=()=>[lo,hi].map(value=>({value,label:String(value)}));
    const first=Math.max(-324,Math.floor(Math.log10(lo))-1);
    const last=Math.min(308,Math.ceil(Math.log10(hi))+1);
    if(!step&&count===1)return ends();
    const stride=step||Math.max(1,Math.ceil(logRatio(hi,lo)/Math.LN10/count-1e-12));
    if(step&&(last-first-2)/step>60)throw tickError(axis,'ticks');
    const values=[];
    for(let k=first;k<=last;k++){
        if(k%stride)continue;
        const v=Number('1e'+k);
        if(lo<=v&&v<=hi)values.push(v);
    }
    if(values.length>=2||step){
        if(!values.length)throw tickError(axis,'logNoTicks');
        if(values.length>61)throw tickError(axis,'ticks');
        return values.map(value=>({value,label:String(value)}));
    }
    // A cropped range can contain less than a decade. Keep useful numeric
    // labels in data units and use the same log transform to place them.
    if(hi/lo<3)return linear(lo,hi,'',count,false,axis);
    const partial=[];
    for(let k=first;k<=last;k++)for(const n of [1,2,5]){
        const v=Number(n+'e'+k);
        if(lo<=v&&v<=hi&&(!partial.length||v>partial.at(-1)))partial.push(v);
    }
    if(partial.length<2||partial.length>count+1)return ends();
    return partial.map(value=>({value,label:String(value)}));
}

export function axisTicks(cfg,a,lo,hi,count,linear){
    const step=cfg[a+'step'];
    const ticks=cfg[a+'Scale']==='log10'?logTicks(lo,hi,step,count,linear,a):
        linear(lo,hi,step,count,cfg[a+'min']!=='',a);
    const format=cfg[a+'Format'],digits=cfg[a+'Digits'];
    if(format==='auto')return ticks;
    const used=new Set();
    return ticks.map(({value})=>{
        const label=format==='fixed'?value.toFixed(digits):value.toExponential(digits);
        if(used.has(label)||value!==0&&Number(label)===0||!Number.isFinite(Number(label))||
           format==='fixed'&&label.includes('e'))throw tickError(a,a+'Precision','Format');
        used.add(label);
        return {value,label};
    });
}

// Eight subdivisions in one decade correspond to 2,3,...,9. For custom
// counts and partial decades, divide the projected interval evenly.
export function minorPosition(log,a,b,j,n){
    if(log&&n===8&&Math.abs(b/a-10)<1e-12)return Math.log10(j+1);
    return j/(n+1);
}
