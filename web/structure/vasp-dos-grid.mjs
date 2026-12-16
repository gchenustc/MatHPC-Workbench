// https://vasp.at/wiki/DOSCAR and https://vasp.at/wiki/NEDOS
// The header lists the upper bound FIRST. The total DOS block alone defines
// the sampled grid; projections, spin mirroring and plot decimation do not.
const finite=Number.isFinite;
const fail=code=>{throw Object.assign(new RangeError(code),{code});};

// Compare printed decimals as rounding intervals. An integer literal without
// fractional precision is treated as exact, not as a +/- 0.5 eV uncertainty.
// This tolerance is for a header advisory only, never for including samples.
function halfUnit(token) {
    const [mantissa,exponent='0']=token.split(/[eEdD]/);
    const decimals=mantissa.split('.')[1]?.length || 0;
    const power=Number(exponent)-decimals;
    return power<0 ? .5*10**power : 0;
}

export function dosGridHeader(line,[emax,emin,nedos,fermi],first,last) {
    const [high,low]=line.trim().split(/\s+/,2);
    return {
        header:{emin:finite(emin)?emin:null,emax:finite(emax)?emax:null,nedos,fermi},
        endpointTolerance:[halfUnit(low)+halfUnit(first.split(/\s+/,1)[0]),
            halfUnit(high)+halfUnit(last.split(/\s+/,1)[0])]
    };
}

function headerWarnings({header,endpointTolerance},raw,count) {
    if (!header) return ['missing-header'];
    const {emin,emax,nedos}=header,warnings=[];
    if (!finite(emin) || !finite(emax) || !(emax>emin)) warnings.push('invalid-bounds');
    else if ([emin,emax].some((value,i)=>Math.abs(raw[i]-value)>
        (endpointTolerance?.[i] ?? 0)+4*Number.EPSILON*Math.max(Math.abs(value),Math.abs(raw[i]))))
        warnings.push('endpoint-mismatch');
    if (nedos!==count) warnings.push('count-mismatch');
    return warnings;
}

// Account for roundoff in E - offset (e.g. 0.3 - 0.2 vs 0.1), without
// consuming a neighbouring sample or broadening a narrow window by a DOS step.
function compare(energy,i,offset,edge,minStep) {
    const value=energy[i]-offset;
    const tolerance=Math.min(minStep/4,2*Number.EPSILON*Math.max(Math.abs(energy[i]),Math.abs(offset),Math.abs(edge)));
    return Math.abs(value-edge)<=tolerance ? 0 : value<edge ? -1 : 1;
}

// Closed [lo,hi] on the E - offset axis. 'full' describes the sampled extent,
// not a guarantee that either bound was sampled, that gaps are absent, or that
// the DOS converged. 'covered' only includes actual rows, never interpolation.
// Sample ordinals and physical file lines are both one-based.
export function dosGridReport(dos,{offset=0,window}={}) {
    return dosWindowReader(dos,offset)(window).report;
}

// One validation scan per source/reference, with cheap bounds for every
// channel and named window in a render. Do not cache across source changes.
export function dosWindowReader(dos,offset=0) {
    const {energy,fermi}=dos || {},count=energy?.length;
    if (!finite(offset)) fail('invalid-offset');
    if (!finite(fermi)) fail('invalid-fermi');
    if (!Number.isSafeInteger(count) || count<1 || count>300000 || !finite(energy[0])) fail('invalid-grid');
    let minStep=Infinity,maxStep=0;
    for (let i=1;i<count;i++) {
        const value=energy[i],previous=energy[i-1];
        if (!finite(value)) fail('invalid-grid');
        const step=value-previous;
        if (!finite(step) || step<=0) fail('invalid-grid');
        // Extreme references may round distinct samples to the same double.
        if (value-offset===previous-offset) fail('invalid-offset');
        if (value-fermi===previous-fermi) fail('invalid-fermi');
        minStep=Math.min(step,minStep);
        maxStep=Math.max(step,maxStep);
    }
    const raw=[energy[0],energy[count-1]],relative=raw.map(e=>e-fermi),current=raw.map(e=>e-offset);
    if (!relative.every(finite)) fail('invalid-fermi');
    if (!current.every(finite)) fail('invalid-offset');
    const grid={raw,relative,current,count,offset,minStep,maxStep};
    return (window=current)=>readWindow(dos,grid,window);
}

