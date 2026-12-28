import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,checkModel,potentials} from '../web/structure/energy-calculator.mjs';
import {checkPotential} from '../web/structure/potential-check.mjs';
import {cspIndices,cspLayouts,cspElements} from '../web/structure/potential-csp-index.mjs';
import {cspCheckpoint} from '../web/structure/potential-csp.mjs';
import {loadGraphModel} from '../web/structure/potential-runtime.mjs';
import {sourceFor} from '../web/structure/potential-sources.mjs';

const local={skip:!process.env.RDT_MODEL_FIXTURES&&'Set RDT_MODEL_FIXTURES to the directory containing csp-qa/OpenCSP_models.zip'};
const digest='2b6c7585cc9a2ed9b6b8933cc83555104d0b0c580f6adcf801691e082dc48b51';
const bytes=196625282;

test('OpenCSP pins one original archive and three nonoverlapping checkpoints',async()=>{
  assert.deepEqual(Object.keys(cspIndices),['csp6','csp12','csp24']);
  let end=0;
  const digests=new Set();
  for(const [id,{member,layers}] of Object.entries(cspIndices)){
    const source=sourceFor(id);
    assert.equal(source.sha256,digest);
    assert.equal(source.bytes,bytes);
    assert.equal(source.table,id);
    assert.equal(source.filename,'OpenCSP_models.zip');
    assert.equal(id,'csp'+layers);
    assert.ok(member.offset>=end&&member.compressed>0);
    end=member.offset+member.compressed;
    assert.ok(end<=bytes);
    assert.match(member.sha256,/^[0-9a-f]{64}$/);
    digests.add(member.sha256);
    await assert.rejects(cspCheckpoint(id,new ArrayBuffer(1)),{code:'invalid'});
  }
  assert.equal(digests.size,3);
  await assert.rejects(cspCheckpoint('constructor',null),{code:'invalid'});
  assert.equal(cspElements('csp8'),undefined);
});

test('OpenCSP refuses malformed DEFLATE data before interpreting numeric offsets',local,async()=>{
  const raw=new ArrayBuffer(bytes);
  new Uint8Array(raw)[cspIndices.csp6.member.offset]=7; // reserved block type
  await assert.rejects(cspCheckpoint('csp6',raw),{code:'invalid'});
});

test('OpenCSP checks disjoint Float64 spans and limits the adapter to H through Bi',()=>{
  const counts={csp6:1324727,csp12:2486711,csp24:4810679};
  for(const [id,{member,layers}] of Object.entries(cspIndices)){
    const names=new Set();
    let end=0,total=0;
    for(const [key,pos,shape] of [...cspLayouts[id]].sort((a,b)=>a[1]-b[1])){
      assert.ok(Number.isSafeInteger(pos)&&pos%8===0&&pos>=end,key);
      assert.ok(shape.length&&shape.every(v=>Number.isSafeInteger(v)&&v>0));
      const count=shape.reduce((p,c)=>p*c);
      total+=count;
      end=pos+8*count;
      assert.ok(end<=member.bytes&&!names.has(key),key);
      names.add(key);
    }
    assert.equal(names.size,15+20*layers);
    assert.equal(total,counts[id]);
    assert.equal(cspElements(id).length,83);
    assert.deepEqual(cspElements(id),potentials.nep89.elements.slice(0,83));
    const pbc=[true,true,true];
    const input=element=>checkModel({pbc,atoms:[{element}]},id);
    assert.doesNotThrow(()=>input('Bi'));
    assert.throws(()=>input('U'),{english:/U\./});
  }
});

