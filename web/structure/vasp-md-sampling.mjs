// Reference behavior from short, fixed-cell VASP 5.4.4 runs. OUTCAR can
// report a shorter NSW than the INCAR request. This is a planning estimate
// for other builds, not a substitute for reading the actual ionic history.
// https://vasp.at/wiki/NBLOCK, https://vasp.at/wiki/KBLOCK
function positiveInt(value){
    if(!['number','string'].includes(typeof value)||!/^\+?\d+$/.test(String(value).trim()))return 0;
    const n=Number(value);
    return n>0&&n<=2147483647?n:0;
}

export function vaspMdSampling(nsw,nblock=1,kblock){
    const requested=positiveInt(nsw),inner=positiveInt(nblock),outer=positiveInt(kblock===undefined?nsw:kblock);
    if(!requested||!inner||!outer)return null;
    const stride=Math.min(requested,inner);
    // VASP resets an oversized outer block to one, rather than packing as
    // many inner blocks as will fit. Divide first to avoid integer products
    // beyond JS safe precision.
    const cycles=outer>Math.floor(requested/stride)?1:outer;
    const block=stride*cycles;
    const tail=requested%block,steps=requested-tail;
    return {requested,steps,tail,stride,cycles,block,frames:steps/stride,
        reduced:inner!==stride,outerReset:cycles!==outer&&kblock!==undefined};
}

// VASP 5.4.4 uses the one-based ionic step, including a first rescale at 1.
// Only callers with a verified block count or an explicit plan should use it.
export function rescaleTargetK(begin,end,steps,step){
    return step===steps ? end : Number((begin+(end-begin)*(step/steps)).toPrecision(12));
}

export function vaspMlSampling(tags){
    return /^\.?T/i.test(tags.get('ML_LMLFF')??'')||tags.has('ML_OUTBLOCK')||tags.has('ML_MODE');
}
