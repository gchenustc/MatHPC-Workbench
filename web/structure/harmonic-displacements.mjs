import {coordinateTransform} from './geometry-edit.mjs';
import {norm,sub,dot} from './visual/bonds.mjs';
import {lines,fail,number,count,datFile} from './spectra-core.mjs';
import {latticeOf,latticeFrame,latticeMapping,superLattice,symmetryMaps,plus,times} from './lattice-geometry.mjs';
import {grid3} from './lattice-math.mjs';

const axes=[[1,0,0],[0,1,0],[0,0,1]];
const axisName=['x','y','z'];
const vec=v=>v.map(x=>x.toFixed(14)).join(' ');
const suffix=i=>String(i+1).padStart(3,'0');
const line=v=>'[ '+v.map(x=>Number(x.toPrecision(15))).join(', ')+' ]';
export function planDisplacements(frame,{dim=[2,2,2],amplitude=.01,paired=true,symmetry=false}={}){
    dim=grid3(dim,40);amplitude=number(amplitude);
    if(!(amplitude>=1e-5&&amplitude<=.5))fail('displacements');
    const primitive=latticeOf(frame),names=[...new Set(primitive.points.map(p=>p.element))];
    // Keep a reversible mapping for structures originally ordered by site.
    const order=primitive.points.map((_,i)=>i).sort((a,b)=>names.indexOf(primitive.points[a].element)-names.indexOf(primitive.points[b].element));
    primitive.points=order.map(i=>primitive.points[i]);
    const supercell=superLattice(primitive,dim),geom={primitive,unit:primitive,supercell,dim,disp:[],factor:15.633302};
    const {reps}=latticeMapping(geom),ops=symmetryMaps(supercell,symmetry);
    const chosen=[];
    for(const [i,atom] of reps.entries()){
        if(symmetry&&chosen.some(prev=>ops(prev,atom).length))continue;
        chosen.push(atom);
        const span=[];
        function add(v){
            let u=v.slice();
            for(const b of span){
                const proj=dot(b,u);
                u=u.map((x,k)=>x-proj*b[k]);
            }
            const r=norm(u);
            if(r<1e-7)return false;
            span.push(u.map(x=>x/r));return true;
        }
        const stabilizer=symmetry?ops(atom,atom):[];
        for(const [index,a] of axes.entries()){
            if(!add(a))continue;
            for(const op of stabilizer)add(times(a,op.cart));
            for(const sign of paired?[1,-1]:[1]){
                const v=a.map(x=>sign*x*amplitude);
                geom.disp.push({atom,v,axis:(sign===1?'+':'−')+axisName[index],original:order[i]});
            }
        }
        if(span.length!==3)fail('forceRank',i+1);
    }
    const flags=frame.atoms.some(a=>a.movable?.some(m=>!m));
    if(geom.disp.length>2048||geom.disp.length*supercell.points.length>480000)fail('matrixSize');
    return {geom,order,paired,symmetry,flags};
}
export function displacedFrame(geom,index){
    const frame=latticeFrame(geom.supercell),d=geom.disp[index];
    if(d)frame.atoms[d.atom].position=plus(frame.atoms[d.atom].position,d.v);
    return frame;
}
export function displacementTable(geom){
    return datFile(['MatHPC | Cartesian displacement in angstrom, one-based atom indices, SPOSCAR order'],
        ['index','folder','atom','element','dx_A','dy_A','dz_A','source_site'],geom.disp.map((d,i)=>[i+1,'disp-'+suffix(i),d.atom+1,
            geom.supercell.points[d.atom].element,...d.v,d.original==null?NaN:d.original+1]));
}
export function displacementYaml(geom){
    const structural=(name,s)=>[name+':','  lattice:',...s.cell.map(v=>'  - '+line(v)),'  points:',
        ...s.points.flatMap(p=>['  - symbol: '+p.element,'    coordinates: '+line(p.frac),'    mass: '+p.mass])];
    return ['# MatHPC Workbench | finite displacements in angstrom','physical_unit:','  atomic_mass: AMU','  length: angstrom',
        '  force_constants: eV/angstrom^2','primitive_matrix:',...axes.map(v=>'- '+line(v)),
        'supercell_matrix:',...axes.map((v,k)=>'- '+line(v.map(x=>x*geom.dim[k]))),
        ...structural('primitive_cell',geom.primitive),...structural('unit_cell',geom.unit),...structural('supercell',geom.supercell),
        'displacements:',...geom.disp.flatMap(d=>['- atom: '+(d.atom+1),'  displacement: '+line(d.v)])].join('\n')+'\n';
}
export function displacementArchive(plan,{encut=520,kmesh=[2,2,2],includeStatic=true}={}){
    const {geom}=plan,{points,cell}=geom.supercell;
    const groups=new Map();
    for(const p of points)groups.set(p.element,(groups.get(p.element)||0)+1);
    const prefix=['MatHPC finite displacement','1.0',...cell.map(vec),[...groups.keys()].join(' '),[...groups.values()].join(' '),'Cartesian'].join('\n')+'\n';
    const poscar=i=>prefix+displacedFrame(geom,i).atoms.map(a=>vec(a.position)).join('\n')+'\n';
    const files=[{name:'SPOSCAR',text:poscar(-1)},{name:'phonopy_disp.yaml',text:displacementYaml(geom)},{name:'displacements.dat',text:displacementTable(geom)}];
    let incar,kpoints;
    if(includeStatic){
        encut=number(encut);
        if(encut<1||encut>100000)fail('limits');
        incar=['SYSTEM = MatHPC finite displacement','PREC = Accurate','ENCUT = '+encut,'EDIFF = 1E-8','IBRION = -1',
            'NSW = 0','ISYM = 0','LREAL = .FALSE.','LWAVE = .FALSE.','LCHARG = .FALSE.','ISMEAR = 0','SIGMA = 0.05',''].join('\n');
        kpoints='MatHPC supercell mesh\n0\nGamma\n'+grid3(kmesh).join(' ')+'\n0 0 0\n';
    }
    geom.disp.forEach((_,i)=>{
        const dir='disp-'+suffix(i)+'/';
        files.push({name:dir+'POSCAR',text:poscar(i)});
        if(includeStatic)files.push({name:dir+'INCAR',text:incar},{name:dir+'KPOINTS',text:kpoints});
    });
    files.push({name:'README.txt',text:['MatHPC | Displaced supercells','Coordinates are in angstrom. Static forces only. Do not relax.',
        'The reference cell is used as supplied, with sites grouped by element. Constraints are omitted for harmonic force sampling.',
        'No submission scripts, pseudopotentials or executable programs are included.',
        'Before use, verify pseudopotential order, spin, smearing, functional, cutoff and k convergence for this supercell.',
        'MatHPC pairs each disp-NNN/vasprun.xml with the corresponding entry in phonopy_disp.yaml.',
        'Keep the reference and numbering unchanged. No atom sorting after generation.',''].join('\n')});
    return files;
}

