// A comparison is a display operation, not a conversion of the original data.
// Compare only the same observable, engine, normalization and method settings.
// 0.01 GPa is an absolute *group span*, never a chain of adjacent differences.
export const pressureTolerance=0.01;
const finite=Number.isFinite;
const positive=n=>finite(n) && n>0;
const known=v=>typeof v==='string' && !!v.trim() && !/^(?:\?|unknown|other|n\/a|none|-)$/i.test(v.trim());
const pressureUnits={GPa:1,MPa:1e-3,kbar:0.1,bar:1e-4,Pa:1e-9,atm:0.000101325,Ba:1e-10};
const energyUnits={eV:1,Ha:27.211386245988,Hartree:27.211386245988,Ry:13.605693122994};
const nativeUnits={
    temperature:{T:'K'},moment:{M:'μB','|M|':'μB','Mulliken max |Mᵢ|':'μB','Hirshfeld max |Mᵢ|':'μB'},
    volume:{V:'Å³',Area:'Å²'},force:{'max |F|':['eV/Å','Ha/bohr'],'max |Fᵢ|':['eV/Å','kcal/mol/Å','Hartree/Bohr']}
};

export function comparisonMetric(row,key) {
    const m=row.metrics?.[key];
    if(!finite(m?.value) || !known(m.quantity) || !known(m.unit))return;
    let factor=1,unit=m.unit;
    if(key==='energy'){
        const allowed={VASP:['TOTEN'],CP2K:['Epot'],LAMMPS:['Epot','Etot']};
        if(!Object.hasOwn(allowed,row.engine) || !allowed[row.engine].includes(m.quantity))return;
        const perAtom=unit.endsWith('/atom');
        const basis=m.basis ?? (row.engine==='LAMMPS'?row.normalization:'total');
        if(basis!==(perAtom?'per-atom':'total'))return;
        const source=perAtom?unit.slice(0,-5):unit;
        if(Object.hasOwn(energyUnits,source)){
            factor=energyUnits[source];unit='eV'+(perAtom?'/atom':'');
        }else if(row.engine!=='LAMMPS' || !['kcal/mol','J','erg'].includes(source))return;
    }else if(key==='pressure'){
        if(!['P','Pext'].includes(m.quantity) || !Object.hasOwn(pressureUnits,unit))return;
        factor=pressureUnits[unit];unit='GPa';
    }else{
        const allowed=nativeUnits[key]?.[m.quantity];
        if(Array.isArray(allowed)?!allowed.includes(unit):allowed!==unit)return;
    }
    if(!finite(m.value*factor))return;
    return {quantity:m.quantity,unit,factor,label:m.quantity+' ['+unit+']'};
}

export function pressureEvidence(row){
    const phase=row.phaseData;
    // A Pulay stress correction is neither an applied pressure target nor
    // a pressure measurement. Fall through to independently measured data.
    if(phase?.target!=null && phase.targetSource!=='Pulay'){
        if(!finite(phase.target))return;
        return {source:'target',value:phase.target};
    }
    const m=row.metrics?.pressure;
    if(m){
        const p=comparisonMetric(row,'pressure');
        if(p)return {source:'measured',value:m.value*p.factor};
        return;
    }
    if(finite(phase?.pressure))return {source:'measured',value:phase.pressure};
}
export const samePressure=(a,b)=>finite(a) && finite(b) &&
    Math.abs(a-b)<=pressureTolerance+Number.EPSILON*8*Math.max(1,Math.abs(a),Math.abs(b));

// A sorted full formula, not a filename, project label or reduced empirical
// formula. Count every species and verify N before allowing totals to compare.
export function fullFormula(species,atoms){
    if(!Array.isArray(species) || !species.length)return;
    const counts=new Map();
    let total=0;
    for(const {element,first,last,count=last-first+1} of species){
        if(!/^[A-Z][a-z]?$/.test(element) || element==='X' || !Number.isSafeInteger(count) || count<1)return;
        counts.set(element,(counts.get(element)||0)+count);
        total+=count;
    }
    if(total!==atoms)return;
    return [...counts].sort(([a],[b])=>a.localeCompare(b,'en')).map(([e,n])=>e+n).join(' ');
}

