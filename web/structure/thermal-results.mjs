import {bare,lines,number,count,fail,qhaColumns,datFile} from './spectra-core.mjs';

const fields={free_energy:'F',entropy:'S',heat_capacity:'Cv',energy:'U'};
const unitDefault={temperature:'K',free_energy:'kJ/mol',energy:'kJ/mol',entropy:'J/(mol K)',heat_capacity:'J/(mol K)'};
const canonical=(s)=>s.replace(/['"\s]/g,'').toLowerCase();
function unit(name,s){
    const value=canonical(s);
    if(name==='temperature' && /^k(elvin)?$/.test(value))return 'K';
    if(name==='free_energy'||name==='energy'){
        if(/^kj\/mol$/.test(value))return 'kJ/mol';
        if(/^j\/mol$/.test(value))return 'J/mol';
        if(/^ev(?:\/(?:unit_?)?cell)?$/.test(value))return 'eV/cell';
    }
    if(name==='entropy'||name==='heat_capacity'){
        if(/^k?j\/(?:k\/mol|mol\/k|\((?:k\*?mol|mol\*?k)\))$/.test(value))return value[0]==='k'?'kJ/(mol K)':'J/(mol K)';
    }
    fail('unit',s);
}
export const jmolPerEv=96485.33212331002;
const toJ=unit=>unit.startsWith('kJ')?1000:unit.startsWith('eV')?jmolPerEv:1;
const valueFields=new Set(Object.keys(fields));
const clean=s=>s.replace(/\s*#.*$/,'').trim();

// Parse the numeric subset emitted by Phonopy. Projected per-mode mappings,
// tags and aliases must never leak into the list of total thermodynamic values.
export function parseThermal(text){
    const meta={},units={},warnings=[],rows=[];
    let section='',current,seen=false;
    for(const {s,raw,line} of lines(text,8192)){
        const body=clean(s);
        if(!body||body==='---'||body==='...')continue;
        const match=/^(-\s+)?([\w-]+)\s*:\s*(.*)$/.exec(body);
        if(!match){if(section==='data')fail('thermal',line);continue;}
        const [,item,key,val]=match;
        if(key==='thermal_properties'&&!item){
            if(seen||val)fail('duplicate',line);
            seen=true;section='data';continue;
        }
        if(key==='unit'&&!item&&!val){section='unit';continue;}
        if(section==='unit'&&!item&&/^\s/.test(raw)){
            if(Object.hasOwn(unitDefault,key)){
                if(Object.hasOwn(units,key))fail('duplicate',line);
                units[key]=unit(key,val);
            }
            continue;
        }
        if(section==='data'){
            if(item){
                current={};rows.push(current);
                if(rows.length>200000)fail('size',line);
            }
            if(key==='temperature'||valueFields.has(key)){
                if(!current)fail('thermal',line);
                if(Object.hasOwn(current,key))fail('duplicate',line);
                current[key]=number(val,line);
                continue;
            }
            if(item||/^\s/.test(raw))fail('thermal',line);
        }
        section='';
        if(['natom','num_modes','num_integrated_modes','zero_point_energy','cutoff_frequency'].includes(key)){
            if(Object.hasOwn(meta,key))fail('duplicate',line);
            meta[key]=key==='natom'?count(val,line):key.startsWith('num_')?count(val,line,0,1e12):number(val,line);
        }else if(key==='exclude_gamma_acoustic')meta.excludeGamma=/^true$/i.test(val);
    }
    if(!rows.length||!seen)fail('thermal');
    if(meta.num_integrated_modes>meta.num_modes)fail('modeCount');
    if(meta.num_integrated_modes<meta.num_modes)warnings.push('excluded');
    const keys=Object.keys(fields).filter(k=>rows.some(r=>k in r));
    if(!keys.length)fail('thermal');
    units.energy??=units.free_energy;
    if(['temperature',...keys].some(k=>!units[k]))warnings.push('assumedUnits');
    for(const k in unitDefault)units[k]??=unitDefault[k];
    let maxResidual=0;
    const T=new Float64Array(rows.length);
    for(const [i,r] of rows.entries()){
        if(!Number.isFinite(r.temperature)||r.temperature<0||i&&r.temperature<=T[i-1])fail('temperature',i+1);
        if(keys.some(k=>!(k in r)))fail('truncated',i+1);
        T[i]=r.temperature;
        if('energy' in r && 'entropy' in r && 'free_energy' in r){
            const a=toJ(units.energy)*r.energy,b=toJ(units.free_energy)*r.free_energy,c=toJ(units.entropy)*r.entropy*T[i];
            maxResidual=Math.max(maxResidual,Math.abs(a-b-c));
        }
    }
    if(maxResidual>.1)warnings.push('identity');
    if(rows.some(r=>r.heat_capacity< -1e-5))warnings.push('negativeCv');
    const channels=keys.map(key=>({id:fields[key],key,unit:units[key],values:Float64Array.from(rows,r=>r[key])}));
    return {type:'thermal',T,channels,meta,units,maxResidual,warnings};
}

export function parseQha(text,name){
    const pair=qhaColumns[bare(name).toLowerCase().replace(/\.dat$/,'')];
    if(!Array.isArray(pair))fail('qhaType');
    const T=[],values=[];
    for(const {s,line} of lines(text,8192)){
        const row=clean(s);if(!row)continue;
        const a=row.split(/\s+/);
        if(a.length!==2)fail('width',line);
        const t=number(a[0],line),v=number(a[1],line);
        if(t<0||T.length&&T.at(-1)>=t)fail('temperature',line);
        if(pair[0]==='V'&&v<=0)fail('volume',line);
        if(T.length>=200000)fail('size');
        T.push(t);values.push(v);
    }
    if(!T.length)fail('thermal');
    const [id,unit]=pair;
    return {type:'qha',T:Float64Array.from(T),channels:[{id,unit,values:Float64Array.from(values)}],meta:{},warnings:[]};
}
export function thermalScale(data,{basis='cell',formulaUnits,ev=false}={}){
    if(!['cell','atom','formula'].includes(basis))fail('normalization');
    const by=basis==='atom'?data.meta.natom:basis==='formula'?Number(formulaUnits):1;
    if(!Number.isSafeInteger(by)||by<=0||basis==='formula'&&data.meta.natom%by!==0||
        data.type==='qha'&&basis!=='cell')fail('normalization');
    function channel(c){
        const energy=['F','G','U','ZPE'].includes(c.id);
        const coefficient=ev&&energy?toJ(c.unit)/jmolPerEv:1;
        const unit=ev&&energy?'eV/'+basis:c.unit.replace('/cell','/'+basis);
        return {...c,unit,values:Float64Array.from(c.values,v=>v*coefficient/by)};
    }
    const zpe=data.meta.zero_point_energy;
    return {...data,basis,by,channels:data.channels.map(channel),
        zpe:zpe==null?undefined:channel({id:'ZPE',unit:data.units.free_energy,values:[zpe]})};
}
export function nearestTemperature(T,x){
    let lo=0,hi=T.length-1;
    while(lo<hi){const m=(lo+hi)>>1;if(T[m]<x)lo=m+1;else hi=m;}
    return lo>0 && x-T[lo-1]<=T[lo]-x?lo-1:lo;
}
export const sameTemperatures=(a,b)=>a.length===b.length&&a.every((t,i)=>Math.abs(t-b[i])<1e-7);
export function thermalDat(sets){
    if(!sets.length)fail('thermal');
    const notes=[],columns=[],names=['T_K'];
    for(const [i,{name,data}] of sets.entries()){
        if(!sameTemperatures(data.T,sets[0].data.T))fail('tempGrid');
        const prefix=sets.length>1?'s'+(i+1)+'_':'';
        notes.push((prefix||'source')+' '+name+' | basis='+data.basis+' | divisor='+data.by+
            (data.meta.natom?' | natom='+data.meta.natom:''));
        if(data.provenance)notes.push(data.provenance);
        if(data.zpe)notes.push('ZPE = '+data.zpe.values[0]+' '+data.zpe.unit+' (included in vibrational F)');
        if(data.meta.num_modes!=null)notes.push('modes = '+(data.meta.num_integrated_modes??'?')+'/'+data.meta.num_modes);
        if(data.warnings.length)notes.push('Review: '+data.warnings.join(', '));
        for(const c of data.channels){names.push(prefix+c.id+'['+c.unit+']');columns.push(c.values);}
    }
    return datFile(notes,names,(function*(){for(const [i,t] of sets[0].data.T.entries())yield [t,...columns.map(c=>c[i])];})());
}
