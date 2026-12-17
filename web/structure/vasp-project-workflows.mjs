import {parseVasp} from './vasp.mjs';
import {isInputTaskAxisKnown} from './input-task-wizard.mjs';
const fail=(issue,subject,field)=>{throw Object.assign(Error(issue),{issue,subject,field});};
const fmt=n=>String(+n.toPrecision(12));
const references=(...tags)=>tags.map(tag=>tag.startsWith('https://')?tag:'https://vasp.at/wiki/'+tag);
const numeric=(v,lo,hi,field,tag,positive=false)=>{
    const s=typeof v==='number'||typeof v==='string'?String(v).trim():'';
    const x=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(s)?Number(s.replace(/[dD]/,'E')):NaN;
    if(!Number.isFinite(x)||x<lo||x>hi||positive&&!(x>0)||x===0&&/[1-9]/.test(s.split(/[eEdD]/)[0]))
        fail('workflowValue',tag,field);
    return x;
};
const bulk=frame=>Array.isArray(frame?.cell)&&frame.cell.length===3&&[0,1,2]
    .every(i=>frame.pbc?.[i]===true&&isInputTaskAxisKnown(frame,i));
export function prepareVaspNpt(c,source,groups,fixed){
    if(!c.npt)return null;
    if(c.job!=='nvt')fail('nptTask','Langevin NpT','job');
    if(c.threeD||!bulk(source)||fixed)fail('workflowBulk','Langevin NpT','npt');
    if(!c.nptBuild)fail('nptBuild','-Dtbdyn','nptBuild');
    if(!c.nptBulk)fail('workflowBulk','Langevin NpT','nptBulk');
    if(!['spacing','manual'].includes(c.meshMode)||c.style!=='Gamma'||!['auto','fresh'].includes(c.restart)||
        c.meshShift||c.dipoleAxis!=='off'||c.fixedSpin||c.spinorMode!=='off'||c.hse06||
        c.partialCharge||c.dfpt||c.optics)fail('workflowConflict','Langevin NpT','npt');
    const sourceGamma=typeof c.nptGamma==='string'&&c.nptGamma.length<4000?c.nptGamma.trim().split(/\s+/):[];
    if(sourceGamma.length!==groups.length)fail('nptGamma','LANGEVIN_GAMMA · '+groups.map(g=>g.element).join(' '),'nptGamma');
    const gamma=sourceGamma.map(g=>numeric(g,0,1e5,'nptGamma','LANGEVIN_GAMMA'));
    if(gamma.every(x=>x===0))fail('nptGamma','LANGEVIN_GAMMA','nptGamma');
    const lattice=numeric(c.nptLattice,0,1e5,'nptLattice','LANGEVIN_GAMMA_L',true);
    const mass=numeric(c.nptMass,0,1e7,'nptMass','PMASS',true);
    const pressure=numeric(c.nptPressure,-1e4,1e4,'nptPressure','PSTRESS');
    return {kind:'npt',gamma:gamma.map(fmt),lattice:fmt(lattice),mass:fmt(mass),kbar:fmt(pressure*10),
        groups:groups.map(g=>g.element),references:references('NpT_ensemble','LANGEVIN_GAMMA','LANGEVIN_GAMMA_L','PMASS','PSTRESS'),
        notes:['Langevin NpT: MDALGO=3 / ISIF=3 with explicitly confirmed -Dtbdyn. Use a bulk periodic cell with no constrained sites, and check actual volume, temperature and pressure equilibration.',
            'LANGEVIN_GAMMA (ps^-1) follows POSCAR/POTCAR species order: '+groups.map((g,i)=>g.element+'='+fmt(gamma[i])).join(', ')+'. The separate lattice coefficient is '+fmt(lattice)+' ps^-1 and PMASS is '+fmt(mass)+' amu.',
            'PSTRESS is the target pressure in kbar ('+fmt(pressure)+' GPa in Workbench). Time step, mass and dampings are not transferable convergence settings. Verify trajectory and stationarity.']};
}
const neverForNpt=new Set(['SMASS','ANDERSEN_PROB','LANGEVIN_GAMMA','LANGEVIN_GAMMA_L','PMASS','NBLOCK','KBLOCK',
    'ICONST','ISTART','ML_LMLFF','ML_MODE','EFIELD','EFIELD_PEAD','LDIPOL','IDIPOL','DIPOL','NELECT']);
