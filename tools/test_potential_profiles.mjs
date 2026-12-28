import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {potentialProfiles,potentialGuidance,potentialGuideFilters,potentialMatchesDirection} from '../web/structure/potential-profiles.mjs';

test('every catalog profile has bilingual, evidence-linked fit and runtime notes',()=>{
  assert.deepEqual(Object.keys(potentialGuidance).sort(),Object.keys(potentialProfiles).sort());
  for(const [id,guide] of Object.entries(potentialGuidance)){
    assert.ok(guide.facets.length,`${id}: at least one application scope`);
    assert.ok(guide.fit.every(text=>typeof text==='string'&&text.trim().length>8),`${id}: fit pair`);
    assert.equal(guide.fit.length,2,`${id}: bilingual fit`);
    assert.equal(guide.cost.length,2,`${id}: bilingual runtime note`);
    assert.ok(guide.cost.every(text=>typeof text==='string'&&text.trim().length>8),`${id}: runtime pair`);
    assert.ok(guide.facets.every(facet=>potentialGuideFilters.some(item=>item.id===facet)),`${id}: known facets`);
  }
});

test('application-scope filters are transparent and do not rank model accuracy',()=>{
  assert.equal(potentialMatchesDirection('tuga3d','bulk'),true);
  assert.equal(potentialMatchesDirection('tuga3d','molecule'),false);
  assert.equal(potentialMatchesDirection('csp24','crystal-search'),true);
  assert.equal(potentialMatchesDirection('csp24','high-pressure'),true);
  assert.equal(potentialMatchesDirection('orbmol','molecule'),true);
  assert.equal(potentialMatchesDirection('orbmol','all'),true);
  assert.equal(potentialMatchesDirection('unknown','bulk'),false);
});

test('chooser explains scope, runtime caveats, local support, and accessible direction filter',async()=>{
  const ui=await readFile(new URL('../web/structure/potential-library.mjs',import.meta.url),'utf8');
  assert.match(ui,/怎么选势/);
  assert.match(ui,/How to choose a potential/);
  assert.match(ui,/适用度（按覆盖范围）/);
  assert.match(ui,/Fit \(scope-based\)/);
  assert.match(ui,/运行开销线索/);
  assert.match(ui,/Runtime cost clue/);
  assert.match(ui,/资料口径/);
  assert.match(ui,/Source notes/);
  assert.match(ui,/按适用方向筛选/);
  assert.match(ui,/Filter by application scope/);
  assert.match(ui,/本机支持/);
  assert.match(ui,/Local support/);
});

test('profile evidence keeps author-stated temperature and pressure scope separate from guarantees',()=>{
  for(const id of ['mattersim','ms5','tuga','csp24','dpa32csp']){
    const profile=potentialProfiles[id];
    assert.ok(profile.conditions.length===2,`${id}: bilingual conditions`);
    assert.equal(typeof profile.evidence[0],'string');
    assert.equal(typeof profile.evidence[1],'string');
  }
  assert.match(potentialProfiles.mattersim.conditions[0],/不是对任意结构的保证/);
  assert.match(potentialProfiles.mattersim.conditions[1],/not a guarantee for arbitrary structures/);
});
