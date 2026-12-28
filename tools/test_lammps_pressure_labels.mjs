import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {parseLammpsThermo,exportLammpsDat,mapLammpsThermoSegment} from '../web/structure/lammps-thermo.mjs';
import {studyModel} from '../web/structure/log-study.mjs';
import {pressureSummary} from '../web/structure/lammps-pressure.mjs';
import {metricsFor,thermoTable,matchThermo} from '../web/structure/evolution-thermo.mjs';
import {summarizeCalculation,resultsDat} from '../web/structure/calculation-summary.mjs';

const log=(command,heading='Press')=>[
    'units metal','dimension 3',command,'run 5','Step '+heading+' Pxx Pyy Pzz',
    '0 300 1 2 3','5 310 1 2 3',''
].join('\n');
const unknown=log('thermo_modify colname 2 Press');
const runFor=text=>parseLammpsThermo(text).segments[0];
async function summary(text,trace){
    const data=Buffer.from(text);
    const [row]=await summarizeCalculation('LAMMPS',{size:data.length,read:async(i,n)=>data.subarray(i,i+n),trace});
    return row;
}

test('numbered Press without a declaration stays raw in the log and absent from pressure summaries and DAT',async()=>{
    const run=runFor(unknown);
    assert.equal(pressureSummary(run).components.press.reason,'unverified-column');
    const row=await summary(unknown,{metric:'pressure',segment:'all',locate:true});
    assert.equal(row.metrics.pressure,undefined);
    assert.equal(row.curve,undefined);
    assert.deepEqual(metricsFor(run,'LAMMPS'),[]);
    const [,header,values]=resultsDat([row]).split('\n');
    const fields=header.split('\t'),cells=values.split('\t');
    assert.deepEqual(['pressure','pressure_quantity','pressure_unit'].map(k=>cells[fields.indexOf(k)]),['NaN','','']);
    assert.equal(run.columns[1].name,'Press');
    assert.deepEqual(Array.from(run.rows,r=>r.values[1]),[300,310]);
    assert.match(exportLammpsDat(run,[1]),/\n1\t6\t300\n2\t7\t310\n$/);
});