export const nptExtraConflict=extras=>Array.from(extras).find(k=>neverForNpt.has(k));
const branchReferences=references('LCALCPOL','Berry_phases_and_finite_electric_fields','Known_issues#KnownIssue83');
const strainReferences=references('ISIF','PSTRESS','Phonons_from_finite_differences');
function mapLabel(value,key){
    const s=typeof value==='string'?value.trim():'';
    if(!s||s.length>64||/[;\\#!="\x00-\x1f\u2028\u2029]/.test(s))fail('workflowValue','SYSTEM',key);
    return s;
}
const strainAxes={xx:[0,0],yy:[1,1],zz:[2,2],yz:[1,2],xz:[0,2],xy:[0,1]};
const close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
function strainFrame(frame,axis,amount){
    const [i,j]=strainAxes[axis],origin=frame.origin||[0,0,0];
    const deform=vec=>{
        const v=[...vec];
        if(i===j)v[i]+=amount*vec[i];
        else{v[i]+=.5*amount*vec[j];v[j]+=.5*amount*vec[i];}
        return v;
    };
    return {...frame,cell:frame.cell.map(deform),atoms:frame.atoms.map(a=>({...a,
        position:deform(a.position.map((x,k)=>x-origin[k])).map((x,k)=>x+origin[k])}))};
}
const groupsOrdered=frame=>[...new Set(frame.atoms.map(a=>a.element))]
    .flatMap(el=>frame.atoms.filter(a=>a.element===el));
const pairUnsafeTags=new Set(['NELECT','GGA','METAGGA','XC','LHFCALC','LDAU','LCALCPOL','LBERRY','LCALCEPS','EFIELD_PEAD',
    'EFIELD','LDIPOL','IDIPOL','DIPOL','ML_LMLFF','KSPACING_OPT','LKPOINTS_OPT','KPOINTS_OPT_NKBATCH','KPOINTS_OPT_MODE','LSOL']);
export function buildVaspWorkflowPair(frame,c,build,potentials){
    if(c.job!=='static'||c.threeD||!bulk(frame)||frame.atoms.length>5000||frame.atoms.some(a=>a.movable?.some(v=>!v)))
        fail('workflowBulk','static periodic bulk','pairMode');
    // Require the same literal regular mesh in all runs. Do not silently
    // convert a saved mesh or allow a cell-changing or seeded input.
    if(c.meshMode!=='manual'||c.style!=='Gamma'||c.meshShift||!['auto','fresh'].includes(c.restart))
        fail('workflowMesh','Gamma KPOINTS','meshMode');
    if(c.fixedSpin||c.spinorMode!=='off'||c.hse06||c.plusU||c.dipoleAxis!=='off'||c.optics||
        c.partialCharge||c.dfpt||c.npt||c.elf||c.aecharge||c.locpot!=='off'||c.spin!==1&&c.spin!=='1')
        fail('workflowConflict','Berry / strain','pairMode');
    const rawTags=String(c.additional||'').split(/\r?\n/).map(s=>/^\s*([A-Za-z]\w*)\s*=/.exec(s)?.[1]?.toUpperCase());
    const unsafe=rawTags.find(k=>pairUnsafeTags.has(k)||(k==='ISTART')||(k==='PSTRESS'));
    if(unsafe)fail('workflowConflict',unsafe,'extra');
    const args={...c,pairMode:'off'};
    let members,note,sources;
    if(c.pairMode==='berry'){
        if(Number(c.smear)!==0)fail('berrySmear','ISMEAR = 0','smear');
        const occupation=rawTags.find(k=>['FERWE','FERDO','NUPDOWN','EFERMI'].includes(k));
        if(occupation)fail('berryOccupation',occupation,'extra');
        if(!c.berryGap)fail('berryGap','LCALCPOL','berryGap');
        if(!c.berryOrder)fail('berryOrder','POSCAR','berryOrder');
        let reference;
        if(typeof c.berryReference!=='string'||!c.berryReference.trim()||c.berryReference.length>400000)
            fail('berryReference','POSCAR','berryReference');
        try{reference=parseVasp(c.berryReference).getFrame(0);}catch{fail('berryReference','POSCAR','berryReference');}
        if(reference.atoms.length!==frame.atoms.length||reference.atoms.length>1500||reference.atoms.some(a=>a.movable?.some(v=>!v))||
            reference.cell.some((v,i)=>v.some((x,j)=>!close(x,frame.cell[i][j]))))
            fail('berryReference','same lattice / site count','berryReference');
        const left=groupsOrdered(reference),right=groupsOrdered(frame);
        if(left.some((a,i)=>a.element!==right[i].element))
            fail('berryReference','same POSCAR species order','berryReference');
        const first=mapLabel(c.berryFrom,'berryFrom'),last=mapLabel(c.berryTo,'berryTo');
        if(first===last)fail('berryOrder','different phase labels','berryTo');
        members=[
            ['01-reference',reference,{...args,system:first},'berry'],['02-target',frame,{...args,system:last},'berry']
        ];
        note=['Berry-phase polarization comparison, not a measured or absolute polarization.',
            'Reference phase: '+first,'Target phase: '+last,
            'Use the same cell, site order, sampling, cutoff and compatible PAW datasets for reference, target and all intermediate runs. The user confirmed a shared site mapping and an insulating comparison path.',
            'This preset uses Gaussian ISMEAR = 0 and does not admit manually overridden occupations. Check the actual gap and converge SIGMA against it.',
            'Read the electronic and ionic dipole terms in OUTCAR. Polarization is defined modulo a polarization quantum; endpoints alone do not determine the branch. Add gapped intermediate points and unwrap a continuous branch before comparison.',
            'VASP 5.4.4 can report ionic dipole jumps when fractional coordinates wrap. Maintain consistent atom mapping and cell conventions, and check the polarization quantum.'];
        sources=branchReferences;
    }else{
        if(!Object.hasOwn(strainAxes,c.strainAxis))fail('workflowValue','strain axis','strainAxis');
        const fraction=numeric(c.strainPercent,.05,2,'strainPercent','strain amplitude (%)')/100;
        members=[
            ['01-zero',frame,args,'strain'],
            ['02-minus',strainFrame(frame,c.strainAxis,-fraction),args,'strain'],
            ['03-plus',strainFrame(frame,c.strainAxis,fraction),args,'strain']
        ];
        note=['Central small-strain input set, not an elastic-constant calculation or result parser.',
            'Strain convention: Cartesian '+c.strainAxis+', amplitude ±'+fmt(100*fraction)+'%. Normal axes use F_ii=1±e; shear uses symmetric F_ij=F_ji=±gamma/2 (engineering shear).',
            'Atomic fractional coordinates and literal Gamma KPOINTS are held fixed. Ions and cells are not relaxed during the generated static stress evaluations.',
            'Use the same PAW datasets and compare the same OUTCAR stress component in kbar (positive compression in VASP). Use the zero-step reference and check linearity with a smaller amplitude. This set does not assemble a complete tensor or remove Pulay stress.'];
        sources=strainReferences;
    }
    // Only fixed internal directory labels are used in the final ZIP.
    const folders=members.map(([name,frm,local,variant])=>({name,run:build(frm,local,potentials,variant)}));
    const base=folders[0].run;
    if(folders.some(({run})=>run.k.text!==base.k.text))fail('workflowMesh','same KPOINTS','meshMode');
    const intro={name:'WORKFLOW.txt',text:[...note,'',...sources.map(s=>'Reference: '+s),
        'No results, licensed potentials, charge-density or wavefunction files are bundled.'].join('\n')+'\n'};
    return {...base,files:[intro,...folders.flatMap(({name,run})=>run.files.map(file=>({...file,name:name+'/'+file.name})))],
        workflow:{kind:c.pairMode,folders:folders.map(({name})=>name),sources},
        warnings:[...new Set(folders.flatMap(({run})=>run.warnings))]};
}
