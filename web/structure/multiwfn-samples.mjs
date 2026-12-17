// Multiwfn outputs only. No solver, subprocess, path lookup or network request.
// Lu & Chen, J. Comput. Chem. 33, 580–592 (2012). Lu, J. Chem. Phys. 161, 082503 (2024).
import {readCube} from './cube-field.mjs';
import {parseCharges,matchResultAtoms,readCriticalPoints,linkCriticalPointAtoms,readTopologyPaths,
  parseBondOrderMatrix} from './multiwfn-results.mjs';

const cases=new Map([
  ['water',['H2O.chg','CPprop.txt','paths.pdb','bndmat.txt','bond.log','topology.log',
    'cp-variants/CPs.txt','cp-variants/CPs.pdb','cp-variants/angstrom.log']],
  ['igmh',['igmh-phenol/dg_inter.cub','igmh-phenol/sl2r.cub']],
  ['nci',['phenol-dimer/func2.cub','phenol-dimer/func1.cub']],
  ['clf3',['ClF3.chg']],
  ['polyyne',['polyyne.pqr']]
]);

export async function sampleBytes(key){
  const {files}=await import('./multiwfn-sample-data.mjs');
  if(!Object.hasOwn(files,key))throw Error('Unknown Multiwfn sample');
  const bytes=Uint8Array.from(atob(files[key]),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const cube=bytes=>readCube({size:bytes.length,read:(at,n)=>bytes.subarray(at,at+n)});
const structure=atoms=>({units:'angstrom',pbc:[false,false,false],explicitIds:true,
  atoms:atoms.map(({element,position},i)=>({element,position:[...position],id:i+1}))});

export async function openMultiwfnSample(id) {
  const names=cases.get(id);
  if(!names)throw Error('Unknown Multiwfn example');
  const files=await Promise.all(names.map(async name=>({name,bytes:await sampleBytes(name)})));
  const text=i=>new TextDecoder('utf-8',{fatal:true}).decode(files[i].bytes);
  const name=i=>'Multiwfn 3.8 example / '+id+' / '+names[i].split('/').pop();
  const sample={id,files};
  if(id==='igmh'||id==='nci'){
    const [a,b]=await Promise.all(files.map(file=>cube(file.bytes)));
    sample.frame=structure(a.atoms);
    matchResultAtoms(sample.frame,b.atoms);
    sample.grid={a,b,name:name(0)+' | '+names[1].split('/').pop(),method:id.toUpperCase(),
      fieldName:id==='igmh'?'δg_inter':'RDG'};
  }else{
    const values=parseCharges(text(0),{format:id==='polyyne'?'pqr':'chg'});
    sample.frame=structure(values);
    const mapping=matchResultAtoms(sample.frame,values);
    const byAtom=[];
    mapping.forEach((j,i)=>{byAtom[j]=values[i];});
    sample.charge={name:name(0),values,byAtom,mapping,range:Math.max(...values.map(atom=>Math.abs(atom.charge)))};
    if(id==='water'){
      sample.topology={name:name(1)+' | paths.pdb',...linkCriticalPointAtoms(sample.frame,readCriticalPoints(text(1))),
        path:readTopologyPaths(text(2))};
      sample.orders={name:name(3),groups:parseBondOrderMatrix(text(3),sample.frame.atoms.length,'Mayer')};
    }
  }
  const {atoms}=sample.frame;
  const xyz=[atoms.length,'Multiwfn 3.8 example / '+id+' / Angstrom',
    ...atoms.map(atom=>[atom.element,...atom.position].join(' ')),''].join('\n');
  files.unshift({name:id+'.xyz',text:xyz});
  files.push({name:'README.txt',text:[
    'Multiwfn 3.8 (dev, 2024-Nov-13), official examples. For learning the import workflow only.',
    'Multiwfn 官方示例的输出节选，仅供练习导入。示例网格较粗，不用于定量结论。',
    'Open the XYZ, then import the matching results in Analysis > Interactions > Electronic structure results.',
    '打开 XYZ 后在分析 → 相互作用 → 电子结构结果中导入配套文件。',
    ({water:'H2O.fch / Mulliken charges / Mayer matrix / QTAIM. CPs.txt in Bohr, PDB in angstrom.',
      igmh:'PhenolDimer.wfn / IGMH fragments 1-13 and 14-26 / dg_inter.cub + sl2r.cub / isovalue 0.01.',
      nci:'PhenolDimer.wfn / NCI / func2.cub (RDG) + func1.cub (sign(lambda2)rho) / isovalue 0.5.',
      clf3:'ClF3.chg / charge method unspecified.',polyyne:'polyyne.pqr / charge method unspecified.'})[id],
    'https://www.umsyar.com/multiwfn/','For published work using Multiwfn, cite both papers in the main text.',
    'T. Lu, F. Chen, J. Comput. Chem. 33, 580–592 (2012). https://doi.org/10.1002/jcc.22885',
    'T. Lu, J. Chem. Phys. 161, 082503 (2024). https://doi.org/10.1063/5.0216272',''
  ].join('\n')});
  return sample;
}
