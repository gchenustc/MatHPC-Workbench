import {writePoscar} from './vasp.mjs';
import {vaspVersions,versionNumber} from './vasp-versions.mjs';
import {requiresTau} from './vasp-restart.mjs';
import {waveRestartFile} from './vasp-project-inventory.mjs';
export {vaspVersions};
import {coordinateTransform} from './geometry-edit.mjs';
import {isAngstrom,dot,cross} from './visual/bonds.mjs';
import {vaspWeightedJobs,vaspFixedSpinJobs,vaspWeightedKpoints,vaspSpinorMoments,vaspExpertReview} from './vasp-project-expert.mjs';
export {vaspWeightedJobs,vaspFixedSpinJobs};
import {prepareVaspNpt,nptExtraConflict,buildVaspWorkflowPair} from './vasp-project-workflows.mjs';
import {vaspMdDefaults,prepareVaspMd,vaspMdPlan,describeVaspMd,vaspMdFiles} from './vasp-md-input.mjs';
import {isInputTaskAxisKnown} from './input-task-wizard.mjs';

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

const methods=['Normal','Fast','VeryFast','All','Damped'];
const available=['unknown','yes','no'];
const checkedBools=new Set(['LH5','LCHARGH5','LTAU','LASPH','ADDGRID','LDAU','LHFCALC','LWANNIER90','LWANNIER90_RUN',
    'LWRITE_UNK','LKPOINTS_OPT','ML_LMLFF','LELF','LAECHG','LVHAR','LVTOT','LDIPOL','LOPTICS','LPLANE','LVACPOTAV']);
