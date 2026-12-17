// Workbench's bounded, opt-in VASP 5.4.4-compatible expert workflows.
// Legacy defaults/raw extras remain unchanged when a workflow is not selected.
import {isInputTaskAxisKnown} from './input-task-wizard.mjs';
const fail=(issue,subject,field)=>{throw Object.assign(Error(issue),{issue,subject,field});};
const readNum=(raw)=>{
    const s=typeof raw==='number'||typeof raw==='string'?String(raw).trim():'';
    if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(s))return NaN;
    const n=Number(s.replace(/[dD]/,'E'));
    return n===0&&/[1-9]/.test(s.split(/[eEdD]/)[0])?NaN:n;
};
const fmt=n=>String(+n.toPrecision(12));
const on=(tags,k)=>/^(?:T|TRUE|\.T(?:RUE)?\.)$/i.test(tags.get(k));
const periodic=(source,i)=>source.pbc?.[i]===true&&isInputTaskAxisKnown(source,i);
const fractional=(line,n)=>line.trim().split(/\s+/).length===n?line.trim().split(/\s+/).map(readNum):[];
const rows=(raw,limit)=>typeof raw==='string'&&raw.length<=limit?raw.trim().split(/\r?\n/).filter(s=>s.trim()):[];
export const vaspWeightedJobs=Object.freeze(['static','dos']);
export const vaspFixedSpinJobs=Object.freeze(['static','relax','dos']);
export function vaspWeightedKpoints(c,sourceFrame){
    if(!vaspWeightedJobs.includes(c.job))fail('weightedTask','KPOINTS','job');
    const lines=rows(c.weightedK,65000);
    if(!lines.length||lines.length>2048)fail('weightedRows','KPOINTS','weightedK');
    const seen=new Set();
    // prepareVaspFrame reverses b3 if a source cell is left-handed. Here the
    // list is always expressed in the final POSCAR reciprocal basis.
    const points=lines.map((line,i)=>{
        const coords=fractional(line,4),w=coords[3];
        if(coords.length!==4||coords.some(x=>!Number.isFinite(x))||
            coords.slice(0,3).some((x,d)=>Math.abs(x)>1||x!==0&&!periodic(sourceFrame,d))||
            !(w>=1e-12&&w<=1e9))fail('weightedRows','KPOINTS · '+(i+1),'weightedK');
        const key=coords.slice(0,3).map(x=>Number((x-Math.floor(x)).toFixed(11))%1).join(' ');
        if(seen.has(key))fail('weightedDuplicate','KPOINTS · '+(i+1),'weightedK');
        seen.add(key);return coords.map(fmt).join(' ');
    });
    return {mode:'weighted',points:points.length,
        text:['Explicit weighted k points',String(points.length),'Reciprocal',...points,''].join('\n')};
}
export function vaspSpinorMoments(c,groups){
    const picked=rows(c.spinorMoments,180000),count=groups.reduce((n,g)=>n+g.indices.length,0);
    if(picked.length!==count||count>8000)fail('spinorMoments','MAGMOM · '+count,'spinorMoments');
    const tuple=picked.map((line,i)=>{
        const a=fractional(line,3);
        if(a.length!==3||a.some(x=>!Number.isFinite(x)||Math.abs(x)>100))
            fail('spinorMoments','MAGMOM · '+(i+1),'spinorMoments');
        return a.map(fmt).join(' ');
    });
    const A=fractional(String(c.spinorAxis||''),3);
    if(A.length!==3||A.some(x=>!Number.isFinite(x)||Math.abs(x)>1e3)||Math.hypot(...A)<1e-12)
        fail('spinorAxis','SAXIS','spinorAxis');
    return {moments:groups.flatMap(g=>g.indices.map(i=>tuple[i])).join(' '),axis:A.map(fmt).join(' ')};
}
export function vaspExpertReview({c,k,tags,add,notes,sources,collinear,spinor,warnings}){
    const cite=(...ids)=>ids.forEach(id=>sources.add(id.startsWith('https://')?id:'https://vasp.at/wiki/'+id));
    const notFresh=()=>!['auto','fresh'].includes(c.restart)||Number(tags.get('ISTART'))>0;
    const find=(keys)=>keys.find(k=>tags.has(k));
    const response=c.partialCharge?'partialCharge':c.dfpt?'dfpt':c.optics?'optics':undefined;
    const optional=find(['LCALCEPS','KSPACING_OPT','KPOINTS_OPT_MODE','KPOINTS_OPT_NKBATCH']);
    const unusual=response||(on(tags,'LPARD')||on(tags,'LEPSILON')||on(tags,'LOPTICS')||on(tags,'LKPOINTS_OPT')||optional?'extra':undefined);
    if(k.mode==='weighted'){
        if(unusual)fail('expertConflict','explicit KPOINTS',unusual);
        if(notFresh())fail('expertConflict','WAVECAR / ICHARG',c.restart==='auto'?'extra':'restart');
        if(c.hse06||spinor)fail('expertConflict','explicit KPOINTS',c.hse06?'hse06':'spinorMode');
        if(Number(tags.get('ISMEAR'))===-5)fail('weightedSmear','ISMEAR = -5','smear');
        notes.push('Explicit positive weighted reciprocal KPOINTS. Coordinates refer to the final POSCAR reciprocal basis; compare the symmetry and multiplicities against the actual source mesh and VASP run.',
            'This input has no line path, zero-weight path vertices or tetrahedra. Workbench does not generate weights or renormalize your list.');
        cite('KPOINTS#Explicit_k-point_mesh');
    }
    if(c.fixedSpin){
        if(!vaspFixedSpinJobs.includes(c.job))fail('fixedSpinMode','NUPDOWN','job');
        if(!collinear||spinor)fail('fixedSpinMode','ISPIN = 2',spinor?'spinorMode':'spin');
        if(unusual)fail('expertConflict','NUPDOWN',unusual);
        if(c.hse06)fail('expertConflict','NUPDOWN','hse06');
        if(notFresh())fail('expertConflict','NUPDOWN / ICHARG',c.restart==='auto'?'extra':'restart');
        const ext=find(['NUPDOWN','NELECT']);
        if(ext)fail('expertConflict',ext,'extra');
        const n=readNum(c.fixedMoment);
        if(!Number.isFinite(n)||n<0||n>collinear.count*20)fail('fixedSpinTarget','NUPDOWN','fixedMoment');
        if(Math.abs(collinear.total-n)>Math.max(1e-8,Math.abs(n)*1e-8))
            fail('fixedSpinSum','MAGMOM · '+fmt(collinear.total)+' ≠ NUPDOWN · '+fmt(n),'fixedMoment');
        if(c.restart==='auto'){if(!tags.has('ISTART'))add('ISTART',0);add('ICHARG',2);}
        add('NUPDOWN',fmt(n));
        notes.push('NUPDOWN = '+fmt(n)+' constrains the spin-up minus spin-down electron count. This is not the initial site MAGMOM.',
            'The initial atomic MAGMOM sum agrees with the target. Zero total spin can still have opposed local moments. Verify occupation compatibility, the true electron count and spin-resolved Fermi levels in the run; none was inferred from elements.');
        cite('NUPDOWN','MAGMOM','https://vasp.at/forum/viewtopic.php?t=18543');
    }
    if(spinor){
        if(c.job!=='static')fail('spinorSupport','LNONCOLLINEAR','job');
        if(!c.spinorBinary||!c.spinorPaw)fail('spinorSupport','vasp_ncl / PAW',!c.spinorBinary?'spinorBinary':'spinorPaw');
        if(k.mode==='native'||k.explicitShift)fail('expertConflict','spinor sampling','meshMode');
        if(c.plusU||c.hse06||unusual||notFresh())fail('expertConflict','LNONCOLLINEAR',
            c.plusU?'plusU':c.hse06?'hse06':unusual||(c.restart==='auto'?'extra':'restart'));
        const ext=find(['LHFCALC','METAGGA','NUPDOWN','LDAU','NELECT','M_CONSTR','I_CONSTRAINED_M','LAMBDA']);
        if(ext)fail('expertConflict',ext,'extra');
        if(c.restart==='auto'){if(!tags.has('ISTART'))add('ISTART',0);add('ICHARG',2);}
        notes.push(c.spinorMode==='soc'?'Spin-orbit: LSORBIT with explicit LNONCOLLINEAR. Requires vasp_ncl and compatible PAW.':
            'Noncollinear spinors without spin-orbit coupling. Requires vasp_ncl and compatible PAW.',
            'Each input row is a source atom moment in the spinor basis. MAGMOM rows are reordered to exported POSCAR atom order. SAXIS defines the spinor quantization axis and is not a fourth moment component.',
            'No ISPIN tag is written. Check converged directions, band count, IBZKPT and OUTCAR; for SOC compare with a separate ISYM = -1 calculation rather than assuming symmetry is valid.');
        cite('LSORBIT','LNONCOLLINEAR','SAXIS','MAGMOM');
        warnings.push('spinorSymmetry');
    }
    if(c.hse06){
        if(c.job!=='static')fail('hybridPreset','HSE06','job');
        if(c.plusU||unusual||notFresh()||c.dipoleAxis!=='off'||k.mode==='native'||k.explicitShift)
            fail('expertConflict','HSE06',c.plusU?'plusU':unusual|| (notFresh()?(c.restart==='auto'?'extra':'restart'):
                c.dipoleAxis!=='off'?'dipoleAxis':'meshMode'));
        const ext=find(['GGA','METAGGA','XC','LHFCALC','HFSCREEN','AEXX','LMODELHF','LTHOMAS','LRHFCALC','LDAU','TIME']);
        if(ext)fail('expertConflict',ext,'extra');
        if(tags.has('IVDW')&&Number(tags.get('IVDW'))!==0)fail('expertConflict','HSE06 / IVDW',c.ivdw==='auto'?'extra':'ivdw');
        const algo=tags.get('ALGO');
        if(algo&&!/^(?:Damped|All)$/i.test(algo))fail('hybridPreset','ALGO = Damped / All',c.algo==='auto'?'extra':'algo');
        if(!algo)add('ALGO','Damped');
        add('LHFCALC','.TRUE.');add('GGA','PE');add('HFSCREEN','0.2');add('AEXX','0.25');
        notes.push('HSE06 ground-state SCF: PBE semilocal part, AEXX = 0.25 and HFSCREEN = 0.2 1/angstrom. The template uses ordinary compatible PBE PAW, not a requested alternate pseudopotential.',
            'Converge the k mesh and electronic minimization. This is not a non-SCF hybrid band path. Workbench deliberately does not combine this preset with D3(BJ); 5.4.4 can silently use wrong coefficients.');
        cite('HFSCREEN','LHFCALC','AEXX','https://vasp.at/forum/viewtopic.php?p=25741');
    }
}