// Generated on CPU with tools/check_potential_csp.py --reference,
// torch 2.8.0 and DeePMD-kit 3.1.0. The cases use Cartesian Å and contain
// [total eV, site eV, forces in eV/Å, tensile stress in eV/Å³ or null].
const geometries={
  sic:[['Si','C'],[[0,0,0],[1.1,1.19,1.09]],[[0,2.2,2.2],[2.2,0,2.2],[2.2,2.2,0]]],
  fe:[['Fe'],[[0,0,0]],[[2.81,.06,0],[0,2.89,0],[0,.03,2.91]]],
  feo:[['Fe','O','Fe'],[[0,0,0],[1.9,.3,.2],[1.85,2.18,.3]],[[4.9,.1,0],[0,5,.22],[0,.04,5.1]]],
  open:[['Al','O','Si'],[[0,0,0],[2.04,-.1,.2],[5.31,.6,.5]],null],
  noangles:[['Si','Si'],[[0,0,0],[5.2,.45,.3]],null]
};
const refs={
  csp6:{
    sic:[-279.430559409,[-116.230495533,-163.200063876],
      [[0.049053036,1.643329692,-0.188367027],[-0.049053036,-1.643329692,0.188367027]],
      [[0.021427097,-0.004498378,0.038847726],[-0.004498378,0.030522169,0.001350792],[0.038847726,0.001350792,0.021549251]]],
    fe:[-3217.283416591,[-3217.283416591],
      [[0,0,0]],
      [[0.181297815,0.00078152,-0.00001533],[0.00078152,0.172543293,0.000411317],[-0.00001533,0.000411317,0.170203814]]],
    feo:[-6881.631008864,[-3216.170826125,-449.274542747,-3216.185639993],
      [[3.019252103,0.787252262,0.507131632],[-2.39122405,2.022872984,-0.197864121],[-0.628028053,-2.810125246,-0.309267511]],
      [[0.08491633,0.007956315,0.004818611],[0.007956315,0.090308238,0.00544676],[0.004818611,0.00544676,0.003673846]]],
    open:[-619.711125721,[-61.672198438,-447.517681579,-110.521245704],
      [[3.422444453,-0.145830617,0.335008799],[-2.521020887,0.325110896,-0.251981885],[-0.901423566,-0.179280278,-0.083026914]],
      null],
    noangles:[-220.489862676,[-110.244931338,-110.244931338],
      [[0.16635855,0.014396413,0.009597609],[-0.16635855,-0.014396413,-0.009597609]],
      null],
  },
  csp12:{
    sic:[-279.430171248,[-115.954782059,-163.475389189],
      [[0.065627176,1.66851952,-0.191890219],[-0.065627176,-1.66851952,0.191890219]],
      [[0.002366935,-0.004032753,0.035612948],[-0.004032753,0.013809071,0.00157002],[0.035612948,0.00157002,0.002514119]]],
    fe:[-3217.31185665,[-3217.31185665],
      [[0,0,0]],
      [[0.182633223,0.001552543,-0.000013844],[0.001552543,0.167404477,0.000620148],[-0.000013844,0.000620148,0.163912831]]],
    feo:[-6881.539680449,[-3215.689192383,-450.092493279,-3215.757994787],
      [[2.921795088,0.437655649,0.484327177],[-2.526370281,2.165394517,-0.18304222],[-0.395424807,-2.603050165,-0.301284957]],
      [[0.08489321,0.000638331,0.004278942],[0.000638331,0.08994638,0.004840761],[0.004278942,0.004840761,0.003718921]]],
    open:[-619.586802685,[-61.409729429,-447.743888241,-110.433185015],
      [[3.766988093,-0.162381893,0.368779496],[-2.537411447,0.411698071,-0.255641746],[-1.229576646,-0.249316179,-0.113137749]],
      null],
    noangles:[-220.226222801,[-110.113111401,-110.113111401],
      [[0.349034731,0.030204929,0.020136619],[-0.349034731,-0.030204929,-0.020136619]],
      null],
  },
  csp24:{
    sic:[-279.43492192,[-115.939649936,-163.495271984],
      [[0.056757527,1.511260439,-0.17486828],[-0.056757527,-1.511260439,0.17486828]],
      [[0.008174779,-0.003625147,0.032326026],[-0.003625147,0.015823427,0.001622625],[0.032326026,0.001622625,0.008281569]]],
    fe:[-3217.315279712,[-3217.315279712],
      [[0,0,0]],
      [[0.187979303,0.00120041,-0.000017793],[0.00120041,0.173669092,0.000459153],[-0.000017793,0.000459153,0.170351309]]],
    feo:[-6881.618913809,[-3215.890860402,-449.781554003,-3215.946499403],
      [[2.946111682,0.579694621,0.507530827],[-2.562782416,2.138072892,-0.198549871],[-0.383329265,-2.717767513,-0.308980956]],
      [[0.087052621,0.002235163,0.004431044],[0.002235163,0.092799318,0.005242954],[0.004431044,0.005242954,0.004180251]]],
    open:[-619.662679824,[-61.629436263,-447.716515348,-110.316728213],
      [[3.741898935,-0.157076603,0.366222243],[-2.540343401,0.397851908,-0.255594392],[-1.201555534,-0.240775306,-0.110627851]],
      null],
    noangles:[-220.201231875,[-110.100615938,-110.100615938],
      [[0.398951146,0.034524618,0.023016412],[-0.398951146,-0.034524618,-0.023016412]],
      null],
  },
};

