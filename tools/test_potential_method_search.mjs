import test from 'node:test';
import assert from 'node:assert/strict';
import {groups,tasks} from '../web/structure/potential-tasks.mjs';
import {taskSections} from '../web/structure/potential-task-picker.mjs';
import {dynamicsSections,dynamicsKey} from '../web/structure/potential-md-picker.mjs';
import {titles,categories} from '../web/interface/potential-method-titles.mjs';
import {methodAliases,potentialMethod,searchPotentialMethods as find} from '../web/interface/potential-method-search.mjs';
import {searchFeatures} from '../web/interface/feature-catalog.mjs';

const ids=q=>searchFeatures(q).flatMap(g=>g.items.map(row=>row.id));
test('every visible task card is unique and searchable by its short title in either language',()=>{
  const visited=new Set();
  for(const [family,zh,en] of groups){
    const familyTasks=Object.keys(tasks).filter(id=>tasks[id][0]===family);
    const parts=family==='dynamics'?dynamicsSections:taskSections[family];
    assert.deepEqual(categories.find(g=>g[0]===zh),[zh,en,...familyTasks]);
    for(const query of [zh,en])assert.ok(familyTasks.includes(find(query)[0]?.id),query);
    for(const [heading,items] of parts){
      assert.ok(heading.every(Boolean)&&items.length>0);
      for(const [id,cn,english,tip,englishTip] of items){
        assert.equal(tasks[id][0],family);
        assert.ok(!visited.has(id)&&tip&&englishTip,id);
        visited.add(id);
        for(const name of [cn,english])assert.equal(find(name)[0]?.id,id,name);
      }
    }
  }
  assert.deepEqual(visited,new Set(Object.keys(tasks).map(dynamicsKey)));
});
test('every editor task has current bilingual titles and resolves to the same known ID',()=>{
  assert.deepEqual(titles,Object.entries(tasks).map(([k,[,zh,en]])=>[k,zh,en]),'Run node tools/sync_potential_method_titles.mjs to refresh method names');
  for(const [id,zh,en] of titles){
    assert.ok(Object.isFrozen(potentialMethod(id)));
    for(const q of [id,zh,en,'通用势 '+zh,'ML potentials '+en]){
      assert.equal(find(q)[0]?.id,id,q);
      assert.ok(ids(q).includes('energy-calculator'),q);
    }
  }
  assert.ok(Object.keys(methodAliases).every(k=>Object.hasOwn(tasks,k)));
});
test('ensemble sampling keeps previous restart names searchable without making restart a task',()=>{
  assert.deepEqual(potentialMethod('ensembleRun'),{id:'ensembleRun',zh:'系综采样',en:'Ensemble sampling'});
  for(const q of ['系综采样与续算','续算','Ensemble sampling and restart','restart'])
    assert.equal(find(q)[0]?.id,'ensembleRun',q);
});
test('common questions find the right model task in both languages',()=>{
  for(const [id,zh,en] of [
    ['seedReplicas','多随机种子','compare MD seeds'],
    ['referenceRegions','按温压验势','pressure bins'],
    ['modelSpread','复算预算','representative frame selection'],
    ['trajectoryWatch','轨迹分歧','MD disagreement'],
    ['derivativeCheck','导数一致性','finite differences'],
    ['endpointCheck','终点复核','relaxed endpoints'],
    ['biasMeta','元分子动力学','well-tempered MetaD'],
    ['tdepFit','温度下的声子','TDEP 力匹配'],
    ['freeEnergyCorrection','自由能微扰','Zwanzig'],
    ['scattering','粉末衍射','XRD'],
  ]){
    for(const q of [zh,en])assert.equal(find(q)[0]?.id,id,q);
  }
  assert.equal(find('通用势：ＭＤ')[0]?.id,'md');
  assert.ok(ids('XRD').some(k=>k!=='energy-calculator'));
  assert.ok(find('有限温度声子').length>=2);
});
test('an empty, oversized or unrecognized term is never an executable task',()=>{
  for(const q of ['','势函数','通用势','ml potential','ML potential workbench',null,{},'constructor','__proto__','x'.repeat(330),'/tmp/run.sh','<img>'])assert.deepEqual(find(q),[]);
  for(const q of ['constructor','__proto__','md()','MD',undefined,3,{},'md '])assert.equal(potentialMethod(q),undefined);
});
test('MD generator keywords surface the appropriate input editor, not a new catalog card',()=>{
  for(const [id,zh,en] of [['cp2k-input','CP2K 分段续算','CP2K staged MD'],['vasp-input','VASP 速度缩放','VASP NBLOCK'],['lammps-input','LAMMPS 分轴控压','LAMMPS velocity create']]){
    for(const q of [zh,en])assert.equal(ids(q).filter(k=>k===id).length,1,q);
  }
});
