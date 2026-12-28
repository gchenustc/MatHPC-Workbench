import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,checkModel,energyDifference,potentials} from '../web/structure/energy-calculator.mjs';
import {dpaElements,dpaIndices,dpaLayouts} from '../web/structure/potential-dpa-index.mjs';
import {dpaKernel} from '../web/structure/potential-dpa.mjs';
import {checkPotential} from '../web/structure/potential-check.mjs';
import {verifiedBytes} from '../web/structure/potential-files.mjs';
import {sourceFor} from '../web/structure/potential-sources.mjs';

const local={skip:!process.env.RDT_MODEL_FIXTURES&&'Set RDT_MODEL_FIXTURES to the parent of dpa-qa/dpa33.pt and dpa-qa/dpa32.pt'};
const archives={
  dpa33:[41612295,'36fe440c111108d60cda54aa7d3fccac743794de25abef4d49564b9fb896a55b',140,1401566],
  dpa32:[64800782,'876354744aeaae17b2639a6a690514470273784f2b4836280850f50cbb799165',499,4816708]
};

test('DPA reads aligned, disjoint tensor spans from two fixed archives and selects the requested branch',async()=>{
  for(const [id,[branch,size]] of Object.entries({
    dpa33omat:['Omat24',82],dpa33csp:['MPGen_OpenCSP',80],
    dpa32omat:['OMat24',89],dpa32csp:['MPGen_OpenCSP',83]
  })){
    const [bytes,sha256,count,floats]=archives[id.slice(0,5)];
    assert.deepEqual(dpaIndices[id],{table:id,bytes,sha256,branch});
    const source=sourceFor(id);
    for(const [key,value] of Object.entries(dpaIndices[id]))assert.equal(source[key],value,id+' '+key);
    const names=new Set();
    let end=0,total=0;
    for(const [key,start,shape] of [...dpaLayouts[id]].sort((a,b)=>a[1]-b[1])){
      assert.ok(!names.has(key)&&start>=end&&start%4===0,key);
      names.add(key);
      assert.ok(shape.length&&shape.every(x=>Number.isInteger(x)&&x>0));
      const n=shape.reduce((a,b)=>a*b);
      end=start+n*4;total+=n;
      assert.ok(end<=bytes,key);
    }
    assert.equal(names.size,count);
    assert.equal(total,floats);
    assert.deepEqual(potentials[id].elements,dpaElements(id));
    assert.equal(new Set(dpaElements(id)).size,size);
    await assert.rejects(verifiedBytes(id,new Uint8Array(1)),{code:'invalid'});
  }
  await assert.rejects(verifiedBytes('dpa33omat',new Uint8Array(archives.dpa33[0])),{code:'invalid'});
});

test('DPA checks observed elements per head, local size limits and default charge/spin before loading',()=>{
  const frame=(element,n=1)=>({atoms:Array(n).fill({element}),pbc:[true,true,true]});
  assert.doesNotThrow(()=>checkModel(frame('Pu'),'dpa32omat'));
  assert.throws(()=>checkModel(frame('Pu'),'dpa32csp'),{english:/Pu/});
  assert.doesNotThrow(()=>checkModel(frame('Kr'),'dpa33csp'));
  assert.throws(()=>checkModel(frame('Kr'),'dpa33omat'),{english:/Kr/});
  for(const id of Object.keys(dpaIndices)){
    assert.throws(()=>checkModel(frame('Si',129),id),{english:/128/});
    assert.throws(()=>checkModel(frame('Si'),id,{charge:1}),{english:/charge/});
    assert.throws(()=>checkModel(frame('Si'),id,{multiplicity:3}),{english:/spin/});
  }
  const edge={r:2,j:0,x:2,y:0,z:0};
  assert.throws(()=>dpaKernel({arrays:{}},[14],()=>Array(301).fill(edge)),{english:/neighbors/});
  assert.throws(()=>dpaKernel({arrays:{}},[14,14,14],()=>Array(180).fill(edge)),{english:/angles/});
});