// Restricted VASP XML extraction. Never interpret XML entities, external
// declarations, file references or arbitrary paths from the input.
function namedBlock(text,kind,name){
    const re=new RegExp('<'+kind+'\\b[^>]*?\\bname\\s*=\\s*["\\x27]'+name+'["\\x27][^>]*>','gi');
    const m=re.exec(text);if(!m||re.exec(text))fail('forceXml',name);
    const end=text.indexOf('</'+kind+'>',m.index+m[0].length);
    if(end<0)fail('truncated',name);
    return text.slice(m.index+m[0].length,end);
}
function vectors(text,name,n){
    const group=namedBlock(text,'varray',name);
    const data=Array.from(group.matchAll(/<v\b[^>]*>\s*([^<]+)<\/v>/gi),m=>m[1].trim().split(/\s+/).map(x=>number(x,name)));
    if(data.length!==n||data.some(v=>v.length!==3))fail('forceXml',name);
    return data;
}
function param(text,name){
    const list=Array.from(text.matchAll(new RegExp('<i\\b[^>]*\\bname\\s*=\\s*["\\x27]'+name+'["\\x27][^>]*>([^<]*)</i>','gi')),m=>m[1].trim());
    return list.at(-1);
}
export function staticForces(text,geom,index){
    const record=geom.disp[index];
    const label='disp-'+suffix(index);
    if(!record||!text?.trim()||/<!DOCTYPE|<!ENTITY|\0/i.test(text))fail('forceXml',label);
    text=text.replace(/<!--[\s\S]*?-->/g,'');
    if(!/<\/modeling>\s*$/i.test(text)||text.match(/<modeling(?:\s|>)/g)?.length!==1||
        text.match(/<calculation(?:\s|>)/g)?.length!==1||text.match(/<\/calculation>/g)?.length!==1)fail('forceStatic',label);
    const n=geom.supercell.points.length;
    const params=/<parameters\b[^>]*>([\s\S]*?)<\/parameters>/.exec(text)?.[1];
    if(!params||param(params,'NSW')!=='0'||!['-1','0'].includes(param(params,'IBRION')))fail('forceStatic',label);
    const types=Array.from(namedBlock(text,'array','atoms').matchAll(/<rc>\s*<c>\s*([A-Za-z]+)\s*<\/c>/g),m=>m[1]);
    if(types.length!==n||types.some((s,i)=>s!==geom.supercell.points[i].element))fail('siteOrder',label);
    const trans=coordinateTransform(geom.supercell.cell);
    const change=trans.toFractional(record.v);
    for(const name of ['initialpos','finalpos']){
        const pos=namedBlock(text,'structure',name),cell=vectors(pos,'basis',3),frac=vectors(pos,'positions',n);
        if(cell.some((v,i)=>norm(sub(v,geom.supercell.cell[i]))>2e-5))fail('forceCell',label);
        for(const [i,p] of geom.supercell.points.entries()){
            const delta=sub(frac[i],i===record.atom?plus(p.frac,change):p.frac).map(v=>v-Math.round(v));
            if(norm(trans.toCartesian(delta))>Math.min(3e-5,norm(record.v)*.1))fail('forcePosition',label+' #'+(i+1));
        }
    }
    const steps=Array.from(text.matchAll(/<scstep\b[^>]*>([\s\S]*?)<\/scstep>/g),m=>param(m[1],'e_fr_energy'));
    const nelm=count(param(params,'NELM'),label),ediff=number(param(params,'EDIFF'),label);
    if(steps.length<2||steps.length>=nelm||!(ediff>0)||steps.some(a=>a==null))fail('forceScf',label);
    const residual=Math.abs(number(steps.at(-1))-number(steps.at(-2)));
    if(residual>ediff+1.1e-8)fail('forceScf',label);
    const forces=vectors(text,'forces',n);
    if(forces.some(f=>norm(f)>1e7))fail('numeric',label);
    const signature=['ENCUT','ISMEAR','SIGMA','GGA','ISPIN','ISYM','EDIFF','LREAL','LHFCALC','LDAU','LASPH','METAGGA','LSORBIT','LNONCOLLINEAR','NELECT']
        .map(key=>[key,param(params,key)??'']);
    for(const group of ['kpointlist','weights']){
        if(text.includes('name="'+group+'"'))signature.push([group,namedBlock(text,'varray',group).replace(/\s+/g,' ')]);
    }
    if(/<array\b[^>]*name="atomtypes"/.test(text))signature.push(['atomtypes',namedBlock(text,'array','atomtypes').replace(/\s+/g,' ')]);
    return {...record,forces,signature:JSON.stringify(signature),scf:steps.length,residual};
}
export function forceSources(names,n){
    const all=new Set(names),paths=[];
    for(let i=0;i<n;i++){
        const id=suffix(i);
        const matches=['disp-'+id+'/vasprun.xml','vasprun-'+id+'.xml','vasprun.xml-'+id,...(n===1?['vasprun.xml']:[])]
            .flatMap(s=>[s,s+'.gz']).filter(v=>all.has(v));
        if(matches.length!==1)fail('forceFile','disp-'+id);
        paths.push(matches[0]);
    }
    return paths;
}
