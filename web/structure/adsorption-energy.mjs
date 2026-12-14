import {elementStyle} from './visual/elements.mjs';

// Analyze explicit roles in already-scanned VASP summaries. No folder guessing,
// output-file reads, server calls, or mixing of energy conventions.
const finite=Number.isFinite;
const positive=n=>finite(n) && n>0;
const known=x=>typeof x==='string' && !!x.trim() && !/^(?:unknown|none|n\/a|—)$/i.test(x.trim());
const sum=(list,n)=>list.reduce((a,b)=>a+b,0)===n;
const unique=list=>[...new Set(list)];
const molecules={CO:{C:1,O:1},CHO:{C:1,H:1,O:1}};
export const MAX_ADSORPTION_CASES=256;

function composition(row) {
    const species=row.phaseData?.species;
    if(!Array.isArray(species) || !species.length || species.length>256 || !Number.isSafeInteger(row.atoms) || row.atoms<1) return;
    const counts=new Map();
    for(const site of species) {
        const {element,first,last,count=last-first+1}=site??{};
        if(typeof element!=='string' || !/^[A-Z][a-z]?$/.test(element) || elementStyle(element).z===0 ||
            !Number.isSafeInteger(count) || count<1) return;
        counts.set(element,(counts.get(element)??0)+count);
    }
    if(!sum([...counts.values()],row.atoms)) return;
    return counts;
}
export function adsorptionFormula(row) {
    const c=composition(row);
    return c ? [...c].map(([e,n])=>e+(n===1?'':n)).join('') : '—';
}
function copies(base,candidate,molecule) {
    if(!base || !candidate) return;
    const n=(candidate.get('C')??0)-(base.get('C')??0);
    if(!Number.isSafeInteger(n) || n<=0) return;
    for(const e of new Set([...base.keys(),...candidate.keys(),...Object.keys(molecule)]))
        if((candidate.get(e)??0)-(base.get(e)??0)!==n*(molecule[e]??0)) return;
    return n;
}

function potentials(data,issues,missing) {
    // phaseData.potentials reports TITEL in species order. Compare per element:
    // a slab cannot have the same complete TITEL string as a slab plus CO.
    const map=new Map();
    if(!known(data.potentials) || !data.species?.length) {missing.push('TITEL');return map;}
    const titles=data.potentials.split(/\s+\/\s+/).map(s=>s.trim().replace(/\s+/g,' '));
    if(titles.length!==data.species.length) {missing.push('TITEL');return map;}
    for(const [i,{element}] of data.species.entries()) {
        const title=titles[i];
        if(!known(title)) {missing.push('TITEL');continue;}
        if(map.has(element) && map.get(element)!==title) issues.push('TITEL');
        map.set(element,title);
    }
    return map;
}