function readWindow(dos,{raw,relative,current,count,offset,minStep,maxStep},window) {
    const {energy,sourceLines,header}=dos;
    if (!Array.isArray(window) || window.length!==2 || !finite(window[0]) || !finite(window[1]) || window[0]>window[1])
        fail('invalid-window');
    const [lo,hi]=window;
    // Find the first >= lo and the first > hi without copying or shifting
    // the original array, including dense grids and independent references.
    function bound(edge,upper) {
        let a=0,b=count;
        while (a<b) {
            const mid=(a+b)>>>1;
            if (compare(energy,mid,offset,edge,minStep)<(upper?1:0)) a=mid+1;
            else b=mid;
        }
        return a;
    }
    const start=bound(lo,false),end=bound(hi,true),matched=end-start;
    const partial=compare(energy,0,offset,lo,minStep)>0 || compare(energy,count-1,offset,hi,minStep)<0;
    const report={header:header || null,offset,raw,relative,current,count,
        minStep:count>1?minStep:null,maxStep:count>1?maxStep:null,window:[lo,hi],
        coverage:!matched?'none':matched===1?'single':partial?'partial':'full',
        covered:matched?[energy[start]-offset,energy[end-1]-offset]:null,matched,
        firstIndex:matched?start+1:null,lastIndex:matched?end:null,
        firstLine:matched ? sourceLines?.[start] ?? null : null,
        lastLine:matched ? sourceLines?.[end-1] ?? null : null,
        warnings:headerWarnings(dos,raw,count)};
    // A gap between two rows can be integrated by interpolation but supplies
    // no samples for an IDOS comparison. Never extrapolate beyond the file.
    const left=Math.max(lo,current[0]),right=Math.min(hi,current[1]);
    // An outside window merely touching a rounded endpoint has zero width.
    const touch=lo<current[0] && compare(energy,0,offset,hi,minStep)===0 ||
        hi>current[1] && compare(energy,count-1,offset,lo,minStep)===0;
    const overlap=right>left && !touch ? [left,right] : null;
    return {report,overlap,partial:!!overlap && partial,interpolationOnly:!!overlap && !matched,
        firstRight:Math.max(1,start)};
}

// Compare raw extensive quantities on the same *actual* first and last
// DOSCAR samples, separately per source/spin. Not a convergence test: the
// DOSCAR integration scheme need not agree with piecewise linear trapezoids.
export function dosWindowCheck(dos,{offset=0,window,spin='total',divisor=1}={}) {
    const {report,overlap,partial,interpolationOnly}=dosWindowReader(dos,offset)(window);
    const result={...report,spin,divisor,overlap,partial,interpolationOnly,
        rawCheck:{trapezoid:null,deltaIdos:null,difference:null},trapezoid:null,deltaIdos:null,difference:null};
    if (report.matched<2) return {...result,reason:report.matched?'single-sample':'no-samples'};
    if (!finite(divisor) || divisor<=0) return {...result,reason:'invalid-divisor'};
    const channels=dos.spin ?? dos.density?.length ?? 1;
    const index=channels===2 ? ['up','down'].indexOf(spin) : channels===1 && spin==='total' ? 0 : -1;
    if (index<0) return {...result,reason:'invalid-spin'};
    const density=dos.density?.[index],idos=dos.integrated?.[index];
    if (dos.kind==='projected' || density?.length!==report.count) return {...result,reason:'missing-density'};
    if (idos?.length!==report.count) return {...result,reason:'missing-idos'};
    const first=report.firstIndex-1,last=report.lastIndex-1;
    let trapezoid=0,correction=0;
    for (let i=first;i<=last;i++) {
        if (!finite(density[i])) return {...result,reason:'missing-density'};
        if (!finite(idos[i])) return {...result,reason:'missing-idos'};
        if (i===first) continue;
        // Original energy spacing is independent of the displayed zero and
        // must not lose precision from subtracting a large reference twice.
        const width=dos.energy[i]-dos.energy[i-1];
        const area=width*(density[i-1]/2+density[i]/2);
        const y=area-correction,next=trapezoid+y;
        correction=(next-trapezoid)-y;
        trapezoid=next;
    }
    const deltaIdos=idos[last]-idos[first],difference=trapezoid-deltaIdos;
    const rawCheck={trapezoid,deltaIdos,difference};
    if (Object.values(rawCheck).some(n=>!finite(n) || !finite(n/divisor)))
        return {...result,reason:'nonfinite-result'};
    return {...result,reason:'',rawCheck,trapezoid:trapezoid/divisor,deltaIdos:deltaIdos/divisor,difference:difference/divisor};
}
