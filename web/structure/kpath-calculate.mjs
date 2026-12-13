import {number,fail,count,datFile} from './spectra-core.mjs';
import {norm,dot} from './visual/bonds.mjs';
import {grid3} from './lattice-math.mjs';
import {readPath,pathData,pathText,pathDat,zoneFaces} from './material-kpath.mjs';
import {customPath} from './native-phonon.mjs';
import {writePoscar} from './vasp.mjs';

// Fractional examples in the corresponding input basis. A metric match
// alone says nothing about the symmetry of the decorated structure.
export function examplePath(cell,samples){
    const [a,b,c]=cell.map(norm);
    const close=(x,y)=>Math.abs(x-y)<=1e-5*Math.max(Math.abs(x),Math.abs(y),1);
    const angles=cell.map((v,i)=>dot(v,cell[(i+1)%3])/norm(v)/norm(cell[(i+1)%3]));
    let path,kind;
    if(angles.every(x=>close(x,0))){
        if(close(a,b)&&close(b,c)){
            kind='cP';
            path='Γ 0 0 0; X 0 1/2 0; M 1/2 1/2 0; Γ 0 0 0; R 1/2 1/2 1/2; X 0 1/2 0 | M 1/2 1/2 0; R 1/2 1/2 1/2';
        }else{
            kind='orthogonal';
            path='Γ 0 0 0; X 1/2 0 0; S 1/2 1/2 0; Y 0 1/2 0; Γ 0 0 0; Z 0 0 1/2; U 1/2 0 1/2; R 1/2 1/2 1/2; T 0 1/2 1/2; Z 0 0 1/2 | X 1/2 0 0; U 1/2 0 1/2 | Y 0 1/2 0; T 0 1/2 1/2 | S 1/2 1/2 0; R 1/2 1/2 1/2';
        }
    }else if(close(a,b)&&close(b,c)&&angles.every(x=>close(x,.5))){
        kind='cF';
        path='Γ 0 0 0; X 1/2 0 1/2; W 1/2 1/4 3/4; K 3/8 3/8 3/4; Γ 0 0 0; L 1/2 1/2 1/2; U 5/8 1/4 5/8; W 1/2 1/4 3/4; L 1/2 1/2 1/2; K 3/8 3/8 3/4 | U 5/8 1/4 5/8; X 1/2 0 1/2';
    }else if(close(a,b)&&close(b,c)&&angles.every(x=>close(x,-1/3))){
        kind='cI';
        path='Γ 0 0 0; H 1/2 -1/2 1/2; N 0 0 1/2; Γ 0 0 0; P 1/4 1/4 1/4; H 1/2 -1/2 1/2 | P 1/4 1/4 1/4; N 0 0 1/2';
    }else if(close(a,b)&&close(angles[0],-.5)&&close(angles[1],0)&&close(angles[2],0)){
        kind='hP';
        path='Γ 0 0 0; M 1/2 0 0; K 1/3 1/3 0; Γ 0 0 0; A 0 0 1/2; L 1/2 0 1/2; H 1/3 1/3 1/2; A 0 0 1/2 | L 1/2 0 1/2; M 1/2 0 0 | K 1/3 1/3 0; H 1/3 1/3 1/2';
    }else fail('pathBasis');
    return {...customPath(path,samples),kind};
}
function templates(frame,p,path){
    const encut=number(p.encut),nedos=count(p.nedos,'',2,300000),grid=grid3(p.scfMesh),lmax=count(p.lmax??4,'',2,6);
    if(!(encut>0&&encut<=1e5)||lmax%2)fail('limits');
    const poscar=writePoscar(frame,{precision:13});
    const common=['ENCUT = '+encut,'PREC = Accurate','EDIFF = 1E-7','LREAL = .FALSE.','ISMEAR = 0','SIGMA = 0.05',
        'IBRION = -1','NSW = 0','ISTART = 0','LORBIT = 11','LMAXMIX = '+lmax,'ISYM = 0','LWAVE = .FALSE.'];
    const scf=['SYSTEM = MatHPC static SCF',...common,'NEDOS = '+nedos,'ICHARG = 2','LCHARG = .TRUE.',''].join('\n');
    const bands=['SYSTEM = MatHPC sampled bands',...common,'ICHARG = 11','LCHARG = .FALSE.',''].join('\n');
    const kpoints=['MatHPC mesh','0','Gamma',grid.join(' '),'0 0 0',''].join('\n');
    const names=[...new Set(frame.atoms.map(a=>a.element))];
    const order=names.flatMap(s=>frame.atoms.flatMap((a,i)=>a.element===s?[i]:[]));
    const siteMap=datFile(['POSCAR indices and original working-copy row numbers'],['POSCAR_site','source_row','element'],
        order.map((i,j)=>[j+1,i+1,frame.atoms[i].element]));
    return [{name:'scf/POSCAR',text:poscar},{name:'bands/POSCAR',text:poscar},{name:'scf/INCAR',text:scf},
        {name:'bands/INCAR',text:bands},{name:'scf/KPOINTS',text:kpoints},{name:'bands/KPOINTS',text:pathText(path)},
        {name:'site-order.dat',text:siteMap},{name:'README.txt',text:[
            'MatHPC Workbench | SCF and non-self-consistent bands | scalar semi-local template',
            '1. Check the primitive basis, path, pseudopotentials in POSCAR order, spin treatment and convergence.',
            '2. These inputs assume a nonmagnetic, scalar, semi-local functional. Review all settings before use.',
            '3. The band step needs CHGCAR from a converged SCF step at the same structure, potential order and settings.',
            '4. Use the SCF DOSCAR for EF and DOS. The line-mode sampling is for visualization only.',
            '5. Check LMAXMIX for the highest angular momentum in the potentials. Special methods may need a different workflow.',
            'No potentials, binaries, commands or submission scripts included.',''].join('\n')}];
}
export async function reciprocalPlan(frame,p,io){
    const path=p.pathSource==='example'?examplePath(frame.cell,p.samples):p.pathFile?
        readPath(await io.text(p.pathFile,1)):customPath(p.path,p.samples);
    path.samples=count(p.samples,'',2,1001);
    const geometryName=p.useFrame?'MatHPC':p.poscar;
    const stat=pathData(path,frame.cell),faces=zoneFaces(frame.cell),table=pathDat(path,frame.cell);
    const archive=[{name:'KPOINTS',text:pathText(path)},{name:'path.conf',text:pathText(path,true)},{name:'kpath.dat',text:table}];
    if(p.prepare)archive.push(...templates(frame,p,path));
    return {type:'path',frame,geometryName,table,faces,path,stat,archive,source:p.pathFile||path.kind||'k · '+geometryName,prepared:p.prepare};
}