function record(row,index,energyKey,role) {
    const d=row.phaseData??{}, issues=[], missing=[];
    const counts=composition(row), energy=d.energies?.[energyKey];
    if(row.engine!=='VASP' || !['static','relaxation'].includes(row.mode)) issues.push('mode');
    if(row.failed || row.error || !row.ended || row.pending || row.partial || row.conflictingHeader ||
        row.outside?.length || row.unpaired || !Number.isSafeInteger(row.count) || row.count<1) issues.push('record');
    if(row.scf!=='converged') issues.push('scf');
    if(row.mode==='relaxation' && row.optimization!=='converged') issues.push('ions');
    if(!counts) issues.push('species');
    if(!finite(energy)) issues.push('energy');
    if(d.targetSource==='PSTRESS' && d.target) issues.push('pressure');
    const mesh=typeof d.mesh==='string' ? d.mesh.replace(/[xX]/g,'×') : '';
    const checks={
        version:known(row.version),ENCUT:positive(row.cutoff),XC:known(d.method),ISPIN:[1,2].includes(d.spin),
        LNONCOLLINEAR:typeof d.noncollinear==='boolean',EDIFF:positive(d.ediff),ISMEAR:Number.isSafeInteger(d.smear),
        SIGMA:finite(d.sigma) && d.sigma>=0,NELECT:positive(row.electrons),
        KPOINTS:/^[1-9]\d*×[1-9]\d*×[1-9]\d*$/.test(mesh),volume:positive(d.volume)
    };
    for(const [key,ok] of Object.entries(checks)) if(!ok) missing.push(key);
    for(const [key,value] of Object.entries({ENCUT:row.cutoff,NELECT:row.electrons,EDIFF:d.ediff,ISPIN:d.spin,
        LNONCOLLINEAR:d.noncollinear,ISMEAR:d.smear,SIGMA:d.sigma,volume:d.volume}))
        if(value!=null && !checks[key]) issues.push(key);
    const pot=counts ? potentials(d,issues,missing) : new Map();
    return {row,index,role,d,counts,energy,mesh,checks,pot,issues,missing,notes:[]};
}
function pair(a,b,gas) {
    const issues=[],notes=[];
    function match(key,x,y,allow=false) {
        if(a.checks[key] && b.checks[key] && x!==y) (allow?notes:issues).push(key);
    }
    match('version',a.row.version,b.row.version);
    match('ENCUT',a.row.cutoff,b.row.cutoff);
    match('XC',a.d.method,b.d.method);
    match('LNONCOLLINEAR',a.d.noncollinear,b.d.noncollinear);
    match('ISPIN',a.d.spin,b.d.spin,gas);
    match('EDIFF',a.d.ediff,b.d.ediff);
    match('ISMEAR',a.d.smear,b.d.smear);
    match('SIGMA',a.d.sigma,b.d.sigma);
    if(!gas) {
        match('KPOINTS',a.mesh,b.mesh);
        if(a.checks.volume && b.checks.volume &&
            Math.abs(a.d.volume-b.d.volume)>Math.max(.001,1e-6*Math.max(a.d.volume,b.d.volume))) issues.push('volume');
    }
    for(const [element,title] of a.pot)
        if(b.pot.has(element) && b.pot.get(element)!==title) issues.push('TITEL');
    return {issues,notes};
}
function sameSource(a,b) {
    if(a.row===b.row) return true;
    return known(a.row.path) && a.row.path===b.row.path && a.row.segment===b.row.segment;
}
export function analyzeAdsorptionEnergies(rows,{slabIndex,gasIndex,adsorbate='CO',energyKey='sigma0',
    confirmed=false,checkedMissing=false}={}) {
    if(!Array.isArray(rows) || rows.length<3 || rows.length>MAX_ADSORPTION_CASES ||
        rows.some(r=>!r || typeof r!=='object')) throw Error('selection');
    if(![slabIndex,gasIndex].every(i=>Number.isSafeInteger(i) && i>=0 && i<rows.length) || slabIndex===gasIndex)
        throw Error('references');
    if(!['CO','CHO'].includes(adsorbate) || !['sigma0','noEntropy','toten'].includes(energyKey)) throw Error('definition');
    const molecule=molecules[adsorbate];
    const records=rows.map((r,i)=>record(r,i,energyKey,i===slabIndex?'slab':i===gasIndex?'gas':'site'));
    const slab=records[slabIndex],gas=records[gasIndex],sites=records.filter(r=>r.role==='site');
    if(copies(new Map(),gas.counts,molecule)!==1) gas.issues.push('gas');
    if(sameSource(slab,gas)) gas.issues.push('duplicate');
    if(adsorbate==='CHO') gas.notes.push('radical');
    const references=pair(slab,gas,true);
    gas.issues.push(...references.issues);
    gas.notes.push(...references.notes);
    const complete=confirmed===true, reviewed=checkedMissing===true;
    for(const item of records) {
        if(item.role==='site') {
            const n=copies(slab.counts,item.counts,molecule);
            item.n=n;
            if(!n) item.issues.push('balance');
            if(records.some(other=>other!==item && sameSource(other,item))) item.issues.push('duplicate');
            for(const ref of [slab,gas]) {
                const result=pair(ref,item,ref===gas);
                item.issues.push(...result.issues);
                item.notes.push(...result.notes);
            }
            if(n && [item,slab,gas].every(x=>x.checks.NELECT) &&
                Math.abs(item.row.electrons-slab.row.electrons-n*gas.row.electrons)>1e-5) item.issues.push('NELECT');
        }
        item.missing=unique(item.missing);
        item.issues=unique(item.issues);
        item.notes=unique(item.notes);
        if(item.missing.length && !reviewed) item.issues.push('unverified');
    }
    // When a reference omits a setting, a manual acknowledgement cannot
    // reconcile two contradictory KNOWN values in otherwise eligible sites.
    if(reviewed && !gas.issues.length && !slab.issues.length && (slab.missing.length || gas.missing.length)) {
        const candidates=sites.filter(site=>!site.issues.length);
        for(const [i,a] of candidates.entries()) for(let j=i+1;j<candidates.length;j++) {
            const b=candidates[j];
            if(a.n!==b.n) continue;
            const {issues}=pair(a,b,false);
            if(a.checks.NELECT && b.checks.NELECT && Math.abs(a.row.electrons-b.row.electrons)>1e-5) issues.push('NELECT');
            if(!issues.length) continue;
            a.issues=unique([...a.issues,...issues]);
            b.issues=unique([...b.issues,...issues]);
        }
    }
    const groups=new Map();
    for(const item of sites) {
        if(slab.issues.length || gas.issues.length) item.issues.push('references');
        if(!complete) item.issues.push('confirmation');
        if(item.issues.length) continue;
        const value=(item.energy-slab.energy-item.n*gas.energy)/item.n;
        if(!finite(value)) {item.issues.push('energy');continue;}
        item.value=value;
        if(!groups.has(item.n)) groups.set(item.n,[]);
        groups.get(item.n).push(item);
    }
    const ranked=[];
    for(const n of [...groups.keys()].sort((a,b)=>a-b)) {
        const group=groups.get(n).sort((a,b)=>a.value-b.value || a.index-b.index);
        for(const [i,item] of group.entries()) {
            item.delta=item.value-group[0].value;
            item.rank=i && Math.abs(item.value-group[i-1].value)<1e-9 ? group[i-1].rank : i+1;
            ranked.push(item);
        }
    }
    return {slab,gas,sites,ranked,excluded:sites.filter(s=>s.issues.length),groups:groups.size,
        adsorbate,energyKey,confirmed:complete,checkedMissing:reviewed};
}

