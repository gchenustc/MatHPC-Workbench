import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {cp2kLessons,cp2kLessonForSpec} from '../web/structure/cp2k-lessons.mjs';
import {indexCp2kSchema} from '../web/structure/cp2k-project.mjs';
import {findInputLessons} from '../web/structure/input-guide.mjs';

const schema=indexCp2kSchema(JSON.parse(readFileSync(new URL('../web/structure/cp2k-91-schema.json',import.meta.url))));
const lesson=id=>cp2kLessons.find(item=>item.id===id);

test('CP2K teaching: sections, units and engine defaults match the bundled 9.1 schema',()=>{
  assert.ok(cp2kLessons.length>=29);
  assert.equal(new Set(cp2kLessons.map(item=>item.id)).size,cp2kLessons.length);
  for (const item of cp2kLessons) {
    for (const key of ['meaning','system','example','check']) {
      assert.match(item[key].zh,/\p{Script=Han}/u,item.id+': '+key);
      assert.match(item[key].en,/[a-z]/i,item.id+': '+key);
      assert.doesNotMatch(item[key].en,/\p{Script=Han}/u);
    }
    for (const path of item.sections) {
      const spec=schema.get(path)?.keywords.find(v=>v.name===item.key);
      assert.equal(cp2kLessonForSpec(spec),item,path+'/'+item.key);
      assert.ok(item.sources.includes('https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/'+path+'.html'));
      const unit=({'bohr^-1*hartree':'Ha/bohr',hartree:'Ha / eV'})[spec.unit] ?? spec.unit;
      assert.equal(item.unit,unit,item.id);
      const version=item.version.en ?? item.version;
      assert.match(version,/CP2K 9\.1/);
      if (spec.defaultValue && (item.id==='trajectoryFormat' || spec.kind==='keyword')) {
        assert.equal(item.defaults,spec.defaultValue);
      } else if (spec.defaultValue) {
        const defaults=spec.defaultValue.split(/\s+/).map(Number);
        if (item.id==='externalPressure') assert.deepEqual(defaults,[100,0,0,0,100,0,0,0,100]);
        for (const lang of ['zh','en']) {
          const value=(item.defaults[lang] ?? item.defaults).match(/[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i)[0];
          assert.equal(Number(value),defaults[0],item.id);
        }
      }
    }
  }
});

test('CP2K teaching: do not borrow another section’s definition or conflate form presets with defaults',()=>{
  assert.equal(cp2kLessonForSpec({path:'FORCE_EVAL/DFT/QS',name:'CUTOFF'}),undefined);
  assert.equal(cp2kLessonForSpec({path:'MOTION/MD/THERMOSTAT/CSVR',name:'TIMECON'}).id,'thermostatTime');
  assert.equal(cp2kLessonForSpec({path:'MOTION/MD/BAROSTAT',name:'TIMECON'}).id,'barostatTime');
  assert.equal(cp2kLessonForSpec({path:'MOTION/MD/THERMOSTAT/NOSE',name:'TIMECON'}),undefined);
  assert.equal(cp2kLessonForSpec(undefined),undefined);
  assert.match(lesson('cutoff').defaults,/280 Ry/);
  assert.match(lesson('cutoff').example.zh,/350 Ry/);
  assert.match(lesson('u').meaning.en,/\[eV\]/);
  for (const [query,id] of [['MGRID 晶硅','cutoff'],['MD/THERMOSTAT/CSVR TIMECON','thermostatTime'],
    ['U_MINUS_J oxide','u'],['时间步长','timestep']]) {
    assert.ok(findInputLessons(cp2kLessons,query).includes(lesson(id)),query);
  }
});

test('Position and velocity lessons target separate print keys, not restart settings',()=>{
  const lookup=(path,name)=>cp2kLessonForSpec({path,name})?.id;
  assert.equal(lookup('MOTION/PRINT/TRAJECTORY','FORMAT'),'trajectoryFormat');
  assert.equal(lookup('MOTION/PRINT/VELOCITIES','FORMAT'),undefined);
  assert.equal(lookup('MOTION/PRINT/VELOCITIES/EACH','MD'),'printVelocity');
  assert.equal(lookup('MOTION/PRINT/TRAJECTORY/EACH','MD'),undefined);
  assert.equal(lookup('EXT_RESTART','RESTART_VEL'),undefined);
  for (const [id,key] of [['trajectoryFormat','TRAJECTORY'],['printVelocity','VELOCITIES']]) {
    const unit=schema.get('MOTION/PRINT/'+key).keywords.find(k=>k.name==='UNIT').defaultValue;
    for (const lang of ['zh','en']) {
      assert.ok(lesson(id).meaning[lang].includes(unit==='angstrom' ? 'Å' : unit));
      assert.ok(lesson(id).example[lang].includes(id==='printVelocity' ? '2.5 fs' : '5 fs'));
      assert.ok(findInputLessons(cp2kLessons,'MOTION/PRINT/'+key).includes(lesson(id)));
    }
  }
  assert.match(lesson('printVelocity').check.en,/MD 0.*ADD_LAST.*not guaranteed/);
  assert.match(lesson('trajectoryFormat').check.zh,/步号.*时间.*末帧/);
});
