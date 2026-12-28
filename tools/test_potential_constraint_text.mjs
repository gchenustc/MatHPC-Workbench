import {test} from 'node:test';
import assert from 'node:assert/strict';
import {constraintSections,ruleLabels,ruleText,springUnit} from '../web/structure/potential-constraint-text.mjs';
import {readConstraints} from '../web/structure/potential-constraints.mjs';
import {describeRule} from '../web/structure/potential-rules.mjs';

const en=(zh,eng)=>eng,zh=label=>label;
const frame={origin:[0,0,0],units:'angstrom',cell:[[4,0,0],[0,4,0],[0,0,4]],pbc:[true,true,true],
  atoms:[[0,0,0],[1,0,0],[1,1,0],[1,1,1]].map(position=>({element:'Si',position}))};

test('one saved description for each rule type in both languages, with ordered references',()=>{
  const samples=[
    [{kind:'position',basis:'lattice',ids:[1],axis:'xz'},'Fractional ac'],
    [{kind:'distance',ids:[2,1],mode:'scan',lo:1.91,hi:1.9,points:3},'2 → 1 · Relaxed scan · 1.91 → 1.9 Å · 3 points'],
    [{kind:'angle',ids:[4,2,1],mode:'target',target:95},'4 → 2 → 1 · Target · 95°'],
    [{kind:'torsion',ids:[1,2,3,4],mode:'range',lo:-120,hi:80,k:2},'[-120, 80]° · k = 2 eV/rad²'],
    [{kind:'line',ids:[1],refs:[4,2]},'Reference sites 4 → 2'],
    [{kind:'plane',ids:[2],vector:[0,0,1]},'Normal XYZ (0, 0, 1)'],
    [{kind:'height',ids:[4],refs:[3,1,2]},'Reference sites 3 → 1 → 2'],
    [{kind:'center',ids:[2,3],axis:'y'},'Cartesian Y'],
    [{kind:'groupGap',ids:[2,1],other:[3,4]},'Sites 2, 1 · Other group 3, 4'],
    [{kind:'rigid',ids:[1,2,3,4]},'Sites 1–4'],
    [{kind:'length',axis:'b'},'Cell length b'],
    [{kind:'cellAngle',axis:'beta'},'Cell angle β (c, a)'],
    [{kind:'ratio',axis:'ca'},'Cell ratio c/a'],
    [{kind:'volume',mode:'spring',target:64,k:3},'64 Å³ · k = 3 eV/Å⁶'],
    [{kind:'symmetry'},'Crystal symmetry'],
    [{kind:'combo',formula:'0.5*angle(1,2,3) - phi(1,2,3,4)',mode:'spring',target:-45,k:1},'-45° · k = 1 eV/rad²']
  ];
  assert.deepEqual(samples.map(([r])=>r.kind),ruleLabels(en).kinds.map(([id])=>id));
  const rules=samples.map(([rule])=>rule),s={mode:'relax',rules,symmetryOperations:4};
  const before=JSON.stringify(s);
  const groups=constraintSections(s,frame,true);
  assert.equal(groups.length,1);
  samples.forEach(([r,text],i)=>{
    const {name,description}=ruleText(r,en);
    assert.ok((name+' '+description).includes(text),name+' '+description);
    assert.notEqual(ruleText(r,zh).name,name);
    const saved=groups[0].items[i];
    assert.equal(saved.name,'#'+(i+1)+' '+name);
    assert.equal(saved.description,description+(r.kind==='symmetry'?' · Operations 4':''));
    if(r.kind!=='symmetry')assert.ok(describeRule(frame,r).unit);
  });
  assert.equal(JSON.stringify(s),before);
});

test('solver and editor agree on spring units for linear, angular, fractional and cell coordinates',()=>{
  for(const [input,target,expected] of [
    [{kind:'distance',ids:[1,2]},1,'eV/Å²'],
    [{kind:'combo',formula:'d(1,2)-d(2,3)'},0,'eV/Å²'],
    [{kind:'position',basis:'lattice',ids:[2],axis:'x'},0.25,'eV'],
    [{kind:'angle',ids:[1,2,3]},90,'eV/rad²'],
    [{kind:'cellAngle',axis:'gamma'},90,'eV/rad²'],
    [{kind:'volume'},64,'eV/Å⁶'],
    [{kind:'ratio',axis:'ab'},1,'eV']
  ]){
    const r={...input,mode:'spring',k:2,target};
    const {unit}=describeRule(frame,r);
    assert.equal(springUnit(unit),expected);
    assert.ok(ruleText(r,zh).description.endsWith('k = 2 '+expected));
    if(unit==='fraction'||unit==='ratio')assert.doesNotMatch(ruleText(r,en).description,/Å|°/);
  }
});

test('internal locks use radians and zero-based indices, with no duplicated or lost fixed sites',()=>{
  const f=structuredClone(frame);
  f.atoms[0].movable=[false,false,true];
  const locks=readConstraints(f,{lockBasis:'lattice',fixed:'1-3 xy\n2 xy\n4 z',internalLocks:'2 1\n1 2 3 = 75\n4 3 2 1 = -60'});
  for(const task of [{mode:'relax'},{mode:'nve',integrator:'rattle'},{mode:'nvt',integrator:'rattle'}]){
    const [internal,fixed]=constraintSections({...task,...locks},f);
    assert.deepEqual(internal.items.map(i=>i.description),[
      '原子 2 → 1 · 指定目标 · 1 Å','原子 1 → 2 → 3 · 指定目标 · 75°','原子 4 → 3 → 2 → 1 · 指定目标 · -60°']);
    assert.deepEqual(fixed.items,[{name:'分数坐标 ab',description:'原子 1'},
      {name:'结构 XY',description:'原子 1–3'},{name:'结构 Z',description:'原子 4'}]);
  }
  assert.deepEqual(constraintSections({mode:'nve',...locks},f),[]);
  assert.deepEqual(constraintSections({mode:'single',...locks,integrator:'rattle'},f),[]);
});

test('historical records fail locally without evaluating foreign formula text or inventing values',()=>{
  const rules=[null,{kind:'foo'},{kind:'combo',formula:'alert(1)'},{kind:'combo',formula:'x(2)+phi(1,2,3,4)'},
    {kind:'position',ids:[5]},{kind:'line',ids:[3],vector:{}},{kind:'distance',ids:[1,2],mode:'spring',k:1},
    {kind:'distance',ids:[2,1]}];
  const [custom,internal,fixed]=constraintSections({mode:'relax',rules,locks:[{},null],frozen:[null,{i:-1}]},frame,true);
  assert.equal(custom.items.filter(i=>i.name.endsWith('Unavailable')).length,7);
  assert.equal(custom.items.at(-1).name,'#8 Distance');
  assert.equal(fixed.items[0].name,'Unavailable');
  assert.equal(internal.items[0].name,'Unavailable');
  assert.deepEqual(constraintSections(null),[]);
  assert.deepEqual(constraintSections({mode:'relax',rules:{}},frame),[]);
});

test('ten thousand identical fixed masks collapse into a single readable interval',()=>{
  const frozen=Array.from({length:10000},(_,i)=>({i,basis:'cartesian',axes:[2]})).reverse();
  const [section]=constraintSections({mode:'relax',frozen},undefined,true);
  assert.deepEqual(section.items,[{name:'Cartesian Z',description:'Sites 1–10000'}]);
});