export function adsorptionCaseName(row) {
    const leaf=s=>String(s??'').split(/[\\/]/).filter(Boolean).at(-1)??'';
    return [leaf(row.label??row.folder),leaf(row.name)].filter(Boolean).join(' / ') || '—';
}
function clean(value) {
    const s=String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim();
    return typeof value==='string' && /^[=+\-@]/.test(s) ? "'"+s : s;
}
export function adsorptionEnergyDat(result,{siteLabels=new Map()}={}) {
    if(!result.confirmed || !result.ranked.length) throw Error('no-result');
    const lines=[
        '# VASP adsorption energies; all electronic energies in eV, per whole simulation cell.',
        '# Eads=(E_site-E_slab-n*E_gas)/n; lower is more favorable. Relative to one isolated '+result.adsorbate+'.',
        '# No free-energy, pH, electrode-potential or gas-phase standard-state correction. User-specified site labels, not verified final sites.',
        '# Ranks and delta are within each n only. Blank adsorption values indicate exclusions.',
        '# energy='+result.energyKey+'; manual_geometry_and_method_review=true; missing_fields_reviewed='+result.checkedMissing,
        '# ID\trole\tsource\trun\tstep\tenergy_line\tcomposition\tn\tE_cell_eV\tEads_eV_per_molecule\trank\tdelta_eV_per_molecule\tissues\tmissing\tnotes\tversion\tENCUT\tXC\tTITEL\tmesh\tISPIN\tLNONCOLLINEAR\tISMEAR\tSIGMA\tEDIFF\tNELECT\tvolume_A3\tSCF\tionic\tend\tsite_label\tcase_signature'
    ];
    for(const item of [result.slab,result.gas,...result.ranked,...result.excluded]) {
        const {row:r,d}=item;
        lines.push([item.index+1,item.role,adsorptionCaseName(r),r.segment,r.step,d.sourceLine,
            adsorptionFormula(r),item.n,finite(item.energy)?item.energy:'',item.value,item.rank,item.delta,
            item.issues.join(';'),item.missing.join(';'),item.notes.join(';'),r.version,r.cutoff,d.method,
            d.potentials,d.mesh,d.spin,d.noncollinear,d.smear,d.sigma,d.ediff,r.electrons,d.volume,r.scf,r.optimization,r.ended,
            item.role==='site'?String(siteLabels.get(item.index)??'').slice(0,64):'',
            /^[0-9a-f]{64}$/i.test(r.signature??'')?r.signature:''
        ].map(clean).join('\t'));
    }
    return lines.join('\n')+'\n';
}
