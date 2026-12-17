import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readCube} from '../web/structure/cube-field.mjs';
import {findHydrogenBonds,hydrogenBondStats,hydrogenBondsDat,hydrogenDefaults} from '../web/structure/hydrogen-bonds.mjs';
import {assertMatchedAtoms,interactionScatter,linkCriticalPointAtoms,matchResultAtoms,parseBondOrderMatrix,parseBondOrderPairs,
  parseCharges,readCriticalPoints,readTopologyPaths,weakGridRole,weakInteractionSurface} from '../web/structure/multiwfn-results.mjs';

const model=(points,step=0,cell,pbc)=>({units:'angstrom',explicitIds:true,step,cell,pbc,
  atoms:points.map(([element,x,y=0,z=0],i)=>({id:i+1,element,position:[x,y,z]}))});
const loadCube=bytes=>readCube({size:bytes.length,read:async(at,n)=>bytes.subarray(at,at+n)});
import {openMultiwfnSample,sampleBytes} from '../web/structure/multiwfn-samples.mjs';
const real=process.env.RDT_MULTIWFN_SAMPLES;
const load=async name=>real ? readFile(join(real,name)) : Buffer.from(await sampleBytes(name));

test('offline Multiwfn examples include matching XYZ and reusable original result files',async()=>{
  for(const [id,count] of [['water',3],['igmh',26],['nci',26],['polyyne',16],['clf3',4]]){
    const {frame,files,charge,topology,orders,grid}=await openMultiwfnSample(id);
    assert.equal(frame.atoms.length,count);
    assert.equal(files[0].name,id+'.xyz');
    assert.equal(files[0].text.trim().split('\n').length,count+2);
    assert.match(files.at(-1).text,/10\.1002\/jcc\.22885/);
    assert.equal(new Set(files.map(file=>file.name)).size,files.length);
    for(const file of files){
      assert.ok(!file.name.includes('..')&&!file.name.startsWith('/'));
      assert.doesNotMatch(file.text??Buffer.from(file.bytes).toString(),/(?:\b[A-Za-z]:[\\/]|\/home\/|\/Users\/|\/mnt\/[a-z]\/)/im);
    }
    if(grid)assert.equal(grid.method,id.toUpperCase());
    else assert.equal(charge.byAtom.length,count);
    if(id==='water'){
      assert.equal(topology.path.count,120);
      assert.equal(orders.groups[0].rows.length,3);
    }
  }
  await assert.rejects(openMultiwfnSample('__proto__'),/Unknown/);
  await assert.rejects(sampleBytes('../water.xyz'),/Unknown/);
});

test('geometric hydrogen bonds use the same donor and acceptor images for both distances and angle',()=>{
  const cell=[[10,0,0],[4,9,0],[1,2,10]];
  const frame=model([['O',8.55],['H',9.55],['O',.95]],0,cell,[true,false,false]);
  const result=findHydrogenBonds(frame);
  assert.equal(result.bonds.length,1);
  const [bond]=result.bonds;
  assert.deepEqual(bond.shift,[1,0,0]);
  assert.deepEqual(bond.donorShift,[0,0,0]);
  assert.deepEqual(bond.to,[10.95,0,0]);
  assert.ok(Math.abs(bond.ha-1.4)<1e-9);
  assert.ok(Math.abs(bond.da-2.4)<1e-9);
  assert.equal(bond.angle,180);
  assert.equal(findHydrogenBonds(frame,{...hydrogenDefaults,periodic:false}).bonds.length,0);
  assert.equal(findHydrogenBonds(frame,{...hydrogenDefaults,exclude:['3']}).bonds.length,0);
  const bent=model([['O',0],['H',1],['O',1.2,1.4]]);
  assert.equal(findHydrogenBonds(bent).bonds.length,0);
  const shared=model([['O',0],['H',1],['O',2.01]]);
  assert.equal(findHydrogenBonds(shared).ambiguous,1);
  assert.equal(findHydrogenBonds(shared).bonds.length,0);
  const twoImages=model([['O',0],['H',1]],0,[[2,0,0],[0,6,0],[0,0,6]],[true,false,false]);
  assert.equal(findHydrogenBonds(twoImages).ambiguous,1,'both equally close donor images count toward ambiguity');
  assert.equal(findHydrogenBonds(model([['O',0],['O',2]])).noPartners,true);
});

