// Numeric text import shared by the three result readers. No YAML deserialization,
// automatic shell commands or path interpretation of strings from result files.
export function fail(code,detail=''){
    throw Object.assign(new Error(code+(detail!==''?' · '+detail:'')),{problem:code,detail:String(detail).slice(0,160)});
}
export const numberPattern=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[EeDd][+-]?\d+)?$/;
export function number(s,line=''){
    if(typeof s==='number'&&Number.isFinite(s))return s;
    if(typeof s!=='string'||s.length>80||!numberPattern.test(s))fail('numeric',line);
    const v=Number(s.replace(/[dD]/,'e'));
    if(!Number.isFinite(v))fail('numeric',line);
    return v;
}
export function count(s,line='',min=1,max=1e8){
    const v=number(s,line);
    if(!Number.isSafeInteger(v)||v<min||v>max)fail('integer',line);
    return v;
}
export function* lines(text,limit=2**20){
    if(!text || typeof text!=='string'||text.includes('\0'))fail('text');
    let i=0,line=0;
    while(i<text.length){
        const j=text.indexOf('\n',i),end=j<0?text.length:j;
        if(end-i>limit)fail('line',line+1);
        const raw=text.slice(i,end).replace(/\r$/,'');
        i=end+1;line++;
        const s=raw.trim();
        if(s)yield {s,line,raw};
    }
}
export const bare=name=>String(name||'').split(/[\\/]/).at(-1).replace(/\.gz$/i,'');
export const qhaColumns=Object.freeze({
    'volume-temperature':['V','A^3/cell'],
    'gibbs-temperature':['G','eV/cell'],
    'bulk_modulus-temperature':['B','GPa'],
    'thermal_expansion':['alpha_V','1/K'],
    'cp-temperature':['Cp','J/(mol K)'],
    'cp-temperature_polyfit':['Cp_fit','J/(mol K)'],
    'gruneisen-temperature':['Gruneisen','1']
});
export function resultType(file){
    const n=bare(file);
    if(/^thermal_properties(?:[._-][\w.+-]+)?\.ya?ml(?:[-.][\w.+-]+)?$/i.test(n))return 'thermal';
    if(/\.dat$/i.test(n)&&Object.hasOwn(qhaColumns,n.slice(0,-4).toLowerCase()))return 'qha';
    if(/^icohplist(?:\.lobster)?$/i.test(n))return 'icohp';
    if(/^cohpcar(?:\.lobster)?$/i.test(n))return 'cohp';
    if(/^lobsterout$/i.test(n))return 'quality';
    if(/^klabels$/i.test(n))return 'labels';
    if(/^(?:band(?:[_-]reformatted)?(?:[_-](?:up|down|dn|dw))?|pband(?:[_-][\w.+()-]+)?)\.dat$/i.test(n))return 'band';
    if(/^i?[tp]dos(?:[_-][\w.+()-]+)?\.dat$/i.test(n))return 'dos';
    return '';
}
export function forceFileType(file){
    const n=bare(file);
    return /^force_sets$/i.test(n)?'sets':/^force_constants$/i.test(n)?'constants':'';
}
export function computeFamily(file){
    const n=bare(file);
    if(/^(?:FORCE_CONSTANTS|FORCE_SETS|phonopy_disp\.ya?ml|e-v\.dat)$/i.test(n))return 'thermal';
    if(/^.+_hr\.dat$/i.test(n))return 'cohp';
    if(/^(?:KPATH\.in|ELASTIC_TENSOR(?:\.in)?)$/i.test(n))return 'vaspkit';
    return '';
}
export function resultFamily(file){
    return ({thermal:'thermal',qha:'thermal',icohp:'cohp',cohp:'cohp',quality:'cohp',
        labels:'vaspkit',band:'vaspkit',dos:'vaspkit'})[resultType(file)]||computeFamily(file);
}
export function safeText(text){
    return String(text??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,500);
}
export const datName=label=>safeText(label).trim().replace(/\s+/g,'_');
export function datFile(notes,names,rows){
    let bytes=0;
    const out=[...notes.filter(Boolean).map(v=>'# '+safeText(v)),'# '+names.map(datName).join('\t')];
    for(const values of rows){
        if(values.length!==names.length)fail('width');
        const line=values.map(v=>typeof v==='number'?Number.isFinite(v)?String(v):'NaN':datName(v??'NaN')||'NaN').join('\t');
        if((bytes+=line.length+1)>28*1024*1024||out.length>1200000)fail('exportLimit');
        out.push(line);
    }
    return out.join('\n')+'\n';
}
export function atomSpec(input,max=1e6){
    const set=new Set();
    for(const token of String(input||'').trim().split(/[\s,，;]+/).filter(Boolean)){
        const m=/^(\d+)(?:[-:](\d+))?$/.exec(token);
        if(!m)fail('sites',token);
        const a=Number(m[1]),b=Number(m[2]||m[1]);
        if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||b<a||b>max||b-a>10000||set.size+b-a>20000)fail('sites',token);
        for(let j=a;j<=b;j++)set.add(j-1);
    }
    return set;
}
export const txtId=(atom,i)=>atom.element+' #'+(i+1);
export const groupPair=(a,b)=>[a,b].sort().join('–');
