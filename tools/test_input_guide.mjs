import test from 'node:test';
import assert from 'node:assert/strict';
import {inputLessons,findInputLessons,checkCompatibility} from '../web/structure/input-guide.mjs';

test('VASP: compare versions numerically and do not infer executable/optional links from a release',()=>{
    const base={engine:'vasp',version:'5.4.4.18Apr17'};
    assert.equal(checkCompatibility(base,{minVersion:'5.4.4'}).status,'supported');
    assert.equal(checkCompatibility(base,{minVersion:'6.3.0'}).status,'unsupported');
    assert.equal(checkCompatibility({...base,version:'6.10.0'},{minVersion:'6.4.1'}).status,'supported');
    assert.equal(checkCompatibility({...base,version:'6.4.0'},{minVersion:'6.4.1'}).status,'unsupported');
    assert.equal(checkCompatibility({...base,version:'5.x'},{minVersion:'5.4.4'}).status,'unknown');
    const soc=inputLessons('vasp').find(x=>x.id==='LSORBIT').rule;
    assert.equal(checkCompatibility(base,soc).status,'unknown');
    assert.equal(checkCompatibility({...base,variant:'vasp_std'},soc).status,'unsupported');
    assert.equal(checkCompatibility({...base,variant:'vasp_ncl'},soc).status,'supported');
    const extra={patches:['CX13'],libraries:['Wannier90']};
    assert.deepEqual(checkCompatibility({...base,patches:['CX13']},extra),{status:'unknown',reasons:['libraries:Wannier90']});
    assert.equal(checkCompatibility({...base,patches:['CX13'],libraries:['wannier90']},extra).status,'supported');
});

test('LAMMPS: exact release dates and update numbers, not lexicographic order or rolled dates',()=>{
    const check=(release,minVersion)=>checkCompatibility({engine:'LAMMPS',release},{minVersion}).status;
    assert.equal(check('22 Jul 2025 Update 3','22Jul2025 update2'),'supported');
    assert.equal(check('22 Jul 2025','2025-07-22 update1'),'unsupported');
    assert.equal(check('2025-07-22','30 Sep 2026'),'unsupported');
    assert.equal(check('29Feb2024','2024-02-29'),'supported');
    for(const date of ['29Feb2025','31Sep2024','1Bad2027','2025-13-01','stable','2026-07']){
        assert.equal(check(date,'01Jan2023'),'unknown');
    }
});

test('LAMMPS: distinguish known package omissions, partial style inventories and runtime plugins',()=>{
    const rule=inputLessons('LAMMPS').find(x=>x.id==='pair_style').rule;
    const base={engine:'lammps',packages:['MANYBODY']};
    assert.equal(checkCompatibility(base,rule).status,'unknown');
    assert.equal(checkCompatibility({...base,styles:['eam/alloy']},rule).status,'supported');
    assert.equal(checkCompatibility({...base,styles:[],complete:{styles:true}},rule).status,'unsupported');
    const plugin={packages:['PLUGIN'],plugins:['local-example']};
    assert.equal(checkCompatibility({packages:['PLUGIN'],plugins:[]},plugin).status,'unknown');
    assert.equal(checkCompatibility({packages:['PLUGIN'],plugins:['local-example']},plugin).status,'supported');
    assert.deepEqual(checkCompatibility({packages:[],complete:{packages:true}},plugin),{
        status:'unsupported',reasons:['packages:PLUGIN','plugins:local-example']});
});

test('Search is bilingual, independent of visible locale, aliases and exact IDs win; source data stay immutable',()=>{
    const li=inputLessons('lammps'),vi=inputLessons('vasp');
    const before=JSON.stringify([li,vi]);
    assert.equal(findInputLessons(vi,'ｅＮｃＵＴ')[0].id,'ENCUT');
    assert.equal(findInputLessons(vi,'SIGMA')[0].id,'ISMEAR');
    assert.equal(findInputLessons(vi,'晶硅 cutoff')[0].id,'ENCUT');
    assert.equal(findInputLessons(li,'pdamp')[0].id,'fix npt');
    assert.equal(findInputLessons(li,'read_data')[0].id,'read_data');
    assert.equal(findInputLessons(li,'铁 无匹配').length,0);
    assert.deepEqual(findInputLessons(vi,' '),vi);
    assert.equal(JSON.stringify([li,vi]),before);
    assert.notStrictEqual(inputLessons('vasp')[0],vi[0]);
});

test('Teaching cards include a system, case-specific starting point, validation, requirements and official references',()=>{
    for(const engine of ['vasp','lammps']){
        const lessons=inputLessons(engine);
        assert.ok(lessons.length>=8);
        assert.equal(new Set(lessons.map(l=>l.id)).size,lessons.length);
        for(const lesson of lessons){
            for(const field of ['title','meaning','system','example','check']){
                assert.ok(lesson[field].zh&&lesson[field].en,lesson.id+' '+field);
            }
            assert.ok(lesson.version&&lesson.sources.length);
            for(const url of lesson.sources)assert.equal(new URL(url).origin,engine==='vasp'?'https://vasp.at':'https://docs.lammps.org');
        }
    }
});