test('trajectory hydrogen bonds keep per-frame counts, stable IDs and sampled occupancy',async()=>{
  const first=model([['O',0],['H',1],['O',2.9]],20);
  const second={...first,step:22,atoms:[first.atoms[2],first.atoms[0],first.atoms[1]]};
  const last=model([['O',0],['H',1],['O',4.5]],25);
  const frames=[first,second,last];
  const range={start:0,end:2,stride:1};
  const result=await hydrogenBondStats(async i=>frames[i],hydrogenDefaults,range);
  assert.deepEqual(result.histories.map(row=>[row.frame,row.step,row.bonds]),[[1,20,1],[2,22,1],[3,25,0]]);
  assert.equal(result.occupancy.length,1);
  assert.equal(result.occupancy[0].longest,2);
  assert.ok(Math.abs(result.occupancy[0].percent-200/3)<1e-9);
  assert.match(hydrogenBondsDat({history:result,settings:hydrogenDefaults}),/occupancy_percent.*longest_sample_run/);
  await assert.rejects(hydrogenBondStats(async()=>({...first,explicitIds:false}),hydrogenDefaults,range),/原子顺序未确认/);
  await assert.rejects(hydrogenBondStats(async i=>i ? model([['O',0],['H',1],['F',2.9]]) : first,hydrogenDefaults,range),/元素/);
  const reset=await hydrogenBondStats(async i=>i ? {...first,step:0} : first,hydrogenDefaults,{...range,end:1});
  assert.equal(reset.occupancy[0].longest,1);
  assert.equal(reset.clockReset,true);
  const duplicate={...second,atoms:[first.atoms[0],first.atoms[0],first.atoms[1]]};
  await assert.rejects(hydrogenBondStats(async i=>i ? duplicate : first,hydrogenDefaults,{...range,end:1}),/原子 ID/);
});

test('charge and bond-order reports validate identities, signed values and matrix completeness',()=>{
  const frame=model([['Cl',0],['F',1.7]]);
  const charges=parseCharges('Cl 0 0 0 .23\nF 1.7 0 0 -2.3D-1\n');
  assert.doesNotThrow(()=>assertMatchedAtoms(frame,charges));
  assert.throws(()=>assertMatchedAtoms(frame,[...charges].reverse()),/元素不一致/);
  assert.throws(()=>assertMatchedAtoms(frame,[charges[0],{...charges[1],position:[1.5,0,0]}]),/坐标/);
  const groups=parseBondOrderPairs('Bond orders with absolute value > 0\n# 1: 1(Cl) 2(F ) -0.30\nTotal valences and free valences defined by Mayer:\n',2);
  assert.deepEqual(groups[0].rows,[{a:0,b:1,first:'Cl',second:'F',value:-.3}]);
  assert.equal(groups[0].name,'Mayer');
  const matrix='***** Bond order matrix *****\n1 2\n1 0.0 .7\n2 .7 0.0';
  assert.equal(parseBondOrderMatrix(matrix,2,'Mayer')[0].rows[0].value,.7);
  assert.equal(parseBondOrderMatrix('Bond order matrix\n1 2\n1 0 1\n2 1 0',2)[0].rows[0].value,1);
  assert.throws(()=>parseBondOrderMatrix(matrix.replace('2 .7','2 .3'),2),/不一致/);
  assert.throws(()=>parseBondOrderMatrix('Bond order matrix\n1 2\n1 1.0',2),/不完整/);
});

test('geometry matching reorders PQR charges across a periodic boundary and rejects ambiguous positions',()=>{
  const frame=model([['Cl',.1],['F',1.7]],0,[[10,0,0],[0,10,0],[0,0,10]],[true,false,false]);
  const charges=parseCharges('REMARK Generated by Multiwfn\nHETATM 1 F MOL A 1 1.7 0 0 -.2 1.7\nHETATM 2 Cl MOL 1 10.1 0 0 .2 1.8\nEND\n',{format:'pqr'});
  assert.deepEqual([...matchResultAtoms(frame,charges,{periodic:true})],[1,0]);
  assert.throws(()=>matchResultAtoms(frame,charges),/与当前结构不一致/);
  const overlap=model([['O',0],['O',.02]]);
  assert.throws(()=>matchResultAtoms(overlap,overlap.atoms),/无法唯一匹配/);
});

test('QTAIM keeps the reported nucleus and connected atom order with local fields and units',()=>{
  const pts=readCriticalPoints('--- CP 1, Type (3,-3) ---\nCorresponding nucleus: 1(O )\nPosition (Bohr): 0 0 0\n'+
    '--- CP 2, Type (3,-1) ---\nConnected atoms: 1(O ) -- 2(H )\nPosition (Bohr): 1 0 0\n'+
    'Density of all electrons: 2.5D-1\nLaplacian of electron density: -4.2e-1\n');
  assert.equal(pts[0].nucleus.element,'O');
  assert.deepEqual(pts[1].connected.map(atom=>atom.index),[0,1]);
  assert.ok(Math.abs(pts[1].position[0]-.52917721)<1e-8);
  assert.equal(pts[1].density,.25);
  assert.equal(pts[1].laplacian,-.42);
  const linked=linkCriticalPointAtoms(model([['H',1],['O',0]]),[...pts,{
    id:3,type:'NCP',position:[1,0,0],nucleus:{index:1,element:'H'}
  }]);
  assert.equal(linked.reordered,true);
  assert.equal(linked.points[0].anchor,1);
  assert.deepEqual(linked.points[1].connected.map(atom=>atom.targetIndex),[1,0]);
});