function frame(key){
  const [elements,positions,cell]=geometries[key];
  const atoms=elements.map((element,i)=>({element,position:positions[i]}));
  return {units:'angstrom',atoms,cell,pbc:Array(3).fill(!!cell)};
}
function close(actual,expected,tol){
  if(Array.isArray(expected)){
    assert.equal(actual.length,expected.length);
    expected.forEach((x,i)=>close(actual[i],x,tol));
  }else assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<tol,actual+' differs from '+expected);
}

for(const [model,cases] of Object.entries(refs)){
  test(model+' loads the selected depth and passes the local acceptance run',local,async()=>{
    const receipt=await checkPotential(model);
    assert.deepEqual(receipt,{id:model,bytes,sha256:digest});
    const engine=await loadGraphModel(model);
    assert.ok(engine.tensor('out_bias') instanceof Float64Array);
    assert.ok(engine.tensor('fit.0.matrix') instanceof Float32Array);
    assert.equal(Object.keys(engine.arrays).length,cspLayouts[model].length);
  });

  for(const [key,[energy,sites,forces,stress]] of Object.entries(cases)){
    test(model+' vs DeePMD-kit CPU on '+key,local,async()=>{
      const result=await calculate(frame(key),{model});
      close(result.energy,energy,1e-5);
      close(result.energies,sites,1e-5);
      close(result.forces,forces,1e-5);
      close(result.netForce,[0,0,0],1e-10);
      if(stress){
        close(result.stress,stress,1e-6);
        close(result.pressure,-160.2176634*stress.reduce((s,row,i)=>s+row[i],0)/3,.00016);
      }else{
        assert.equal(result.pressure,null);
        assert.equal(result.stress,null);
      }
    });
  }

  test(model+' force and shear stress follow the energy gradient',local,async()=>{
    const system=frame('feo'),result=await calculate(system,{model});
    async function slope(change){
      const h=.003,plus=structuredClone(system),minus=structuredClone(system);
      change(plus,h);
      change(minus,-h);
      return ((await calculate(plus,{model})).energy-(await calculate(minus,{model})).energy)/(2*h);
    }
    for(let i=0;i<3;i++){
      const j=(i+1)%3;
      const force=-await slope((f,d)=>{f.atoms[1].position[i]+=d;});
      const shear=await slope((f,d)=>{
        for(const v of [...f.cell,...f.atoms.map(a=>a.position)])v[j]+=v[i]*d;
      });
      close(force,result.forces[1][i],.001);
      close(shear/result.volume,result.stress[i][j],.00001);
    }
  });
}
