import {syncBiasDrafts} from '../web/structure/potential-bias-drafts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue} from '../web/structure/potential-bias-fields.mjs';
import {cvUnit} from '../web/structure/potential-bias-cv.mjs';
import {biasAxes,biasLabels,biasUnits} from '../web/structure/potential-bias-units.mjs';
import {axesNames} from '../web/structure/potential-bias-history.mjs';

const en=(_,b)=>b,zh=a=>a;
const expected={
  distance:['A','Å','eV/Å²'],difference:['A','Å','eV/Å²'],projection:['A','Å','eV/Å²'],
  coordination:['unitless','','eV'],order:['unitless','','eV'],progress:['unitless','','eV'],
  volume:['A3_atom','Å³/atom','eV/(Å³/atom)²'],entropy:['nat','nat','eV/(nat)²'],
  tica:['unitless','','eV'],similarity:['unitless','','eV'],band:['unitless','','eV']
};
test('localized CV units agree with stable raw columns and squared stiffness dimensions',()=>{
  for(const [kind,[col,unit,stiffness]] of Object.entries(expected)){
    assert.equal(cvUnit({kind}),col);
    assert.deepEqual(biasUnits(kind,en),{unit,stiffness});
    assert.deepEqual(axesNames({cvs:[{kind},{kind:'volume'}]}),['cv1_'+col,'cv2_A3_atom']);
  }
  assert.equal(biasUnits('volume',zh).stiffness,'eV/(Å³/原子)²');
});
test('mixed axes change both kernel widths, but harmonic walls always use CV 1',()=>{
  const kinds=catalogue.biasMeta.fields.find(f=>f.key==='cv').options.map(a=>a[0]);
  assert.equal(kinds.length,7);
  for(const cv of kinds)for(const cv2 of kinds){
    const v=Object.freeze({cv,cv2,dim:'two',walls:true});
    const [,u1,k1]=expected[cv],[,u2,k2]=expected[cv2];
    for(const task of ['biasMeta','biasOpes']){
      const labels=biasLabels(task,v,en);
      assert.equal(labels.sigma,'Kernel width 1 ('+(u1||'unitless')+')');
      assert.equal(labels.sigma2,'Kernel width 2 ('+(u2||'unitless')+')');
      assert.equal(labels.wallK,'Wall stiffness ('+k1+')');
      assert.equal(labels.upper,'Upper bound ('+(u1||'unitless')+')');
      assert.equal(biasLabels(task,{...v,dim:'one'},zh).sigma2,undefined);
    }
    const umbrella=biasLabels('biasUmbrella',v,en);
    assert.equal(umbrella.spring,'CV 1 spring ('+k1+')');
    assert.equal(umbrella.spring2,'CV 2 spring ('+k2+')');
    assert.equal(umbrella.first,'CV 1 start ('+(u1||'unitless')+')');
    assert.equal(umbrella.last2,'CV 2 end ('+(u2||'unitless')+')');
    assert.equal(umbrella.wallK,undefined);
  }
});
test('replayed entropy, endpoint similarities, path progress and atom rows use distinct labels',()=>{
  assert.equal(biasLabels('biasLearned',{learned:'entropy',walls:true},en).wallK,'Wall stiffness (eV/(nat)²)');
  assert.equal(biasLabels('biasReference',{},zh).sigma2,'核宽度 2 (无量纲)');
  assert.deepEqual(biasLabels('biasBand',{},en),{spring:'CV 1 spring (eV)'});
  const pair=biasLabels('biasUmbrella',{dim:'two',cv:'distance',cv2:'difference'},en);
  assert.equal(pair.sites1,'Atom rows 1 (A B)');assert.equal(pair.sites2,'Atom rows 2 (A B C)');
  assert.deepEqual(biasAxes('biasResume',{cv:'distance'}),[]);
  assert.deepEqual(biasLabels('ensembleRun',{dim:'two',cv:'order',walls:true},en),{});
});

test('switching the first CV restores raw drafts without changing the second CV, hidden walls or sampling settings',()=>{
  const items=catalogue.biasMeta.fields.map(f=>{
    const type=typeof f.value==='boolean'?'checkbox':typeof f.value==='number'?'number':'text';
    return {f,node:{type,checked:f.value,value:String(f.value),get valueAsNumber(){return this.value===''?NaN:Number(this.value);}}};
  });
  const field=k=>items.find(item=>item.f.key===k).node;
  const select=(cv,cv2='order',dim='two')=>{
    const v={cv,cv2,dim,walls:field('walls').checked};
    syncBiasDrafts('biasMeta',v,items,en);
    return v;
  };
  select('distance');
  field('sigma').value='0.0070';field('sigma2').value='0.43';
  field('walls').checked=true;field('lower').value='';field('upper').value='3.5';
  field('sites1').value='3 4';field('steps').value='1234';
  assert.equal(select('volume').walls,false);
  assert.equal(field('lower').value,'');assert.equal(field('sigma2').value,'0.43');
  field('upper').value='23';field('sigma').value='2.05';
  assert.equal(select('difference','order','one').walls,false);
  assert.equal(field('sites1').value,'');
  const back=select('distance');
  assert.ok(Number.isNaN(back.lower));assert.equal(back.walls,true);
  assert.equal(field('sigma').value,'0.0070');assert.equal(field('upper').value,'3.5');
  assert.equal(field('sites1').value,'3 4');assert.equal(field('steps').value,'1234');
  assert.equal(select('volume').upper,23);assert.equal(field('sigma').value,'2.05');
});
