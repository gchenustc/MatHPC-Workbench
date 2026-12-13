'use strict';
const fx=require('./spectra-fixtures.cjs');
const mono='Periodic spring\n1\n3 0 0\n0 4 0\n0 0 5\nN\n1\nDirect\n0 0 0\n';
function staticXml(geom,d){
    const v=list=>list.map(row=>'<v>'+row.join(' ')+'</v>').join('\n');
    const array=(name,rows)=>'<varray name="'+name+'">'+v(rows)+'</varray>';
    const {points,cell}=geom.supercell;
    const structure=name=>'<structure name="'+name+'"><crystal>'+array('basis',cell)+'</crystal>'+
        array('positions',points.map((a,i)=>a.frac.map((f,k)=>i===d.atom?f+d.v[k]/cell[k][k]:f)))+'</structure>';
    const params={NSW:0,IBRION:-1,NELM:60,EDIFF:'1E-8',ENCUT:520};
    const param=(key,value)=>'<i name="'+key+'">'+value+'</i>';
    return '<modeling><parameters>'+Object.entries(params).map(([k,x])=>param(k,x)).join('')+'</parameters><array name="atoms"><set>'+
        points.map(a=>'<rc><c>'+a.element+'</c><c>1</c></rc>').join('')+'</set></array>'+structure('initialpos')+
        '<calculation>'+[-2,-2.02,-2.020000001].map(x=>'<scstep><energy>'+param('e_fr_energy',x)+'</energy></scstep>').join('')+
        array('forces',d.forces)+'</calculation>'+structure('finalpos')+'</modeling>';
}
async function springs(){
    const {planDisplacements,displacementYaml}=await import('../web/structure/harmonic-displacements.mjs');
    const {readResultGeometry}=await import('../web/structure/spectra-geometry.mjs');
    const {writeForceSets}=await import('../web/structure/harmonic-forces.mjs');
    const frame=readResultGeometry(mono,'POSCAR');
    const {geom}=planDisplacements(frame,{dim:'2 1 1',symmetry:false});
    const records=geom.disp.map(d=>({...d,forces:[-2,2].map(sign=>d.v.map((x,j)=>sign*(j+1)*x))}));
    const files={'phonopy_disp.yaml':displacementYaml(geom),FORCE_SETS:writeForceSets(records)};
    const xml=Object.fromEntries(records.map((d,i)=>['vasprun-'+String(i+1).padStart(3,'0')+'.xml',staticXml(geom,d)]));
    return {geom,records,files,frame,xml};
}
function volumes(){
    const files={},ev=[];
    for(let i=1;i<=9;i++){
        const v=60+(i-5)*2,t=(60/v)**(2/3)-1;
        ev.unshift(v+' '+(-8+9/8*60*.6*t*t));
        files['POSCAR-'+i]=fx.atoms.replace('3 0 0',(v/20)+' 0 0');
        files['thermal_properties.yaml-'+i]=fx.thermal.replace('2998','3000');
    }
    return {...files,'e-v.dat':ev.join('\n')};
}
module.exports={mono,springs,volumes,staticXml};

function hr(blocks,header='Two-site localized model'){
    const n=Math.sqrt(blocks[0].values.length);
    const lines=[header,n,blocks.length,blocks.map(b=>b.d||1).join(' ')];
    for(const {r,values} of blocks)for(let j=0;j<n;j++)for(let i=0;i<n;i++){
        const v=values[i*n+j];
        lines.push([...r,i+1,j+1,...(Array.isArray(v)?v:[v,0])].join(' '));
    }
    return lines.join('\n')+'\n';
}
const dimer=hr([{r:[0,0,0],values:[0,-1,-1,0]}]);
const periodic=hr([{r:[0,0,0],values:[0,-1,-1,0]},
    {r:[-1,0,0],values:[0,-.5,0,0]},{r:[1,0,0],values:[0,0,-.5,0]}]);
const wannier={'sample_hr.dat':periodic,'sample_centres.xyz':'4\nTwo orbitals\nX 0 0 0\nX 1.50 0 0\nN 0 0 0\nN 1.50 0 0\n','dimer_hr.dat':dimer};
Object.assign(module.exports,{wannier,dimer,periodic,hr});

const e=require('./electronic_fixture.js');
const eigMesh='2 2 1 1\n1 1 1 1 1\n1\nCAR\nN mesh\n2 2 2\n\n0 0 0 0.5\n1 -1 2\n2 1 0\n\n0.5 0 0 0.5\n1 -1 2\n2 3 0\n';
const kMesh='Two points\n0\nGamma\n2 1 1\n0 0 0\n';
const electrons={EIGENVAL:e.eigenval,KPOINTS:e.kpoints,PROCAR:e.procar,INCAR:e.incar,DOSCAR:e.dos,
    'POSCAR.elec':e.poscar,'KPATH.in':e.kpoints,'EIGENVAL.grid':eigMesh,'KPOINTS.grid':kMesh,'INCAR.grid':'ISPIN = 1\nIBRION = -1\n'};
Object.assign(module.exports,{electrons,eigMesh,kMesh});

const stiffness=[[180,60,60,0,0,0],[60,160,60,0,0,0],[60,60,170,0,0,0],[0,0,0,45,0,0],[0,0,0,0,50,0],[0,0,0,0,0,65]];
const elasticText=(C=stiffness,kind='TOTAL',P=[0,1,2,5,3,4])=>{
    const axes=['XX','YY','ZZ','YZ','ZX','XY'];
    return [' '+kind+' ELASTIC MODULI (kBar)',' Direction '+P.map(i=>axes[i]).join('   '),'---------',
        ...P.map(i=>' '+axes[i]+'   '+P.map(j=>(C[i][j]*10).toFixed(4)).join('   ')),'---------'].join('\n')+'\n';
};
const elastic={
    'ELASTIC_TENSOR.in':'# stiffness in GPa\n'+stiffness.map(r=>r.join(' ')).join('\n')+'\n',
    'OUTCAR.elastic':' vasp.5.4.4 18Apr17\n'+elasticText(stiffness,'SYMMETRIZED')+
        elasticText().replace('TOTAL ELASTIC MODULI','ELASTIC MODULI CONTR FROM IONIC RELAXATION')+
        elasticText()+' vasp.5.4.4 18Apr17\n'+elasticText().split('\n').slice(0,6).join('\n')
};
Object.assign(module.exports,{elastic,stiffness,elasticText});