// Independent DeePMD-kit 3.2.0b0 CPU outputs from tools/check_potential_dpa.py
// --reference. Units are eV, eV/Å and tensile stress in eV/Å³ (-virial/V).
const cases={
  sic:{elements:['Si','C'],positions:[[0,0,0],[1.1,1.19,1.09]],cell:[[0,2.2,2.2],[2.2,0,2.2],[2.2,2.2,0]]},
  fe:{elements:['Fe'],positions:[[0,0,0]],cell:[[2.81,0.06,0],[0,2.89,0],[0,0.03,2.91]]},
  feo:{elements:['Fe','O','Fe'],positions:[[0,0,0],[1.9,0.3,0.2],[1.85,2.18,0.3]],cell:[[4.9,0.1,0],[0,5,0.22],[0,0.04,5.1]]},
  open:{elements:['Al','O','Si'],positions:[[0,0,0],[2.04,-0.1,0.2],[5.31,0.6,0.5]],cell:null},
  noangles:{elements:['Si','Si'],positions:[[0,0,0],[5.2,0.45,0.3]],cell:null},
};
const reference={
  dpa33omat:{
    sic:{energy:-14.98962152,energies:[-6.0209619999,-8.9686595201],
      forces:[[0.0581743404,1.4707366365,-0.1704953738],[-0.0581744708,-1.4707366284,0.1704953418]],
      stress:[[0.0111356333,-0.0035442715,0.0316307181],[-0.0035442791,0.0203955843,0.0013710807],[0.0316307129,0.0013710885,0.0112475255]]},
    fe:{energy:-6.3490953892,energies:[-6.3490953892],
      forces:[[5e-10,1.18e-8,-2.3e-9]],
      stress:[[0.1231505497,-0.0004628734,-0.0000228511],[-0.0004628721,0.1276912498,-0.0000876278],[-0.0000228497,-0.0000876285,0.128022798]]},
    feo:{energy:-13.7614737153,energies:[-3.3717529774,-7.0063133836,-3.3834073544],
      forces:[[0.5082835996,-0.0896185534,0.2016058492],[-0.4462700339,0.0709260252,-0.1537066923],[-0.0620136065,0.0186925006,-0.0478991409]],
      stress:[[0.0342436675,-0.0032293058,0.0006556197],[-0.0032293053,0.0279330481,0.000972256],[0.00065562,0.0009722558,-0.0013172921]]},
    open:{energy:-8.2395728827,energies:[-2.0983263254,-4.7649488449,-1.3762977123],
      forces:[[4.1501526833,-0.1645263731,0.4059464931],[-3.1710510254,0.3498443663,-0.3155396879],[-0.9791017771,-0.1853180081,-0.0904068276]],
      stress:null},
    noangles:{energy:-2.7170877457,energies:[-1.3585438728,-1.3585438728],
      forces:[[0.5507216454,0.0476586074,0.0317724049],[-0.5507216454,-0.0476586074,-0.0317724049]],
      stress:null},
  },
  dpa33csp:{
    sic:{energy:-279.3899347782,energies:[-115.7487297058,-163.6412050724],
      forces:[[0.0549605045,1.4732633895,-0.17066494],[-0.0549603656,-1.4732635284,0.1706650162]],
      stress:[[0.0106877719,-0.0035691526,0.0316738044],[-0.0035691469,0.0192216685,0.0013815046],[0.0316738117,0.0013815025,0.0108095759]]},
    fe:{energy:-3217.2435507774,energies:[-3217.2435507774],
      forces:[[2.11e-8,2.5e-8,-6.64e-8]],
      stress:[[0.1880931103,0.0011536718,-0.000010298],[0.0011536736,0.1771606642,0.0005213532],[-0.0000102954,0.0005213524,0.1741854188]]},
    feo:{energy:-6881.4580938816,energies:[-3215.8408405781,-449.7319407463,-3215.8853125572],
      forces:[[3.4359337452,0.6537603465,0.5509391709],[-2.8318843731,2.3067866075,-0.2174695928],[-0.6040498791,-2.960546488,-0.3334695652]],
      stress:[[0.0921465723,0.0046940494,0.0053925727],[0.0046940406,0.0965831625,0.0054705088],[0.0053925724,0.00547051,0.0040587544]]},
    open:{energy:-619.7464642525,energies:[-61.4521975517,-447.694018364,-110.6002483368],
      forces:[[4.3644461632,-0.17814821,0.4270302951],[-3.286434412,0.3865844011,-0.327595681],[-1.0780121088,-0.2084361762,-0.0994346067]],
      stress:null},
    noangles:{energy:-220.8018379211,energies:[-110.4009189606,-110.4009189606],
      forces:[[0.4785337448,0.0414115712,0.0276077185],[-0.4785337448,-0.0414115712,-0.0276077185]],
      stress:null},
  },
  dpa32omat:{
    sic:{energy:-15.01788342,energies:[-6.0996428728,-8.9182405472],
      forces:[[0.0605795594,1.6070063626,-0.1843656385],[-0.0605796106,-1.6070061939,0.1843655832]],
      stress:[[0.0054056816,-0.0035619356,0.0313424595],[-0.0035619395,0.0144495809,0.0015469082],[0.031342438,0.0015469136,0.0055272482]]},
    fe:{energy:-6.4223483801,energies:[-6.4223483801],
      forces:[[-2.55e-8,3.1e-9,1.9e-8]],
      stress:[[0.1153945953,-0.0000733972,0.0000118753],[-0.0000733958,0.1208805057,0.0000091148],[0.0000118768,0.0000091147,0.1217598223]]},
    feo:{energy:-13.7569804192,energies:[-3.4570529461,-6.8186285496,-3.4812989235],
      forces:[[-0.0685551935,-0.4016341172,0.1238249198],[-0.1313120085,-0.1958395537,-0.1287350266],[0.1998672428,0.5974736795,0.0049101086]],
      stress:[[0.0324331268,-0.0064446068,-0.0001610242],[-0.0064446071,0.0209935669,0.0004093883],[-0.0001610246,0.000409388,0.0064697392]]},
    open:{energy:-7.8725041747,energies:[-2.0552677512,-4.8069627285,-1.010273695],
      forces:[[3.8563485146,-0.1543048024,0.3772422075],[-2.7915828228,0.360568732,-0.2790386975],[-1.0647656918,-0.2062639594,-0.0982034802]],
      stress:null},
    noangles:{energy:-1.9364023209,energies:[-0.9682011604,-0.9682011604],
      forces:[[-0.2431022227,-0.0210376922,-0.0140251294],[0.2431022227,0.0210376922,0.0140251294]],
      stress:null},
  },
  dpa32csp:{
    sic:{energy:-279.4296656847,energies:[-115.8410098553,-163.5886558294],
      forces:[[0.0611671063,1.6551239156,-0.1894824551],[-0.061167099,-1.6551238834,0.1894824396]],
      stress:[[0.0018042169,-0.0035928364,0.0315597604],[-0.0035928424,0.0112726103,0.0016064509],[0.0315597584,0.0016064589,0.0019306194]]},
    fe:{energy:-3217.1260111332,energies:[-3217.1260111332],
      forces:[[-9.5e-9,3.9e-9,-5.47e-8]],
      stress:[[0.1937465021,-0.0002575663,-0.0000610056],[-0.0002575646,0.179112847,0.0000291779],[-0.0000610055,0.000029176,0.1750902563]]},
    feo:{energy:-6882.0961605906,energies:[-3216.0627303123,-449.8997740149,-3216.1336562634],
      forces:[[3.3017247501,0.8640593066,0.5247882681],[-2.7043233485,2.2895144218,-0.2238899899],[-0.5974013757,-3.1535734688,-0.3008982784]],
      stress:[[0.092706358,0.0085541618,0.005465162],[0.0085541552,0.099036163,0.005869119],[0.0054651624,0.0058691192,0.0163643977]]},
    open:{energy:-619.7134628296,energies:[-61.4092581272,-447.7705562115,-110.5336484909],
      forces:[[3.9351475239,-0.1775115728,0.3854305148],[-2.424677372,0.4912540317,-0.2466255426],[-1.5104699135,-0.3137424588,-0.1388049722]],
      stress:null},
    noangles:{energy:-220.1966176033,energies:[-110.0983085632,-110.0983090401],
      forces:[[0.5051252842,0.0437127613,0.0291418452],[-0.5051252842,-0.0437127613,-0.0291418452]],
      stress:null},
  },
};

