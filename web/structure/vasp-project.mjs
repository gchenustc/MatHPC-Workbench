import {writePoscar} from './vasp.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {isAngstrom,dot,cross} from './visual/bonds.mjs';

const fail=(code,subject='')=>{throw Object.assign(Error(code),{issue:code,subject});};
const real=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][+-]?\d+)?$/;
const num=s=>real.test(String(s).trim())?Number(String(s).trim().replace(/[dD]/,'E')):NaN;
const clean=v=>String(+v.toPrecision(12));
const flag=v=>v?'.TRUE.':'.FALSE.';
const truth=s=>typeof s==='boolean';
const integer=(raw,k,min=1,max=10000000)=>{
    const v=num(raw);if(!Number.isSafeInteger(v)||v<min||v>max)fail('integer',k);return v;
};
function scalar(raw,k,min=0,max=1e9){
    const v=num(raw);
    if(!Number.isFinite(v) || v<=min || v>max)fail('number',k);
    return v;
}
function option(key,list,raw){
    if(!list.includes(raw))fail('invalidOption',key);
    return raw;
}
export const vaspJobs=['static','relax','cell','nvt','nve','dos','bands','phonon'];
export function vaspDefaults(job='static'){
    option('job',vaspJobs,job);
    const md=job==='nvt'||job==='nve',phonon=job==='phonon',elec=job==='bands'||job==='dos';
    return {job,system:'Structure',precision:12,encut:520,prec:'Accurate',ediff:phonon?1e-8:1e-6,nelm:100,
        smear:0,sigma:.05,spin:1,mag:{},projection:elec,writeCharge:!md && !elec && !phonon,writeWave:false,
        nsw:md?1000:100,force:.02,pressure:0,dt:1,temperature:300,displacement:.015,
        lmax:4,nedos:2001,style:'Gamma',meshMode:md?'manual':'spacing',spacing:elec?.15:.23,mesh:[1,1,1],
        path:'',perLine:40,additional:'',threeD:false};
}
export function speciesPlan(frame){
    const map=new Map();
    for(const [i,a] of frame.atoms.entries()){
        if(!map.has(a.element))map.set(a.element,[]);
        map.get(a.element).push(i);
    }
    return [...map].map(([element,indices])=>({element,indices,count:indices.length}));
}
function flagsFor(movable,cell,basis,index){
    if(movable===undefined || basis==='lattice')return movable;
    if(!Array.isArray(movable) || movable.length!==3 || !movable.every(truth))fail('flags',index+1);
    if(movable.every(x=>x===movable[0]))return movable;
    // A Cartesian free subspace can be represented by direct flags only
    // if enough independent lattice vectors lie wholly inside it.
    const flags=cell.map(v=>v.every((x,k)=>movable[k] || Math.abs(x)<=1e-10*Math.hypot(...v)));
    if(flags.filter(Boolean).length!==movable.filter(Boolean).length)fail('basis',index+1);
    return flags;
}
export function prepareVaspFrame(frame,basis='lattice',threeD=false){
    if(!frame?.atoms?.length || !frame.cell)fail('cell');
    if(!isAngstrom(frame))fail('units');
    const change=frame.pbc?.length!==3 || !frame.pbc.every(Boolean) || frame.pbcKnown?.some(v=>!v);
    if(change && !threeD)fail('periodic');
    const origin=frame.origin||[0,0,0],warnings=[];
    const cell=frame.cell.map(a=>[...a]);
    coordinateTransform(cell);
    if(change)warnings.push('newBoundary');
    if(dot(cell[0],cross(cell[1],cell[2]))<0){cell[2]=cell[2].map(x=>-x);warnings.push('handedness');}
    if(origin.some(v=>Math.abs(v)>1e-12))warnings.push('origin');
    const atoms=frame.atoms.map((atom,i)=>{
        if(!atom.element || atom.element==='X')fail('unknown',i+1);
        return {...atom,position:atom.position.map((v,k)=>v-origin[k]),movable:flagsFor(atom.movable,cell,basis,i)};
    });
    const groups=speciesPlan(frame);
    if(groups.flatMap(g=>g.indices).some((v,i)=>v!==i))warnings.push('grouped');
    if(atoms.some(a=>a.velocity || a.velocities))warnings.push('velocity');
    if(atoms.some(a=>a.charge!=null || a.moment!=null))warnings.push('attributes');
    if(basis!=='lattice' && atoms.some(a=>a.movable?.some(v=>v) && a.movable.some(v=>!v)))warnings.push('mapped');
    const fixed=atoms.filter(a=>a.movable?.some(v=>!v)).length;
    return {prepared:{...frame,units:'angstrom',atoms,cell,origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true]},groups,warnings,fixed};
}