function logical(k,v){
    if(/^(?:T|TRUE|\.T(?:RUE)?\.)$/i.test(v))return true;
    if(/^(?:F|FALSE|\.F(?:ALSE)?\.)$/i.test(v))return false;
    fail('boolean',k);
}
// A small sourced subset, not a whitelist. Keep unrecognized tags in the
// preview and name them in the handoff instead of implying compatibility.
const introduced=new Map([
    ['LH5','6.0.0'],['LCHARGH5','6.0.0'],['LTAU','6.6.0'],['WANNIER90_WIN','6.2.0'],
    ['KPOINTS_OPT','6.3.0'],['LKPOINTS_OPT','6.3.0'],['KPOINTS_OPT_NKBATCH','6.3.0'],
    ['KPOINTS_OPT_MODE','6.5.0'],['KSPACING_OPT','6.6.0'],
    ['ML_LMLFF','6.3.0'],['ML_MODE','6.4.0'],['LIBXC1','6.3.0'],['LIBXC2','6.3.0'],
    ['XC','6.4.3'],['IVDW_NL','6.4.0'],['AMGGAX','6.4.0'],['AMGGAC','6.4.0'],
    // The pre-release tag page says "after 6.4.3"; the 6.4.3 release notes
    // explicitly describe the result of enabling LVACPOTAV in that release.
    ['LVACPOTAV','6.4.3']
]);
// https://vasp.at/wiki/IVDW — unlisted entries do not get a guessed minimum.
const dispersion=new Map([
    [0,[]],[1,['5.2.11']],[10,['5.2.11']],[11,['5.3.4']],[12,['5.3.4']],
    [2,['5.3.3']],[20,['5.3.3']],[21,['5.3.5']],[3,['5.3.5']],[4,['5.4.1']],
    [202,['5.4.1']],[263,['6.1.0']],[13,['6.2.0','DFT-D4']],
    [14,['6.4.3','libMBD']],[15,['6.6.0','simple-DFT-D3']]
]);
function requireVersion(version,feature,min){
    if(versionNumber(version)<versionNumber(min))fail('version',feature+' ≥ '+min+' ('+version+')');
}
// The patch exception for R2SCAN is specific to 5.4.4. It does not apply to
// the separately introduced exchange/correlation-only variants or to 6.0/6.1.
function xcMinimum(key,value){
    if(value==='LIBXC')return '6.3.0';
    if(key==='GGA'){
        if(['PBE_X','PBE_C','CA_C','PZ_C'].includes(value))return '6.4.3';
        if(value==='PW92_C')return '6.5.0';
    }else{
        if(['SCANL','RSCANL','R2SCANL','OFR2','SREGTM2L'].includes(value))return '6.4.0';
        if(['LAK','LAK_X','LAK_C','TASK_X','MSPBEL','MSRPBEL','MSB86BL','RMSPBEL','RMSRPBEL','RMSB86BL'].includes(value))return '6.5.0';
        if(/^(?:SCAN|RSCAN|R2SCAN|MS[012])_[XC]$/.test(value)||/^SREGTM[123]$/.test(value))return '6.4.3';
        if(value==='R2SCAN')return '6.2.0';
        if(value==='SCAN')return '5.4.4';
    }
}
function reviewMetaGga(tags,version,warnings,notes,cite,enabled){
    const names=[tags.get('METAGGA')?.toUpperCase(),...(tags.get('XC')?.toUpperCase().split(/\s+/)??[])];
    const potential=names.find(name=>name==='MBJ'||name==='LMBJ');
    const tau=potential||names.find(requiresTau);
    const version660=version==='6.6.0';
    const laplacian=names.some(name=>['SCANL','RSCANL','R2SCANL','OFR2','SREGTM2L'].includes(name));
    if(!tau&&!laplacian)return;
    cite('METAGGA');
    if(version660&&tags.get('ISPIN')==='2'&&!potential){
        cite('Known_issues');cite('Changelog#6.6.1');
        warnings.push('metaSpinForce');
        notes.push('VASP 6.6.0 known issue 94: ISPIN = 2 meta-GGA forces are incorrect. Use a verified fixed build (6.6.1) for forces, dynamics and relaxation.');
    }
    if(names.includes('SREGTM2L')&&versionNumber(version)>=versionNumber('6.4.3')){
        cite('Known_issues');
        warnings.push('sregDerivative');
        notes.push('Check VASP known issue 108 on the SREGTM2L functional derivative before interpreting results.');
    }
    if(!tau)return;
    const subject=(names[0]===tau?'METAGGA':'XC')+' · '+tau;
    if(potential){
        if(num(tags.get('IBRION'))!==-1)featureError('metaForce',subject,'extra');
        warnings.push('metaEnergy');
        notes.push(potential+' is a potential-only method. Use fixed-geometry electronic properties only. Do not use the total energy or forces.');
    }
    // The DOS preset can use ICHARG=1 as an SCF seed. Only a fixed-density
    // calculation needs the converged kinetic-energy density from the start.
    const fixed=tags.get('ICHARG')==='11';
    const supportsTau=versionNumber(version)>=versionNumber('6.6.0');
    if(fixed&&!supportsTau)featureError('metaBands',subject+' / ICHARG = 11 ('+version+')','extra');
    cite('Band-structure_calculation_using_DFT');
    if(supportsTau){
        cite('TAUCAR');cite('Restart_and_output_files_cheat_sheet');
        if(fixed){
            warnings.push('tauBands');
            notes.push('ICHARG = 11 with '+tau+' requires matching CHGCAR and TAUCAR from the same converged regular-mesh SCF run. Verify the reciprocal path and LMAXMIX. A vaspwave.h5 file alone cannot supply the fixed density. Neither input was checked or bundled.');
        }else if(!enabled('LHFCALC')){
            if(tags.get('ICHARG')==='1')notes.push('ICHARG = 1 uses matching TAUCAR if present. Without it the kinetic-energy density is initialized empty and updated during SCF.');
            notes.push('For a later fixed-density '+tau+' band path, save CHGCAR and TAUCAR together in a converged static SCF run with LCHARG = T, LTAU = T and LH5 = F. Keep both legacy files.');
        }
    }else notes.push('Before VASP 6.6.0 use a regular k mesh for '+tau+' bands. A line-only path with ICHARG = 11 lacks the required kinetic-energy density.');
    return {tauDependent:true,...(potential?{potentialOnly:true}:{})};
}
// Only combinations visible in this INCAR. A target profile does not establish
// the patch level, executable flavor or coordination of the actual run.
function reviewKnownIssues(tags,version,warnings,notes,cite,enabled){
    const since=min=>versionNumber(version)>=versionNumber(min);
    const warn=(key,id,detail)=>{
        cite('Known_issues');
        warnings.push(key);
        notes.push('VASP known issue '+id+': '+detail);
    };
    if(version==='6.6.0'&&tags.get('ISPIN')==='2'&&num(tags.get('LORBIT'))>=11&&
        (enabled('LKPOINTS_OPT')||(!tags.has('LKPOINTS_OPT')&&tags.has('KSPACING_OPT')))){
        cite('Changelog#6.6.1');
        warn('spinOptDos',69,'Check the second spin channel in vaspout.h5 for KPOINTS_OPT and LORBIT >= 11. Fixed in 6.6.1.');
    }
    if(since('6.1.0')&&enabled('LVHAR')&&(enabled('LOPTICS')||enabled('LVEL')))
        warn('hartreeOptics',118,'Optical properties can be incorrect with LVHAR. Write the Hartree potential separately and disable LVHAR in the optics run.');
    if(enabled('LEPSILON')||enabled('LCALCEPS'))
        warn('clampedPiezo',119,'Check the sign of the PAW contribution before using the clamped-ion piezoelectric tensor. This warning concerns that tensor only.');
    if(since('6.6.1')&&[11,12].includes(num(tags.get('IVDW'))))
        warn('d3Coordination',127,'For coordination far outside the D3 references, check for jumps in dispersion energy and missing force or stress contributions along the path.');
}
function checkIncar(c,tags,extras,warnings,notes){
    const version=c.version;
    const deps=new Map(),unchecked=[],sources=new Set();
    const cite=key=>sources.add('https://vasp.at/wiki/'+key);
    const requireBuild=(tag,name,status='unknown',source='Precompiler_flags')=>{
        if(status==='no')fail('dependency',tag+' → '+name);
        deps.set(name,status);
        cite(source);
    };
    const enabled=key=>tags.has(key)&&logical(key,tags.get(key));
    for(const [key,v] of tags){
        let min=introduced.get(key),page=key,feature=key,lib;
        // The version gate checks XC availability, not every term and weight.
        if(key==='XC'){
            unchecked.push(key);
            for(const term of v.toUpperCase().split(/\s+/)){
                const minimum=xcMinimum('METAGGA',term)||xcMinimum('GGA',term);
                if(minimum)requireVersion(version,'XC / '+term,minimum);
            }
        }
        if(key==='ISIF' && num(v)===8){min='6.4.1';feature='ISIF=8';}
        if(key==='LORBIT' && num(v)===14){min='6.0.0';feature='LORBIT=14';}
        if(key==='EFERMI' && /^MIDGAP$/i.test(v)){min='6.4.0';feature='EFERMI=MIDGAP';}
        if(key==='ALGO' && /^old\s*(?:very)?fast$/i.test(v)){min='6.0.0';feature='ALGO='+v;}
        if(key.startsWith('ML_') && !min){min='6.3.0';page='ML_LMLFF';unchecked.push(key);}
        if(key==='LKPOINTS_OPT'||key==='KPOINTS_OPT_NKBATCH')page='KPOINTS_OPT';
        if(key==='METAGGA'||key==='GGA'){
            const value=v.toUpperCase();
            if(value==='R2SCAN'&&key==='METAGGA'&&version==='5.4.4'){
                requireBuild('METAGGA=R2SCAN','VASP 5.4.4 patch 4',c.r2scanPatch,'METAGGA');
                continue;
            }
            min=xcMinimum(key,value);
            if(min)feature=key+'='+value;
            if(value==='LIBXC')lib='Libxc';
            if(key==='GGA'&&value==='BF')lib='libbeef';
        }
        if(key==='IVDW'){
            const value=integer(v,key,0);
            if(!dispersion.has(value))fail('invalidOption',key);
            [min,lib]=dispersion.get(value);
            feature='IVDW='+value;
        }
        if(min){
            requireVersion(version,feature,min);
            cite(page);
            if(key==='LVACPOTAV')cite('Changelog#6.4.3');
            if(key==='LTAU')cite('Changelog#6.6.0');
        }
        if(['INCAR','POSCAR','POTCAR','KPOINTS','KPOINTS_OPT','CHGCAR','TAUCAR','WAVECAR','TMPCAR'].includes(key))fail('fileTag',key);
        if(key==='LWAVEH5'&&versionNumber(version)>=versionNumber('6.4.3')){
            cite('LWAVEH5');
            warnings.push('waveH5Ignored');
            notes.push('LWAVEH5 is ignored from VASP 6.4.3. Use LWAVE to request wavefunctions and LH5 to choose the output format.');
            continue;
        }
        if(lib)requireBuild(feature,lib);
        if(key==='LIBXC1'||key==='LIBXC2'||(key==='XC'&&/\bLIBXC/i.test(v)))requireBuild(key,'Libxc');
        if(key==='LPARDH5'&&enabled('LPARD')&&logical(key,v)){
            requireVersion(version,key,'6.5.0');
            requireBuild(key,'HDF5',c.hdf5,'LPARDH5');
            continue;
        }
        if(checkedBools.has(key)){
            if(!logical(key,v))continue;
            // LH5/LCHARGH5 are documented from 6.0; -DVASP_HDF5 from 6.2.
            if(key==='LH5'||key==='LCHARGH5')requireBuild(key,'HDF5',c.hdf5);
            if(key==='LWANNIER90'||key==='LWANNIER90_RUN'||key==='LWRITE_UNK'){
                cite('LWANNIER90');requireBuild(key,'Wannier90',c.wannier90);
            }
        }else if(key==='WANNIER90_WIN')requireBuild(key,'Wannier90',c.wannier90);
        else if(key==='KPOINTS_OPT_MODE')integer(v,key,0,2);
        else if(key==='KSPACING_OPT')scalar(v,key);
        else if(key==='EMIN'||key==='EMAX')cite(key);
        else if(key==='NEDOS'){
            if(extras.has(key))integer(v,key,2,100000);
            if(extras.has(key)||tags.has('EMIN')||tags.has('EMAX'))cite(key);
        }
        else if(key==='SIGMA'&&extras.has(key))scalar(v,key);
        else if(['NBANDS','NCORE','NPAR','KPAR','KPOINTS_OPT_NKBATCH'].includes(key))integer(v,key);
        else if(key==='NELMIN')integer(v,key,1,num(tags.get('NELM')));
        else if(key==='IVDW_NL')option(key,[1,2],num(v));
        else if(key==='LDAUTYPE')option(key,[1,2,3,4],num(v));
        else if(extras.has(key)&&!min&&!['IVDW','LDAUL','LDAUU','LDAUJ'].includes(key)
            && !(key==='ALGO'&&methods.some(a=>a.toUpperCase()===v.toUpperCase())))unchecked.push(key);
    }
    if(enabled('LHFCALC')){
        if(c.job==='bands')featureError('hybrid','LHFCALC','extra');
        if(tags.has('METAGGA')&&!/^NONE$/i.test(tags.get('METAGGA'))){
            requireVersion(version,'LHFCALC + METAGGA','6.4.0');cite('METAGGA');
        }
        if(/^(?:old\s*)?veryfast$/i.test(tags.get('ALGO')))fail('dependency','LHFCALC + ALGO=VeryFast');
    }
    const meta=enabled('LPARD')?undefined:reviewMetaGga(tags,version,warnings,notes,cite,enabled);
    if(!enabled('LPARD')){
        if(c.job==='bands'&&!meta?.tauDependent)warnings.push('charge');
        if(enabled('LH5')||enabled('LCHARGH5'))cite('Restart_and_output_files_cheat_sheet');
        if(num(tags.get('ISTART'))>0&&waveRestartFile(version,enabled('LH5'))==='vaspwave.h5'){
            notes.push('Check the startup log for vaspwave.h5, group /wave. Density in /charge cannot replace a required CHGCAR.');
        }
        reviewKnownIssues(tags,version,warnings,notes,cite,enabled);
        if(enabled('LHFCALC')){
            cite('Band-structure_calculation_using_hybrid_functionals');
            notes.push('Hybrid bands require a regular k mesh with zero-weight path points or a supported KPOINTS_OPT workflow. Do not use ICHARG = 11.');
        }
        if(tags.get('IBRION')==='0'&&(enabled('LCHARG')||enabled('LCHARGH5'))){
            cite('CHGCAR');
            notes.push('MD charge density is extrapolated for the next step (CONTCAR). For bands, first converge a static regular-mesh SCF calculation on the chosen frame.');
        }
    }
    if(enabled('LDAU')){
        if(['LDAUL','LDAUU','LDAUJ'].some(k=>!tags.has(k)))fail('plusU','LDAU');
        if(c.job==='bands'){
            const l=Math.max(...tags.get('LDAUL').split(/\s+/).map(num));
            if(l>=2&&num(tags.get('LMAXMIX'))<2*l)fail('dependency','LMAXMIX ≥ '+(2*l)+' (LDAU)');
        }
    }
    if(tags.has('ML_MODE')&&!enabled('ML_LMLFF'))fail('dependency','ML_MODE → ML_LMLFF');
    if((enabled('LKPOINTS_OPT')||tags.has('KSPACING_OPT'))&&c.job==='bands')fail('dependency','KPOINTS_OPT → regular KPOINTS');
    if(deps.get('HDF5')==='unknown')warnings.push('unverifiedHdf5');
    if(deps.get('Wannier90')==='unknown')warnings.push('unverifiedWannier90');
    const dependencies=Array.from(deps,([name,status])=>({name,status}));
    if(unchecked.length||dependencies.some(d=>d.status==='unknown'&&!['HDF5','Wannier90'].includes(d.name)))warnings.push('uncheckedTags');
    return {version,unchecked,dependencies,sources:[...sources],...meta};
}