function geometry({cell,elements,positions}){
  const atoms=elements.map((element,i)=>({element,position:positions[i]}));
  return {units:'angstrom',atoms,cell,pbc:Array(3).fill(!!cell)};
}

function close(actual,expected,tol){
  if(Array.isArray(expected)){
    assert.equal(actual.length,expected.length);
    expected.forEach((x,i)=>close(actual[i],x,tol));
  }else if(expected===null)assert.equal(actual,null);
  else assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<tol,actual+' differs from '+expected);
}

for(const [model,outputs] of Object.entries(reference)){
  for(const [key,expected] of Object.entries(outputs))test(model+' CPU reference on '+key,local,async()=>{
    const result=await calculate(geometry(cases[key]),{model});
    close(result.energy,expected.energy,1e-5);
    close(result.energies,expected.energies,6e-6);
    close(result.forces,expected.forces,1e-5);
    close(result.stress,expected.stress,1e-6);
    const pressure=expected.stress&&-160.2176634*expected.stress.reduce((s,row,i)=>s+row[i],0)/3;
    close(result.pressure,pressure,.00015);
    close(result.netForce,[0,0,0],1e-10);
    if(key==='sic')assert.equal((await checkPotential(model)).sha256,sourceFor(model).sha256);
  });

  test(model+' force and shear stress agree with centered energy differences',local,async()=>{
    const frame=geometry(cases.feo),result=await calculate(frame,{model}),h=.003;
    async function derivative(change){
      const a=structuredClone(frame),b=structuredClone(frame);
      change(a,h);change(b,-h);
      return ((await calculate(a,{model})).energy-(await calculate(b,{model})).energy)/(2*h);
    }
    for(let i=0;i<3;i++){
      const force=-await derivative((f,d)=>{f.atoms[1].position[i]+=d;});
      close(force,result.forces[1][i],.001);
      const j=(i+1)%3;
      const shear=await derivative((f,d)=>{
        for(const row of [...f.cell,...f.atoms.map(a=>a.position)])row[j]+=d*row[i];
      });
      close(shear/result.volume,result.stress[i][j],1e-5);
    }
  });
}