export function meshBySpacing(cell,spacing){
    const step=scalar(spacing,'Δk');
    // Reciprocal vectors include 2π. Never infer a zero grid from a vacuum dimension.
    const norms=coordinateTransform(cell).fractionalReach(2*Math.PI);
    return norms.map(length=>integer(Math.max(1,Math.ceil(length/step-1e-10)),'k',1,999));
}
function kpoints(c,cell){
    if(c.job==='bands'){
        const n=integer(c.perLine,'N k',2,10000);
        const rows=String(c.path||'').trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
        if(rows.length<2 || rows.length%2 || rows.length>400)fail('linePairs');
        const lines=['Band path',String(n),'Line-mode','Reciprocal'];
        let previous;
        rows.forEach((line,k)=>{
            const [raw,label,...extra]=line.split('!');
            const coords=raw.trim().split(/[\s,]+/).map(num);
            if(extra.length || coords.length!==3 || coords.some(x=>!Number.isFinite(x)||Math.abs(x)>100) ||
                label && (label.length>40 || /[\x00-\x1f;#]/.test(label)))fail('line',k+1);
            if(k%2 && coords.every((x,d)=>Math.abs(x-previous[d])<1e-12))fail('line',k+1);
            previous=coords;
            lines.push(coords.map(clean).join(' ')+(label?.trim()?' ! '+label.trim():''));
            if(k%2)lines.push('');
        });
        return {text:lines.join('\n'),points:n*rows.length/2};
    }
    option('k mesh',['manual','spacing'],c.meshMode);
    const mesh=c.meshMode==='spacing'?meshBySpacing(cell,c.spacing):c.mesh?.map((v,i)=>integer(v,'k'+(i+1),1,999));
    if(mesh?.length!==3)fail('mesh');
    const style=option('KPOINTS',['Gamma','Monkhorst-Pack'],c.style);
    return {text:['Regular mesh','0',style,mesh.join(' '),'0 0 0',''].join('\n'),mesh,points:mesh.reduce((a,b)=>a*b,1)};
}

// Read metadata from each complete dataset, never copy potential bodies to a project.
export function potcarInfo(text){
    if(typeof text!=='string' || !text.trim() || text.includes('\0') || text.length>32*1024*1024)fail('potcar');
    const pieces=text.replace(/\r/g,'').split(/^\s*End of Dataset\s*$/gmi);
    const tail=pieces.pop();
    if(tail.trim() || !pieces.length || pieces.length>256)fail('potcar');
    return pieces.map((block,i)=>{
        const titles=[...block.matchAll(/^\s*TITEL\s*=\s*(.+?)\s*$/gmi)];
        const name=titles[0]?.[1]?.trim().split(/\s+/);
        const symbol=/^([A-Z][a-z]?)(?:[_\d.]|$)/.exec(name?.[1]||'')?.[1];
        const vr=/^\s*VRHFIN\s*=\s*([A-Z][a-z]?)\s*:/m.exec(block)?.[1];
        const en=num(/\bENMAX\s*=\s*([+-.\dEeDd]+)/i.exec(block)?.[1]);
        if(titles.length!==1 || !symbol || vr && vr!==symbol || !(en>0 && Number.isFinite(en)) ||
            !/^[\w.-]+$/.test(name[1]) || !/^[\w.-]+$/.test(name[0]))fail('potcar',i+1);
        return {element:symbol,potential:name[1],family:name[0],enmax:en};
    });
}
export function reviewPotentials(groups,metadata,cellJob=false){
    if(!metadata?.length)return {checked:false};
    const expected=groups.map(g=>g.element).join(' '),actual=metadata.map(p=>p.element).join(' ');
    if(actual!==expected)fail('order',actual+' ≠ '+expected);
    if(new Set(metadata.map(p=>p.family)).size!==1)fail('family');
    const maximum=Math.max(...metadata.map(p=>p.enmax));
    return {checked:true,maximum,suggested:Math.ceil(maximum*(cellJob?1.3:1)),family:metadata[0].family};
}
function extraTags(text,add,groups){
    if(String(text).length>24000)fail('extra');
    for(const line of String(text).split(/\r?\n/)){
        const raw=line.split(/[#!]/)[0].trim();
        if(!raw)continue;
        const m=/^([A-Za-z][\w]{0,48})\s*=\s*([^\x00-\x1f;=\\]+)$/.exec(raw);
        if(!m || m[2].length>1024)fail('extra');
        const k=m[1].toUpperCase(),v=m[2].trim();
        if(['KSPACING','KGAMMA','LNONCOLLINEAR','LSORBIT','MAGMOM','ISPIN','IMAGES','QSPIRAL','SAXIS','MDALGO',
            'ICHARG','IBRION','ISIF','PSTRESS','NSW','ISMEAR','POTIM'].includes(k))fail('reserved',k);
        if(['LDAUL','LDAUU','LDAUJ'].includes(k)){
            const parts=v.split(/\s+/);
            if(parts.length!==groups.length || parts.some(x=>!Number.isFinite(num(x))) ||
                k==='LDAUL' && parts.some(x=>!Number.isInteger(num(x))))fail('plusU',k);
        }
        add(k,v);
    }
}

export function buildVaspProject(frame,settings={},basis='lattice',potentials){
    const c={...vaspDefaults(settings.job),...settings};
    const {prepared,groups,warnings,fixed}=prepareVaspFrame(frame,basis,c.threeD);
    const {job}=c,md=job==='nvt'||job==='nve',relax=job==='relax'||job==='cell',bands=job==='bands',phonon=job==='phonon';
    const system=String(c.system||'').trim();
    if(!system || /[;\\#!=\x00-\x1f]/.test(system)||system.length>80)fail('system');
    const poscar=writePoscar(prepared,{precision:integer(c.precision,'POSCAR',6,14)});
    const k=kpoints(c,prepared.cell);
    const encut=scalar(c.encut,'ENCUT'),ediff=scalar(c.ediff,'EDIFF',0,1);
    const pot=reviewPotentials(groups,potentials,job==='cell');
    if(pot.checked){
        if(encut<pot.maximum)warnings.push('lowCutoff');
        else if(job==='cell' && encut<pot.suggested)warnings.push('cellCutoff');
    }else warnings.push('unverified');
    if(k.points>500000)warnings.push('dense');
    if(c.style==='Monkhorst-Pack' && k.mesh?.some(n=>n%2===0))warnings.push('shift');
    const tags=new Map();
    function add(key,value){
        if(tags.has(key))fail('duplicate',key);
        tags.set(key,typeof value==='number'?clean(value):String(value));
    }
    add('SYSTEM',system);add('PREC',option('PREC',['Accurate','Normal','High'],c.prec));
    add('ENCUT',encut);add('EDIFF',ediff);add('NELM',integer(c.nelm,'NELM'));
    add('LREAL','.FALSE.');
    const smearing=integer(c.smear,'ISMEAR',-5,2);
    if(![-5,-1,0,1,2].includes(smearing))fail('invalidOption','ISMEAR');
    if(smearing===-5 && (bands || md || k.points<4))fail('tetra');
    if(smearing===-5 && relax)warnings.push('tetraForce');
    add('ISMEAR',smearing);
    if(smearing!==-5)add('SIGMA',scalar(c.sigma,'SIGMA'));
    const spin=integer(c.spin,'ISPIN',1,2);
    add('ISPIN',spin);
    if(spin===2){
        const moments=groups.map(({count,element})=>{
            const raw=String(c.mag?.[element]??'').trim().split(/[\s,]+/);
            const values=raw.map(num);
            if(values.some(v=>!Number.isFinite(v)) || ![1,count].includes(values.length))fail('mag',element+' × '+count);
            return values.length===1?count+'*'+clean(values[0]):values.map(clean).join(' ');
        });
        add('MAGMOM',moments.join(' '));
    }
    if(relax){
        add('IBRION',2);add('ISIF',job==='cell'?3:2);
        add('NSW',integer(c.nsw,'NSW'));add('EDIFFG',-scalar(c.force,'|EDIFFG|'));
        if(job==='cell'){
            const p=num(c.pressure);
            if(!Number.isFinite(p)||!Number.isFinite(10*p))fail('number','PSTRESS');
            add('PSTRESS',p*10);
            if(fixed)warnings.push('cellMove');
        }
    }else if(md){
        add('NSW',integer(c.nsw,'NSW'));add('IBRION',0);add('ISIF',2);add('ISYM',0);
        add('POTIM',scalar(c.dt,'POTIM'));
        const t=scalar(c.temperature,'TEBEG');add('TEBEG',t);add('TEEND',t);
        add('SMASS',job==='nve'?-3:0);
        warnings.push('md');
    }else if(phonon){
        add('IBRION',6);add('NSW',1);add('ISIF',2);add('NFREE',2);add('POTIM',scalar(c.displacement,'POTIM'));
        add('NWRITE',3);
        if(fixed)fail('phononFixed');
        warnings.push('phonon');
    }else{
        add('IBRION',-1);add('NSW',0);add('ISIF',2);
        if(job==='dos')add('NEDOS',integer(c.nedos,'NEDOS',2,100000));
        if(bands){
            add('ICHARG',11);add('ISYM',0);
            add('LMAXMIX',option('LMAXMIX',[2,4,6],Number(c.lmax)));
            warnings.push('charge');
        }
    }
    if(c.projection)add('LORBIT',11);
    add('LWAVE',flag(c.writeWave));add('LCHARG',flag(c.writeCharge));
    if(c.additional?.trim()){extraTags(c.additional,add,groups);warnings.push('extras');}
    if(bands && /^\.?T(?:RUE)?\.?$/i.test(tags.get('LHFCALC')||''))fail('hybrid');
    if(/^\.?T(?:RUE)?\.?$/i.test(tags.get('LDAU')||'') &&
        ['LDAUL','LDAUU','LDAUJ'].some(k=>!tags.has(k)))fail('plusU','LDAU');
    const incar=[...tags].map(([key,value])=>key.padEnd(10)+' = '+value).join('\n')+'\n';
    const manifest=groups.map(({element},i)=>potentials?.[i]?.potential||element).join('\n')+'\n';
    const spec=['MatHPC Workbench • VASP 5.4.4',system,'',
        'Structure only. No ionic velocities, licensed datasets, CHGCAR, WAVECAR or submit scripts are bundled.',
        'Provide your own POTCAR. Verify functional, variants and POSCAR species order before running.',
        'Check convergence with respect to ENCUT and the k mesh. Starting values are not convergence guarantees.',
        bands?'Supply a matching SCF CHGCAR and verify the reciprocal path and LMAXMIX.':'',
        job==='cell'?'PSTRESS in INCAR is in kbar. The requested external pressure was '+c.pressure+' GPa.':'',
        md?'Fresh ionic initialization. Check the ensemble, initial velocities and time step.':'',
        phonon?'Finite differences in this cell at Gamma. Validate supercell size and displacement.':'',
        '','Potential order: '+(pot.checked?'checked against provided metadata':'element names only; potential variants unverified'),
        ...groups.map((g,i)=>[i+1,g.element,g.count,potentials?.[i]?.potential,potentials?.[i]?.family,
            potentials?.[i]?.enmax].filter(v=>v!=null).join(' ')),
        '','POSCAR row  |  source row  |  element'];
    let j=0;
    for(const g of groups)for(const i of g.indices)spec.push(++j+'\t'+(i+1)+'\t'+g.element);
    const files=[['INCAR',incar],['KPOINTS',k.text],['POSCAR',poscar],['POTCAR.spec',manifest],
        ['CHECKLIST.txt',spec.join('\n')+'\n']].map(([name,text])=>({name,text}));
    return {groups,fixed,warnings,files,k,pot,incar,poscar};
}