export function vaspDefaults(job='static'){
    option('job',vaspJobs,job);
    const md=job==='nvt'||job==='nve',phonon=job==='phonon',elec=job==='bands'||job==='dos';
    return {job,system:'Structure',precision:12,encut:520,prec:'Accurate',ediff:phonon?1e-8:1e-6,nelm:100,
        smear:0,sigma:.05,spin:1,mag:{},projection:elec,writeCharge:!md && !elec && !phonon,writeWave:false,
        nsw:md?1000:100,force:.02,pressure:0,dt:1,temperature:300,displacement:.015,...vaspMdDefaults,
        lmax:4,nedos:2001,dosWindow:'auto',emin:'',emax:'',style:'Gamma',meshMode:md?'manual':'spacing',spacing:elec?.15:.23,mesh:[1,1,1],
        path:'',perLine:40,additional:'',threeD:false,version:'5.4.4',hdf5:'unknown',wannier90:'unknown',r2scanPatch:'unknown',
        algo:'auto',isif:'auto',ivdw:'auto',lasph:false,addgrid:false,
        symmetry:'auto',symprec:'',phononMethod:'auto',phononNfree:'auto',
        plusU:false,uTable:{},uMix:'auto',dipoleAxis:'off',dipoleX:.5,dipoleY:.5,dipoleZ:.5,restart:'auto',
        locpot:'off',aecharge:false,elf:false,optics:false,optBands:'',optShift:.1,optNedos:2000,
        partialCharge:false,parchgBands:'',splitBands:false,waveMatched:false,dfpt:false,bulkGap:false,
        meshShift:false,shiftA:'0',shiftB:'0',shiftC:'0',nativeBulk:false,nativeSpacing:elec?.15:.23,nativeGamma:true,
        weightedK:'',fixedSpin:false,fixedMoment:'0',spinorMode:'off',spinorBinary:false,spinorPaw:false,
        spinorAxis:'0 0 1',spinorMoments:'',hse06:false,
        npt:false,nptBuild:false,nptBulk:false,nptGamma:'',nptLattice:'1',nptMass:'1000',nptPressure:'0',
        pairMode:'off',berryGap:false,berryOrder:false,berryReference:'',berryFrom:'Reference phase',berryTo:'Target phase',
        strainAxis:'xx',strainPercent:'0.5'};
}
export function speciesPlan(frame){
    const map=new Map();
    for(const [i,a] of frame.atoms.entries()){
        if(!map.has(a.element))map.set(a.element,[]);
        map.get(a.element).push(i);
    }
    return [...map].map(([element,indices])=>({element,indices,count:indices.length}));
}
function flagsFor(movable,cell,basis,index,target){
    if(movable===undefined || basis===target)return movable;
    if(!Array.isArray(movable) || movable.length!==3 || !movable.every(truth))fail('flags',index+1);
    if(movable.every(x=>x===movable[0]))return movable;
    // IBRION=5 interprets POSCAR flags as Cartesian Hessian components, even
    // for Direct coordinates. The lattice free subspace must lie exactly
    // along a subset of Cartesian axes to express it without changing it.
    if(target==='cartesian'){
        const axes=[0,1,2].map(k=>cell.some((v,i)=>movable[i]&&Math.abs(v[k])>1e-10*Math.hypot(...v)));
        if(axes.filter(Boolean).length!==movable.filter(Boolean).length)fail('phononAxes',index+1);
        return axes;
    }
    // A Cartesian free subspace can be represented by direct flags only
    // if enough independent lattice vectors lie wholly inside it.
    const flags=cell.map(v=>v.every((x,k)=>movable[k] || Math.abs(x)<=1e-10*Math.hypot(...v)));
    if(flags.filter(Boolean).length!==movable.filter(Boolean).length)fail('basis',index+1);
    return flags;
}
export function prepareVaspFrame(frame,basis='lattice',threeD=false,target='lattice'){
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
        return {...atom,position:atom.position.map((v,k)=>v-origin[k]),movable:flagsFor(atom.movable,cell,basis,i,target)};
    });
    const groups=speciesPlan(frame);
    if(groups.flatMap(g=>g.indices).some((v,i)=>v!==i))warnings.push('grouped');
    if(frame.unreadVelocity||atoms.some(a=>a.velocity || a.velocities || a.cp2kVelocity))warnings.push('velocity');
    if(atoms.some(a=>a.charge!=null || a.moment!=null))warnings.push('attributes');
    if(basis!==target && atoms.some(a=>a.movable?.some(v=>v) && a.movable.some(v=>!v)))
        warnings.push(target==='cartesian'?'phononMapped':'mapped');
    const fixed=atoms.filter(a=>a.movable?.some(v=>!v)).length;
    return {prepared:{...frame,units:'angstrom',atoms,cell,origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true]},groups,warnings,fixed};
}