test('DPA distinguishes branches sharing a checkpoint and handles empty neighborhoods',local,async()=>{
  const frame={units:'angstrom',atoms:[{element:'Si',position:[0,0,0]}]};
  for(const family of Object.keys(archives)){
    const run=suffix=>calculate(frame,{model:family+suffix});
    const a=await run('omat'),b=await run('csp');
    assert.equal(a.modelDigest,b.modelDigest);
    assert.equal(energyDifference(a,b),null);
    assert.notEqual(a.energy,b.energy);
    close(a.forces,[[0,0,0]],1e-12);
    assert.ok(a.warnings.includes('isolated'));
  }
});

test('DPA-3.3 replays large directed graphs without changing site order or derivatives',local,async()=>{
  const model='dpa33omat',frame=geometry(cases.sic),expected=reference[model].sic;
  const atoms=Array.from({length:4},(_,k)=>frame.atoms.map(({element,position})=>({
    element,position:position.map((x,i)=>x+k*frame.cell[0][i])
  }))).flat();
  const cell=[frame.cell[0].map(x=>4*x),...frame.cell.slice(1)],progress=[];
  const result=await calculate({...frame,cell,atoms},{model,progress:v=>progress.push(v)});
  close(result.energy/4,expected.energy,1e-5);
  close(result.stress,expected.stress,1e-6);
  atoms.forEach((_,i)=>{
    close(result.energies[i],expected.energies[i%2],6e-6);
    close(result.forces[i],expected.forces[i%2],1e-5);
  });
  assert.equal(progress.at(-1),1);
  assert.ok(progress.every((v,i)=>i===0?v===0:v>=progress[i-1]));
});