test('neither a unit style nor explicit raw selection proves a renamed quantity',()=>{
    const original=runFor(unknown);
    const mapped=mapLammpsThermoSegment(runFor(unknown.replace('units metal\n','')),{units:'metal'});
    for(const run of [original,mapped]){
        assert.equal(run.columns[1].unit,null);
        assert.equal(run.columns[2].unit,'bar');
        assert.match(exportLammpsDat(run,[1,2]),/# units: index\tline\tunknown\tbar\n/);
        const study=studyModel({engine:'LAMMPS',run,rows:run.rows,segment:1,column:1},(zh,en)=>en);
        assert.equal(study.initial,'column');
        assert.equal(study.channels[0].unit,'?');
        assert.deepEqual([...study.read('column').y],[300,310]);
        assert.match(study.notes.join(' '),/raw column/i);
    }
});

test('unproven custom and positional aliases cannot supply physical metrics or a synthetic clock',async()=>{
    for (const command of ['colname c_source Temp colname v_total TotEng','colname 2 Temp colname -1 TotEng']){
        const start=['units metal','thermo_modify '+command,'run 1'];
        for(const table of [
            ['Step Temp TotEng','0 300 -4','1 310 -6'],
            ['---','keywords: [Step, Temp, TotEng]','data:','- [0, 300, -4]','- [1, 310, -6]','...'],
            ['----- Step 0 ----- CPU = 0 (sec) -----','Temp = 300 TotEng = -4',
                '----- Step 1 ----- CPU = 0 (sec) -----','Temp = 310 TotEng = -6']
        ]){
            const text=[...start,...table,''].join('\n'),run=runFor(text);
            assert.deepEqual(run.columns.slice(-2).map(c=>[c.key,c.unit]),[[null,null],[null,null]]);
            assert.deepEqual(run.rows[1].values.slice(-2),[310,-6]);
            assert.deepEqual((await summary(text)).metrics,{});
            assert.deepEqual(thermoTable('LAMMPS',run,run.rows,1,[['temperature',run.columns.length-2,'T','K']]).columns,[]);
        }
    }
    const text='units metal\nthermo_modify colname 1 Step colname v_foo Time\nrun 2\nStep Time Temp\n0.5 2 300\n1.5 1 301\n2.5 2 302\n';
    const {segments}=parseLammpsThermo(text);
    assert.equal(segments.length,1);
    assert.deepEqual(segments[0].rows.map(r=>[r.step,r.time,r.values[0]]),[[null,null,.5],[null,null,1.5],[null,null,2.5]]);
    assert.equal(segments[0].columns[1].ambiguousTime,true);
    const mapped=mapLammpsThermoSegment(segments[0],{time:1});
    assert.equal(mapped.columns[1].unit,'ps');
    assert.equal(mapped.columns[1].ambiguousTime,undefined);
    assert.equal(mapped.rows[0].time,2);
});

test('verified temperature and energy aliases still contribute to summaries',async()=>{
    for (const [command,header] of [
        ['thermo_style custom step temp etotal\nthermo_modify colname 2 T colname -1 E','Step T E'],
        ['thermo_modify colname temp T colname etotal E','Step T E'],
        ['thermo_modify colname 2 Temp colname -1 TotEng\nthermo_modify colname default','Step Temp TotEng']
    ]){
        const text=['units metal',command,'run 1',header,'0 300 -4','1 310 -6',''].join('\n');
        const {metrics}=await summary(text);
        assert.equal(metrics.temperature.value,310);
        assert.equal(metrics.energy.value,-6);
    }
});

test('network tables and trajectory links retain valid channels beside an unverified pressure column',async()=>{
    const text=unknown.replace('Step Press','Step Temp Press').replace('colname 2','colname 3')
        .replace('0 300','0 23 300').replace('5 310','5 24 310');
    const table=await summary(text,{network:true});
    assert.deepEqual(table.columns.map(c=>c.id),['temperature']);
    const linked=matchThermo([{step:0},{step:5}],table);
    assert.deepEqual(linked.columns.map(c=>c.id),['log-temperature']);
    assert.deepEqual([...linked.columns[0].values],[23,24]);
});

test('explicit metric lists cannot reintroduce an unverified or misidentified scalar pressure',()=>{
    const metrics=[['pressure',1,'P','bar']];
    const duplicate=log('').replace('Pxx','PRESS');
    for(const text of [unknown,duplicate,log('thermo_style custom step temp pxx pyy pzz\nthermo_modify colname 2 Press')]){
        const run=runFor(text);
        assert.equal(metricsFor(run,'LAMMPS').some(([id])=>id==='pressure'),false);
        assert.deepEqual(thermoTable('LAMMPS',run,run.rows,1,metrics).columns,[]);
    }
});

test('declared and named aliases retain the source quantity independently of the displayed heading',async()=>{
    for(const text of [
        log('thermo_modify colname press "Mean P"','Mean P'),
        log('thermo_style custom step press pxx pyy pzz\nthermo_modify colname 2 Ref','Ref'),
        log('thermo_modify colname 3 Pxx')
    ]){
        const row=await summary(text,{metric:'pressure',segment:1,locate:true});
        assert.deepEqual(row.metrics.pressure,{quantity:'P',value:310,unit:'bar'});
        assert.deepEqual([...row.curve.y],[300,310]);
        assert.equal(row.curve.locator.metric,'press');
        const table=await summary(text,{network:true});
        assert.deepEqual(table.columns.map(c=>c.id),['pressure']);
    }
    const renamed=await summary(log('thermo_style custom step temp pxx pyy pzz\nthermo_modify colname 2 Press'));
    assert.deepEqual(renamed.metrics,{temperature:{quantity:'T',value:310,unit:'K'}});
});