export function meshBySpacing(cell,spacing){
    const step=scalar(spacing,'Δk');
    // Reciprocal vectors include 2π. Never infer a zero grid from a vacuum dimension.
    const norms=coordinateTransform(cell).fractionalReach(2*Math.PI);
    return norms.map(length=>integer(Math.max(1,Math.ceil(length/step-1e-10)),'k',1,999));
}
const shiftFields=['shiftA','shiftB','shiftC'];
export const vaspMeshShiftJobs=Object.freeze(['static','relax','cell','dos']);
export const vaspNativeMeshJobs=Object.freeze(['static','relax','dos']);
const shiftDecimal=/^[+-]?(?:\d{1,4}(?:\.\d{0,12})?|\.\d{1,12})$/;
const periodicAxis=(frame,i)=>frame.pbc?.[i]===true&&isInputTaskAxisKnown(frame,i);
export const vaspNativeMeshFrame=frame=>frame?.pbc?.length===3 && [0,1,2].every(i=>periodicAxis(frame,i));
function manualMeshShift(c,mesh,frame){
    return shiftFields.map((field,i)=>{
        const raw=c[field],value=typeof raw==='number'||typeof raw==='string'?String(raw).trim():'';
        const n=shiftDecimal.test(value)?Number(value):NaN;
        if(!Number.isFinite(n)||Math.abs(n)>.5)
            featureError('meshShiftValue','s'+(i+1),field);
        // Use the source boundary, not the optionally promoted POSCAR.
        if(n!==0&&(mesh[i]===1||!periodicAxis(frame,i)))
            featureError('meshShiftAxis','s'+(i+1),field);
        return n===0?'0':n.toFixed(12).replace(/0+$/,'').replace(/\.$/,'');
    });
}
function kpoints(c,cell,sourceFrame){
    if(c.meshShift&&(!vaspMeshShiftJobs.includes(c.job)||c.meshMode!=='manual'))
        featureError('meshShiftTask','KPOINTS',vaspMeshShiftJobs.includes(c.job)?'meshMode':'job');
    if(c.meshMode==='weighted')return vaspWeightedKpoints(c,sourceFrame);
    if(c.meshMode==='native'){
        if(!vaspNativeMeshJobs.includes(c.job))
            featureError('nativeTask','KSPACING','job');
        if(!c.nativeBulk)featureError('nativeBulk','KSPACING','nativeBulk');
        const spacingValue=strictNumeric(c.nativeSpacing);
        if(!(spacingValue>0 && spacingValue<=10))featureError('nativeSpacing','KSPACING','nativeSpacing');
        const spacing=clean(spacingValue);
        // VASP, not Workbench, constructs the sampling points. No old spacing
        // bias/round-down adjustment: closely spaced floating-point boundaries
        // and the precision of the final POSCAR can affect the actual result.
        const mesh=coordinateTransform(cell).fractionalReach(2*Math.PI)
            .map(length=>Math.max(1,Math.ceil(length/Number(spacing))));
        if(mesh.some(n=>!Number.isSafeInteger(n)||n>999))
            featureError('nativeSpacing','KSPACING','nativeSpacing');
        return {mode:'native',text:null,mesh,points:mesh.reduce((a,b)=>a*b,1),estimated:true,
            native:{spacing,gamma:c.nativeGamma}};
    }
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
    const explicitShift=c.meshShift?manualMeshShift(c,mesh,sourceFrame):null;
    return {text:['Regular mesh','0',style,mesh.join(' '),explicitShift?.join(' ')||'0 0 0',''].join('\n'),
        mesh,points:mesh.reduce((a,b)=>a*b,1),...(explicitShift?{explicitShift}:{})};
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
        const en=num(/\bENMAX[ \t]*=[ \t]*([^;\r\n]+)/i.exec(block)?.[1]);
        if(titles.length!==1 || !symbol || vr && vr!==symbol || !(en>0 && Number.isFinite(en)) ||
            !/^[\w.-]+$/.test(name[1]) || !/^[\w.-]+$/.test(name[0]))fail('potcar',i+1);
        return {element:symbol,potential:name[1],family:name[0],enmax:en};
    });
}
export function reviewPotentials(groups,metadata,cellJob=false){
    if(metadata==null||Array.isArray(metadata)&&!metadata.length)return {checked:false};
    // buildVaspProject is also a public entry point. Do not rely on the view
    // having called potcarInfo before serializing these fields into the ZIP.
    if(!Array.isArray(metadata)||metadata.some(p=>!p||!Number.isFinite(p.enmax)||p.enmax<=0||
        ![p.potential,p.family].every(s=>typeof s==='string'&&/^[\w.-]{1,128}$/.test(s)) ||
        typeof p.element!=='string'||!/^[A-Z][a-z]?$/.test(p.element) ||
        /^([A-Z][a-z]?)(?:[_\d.]|$)/.exec(p.potential)?.[1]!==p.element))fail('potcar');
    const expected=groups.map(g=>g.element).join(' '),actual=metadata.map(p=>p.element).join(' ');
    if(actual!==expected)fail('order',actual+' ≠ '+expected);
    if(new Set(metadata.map(p=>p.family)).size!==1)fail('family');
    const maximum=Math.max(...metadata.map(p=>p.enmax));
    return {checked:true,maximum,suggested:Math.ceil(maximum*(cellJob?1.3:1)),family:metadata[0].family};
}
function extraTags(text,add,groups,version){
    if(typeof text!=='string'||text.length>24000||/[\u2028\u2029]/.test(text))fail('extra');
    for(const line of String(text).split(/\r?\n/)){
        const raw=line.split(/[#!]/)[0].trim();
        if(!raw)continue;
        const m=/^([A-Za-z][\w]{0,48})\s*=\s*([^\x00-\x1f;=\\]+)$/.exec(raw);
        if(!m || m[2].length>1024)fail('extra');
        const k=m[1].toUpperCase(),v=m[2].trim();
        if(!v||/"/.test(v))fail('extra',k);
        if(['IVDW','IVDW_NL','NEDOS','NBANDS','NCORE','NPAR','KPAR','NELMIN','LDAUTYPE','LORBIT','KPOINTS_OPT_MODE','KPOINTS_OPT_NKBATCH'].includes(k)
            && !/^[+-]?\d+$/.test(v))fail('integer',k);
        if(k==='ISIF'&&num(v)===8)requireVersion(version,'ISIF=8','6.4.1');
        if(['KSPACING','KGAMMA','LNONCOLLINEAR','LSORBIT','MAGMOM','ISPIN','IMAGES','QSPIRAL','SAXIS','MDALGO',
            'ICHARG','IBRION','ISIF','PSTRESS','NSW','ISMEAR','POTIM'].includes(k))fail('reserved',k);
        if(k==='ISTART'&&(!/^[+-]?\d+$/.test(v)||![0,1,2,3].includes(num(v))))
            featureError('restartTag','ISTART = 0 / 1 / 2 / 3','extra');
        if(['LDAUL','LDAUU','LDAUJ'].includes(k)){
            const parts=v.split(/\s+/);
            if(parts.length!==groups.length || parts.some(x=>!Number.isFinite(num(x))) ||
                k==='LDAUL' && parts.some(x=>![-1,0,1,2,3].includes(num(x))))fail('plusU',k);
        }
        add(k,v);
    }
}

// Energy bounds are signed, absolute INCAR energies (eV), not offsets from EF.
// Keep the full round-trip representation: the normal 12-digit formatter
// could turn a narrow but increasing interval into two equal endpoints.
function strictNumeric(raw){
    const value=typeof raw==='string'||typeof raw==='number'?num(raw):NaN;
    // Reject array coercion and non-zero literals silently underflowing to zero.
    return value===0 && /[1-9]/.test(String(raw).split(/[eEdD]/)[0])?NaN:value;
}
function dosBound(raw,key,issue){
    const value=strictNumeric(raw);
    if(!Number.isFinite(value))fail(issue,key);
    return value;
}
function dosSettings(c,add){
    if(typeof c.nedos!=='number'&&typeof c.nedos!=='string')fail('integer','NEDOS');
    add('NEDOS',integer(c.nedos,'NEDOS',2,100000));
    if(option('dosWindow',['auto','manual'],c.dosWindow)==='manual'){
        add('EMIN',String(dosBound(c.emin,'EMIN','number')));
        add('EMAX',String(dosBound(c.emax,'EMAX','number')));
    }
}
function reviewDos(c,tags,warnings){
    const manual=c.job==='dos'&&c.dosWindow==='manual';
    const read=key=>tags.has(key)?dosBound(tags.get(key),key,'extra'):null;
    const emin=read('EMIN'),emax=read('EMAX');
    const nedos=num(tags.get('NEDOS'));
    const reversed=emin!==null&&emax!==null&&emin>emax;
    let step=null;
    if(reversed&&!manual){
        // https://vasp.at/wiki/EMIN documents this special raw INCAR convention.
        // Keep the user's tags; never swap them or predict a negative spacing.
        warnings.push('dosReversed');
    }else if(emin!==null&&emax!==null){
        const span=emax-emin;
        if(!(span>0&&Number.isFinite(span)))fail(manual?'dosOrder':'extra','EMAX');
        if(c.job==='dos'){
            // Nominal endpoint-inclusive estimate only. DOSCAR rows are authoritative.
            step=span/(nedos-1);
            if(!(step>0)||emin+step===emin||emax-step===emax)fail(manual?'dosOrder':'extra','EMAX');
            const sigma=num(tags.get('SIGMA'));
            if(num(tags.get('ISMEAR'))!==-5&&step>sigma*(1+1e-12))warnings.push('dosCoarse');
        }
    }
    if(c.job!=='dos')return null;
    const source=manual?'manual':emin!==null||emax!==null?'additional':'auto';
    return {source,nedos,emin,emax,step,reversed};
}

// Only opt-in controls may add to existing presets. In particular, a preset's
// ICHARG=11 and LMAXMIX for band paths must remain authoritative.
export const vaspFeatureJobs={
    symmetry:['static','relax','cell'],
    properties:['static','dos'],
    dipole:['static','relax','dos'],
    restart:['static','relax','cell','dos']
};
const electronicSeeds=new Map([
    ['fresh',[0,2]],['charge',[0,1]],['wave',[1,0]],['both',[1,1]],['basis',[2,0]]
]);
function featureError(issue,subject,field){
    throw Object.assign(Error(issue),{issue,subject,field});
}
// Validate a literal INCAR array without expanding n*value repetitions
// or changing band order, energy signs or Fortran exponents.
function partialArray(tags,key){
    const energy=key==='EINT',issue=energy?'partialInterval':'partialIndex';
    const text=tags.get(key);
    if(/(?:^|,)\s*(?:,|$)/.test(text))featureError(issue,key,'extra');
    let count=0;
    for(const entry of text.split(/[\s,]+/)){
        const match=/^(?:(\d+)\*)?([^*]+)$/.exec(entry);
        if(!match)featureError(issue,key,'extra');
        const copies=Number(match[1]??1),value=num(match[2]);
        count+=copies;
        if(!Number.isSafeInteger(count)||copies<1||!Number.isFinite(value))featureError(issue,key,'extra');
        if(energy){
            if(count>2)featureError(issue,key,'extra');
        }else{
            if(!/^\+?\d+$/.test(match[2])||!Number.isSafeInteger(value)||value<1)featureError(issue,key,'extra');
            if(key==='IBAND'&&value>num(tags.get('NBANDS')))featureError('parchgLimit',key,'extra');
        }
    }
}

// Extra tags are shared across tasks. LPARD selects postprocessing and
// bypasses minimization, so never carry it into a different calculation.
function manualPartialOutput(c,variant,tags,notes,sources){
    if(!tags.has('LPARD')||c.partialCharge||c.dfpt)return;
    const enabled=k=>tags.has(k)&&logical(k,tags.get(k));
    if(!enabled('LPARD'))return;
    if(c.job!=='static'||variant==='berry'||variant==='strain')featureError('manualPartialTask','LPARD','extra');
    const conflict=c.optics?'LOPTICS':c.projection?'LORBIT':c.aecharge?'LAECHG':c.elf?'LELF':
        c.locpot!=='off'?'LOCPOT':['LOPTICS','LEPSILON','LAECHG','LELF','LVHAR','LVTOT'].find(enabled);
    if(conflict)featureError('responseConflict','LPARD / '+conflict,'extra');
    const mode=num(tags.get('NBMOD'));
    if(tags.has('NBMOD')&&(!/^[+-]?\d+$/.test(tags.get('NBMOD'))||!Number.isSafeInteger(mode)||mode< -3))
        featureError('partialMode','NBMOD','extra');
    if(!tags.has('IBAND')){
        if(mode>0)featureError('partialMissingBands','IBAND','extra');
        if((mode===-2||mode===-3)&&!tags.has('EINT'))featureError('partialInterval','EINT','extra');
    }
    for(const key of ['IBAND','EINT','KPUSE'])if(tags.has(key)){
        partialArray(tags,key);
        sources.add('https://vasp.at/wiki/'+key);
    }
    if(tags.has('KPUSE'))notes.push('KPUSE resets k-point weights to one. Verify the k points and symmetry of both runs, usually with ISYM = -1.');
    sources.add('https://vasp.at/wiki/LPARD');
    sources.add('https://vasp.at/wiki/NBMOD');
    notes.push('LPARD selects postprocessing only. Supply a matching converged WAVECAR in a separate directory. No SCF or ionic minimization is performed.');
    // Without a band or energy selection NBMOD defaults to -1. This
    // valence-only CHGCAR also takes precedence over LPARDH5.
    if(!tags.has('IBAND')&&(tags.has('NBMOD')?mode===-1:!tags.has('EINT')))return 'CHGCAR';
    if(enabled('LPARDH5'))return 'vaspout.h5';
    return enabled('LSEPB')||enabled('LSEPK')?'PARCHG.*.*':'PARCHG';
}

// Deliberately narrow presets, not declarations that VASP itself forbids
// every other combination.
const partialSelectionTags=['LPARD','IBAND','NBMOD','EINT','KPUSE','LSEPB','LSEPK','LPARDH5'];
const responseTags=['LEPSILON','LCALCEPS','LRPA','LPEAD','LNABLA','LOPTICS','LSPECTRAL'];
const dfptExtras=new Set(['GGA','ALGO','LASPH','ADDGRID','ISYM','SYMPREC','NELMIN','NWRITE','KPAR','NCORE']);
function addResponseOptions(c,tags,extras,add,warnings){
    if(!c.partialCharge&&!c.dfpt)return null;
    const key=c.partialCharge?'LPARD':'LEPSILON';
    if(c.job!=='static')featureError('responseTask',key,'job');
    if(c.partialCharge&&c.dfpt)featureError('responseConflict','LPARD / LEPSILON','dfpt');
    if(c.optics)featureError('responseConflict',key+' / LOPTICS','optics');
    const any=(keys)=>keys.find(k=>extras.has(k));
    const explicit=any([...partialSelectionTags,...responseTags,'ISTART']);
    if(explicit)featureError('responseExtra',explicit,'extra');
    if(c.restart!=='auto')featureError('responseSeed',key+' / ISTART','restart');
    if(c.partialCharge){
        const otherOutput=any(['LH5','LCHARGH5','LWAVEH5','LKPOINTS_OPT','KSPACING_OPT',
            'LORBIT','LELF','LAECHG','LVTOT','LVHAR']);
        if(otherOutput)featureError('responseExtra',otherOutput,'extra');
        if(c.aecharge||c.elf||c.locpot!=='off'||c.projection){
            const field=c.aecharge?'aecharge':c.elf?'elf':c.locpot!=='off'?'locpot':'projection';
            featureError('responseConflict','LPARD / '+{aecharge:'LAECHG',elf:'LELF',locpot:'LOCPOT',projection:'LORBIT'}[field],field);
        }
        if(typeof c.parchgBands!=='string'||c.parchgBands.length>2048)
            featureError('parchgBands','IBAND','parchgBands');
        const raw=c.parchgBands.trim(),valid=/^\d+(?:(?:\s+|\s*,\s*)\d+)*$/.test(raw);
        const bands=valid?raw.split(/[\s,]+/).map(Number):[];
        // Four-digit names are portable in the 5.4.4 legacy PARCHG format.
        if(!bands.length||bands.length>256||new Set(bands).size!==bands.length||
            bands.some(b=>!Number.isSafeInteger(b)||b<1||b>9999))
            featureError('parchgBands','IBAND','parchgBands');
        if(tags.has('NBANDS')&&bands.some(b=>b>num(tags.get('NBANDS'))))
            featureError('parchgLimit','IBAND / NBANDS','parchgBands');
        if(!c.waveMatched)featureError('waveMatched','WAVECAR','waveMatched');
        add('ISTART',1);add('ICHARG',0);
        add('LPARD',flag(true));add('IBAND',bands.join(' '));add('LSEPB',flag(c.splitBands));add('LSEPK',flag(false));
        return {kind:'parchg',bands,split:c.splitBands,sources:['LPARD','IBAND','LSEPB','PARCHG','WAVECAR','Partial_charge_densities_and_STM_simulations'],
            notes:['PARCHG postprocessing only: supply a copy of the converged legacy WAVECAR in a separate run directory. The user confirmed a match; Workbench did not read or verify it.',
                'Match the converged source POSCAR (including atom order and precision), POTCAR, KPOINTS and irreducible k points, ENCUT, ISYM, ISPIN, band count, and executable flavor. Inspect source OUTCAR or EIGENVAL for the selected one-based indices.',
                'LPARD uses the selected bands over all k points. No energy window or k-point partition is generated; the output is '+(c.splitBands?'one PARCHG.<band>.ALLK per band.':'one combined PARCHG.'),
                'For spin-polarized runs the grids contain total and magnetization densities, not individual spin-band files. Keep the source run intact.']};
    }
    if(num(tags.get('ISPIN'))!==1)featureError('dfptSpin','ISPIN = 1','spin');
    if(num(tags.get('ISMEAR'))!==0)featureError('dfptSmear','ISMEAR = 0','smear');
    if(warnings.includes('newBoundary'))featureError('bulkGap','LEPSILON','dfpt');
    if(!c.bulkGap)featureError('bulkGap','LEPSILON','bulkGap');
    if(c.plusU||c.dipoleAxis!=='off'||c.aecharge||c.elf||c.locpot!=='off')
        featureError('responseConflict','LEPSILON / '+(c.plusU?'LDAU':c.dipoleAxis!=='off'?'LDIPOL':c.aecharge?'LAECHG':c.elf?'LELF':'LOCPOT'),
            c.plusU?'plusU':c.dipoleAxis!=='off'?'dipoleAxis':c.aecharge?'aecharge':c.elf?'elf':'locpot');
    const unreviewed=[...extras].find(k=>!dfptExtras.has(k));
    if(unreviewed)featureError('dfptExtra',unreviewed,'extra');
    if(tags.has('GGA')&&!/^(?:PE|PS)$/i.test(tags.get('GGA')))featureError('dfptFunctional','GGA','extra');
    if(tags.has('IVDW')&&num(tags.get('IVDW'))!==0)featureError('dfptFunctional','IVDW','ivdw');
    if(tags.has('ALGO')&&!/^Normal$/i.test(tags.get('ALGO')))
        featureError('dfptAlgorithm','ALGO = Normal',extras.has('ALGO')?'extra':'algo');
    const symmetry=c.symmetry==='auto'?tags.get('ISYM'):c.symmetry;
    if(symmetry!=null&&![1,2].includes(strictNumeric(symmetry)))
        featureError('dfptSymmetry','ISYM = 1 / 2',c.symmetry==='auto'?'extra':'symmetry');
    for(const k of ['NCORE','KPAR'])if(tags.has(k)&&num(tags.get(k))!==1)featureError('dfptParallel',k+' = 1','extra');
    add('ISTART',0);add('ICHARG',2);
    add('LEPSILON',flag(true));add('LRPA',flag(false));
    return {kind:'dfpt',sources:['LEPSILON','LRPA','Electric_field_response_from_density-functional-perturbation_theory',
        'https://vasp.at/tutorials/latest/phonon/part2/','https://vasp.at/forum/viewtopic.php?p=29753#p29753'],
        notes:['DFPT electric-field response for a verified gapped, nonmagnetic, neutral periodic bulk system, with compatible semilocal PAW potentials. The user confirmed these conditions; no band gap or convergence was computed here.',
            'LEPSILON = .TRUE. and LRPA = .FALSE.: look for the macroscopic ion-clamped static dielectric tensor with DFT local fields (dimensionless), Born effective charge tensors (in e), and the electronic piezoelectric tensor where applicable in OUTCAR.',
            'No ionic contribution, phonons, or frequency-dependent LOPTICS spectrum. Do not inflate empty bands for this Sternheimer calculation. Converge sampling, cutoff, occupations and electronic residuals.',
            'MgO starting example only: Gamma 6 6 6 with SIGMA = 0.05 eV and EDIFF = 1E-8 eV; compare denser meshes and recheck the gap for your actual system.']};
}
function addHubbard(c,groups,add,notes){
    // Dudarev: input one effective U-J per species, write J=0; never guess U
    // from the element or reorder the rows by the user's table insertion order.
    const table=c.uTable,valid=table&&typeof table==='object'&&!Array.isArray(table);
    if(!valid||Object.keys(table).length!==groups.length)featureError('plusUTable','LDAU','plusU');
    const levels=[],strengths=[];
    for(const [i,{element}] of groups.entries()){
        const entry=Object.hasOwn(table,element)?table[element]:null;
        const l=strictNumeric(entry?.l);
        if(![-1,0,1,2,3].includes(l))featureError('plusUTable','LDAUL · '+element,'uL'+i);
        levels.push(l);
        if(l===-1){strengths.push(0);continue;}
        const u=strictNumeric(entry.u);
        if(!Number.isFinite(u)||u<=0||u>1e9)
            featureError('uStrength','Ueff · '+element,'uValue'+i);
        strengths.push(clean(u));
    }
    if(levels.every(l=>l===-1))featureError('uInactive','LDAUL','uL0');
    const required=Math.max(2,2*Math.max(...levels));
    const mix=c.job==='bands'?strictNumeric(c.lmax):c.uMix==='auto'?required:strictNumeric(c.uMix);
    if(![2,4,6].includes(mix))featureError('invalidOption','LMAXMIX',c.job==='bands'?'lmax':'uMix');
    if(mix<required)featureError('dependency','LMAXMIX ≥ '+required+' (DFT+U)',c.job==='bands'?'lmax':'uMix');
    add('LDAU',flag(true));add('LDAUTYPE',2);
    add('LDAUL',levels.join(' '));add('LDAUU',strengths.join(' '));add('LDAUJ',levels.map(()=>0).join(' '));
    if(c.job!=='bands')add('LMAXMIX',mix);
    notes.push('Dudarev: LDAUU = Ueff (eV), LDAUJ = 0. Verify PAW channels, species order and spin; do not compare total energies across different Ueff.',
        'For density reuse, use compatible U settings and LMAXMIX = '+mix+' also in the source SCF run.');
}
function addSlabCorrection(c,cell,tags,add,notes){
    const axis=strictNumeric(c.dipoleAxis),normal=cell[axis-1];
    if(![1,2,3].includes(axis)||!vaspFeatureJobs.dipole.includes(c.job))featureError('invalidOption','LDIPOL','dipoleAxis');
    if(tags.has('NELECT')||tags.has('LMONO'))
        featureError('slabCharge',tags.has('NELECT')?'NELECT':'LMONO','extra');
    if(cell.some((v,i)=>i!==axis-1&&Math.abs(dot(v,normal))>1e-8*Math.hypot(...v)*Math.hypot(...normal)))
        featureError('slabAxis','IDIPOL = '+axis,'dipoleAxis');
    const center=['dipoleX','dipoleY','dipoleZ'].map((key,i)=>{
        const value=strictNumeric(c[key]);
        if(!Number.isFinite(value)||value<0||value>=1)
            featureError('slabCenter','DIPOL · '+['a','b','c'][i],key);
        return String(value);
    });
    add('LDIPOL',flag(true));add('IDIPOL',axis);add('DIPOL',center.join(' '));
    notes.push('Neutral slab: confirm vacuum and the DIPOL center in the exported POSCAR basis. Preconverge without LDIPOL and recheck forces.');
}
function addElectronicSeed(c,tags,add,notes){
    const pair=electronicSeeds.get(c.restart);
    if(!pair||!vaspFeatureJobs.restart.includes(c.job)||c.restart==='basis'&&c.job!=='cell')
        featureError('invalidOption','ISTART / ICHARG','restart');
    const [istart,icharg]=pair;
    add('ISTART',istart);add('ICHARG',icharg);
    // Keep the selected tags, but do not suggest an SCF fallback for LPARD.
    if(tags.has('LPARD')&&logical('LPARD',tags.get('LPARD')))return;
    const wave=waveRestartFile(c.version,tags.has('LH5')&&logical('LH5',tags.get('LH5')));
    if(istart)notes.push('Provide a compatible '+wave+'. Check k points, bands and spin. A rejected file can cause a fresh start. Verify OUTCAR.');
    if(istart===2)notes.push('ISTART = 2 keeps the previous plane-wave basis for consistent cell relaxation; the effective cutoff may differ.');
    if(icharg===1){
        notes.push('Provide a matching CHGCAR. Check atom order, PAW potentials, spin and LMAXMIX. This is an SCF seed, not fixed density.');
    }
    if(istart||icharg===1)notes.push('Electronic restart only. Input files are neither read nor included. Verify the files written by the previous run.');
    else notes.push('Fresh electronic start: ISTART = 0, ICHARG = 2. No WAVECAR or CHGCAR seed requested.');
}
function addElectronicOptions(c,groups,cell,tags,extras,add,warnings){
    const notes=[],sources=new Set();
    const refs=(...keys)=>keys.forEach(k=>sources.add('https://vasp.at/wiki/'+k));
    const enabled=k=>tags.has(k)&&logical(k,tags.get(k));
    if(c.plusU){
        addHubbard(c,groups,add,notes);
        refs('LDAUTYPE','LDAUL','LMAXMIX');
    }
    if(c.dipoleAxis!=='off'){
        addSlabCorrection(c,cell,tags,add,notes);
        refs('LDIPOL','IDIPOL','DIPOL','Electrostatic_corrections');
    }
    if(c.restart!=='auto'){
        addElectronicSeed(c,tags,add,notes);
        refs('ISTART','ICHARG');
    }
    if((c.locpot!=='off'||c.aecharge||c.elf||c.optics)&&!vaspFeatureJobs.properties.includes(c.job))
        featureError('invalidOption','LOCPOT / LAECHG / LELF / LOPTICS','job');
    if(c.locpot!=='off'){
        const total=option('LOCPOT',['total','electrostatic'],c.locpot)==='total';
        add(total?'LVTOT':'LVHAR',flag(true));
        notes.push(total?'LOCPOT: local potential including exchange-correlation.':'LOCPOT: ionic + Hartree potential, excluding exchange-correlation.');
        refs('LVTOT','LVHAR');
    }
    if(enabled('LVHAR')&&enabled('LVTOT'))featureError('locpotConflict','LVHAR + LVTOT','extra');
    if(c.aecharge){
        if(!c.writeCharge)featureError('baderCharge','LCHARG','writeCharge');
        if(enabled('LH5')||versionNumber(c.version)<versionNumber('6.5.0')&&enabled('LCHARGH5'))
            featureError('baderH5','LH5 / LCHARGH5','extra');
        add('LAECHG',flag(true));
        notes.push('Bader preparation: check CHGCAR and AECCAR0/1/2. Use AECCAR0 + AECCAR2 (not AECCAR1) as the reference for valence partitioning. Verify fine FFT grid convergence. External analysis not included.');
        refs('LAECHG','CHGCAR');sources.add('https://theory.cm.utexas.edu/henkelman/code/bader/');
    }
    if(c.elf){
        add('LELF',flag(true));
        if(!extras.has('KPAR'))add('KPAR',1);
        // The old NPAR=1 advice is not a general requirement. Use it as a
        // conservative 5.4.4 default only, and respect a single manual choice.
        if(extras.has('NCORE')&&extras.has('NPAR'))featureError('elfSplit','NPAR / NCORE','extra');
        if(c.version==='5.4.4'&&!extras.has('NCORE')&&!extras.has('NPAR'))add('NPAR',1);
        notes.push('ELFCAR: check KPAR = 1, collinear spin channels and FFT resolution. Verify band parallelism against the target binary.');
        refs('LELF','ELFCAR','NPAR');sources.add('https://vasp.at/forum/viewtopic.php?t=20756');
    }
    if(enabled('LELF')&&tags.has('KPAR')&&num(tags.get('KPAR'))!==1)
        featureError('elfGroups','LELF → KPAR = 1','extra');
    if(c.optics){
        add('LOPTICS',flag(true));
        add('NBANDS',integer(strictNumeric(c.optBands),'NBANDS'));
        add('CSHIFT',scalar(strictNumeric(c.optShift),'CSHIFT'));
        if(c.job!=='dos')add('NEDOS',integer(strictNumeric(c.optNedos),'NEDOS',2,100000));
        if(num(tags.get('ISMEAR'))===0&&num(tags.get('SIGMA'))>=num(tags.get('CSHIFT'))*.5)warnings.push('optBroadening');
        notes.push('LOPTICS: inspect the frequency-dependent dielectric response in OUTCAR. Converge empty bands, k points, NEDOS and broadening. This is not an excitonic spectrum.');
        refs('LOPTICS','CSHIFT','NBANDS','NEDOS');
    }
    if(enabled('LOPTICS')&&num(tags.get('ISMEAR'))===-5&&versionNumber(c.version)<versionNumber('6.3.0'))
        featureError('version','LOPTICS + ISMEAR = -5 ≥ 6.3.0 ('+c.version+')','smear');
    return {notes,sources};
}

function addSymmetry(c,tags,add,notes,sources){
    if(c.symmetry==='auto'&&c.symprec==='')return;
    if(!vaspFeatureJobs.symmetry.includes(c.job))featureError('invalidOption','ISYM / SYMPREC','job');
    const custom=c.symmetry!=='auto';
    const value=custom?strictNumeric(c.symmetry):num(tags.get('ISYM'));
    if((custom||tags.has('ISYM'))&&![-1,0,1,2,3].includes(value))
        featureError('symmetryMode','ISYM',custom?'symmetry':'extra');
    if(custom)add('ISYM',value);
    if(c.symprec!==''){
        const tolerance=strictNumeric(c.symprec);
        if(!(tolerance>0&&Number.isFinite(tolerance)))featureError('number','SYMPREC','symprec');
        if(value<=0)featureError('symmetryTolerance','SYMPREC / ISYM','symprec');
        add('SYMPREC',tolerance);
    }
    if(custom&&value<=0&&tags.has('SYMPREC'))
        featureError('symmetryTolerance','SYMPREC / ISYM','extra');
    notes.push('Symmetry controls: check the symmetry reported in OUTCAR against the intended structure, constraints and magnetic order. Retest the k mesh after changing ISYM.');
    sources.add('https://vasp.at/wiki/ISYM');sources.add('https://vasp.at/wiki/SYMPREC');
}
function phononMode(c){
    const extended=c.phononMethod!=='auto'||c.phononNfree!=='auto';
    if(c.job!=='phonon'){
        if(extended)featureError('invalidOption','IBRION / NFREE','job');
        return null;
    }
    const method=c.phononMethod==='auto'?6:strictNumeric(c.phononMethod);
    const nfree=c.phononNfree==='auto'?2:strictNumeric(c.phononNfree);
    if(![5,6].includes(method))featureError('invalidOption','IBRION','phononMethod');
    if(![1,2,4].includes(nfree))featureError('phononStencil','NFREE','phononNfree');
    return {method,nfree,extended};
}
function addPhonon(c,choice,prepared,fixed,add,warnings){
    const {method,nfree,extended}=choice;
    if(method===6&&fixed)featureError('phononFixed','IBRION = 6','phononMethod');
    const directions=prepared.atoms.reduce((n,a)=>n+(a.movable?.filter(Boolean).length??3),0);
    if(!directions)featureError('phononNoDirections','IBRION = 5');
    const raw=extended?strictNumeric(c.displacement):num(c.displacement);
    if(!Number.isFinite(raw)||raw<=0||raw>1e9)featureError('number','POTIM','displacement');
    const potim=Number(clean(raw)); // report exactly the displacement written to INCAR
    add('IBRION',method);add('NSW',1);add('ISIF',2);add('NFREE',nfree);add('POTIM',potim);add('NWRITE',3);
    warnings.push('phonon');
    if(nfree===1)warnings.push('phononOneSided');
    return {method,nfree,potim,directions,displacements:directions*nfree,upperBound:method===6,extended};
}
function describePhonon(plan,tags,notes,sources){
    if(!plan?.extended)return;
    if(plan.method===6&&tags.has('ISYM')&&![1,2,3].includes(num(tags.get('ISYM'))))
        featureError('phononSymmetry','IBRION = 6 / ISYM','extra');
    const {method,nfree,potim,directions,displacements,upperBound}=plan;
    notes.push('Gamma finite differences: IBRION = '+method+', NFREE = '+nfree+', POTIM = '+potim+' Å.',
        directions+' Cartesian directions before symmetry reduction; '+(upperBound?'up to ':'')+displacements+
            ' displaced configurations (does not count the undisplaced reference).'+(upperBound?' Check actual symmetry reduction in OUTCAR.':''),
        'Validate forces, supercell, k mesh and the displacement range. VASP can replace an excessively large POTIM with 0.015 Å.');
    if(method===5)notes.push('With IBRION = 5 selective flags refer to Cartesian Hessian components, even though POSCAR positions are Direct.');
    if(nfree===1)notes.push('NFREE = 1 is one-sided and discouraged. Compare against central differences.');
    refsPhonon.forEach(url=>sources.add('https://vasp.at/wiki/'+url));
}
const refsPhonon=['IBRION','NFREE','POTIM','Phonons_from_finite_differences'];

function reviewSampling(c,k,tags,notes,sources,warnings){
    const native=k.mode==='native';
    if(!native&&!k.explicitShift)return;
    const type=native?'nativeConflict':'meshShiftConflict';
    const enabled=key=>tags.has(key)&&logical(key,tags.get(key));
    const conflicts=[['LPARD',c.partialCharge,'partialCharge'],['LEPSILON',c.dfpt,'dfpt'],
        ['LOPTICS',c.optics,'optics'],['LCALCEPS',false,'extra'],['LKPOINTS_OPT',false,'extra']];
    for(const [key,active,field] of conflicts)
        if(active||enabled(key))featureError(type,key,active?field:'extra');
    const optional=['KSPACING_OPT','KPOINTS_OPT_MODE','KPOINTS_OPT_NKBATCH'].find(key=>tags.has(key));
    if(optional)featureError(type,optional,'extra');
    if(['wave','both','basis'].includes(c.restart))featureError(type,'WAVECAR / ISTART','restart');
    if(num(tags.get('ISTART'))>0)featureError(type,'WAVECAR / ISTART','extra');
    if(native){
        if(c.dipoleAxis!=='off')featureError(type,'LDIPOL','dipoleAxis');
        const slab=['IDIPOL','DIPOL','EFIELD'].find(key=>tags.has(key)) || (enabled('LDIPOL')?'LDIPOL':null);
        if(slab)featureError(type,slab,'extra');
        if(!k.native.gamma&&num(tags.get('ISMEAR'))===-5)featureError('nativeTetra','ISMEAR = -5','smear');
        sources.add('https://vasp.at/wiki/KSPACING');
        sources.add('https://vasp.at/wiki/KGAMMA');
        notes.push('KPOINTS intentionally omitted: VASP generates a reciprocal mesh from INCAR KSPACING = '+k.native.spacing+
            ' 1/angstrom and KGAMMA = '+flag(k.native.gamma)+'. A KPOINTS file already in the run directory overrides both tags.',
            'Workbench estimate only: '+k.mesh.join(' x ')+' before symmetry reduction. Check actual IBZKPT / OUTCAR and convergence. Use a clean run directory.',
            'Confirmed fully periodic bulk with no artificial vacuum. Use the separate explicit KPOINTS modes for slabs or for reproducing an exact mesh.');
        return;
    }
    const nonzero=k.explicitShift.some(x=>x!=='0');
    if(nonzero&&num(tags.get('ISMEAR'))===-5)featureError('meshShiftTetra','ISMEAR = -5','smear');
    sources.add('https://vasp.at/wiki/KPOINTS#Regular_k-point_mesh');
    sources.add('https://vasp.at/wiki/KPOINTS#Symmetry_reduction_of_the_mesh');
    notes.push('Manual KPOINTS shift: '+k.explicitShift.join(' ')+' in units of b_i/N_i, added to the selected grid without changing its centering or ISYM.',
        'Monkhorst-Pack has its own half-step relative to Gamma on even subdivisions. The explicit offset is additional. Verify reciprocal-lattice symmetry, actual IBZKPT and convergence. Use zero shift along vacuum or a one-point direction.');
    if(nonzero)warnings.push('meshShiftSymmetry');
}

export function buildVaspProject(frame,settings={},basis='lattice',potentials){
    return buildVaspRun(frame,settings,basis,potentials);
}
// A control-only export cannot derive reciprocal spacing, species, moments
// or PAW information. Only offer settings that work without those inputs.
export function buildVaspControls(settings={}){
    const allowed=['job','encut','ediff','style','mesh','sigma','nsw','force','pressure','temperature','dt','nedos'];
    for(const key of Object.keys(settings))if(!allowed.includes(key))fail('invalidOption',key);
    option('job',['static','relax','cell','nvt','nve','dos'],settings.job??'static');
    if(!Array.isArray(settings.mesh)||settings.mesh.length!==3)fail('mesh');
    return buildVaspRun(null,{...settings,mesh:Array.from(settings.mesh),meshMode:'manual'},null,null,'controls');
}
function buildVaspRun(frame,settings,basis,potentials,variant){
    const controlsOnly=variant==='controls';
    const c={...vaspDefaults(settings.job),...settings};
    if(typeof c.version!=='string'||!/^(?:5\.4\.4|6\.[0-6]\.(?:0|[1-9]\d?))$/.test(c.version))fail('invalidOption','VASP');
    option('HDF5',available,c.hdf5);option('Wannier90',available,c.wannier90);option('R2SCAN',available,c.r2scanPatch);
    for(const key of ['threeD','writeWave','writeCharge','projection','lasph','addgrid','plusU','aecharge','elf','optics',
        'partialCharge','splitBands','waveMatched','dfpt','bulkGap','meshShift','nativeBulk','nativeGamma',
        'fixedSpin','spinorBinary','spinorPaw','hse06','npt','nptBuild','nptBulk','berryGap','berryOrder'])if(!truth(c[key]))fail('boolean',key);
    option('workflow',['off','berry','strain'],c.pairMode);
    if(c.pairMode!=='off')return buildVaspWorkflowPair(frame,c,
        (source,local,pot,kind)=>buildVaspRun(source,local,basis,pot,kind),potentials);
    if(c.npt&&!vaspNativeMeshFrame(frame))featureError('workflowBulk','Langevin NpT','npt');
    option('LNONCOLLINEAR',['off','noncollinear','soc'],c.spinorMode);
    if(c.spinorMode!=='off'&&c.job!=='static')featureError('spinorSupport','LNONCOLLINEAR','job');
    if(c.hse06&&c.job!=='static')featureError('hybridPreset','HSE06','job');
    if(c.meshMode==='native'&&(c.threeD||!vaspNativeMeshFrame(frame)))
        featureError('nativeBoundary','KSPACING','meshMode');
    const phononChoice=phononMode(c);
    const constraintTarget=phononChoice?.method===5?'cartesian':'lattice';
    const {prepared,groups,warnings,fixed}=controlsOnly
        ? {warnings:[]} : prepareVaspFrame(frame,basis,c.threeD,constraintTarget);
    const npt=prepareVaspNpt(c,frame,groups,fixed);
    const {job}=c,md=job==='nvt'||job==='nve',relax=job==='relax'||job==='cell',bands=job==='bands',phonon=job==='phonon';
    let vibration=null,mdPlan=null;
    const system=String(c.system||'').trim();
    if(!system || /[;\\#!="\x00-\x1f\u2028\u2029]/.test(system)||system.length>80)fail('system');
    const precision=controlsOnly?null:integer(c.precision,'POSCAR',6,14);
    const start=prepareVaspMd(c,frame,prepared,precision);
    if(start.source&&warnings.includes('velocity'))warnings.splice(warnings.indexOf('velocity'),1);
    const poscar=controlsOnly?null:writePoscar(start.prepared,{precision,includeVelocities:!!start.source});
    const k=kpoints(c,prepared?.cell,frame);
    const encut=scalar(c.encut,'ENCUT'),ediff=scalar(c.ediff,'EDIFF',0,1);
    const pot=reviewPotentials(groups,potentials,job==='cell');
    if(pot.checked){
        if(encut<pot.maximum)warnings.push('lowCutoff');
        else if(job==='cell' && encut<pot.suggested)warnings.push('cellCutoff');
    }else warnings.push('unverified');
    if(k.points>500000)warnings.push('dense');
    // For the intrinsic MP displacement only, all-odd meshes coincide with Gamma.
    const mp=k.mode==='native'?!k.native.gamma:c.style==='Monkhorst-Pack';
    const shifted=mp && k.mesh?.some(n=>n%2===0);
    const tags=new Map();
    function add(key,value){
        if(tags.has(key))fail('duplicate',key);
        tags.set(key,typeof value==='number'?clean(value):String(value));
    }
    add('SYSTEM',system);add('PREC',option('PREC',['Accurate','Normal','High'],c.prec));
    add('ENCUT',encut);add('EDIFF',ediff);add('NELM',integer(c.nelm,'NELM'));
    add('LREAL','.FALSE.');
    if(k.mode==='native'){add('KSPACING',k.native.spacing);add('KGAMMA',flag(k.native.gamma));}
    // Leave defaults absent so legacy custom tags and presets keep working.
    if(c.algo!=='auto')add('ALGO',option('ALGO',methods,c.algo));
    if(c.lasph)add('LASPH',flag(true));
    if(c.addgrid)add('ADDGRID',flag(true));
    if(c.ivdw!=='auto')add('IVDW',integer(c.ivdw,'IVDW',0));
    const smearing=integer(c.smear,'ISMEAR',-5,2);
    if(![-5,-1,0,1,2].includes(smearing))fail('invalidOption','ISMEAR');
    if(smearing===-5&&k.mode==='weighted')featureError('weightedSmear','ISMEAR = -5','smear');
    if(smearing===-5 && (bands || md || k.points<4))fail('tetra');
    if(shifted)warnings.push(smearing===-5?'tetraShift':'shift');
    if(smearing===-5 && relax)warnings.push('tetraForce');
    add('ISMEAR',smearing);
    if(smearing!==-5)add('SIGMA',scalar(c.sigma,'SIGMA'));
    const spin=integer(c.spin,'ISPIN',1,2);
    let collinear=null,spinor=null;
    if(c.spinorMode!=='off'){
        spinor=vaspSpinorMoments(c,groups);
        add('LNONCOLLINEAR',flag(true));
        add('LSORBIT',flag(c.spinorMode==='soc'));
        add('SAXIS',spinor.axis);add('MAGMOM',spinor.moments);
    }else add('ISPIN',spin);
    if(!spinor&&spin===2){
        let total=0;
        const moments=groups.map(({count,element})=>{
            const raw=String(c.mag?.[element]??'').trim().split(/[\s,]+/);
            const values=raw.map(num);
            if(values.some(v=>!Number.isFinite(v)) || ![1,count].includes(values.length))fail('mag',element+' × '+count);
            const norm=values.map(clean);
            total+=norm.length===1?count*Number(norm[0]):norm.reduce((sum,x)=>sum+Number(x),0);
            return values.length===1?count+'*'+norm[0]:norm.join(' ');
        });
        add('MAGMOM',moments.join(' '));
        collinear={total,count:prepared.atoms.length};
    }
    if(relax){
        const isif=job==='cell'?(c.isif==='auto'?3:option('ISIF',[3,4,8],num(c.isif))):2;
        add('IBRION',2);add('ISIF',isif);
        add('NSW',integer(c.nsw,'NSW'));add('EDIFFG',-scalar(c.force,'|EDIFFG|'));
        if(job==='cell'){
            const p=num(c.pressure);
            if(!Number.isFinite(p)||!Number.isFinite(10*p))fail('number','PSTRESS');
            add('PSTRESS',p*10);
            if(fixed)warnings.push('cellMove');
        }
    }else if(md){
        mdPlan=vaspMdPlan(c,start,add);
        if(npt){
            add('MDALGO',3);add('LANGEVIN_GAMMA',npt.gamma.join(' '));add('LANGEVIN_GAMMA_L',npt.lattice);
            add('PMASS',npt.mass);add('PSTRESS',npt.kbar);
            if(c.restart==='auto'){add('ISTART',0);add('ICHARG',2);}
        }
        warnings.push('md');
    }else if(phonon){
        vibration=addPhonon(c,phononChoice,prepared,fixed,add,warnings);
    }else{
        add('IBRION',-1);add('NSW',0);add('ISIF',2);
        if(variant==='berry')add('LCALCPOL',flag(true));
        if(job==='dos')dosSettings(c,add);
        if(bands){
            add('ICHARG',11);add('ISYM',0);
            add('LMAXMIX',option('LMAXMIX',[2,4,6],Number(c.lmax)));
        }
    }
    if(c.projection)add('LORBIT',11);
    add('LWAVE',flag(!c.partialCharge&&c.writeWave));add('LCHARG',flag(!c.partialCharge&&c.writeCharge));
    const extras=new Set();
    if(c.additional!=null){
        extraTags(c.additional,(key,v)=>{add(key,v);extras.add(key);},groups,c.version);
        if(extras.size)warnings.push('extras');
    }
    const samplingNotes=[],samplingSources=new Set();
    const manualPartial=manualPartialOutput(c,variant,tags,samplingNotes,samplingSources);
    if(num(tags.get('ISTART'))===3){
        samplingSources.add('https://vasp.at/wiki/ISTART');
        const wave=waveRestartFile(c.version,!manualPartial&&tags.has('LH5')&&logical('LH5',tags.get('LH5')));
        samplingNotes.push('ISTART = 3 requires matching '+wave+' and TMPCAR from the previous run. Missing or inconsistent files stop the run. Neither file was checked or bundled.');
    }
    if(mdPlan)describeVaspMd(mdPlan,tags,extras,samplingNotes,samplingSources,warnings);
    if(npt){
        const conflict=nptExtraConflict(extras);
        if(conflict)featureError('workflowConflict',conflict,'extra');
        samplingNotes.push(...npt.notes);for(const link of npt.references)samplingSources.add(link);
    }
    if(variant==='berry'){
        samplingSources.add('https://vasp.at/wiki/LCALCPOL');
        samplingNotes.push('One member of a Berry polarization comparison. OUTCAR dipole components require branch alignment with the other run and, where necessary, gapped intermediate states.');
    }else if(variant==='strain'){
        samplingSources.add('https://vasp.at/wiki/ISIF');
        samplingNotes.push('One member of the central strain set. Static stress at fixed fractional coordinates. No fit or data interpretation was performed.');
    }
    reviewSampling(c,k,tags,samplingNotes,samplingSources,warnings);
    vaspExpertReview({c,k,tags,add,notes:samplingNotes,sources:samplingSources,collinear,spinor,warnings});
    const response=addResponseOptions(c,tags,extras,add,warnings);
    const electronic=addElectronicOptions(c,groups,prepared?.cell,tags,extras,add,warnings);
    electronic.notes.push(...samplingNotes);
    for(const u of samplingSources)electronic.sources.add(u);
    if(response){
        electronic.notes.push(...response.notes);
        for(const source of response.sources)electronic.sources.add(source.startsWith('https://')?source:'https://vasp.at/wiki/'+source);
    }
    addSymmetry(c,tags,add,electronic.notes,electronic.sources);
    describePhonon(vibration,tags,electronic.notes,electronic.sources);
    const dosGrid=reviewDos(c,tags,warnings);
    const compatibility=checkIncar(c,tags,extras,warnings,electronic.notes);
    compatibility.sources=[...new Set([...compatibility.sources,...electronic.sources])];
    const format=map=>[...map].map(([key,value])=>key.padEnd(10)+' = '+value).join('\n')+'\n';
    const incar=format(tags);
    if(controlsOnly)return {files:[{name:'INCAR',text:incar},{name:'KPOINTS',text:k.text}],warnings};
    const manifest=groups.map(({element},i)=>potentials?.[i]?.potential||element).join('\n')+'\n';
    const spec=['MatHPC Workbench • VASP '+c.version,system,'',
        ...compatibility.dependencies.map(d=>d.name+': '+(d.status==='yes'?'declared present':'unverified')+' (check your executable).'),
        ...(compatibility.unchecked.length?['Version and dependency checks incomplete for: '+compatibility.unchecked.join(', ')]:[]),
        ...compatibility.sources.map(url=>'Reference: '+url),
        ...electronic.notes,
        ...(warnings.includes('dosReversed')?['Raw EMIN > EMAX: verify the actual DOS range in DOSCAR for the selected VASP version.']:[]),
        ...(warnings.includes('dosCoarse')?['Estimated DOS grid step exceeds SIGMA. Check NEDOS convergence against the actual DOSCAR.']:[]),
        ...(warnings.includes('tetraShift')?['ISMEAR = -5: prefer a Gamma-centered mesh. See https://vasp.at/wiki/ISMEAR.']:[]),
        ...(tags.get('ISIF')==='4'?['ISIF=4 keeps the volume fixed. PSTRESS does not relax the volume.']:[]),
        ...(tags.has('LKPOINTS_OPT')&&logical('LKPOINTS_OPT',tags.get('LKPOINTS_OPT'))&&!tags.has('KSPACING_OPT')?
            ['Provide a separate KPOINTS_OPT file for the optional driver; it is not bundled.']:[]),
        start.source?'Structure and ion velocities only. No licensed datasets, CHGCAR, WAVECAR or submit scripts are bundled.':
            'Structure only. No ionic velocities, licensed datasets, CHGCAR, WAVECAR or submit scripts are bundled.',
        'Provide your own POTCAR. Verify functional, variants and POSCAR species order before running.',
        'Check convergence with respect to ENCUT and the k mesh. Starting values are not convergence guarantees.',
        bands&&!compatibility.tauDependent?'Supply a matching SCF CHGCAR and verify the reciprocal path and LMAXMIX.':'',
        job==='cell'?'PSTRESS in INCAR is in kbar. The requested external pressure was '+c.pressure+' GPa.':'',
        md?'Fresh ionic initialization. Check the ensemble, initial velocities and time step.':'',
        phonon?'Finite differences in this cell at Gamma. Validate supercell size and displacement.':'',
        '','Potential order: '+(pot.checked?'checked against provided metadata':'element names only; potential variants unverified'),
        ...groups.map((g,i)=>[i+1,g.element,g.count,potentials?.[i]?.potential,potentials?.[i]?.family,
            potentials?.[i]?.enmax].filter(v=>v!=null).join(' ')),
        '','POSCAR row  |  source row  |  element'];
    let j=0;
    for(const g of groups)for(const i of g.indices)spec.push(++j+'\t'+(i+1)+'\t'+g.element);
    const files=[['INCAR',incar],...(k.mode==='native'?[]:[['KPOINTS',k.text]]),['POSCAR',poscar],['POTCAR.spec',manifest],
        ['CHECKLIST.txt',spec.join('\n')+'\n']].map(([name,text])=>({name,text}));
    files.push(...vaspMdFiles(mdPlan,tags,format));
    return {groups,fixed,warnings,files,k,pot,incar,poscar,compatibility,dosGrid,vibration,...(manualPartial?{manualPartial}:{}),...(mdPlan?{md:mdPlan}:{}),
        ...(npt?{workflow:npt}:mdPlan?.rescale?{workflow:{kind:mdPlan.stages?'md-plan':'rescale'}}:{}),...(response?{response:{kind:response.kind,
        ...(response.kind==='parchg'?{bands:response.bands,split:response.split}:{})}}:{})};
}