test('weak-interaction CUBE meshes use interpolated signed density and reject shifted grids',async()=>{
  const cube=values=>loadCube(Buffer.from('title\ncomment\n0 0 0 0\n-2 1 0 0\n-2 0 1 0\n-2 0 0 1\n'+values+'\n'));
  const [ridge,sign]=await Promise.all([cube('0 0 0 0 1 1 1 1'),cube('-.04 -.04 -.04 -.04 .02 .02 .02 .02')]);
  const mesh=weakInteractionSurface(ridge,sign,.5,.05);
  assert.ok(mesh.faces.length>0);
  assert.ok(mesh.faces.every(face=>Math.abs(face.scalar+.01)<1e-8 && face.points.every(p=>p[0]===.5)));
  assert.equal(interactionScatter(ridge,sign).rows.length,8);
  assert.equal(interactionScatter(ridge,sign,{n:5}).rows.length,5);
  assert.equal(weakGridRole('D:/output/dg_inter.cube'),'δg_inter');
  assert.equal(weakGridRole('SL2R.cub'),'sign');
  assert.equal(weakInteractionSurface(ridge,sign,2,.05).faces.length,0);
  assert.throws(()=>weakInteractionSurface(sign,ridge,.5,.05),/明显负值/);
  assert.throws(()=>weakInteractionSurface(ridge,{...sign,origin:[.1,0,0]},.5,.05),/同一原点/);
});

test('actual Multiwfn CPs exports, Angstrom summary, PQR and IGMH grid pair',async()=>{
  const [txt,pdb,log,pqr,dg,signed]=await Promise.all([
    'cp-variants/CPs.txt','cp-variants/CPs.pdb','cp-variants/angstrom.log','polyyne.pqr',
    'igmh-phenol/dg_inter.cub','igmh-phenol/sl2r.cub'].map(load));
  const bohr=readCriticalPoints(txt.toString()),angstrom=readCriticalPoints(log.toString(),{summaryUnit:'angstrom'});
  const visual=readCriticalPoints(pdb.toString());
  assert.equal(bohr.length,5);
  for (const actual of [angstrom,visual]) for (const [i,entry] of actual.entries()) {
    assert.equal(entry.type,bohr[i].type);
    assert.ok(entry.position.every((value,j)=>Math.abs(value-bohr[i].position[j])<.001));
  }
  assert.equal(parseCharges(pqr.toString(),{format:'pqr'}).length,16);
  const [metric,sign]=await Promise.all([loadCube(dg),loadCube(signed)]);
  assert.deepEqual([...matchResultAtoms({units:'angstrom',atoms:metric.atoms},sign.atoms)],metric.atoms.map((_,i)=>i));
  assert.ok(weakInteractionSurface(metric,sign,.01,.05).faces.length>0);
  assert.ok(interactionScatter(metric,sign,{maximum:.1}).rows.length>100);
});

test('Multiwfn 3.8 water outputs and bundled chlorine trifluoride charges',async()=>{
  const [cp,paths,bond,mat,charges,log,func1,func2]=await Promise.all(
    ['CPprop.txt','paths.pdb','bond.log','bndmat.txt','ClF3.chg','topology.log','phenol-dimer/func1.cub','phenol-dimer/func2.cub'].map(load));
  const points=readCriticalPoints(cp.toString()),curve=readTopologyPaths(paths.toString());
  assert.equal(points.length,5);
  assert.equal(readCriticalPoints(log.toString()).filter(point=>point.type==='BCP').length,2);
  assert.equal(points.filter(point=>point.type==='BCP' && point.connected.length===2 &&
    Number.isFinite(point.density) && Number.isFinite(point.ellipticity)).length,2);
  assert.equal(curve.count,120);
  assert.equal(curve.edges.length,116);
  const pairs=parseBondOrderPairs(bond.toString(),3);
  assert.equal(pairs[0].rows.filter(row=>Math.abs(row.value-.89827717)<1e-8).length,2);
  const matrix=parseBondOrderMatrix(mat.toString(),3,'Mayer');
  assert.equal(matrix[0].rows.length,3);
  assert.ok(matrix[0].rows.some(row=>row.value<0));
  assert.ok(Math.abs(parseCharges(charges.toString()).reduce((sum,atom)=>sum+atom.charge,0))<1e-5);
  const [sign,ridge]=await Promise.all([loadCube(func1),loadCube(func2)]);
  assert.doesNotThrow(()=>assertMatchedAtoms({units:'angstrom',atoms:ridge.atoms},sign.atoms));
  assert.ok(weakInteractionSurface(ridge,sign,.5,.05).faces.length>0);
  assert.ok(interactionScatter(ridge,sign).rows.length>0);
});