export function reportedSettings(row){
    const d=row.phaseData || {};
    return {method:d.method,mesh:d.mesh,spin:d.spin,noncollinear:d.noncollinear,potentials:d.potentials,
        smear:d.smear,sigma:d.sigma,ediff:d.ediff,electrons:row.electrons,ensemble:row.ensemble,
        timestep:row.timestep,pair:row.pair,dimension:row.dimension,unitStyle:row.unitStyle,
        pulayCorrection:d.targetSource==='Pulay' && finite(d.target) ? d.target : undefined};
}
function evidence(row,key){
    const metric=comparisonMetric(row,key),p=pressureEvidence(row),issues=[];
    const {engine,version,mode,atoms,cutoff,relativeCutoff}=row;
    const settings=reportedSettings(row);
    const formula=fullFormula(row.phaseData?.species || row.species,atoms);
    if(row.error || row.failed || row.conflictingHeader || row.partial || row.pending || row.outside?.length ||
        !row.count || row.unpaired || ['limit','unconverged'].includes(row.scf) || row.optimization==='limit')issues.push('record');
    const energy=row.metrics?.energy?comparisonMetric(row,'energy'):null;
    if(!metric || row.metrics?.energy && !energy)issues.push('metric');
    if(!['VASP','CP2K','LAMMPS'].includes(engine) || !known(version) || !known(mode))issues.push('engine');
    if(!Number.isSafeInteger(atoms) || atoms<1)issues.push('atoms');
    if(!formula)issues.push('composition');
    if(!p)issues.push('pressure');
    if(engine==='VASP'){
        if(!positive(cutoff) || !known(settings.method) || !known(settings.potentials) ||
           !/^[1-9]\d*×[1-9]\d*×[1-9]\d*$/.test(settings.mesh) || ![1,2].includes(settings.spin) ||
           typeof settings.noncollinear!=='boolean' || !positive(settings.ediff) || !positive(settings.electrons) ||
           !Number.isInteger(settings.smear) || !finite(settings.sigma))issues.push('vasp');
    }else if(engine==='CP2K'){
        if(!positive(cutoff) || !positive(relativeCutoff) || !known(settings.method) ||
            (mode==='MD' && !known(settings.ensemble)))issues.push('cp2k');
    }else if(engine==='LAMMPS'){
        if(!known(settings.pair) || settings.dimension!==3 || !known(settings.unitStyle) ||
            !['per-atom','total'].includes(row.normalization))issues.push('lammps');
    }
    if(typeof mode==='string' && mode.toLowerCase()==='md' && !positive(settings.timestep))issues.push('timestep');
    const fields={engine:[engine,version,mode,!!row.evaluations],atoms,composition:formula,metric:[metric?.label,energy?.label],
        settings:[cutoff,relativeCutoff,settings],pressure:p?.source};
    return {row,metric,formula,p,issues,fields};
}

// A plot group only checks the overlay rules. Display exact *reported*
// conditions separately: e.g. equal volumes are not equal lattice shapes,
// and a converged outcome does not identify the threshold used.
export function caseConditions(row,key){
    const raw=row.metrics?.[key],volume=row.metrics?.volume,cell=row.finalCell;
    const limit=row.mode==='relaxation',vasp=row.engine==='VASP';
    const energy=row.metrics?.energy;
    const basis=energy?.basis ?? (row.engine==='LAMMPS'?row.normalization:
        ['VASP','CP2K'].includes(row.engine) && energy?'total':undefined);
    const unit=known(raw?.unit) && known(raw?.quantity)?raw.quantity+' ['+raw.unit+']':undefined;
    const shape=cell && cell.values.join(', ')+' ('+cell.unit+', °)';
    const volumeLabel=positive(volume?.value) && known(volume.unit)?
        volume.quantity+'='+volume.value+' '+volume.unit:
        positive(row.phaseData?.volume)?'V='+row.phaseData.volume+' Å³':undefined;
    const convergence=vasp?{EDIFF:row.phaseData?.ediff,NELM:row.nelm,...(limit?{EDIFFG:row.ediffg}:{})}:{};
    const fields={
        unit:{raw:unit,complete:!!comparisonMetric(row,key)},
        basis:{energy:basis,complete:['total','per-atom'].includes(basis) && (!energy || !!comparisonMetric(row,'energy'))},
        cell:{shape,volume:volumeLabel,complete:!!shape},
        convergence:{...convergence,SCF:row.scf,optimization:row.optimization,
            complete:vasp && positive(convergence.EDIFF) && positive(convergence.NELM) &&
                row.scf==='converged' && (!limit || finite(row.ediffg) && row.optimization==='converged')}
    };
    return fields;
}

export function reviewConditions(fields,reference){
    const differences=[],missing=[];
    for(const [name,values] of Object.entries(fields)){
        const base=reference[name];
        if(!base.complete || !values.complete)missing.push(name);
        if(Object.keys(values).some(k=>k!=='complete' && values[k]!=null && base[k]!=null &&
            base[k]!=='unknown' && values[k]!=='unknown' && base[k]!==values[k]))differences.push(name);
    }
    return {differences,missing};
}

export function groupComparisons(rows,key){
    const entries=new Map(),groups=[],buckets=new Map();
    for(const row of rows){
        const item=evidence(row,key);
        item.conditions=caseConditions(row,key);
        entries.set(row,item);
        if(item.issues.length)continue;
        const signature=JSON.stringify(item.fields);
        if(!buckets.has(signature))buckets.set(signature,[]);
        buckets.get(signature).push(item);
    }
    for(const bucket of buckets.values()){
        let group;
        for(const item of bucket.sort((a,b)=>a.p.value-b.p.value)){
            if(!group || !samePressure(group.min,item.p.value)){
                group={id:String(groups.length+1),min:item.p.value,first:item,rows:[]};
                groups.push(group);
            }
            group.rows.push(item.row);group.max=item.p.value;item.group=group;
        }
    }
    const reference=rows.find(r=>r.metrics?.[key]) ?? rows[0];
    for(const item of entries.values())item.review=reviewConditions(item.conditions,entries.get(reference).conditions);
    return {entries,groups,reference};
}

export function groupDifferences(item,group){
    if(item.issues.length || !group || item.group===group)return [];
    const reasons=Object.keys(item.fields).filter(k=>JSON.stringify(item.fields[k])!==JSON.stringify(group.first.fields[k]));
    if(!reasons.includes('pressure') && (!samePressure(group.min,item.p.value) || !samePressure(group.max,item.p.value)))
        reasons.push('pressure');
    return reasons.length?reasons:['pressure'];
}
