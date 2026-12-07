import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseLammpsThermo,exportLammpsDat} from '../web/structure/lammps-thermo.mjs';
import {parseLammps} from '../web/structure/md.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';

const parse = lines => parseLammpsThermo(lines.join('\n'),{incompleteTail:true});

test('LAMMPS log preserves restarts, custom aliases, missing values and original line numbers',()=>{
    const {segments,diagnostics}=parse([
        'LAMMPS (22 Jul 2025)', 'units metal', 'dimension 3', 'thermo_style custom step time temp pe vol c_metric',
        'thermo_modify colname 1 Cycle', 'thermo_modify colname time Clock', 'run 400',
        'Cycle Clock Temp PotEng Volume c_metric', '0 0 298 -5 10 1',
        'WARNING: intervening diagnostic', '100 0.012345679 310 -4 11 2',
        '200 .025 311 -3 12', '300 .038 NaN -2 13 4',
        'Loop time of 1 on 1 procs for 400 steps with 10 atoms',
        'reset_timestep 0 time .038', 'thermo_style custom temp press', 'run 10',
        'Temp Press', '312 10', '320 11'
    ]);
    assert.equal(segments.length,2);
    const [initial,restart]=segments;
    assert.deepEqual(initial.rows.map(row=>row.step),[0,100,300]);
    assert.equal(initial.rows[1].line,11);
    assert.equal(initial.rows[1].time,.012345679);
    assert.ok(initial.rows[1].timeTolerance > 0 && initial.rows[1].timeTolerance < 1e-8);
    assert.equal(initial.rows[2].values[2],null);
    assert.equal(initial.rows[2].breakBefore,true);
    assert.equal(initial.columns[4].unit,'Å³');
    assert.equal(initial.columns[5].unit,null);
    assert.equal(initial.complete,true);
    assert.equal(restart.complete,false);
    assert.deepEqual(restart.rows.map(row=>row.values),[[312,10]]);
    assert.equal(restart.rows[0].step,null);
    assert.deepEqual(diagnostics.map(row=>row.line),[10,12,13,20]);
    const dat=exportLammpsDat(initial,[1,2],{sourceName:'work\tlog',rowIndices:[0,2]});
    assert.match(dat,/# LAMMPS thermo from work log/);
    assert.match(dat,/# columns: record_index\tsource_line\tClock\tTemp\n/);
    assert.match(dat,/# units: index\tline\tps\tK\n/);
    assert.match(dat,/^3\t13\t0\.038\tNaN$/m);
});

test('LAMMPS log reads native multi and YAML blocks with their own columns and minimization details',()=>{
    const {segments}=parse([
        'LAMMPS (22 Jul 2025)', 'units real', 'thermo_style multi', 'minimize 1e-9 1e-9 50 500',
        '---------------- Step        0 ----- CPU =      0.0000 (sec) ----------------',
        'TotEng = -6.1000 KinEng = 0.0000 Temp = 0.0000', 'PotEng = -6.1000 Press = 1.1000',
        '---------------- Step        1 ----- CPU =      0.1400 (sec) ----------------',
        'TotEng = -6.2500 KinEng = 0.0000 Temp = 0.0000', 'PotEng = -6.2500 Press = 1.0900',
        'Loop time of 0.14 on 1 procs for 1 steps with 2 atoms', 'Minimization stats:',
        'Stopping criterion = force tolerance', 'Energy initial, next-to-last, final =',
        '  -6.1 -6.1 -6.25','Iterations, force evaluations = 1 2',
        'thermo_style custom step time pe', 'thermo_modify line yaml norm yes colname pe Energy', 'run 1',
        '---', "keywords: ['Step', 'Time', 'Energy', ]", 'data:',
        '  - [1, .01, -3.125, ]', '  - [2, .02, -3.135, ]','...', ''
    ]);
    assert.deepEqual(segments.map(s=>[s.style,s.kind,s.complete]),[['multi','minimize',true],['yaml','md',true]]);
    assert.deepEqual(segments[0].rows.map(row=>row.endLine),[7,10]);
    assert.deepEqual(segments[0].rows.map(row=>row.step),[0,1]);
    assert.equal(segments[0].summary[0].value,'force tolerance');
    assert.equal(segments[0].summary[1].value,'-6.1 -6.1 -6.25');
    assert.equal(segments[1].rows[1].time,.02);
    assert.equal(segments[1].columns[2].unit,'kcal/mol/atom');
});

const frame=(step,time,units)=>[
    ...(units ? ['ITEM: UNITS',units] : []),'ITEM: TIME',time,'ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',1,
    'ITEM: BOX BOUNDS pp pp pp','0 8','0 8','0 8','ITEM: ATOMS id type x y z q vz mol vx vy',
    '5 2 1 3 5 -0.25 .3 4 .1 .2',''
].join('\n');

test('LAMMPS dump links only unique steps in the selected segment, including native time and properties',async()=>{
    const dump=frame(0,0,'metal')+frame(100,.123456789023)+frame(100,.123456789023)+
        frame(0,.3)+frame(100,.423456789023)+'ITEM: TIMESTEP\n200\nITEM: NU';
    const bytes=new TextEncoder().encode(dump);
    const stream=await openMdStream({format:'lammps-dump',size:bytes.length,read:(start,count)=>bytes.slice(start,start+count)});
    const text=parseLammps(dump,'lammps-dump');
    for (const source of [text,stream]) {
        assert.equal(source.count,5);
        assert.deepEqual(source.getLammpsSegments().map(s=>[s.firstStep,s.lastStep,s.count]),[[0,100,3],[0,100,2]]);
        assert.equal(source.matchLammpsRecord(null,{step:0}).status,'choose-segment');
        assert.equal(source.matchLammpsRecord(0,{step:100}).status,'ambiguous-step');
        assert.deepEqual(source.matchLammpsRecord(1,{step:200}),{status:'no-frame',nearestIndex:4,nearestStep:100});
        assert.equal(source.matchLammpsRecord(1,{step:100,time:.42345679,units:'metal'}).status,'time-conflict');
        const log=parse(['units metal','run 200','Step Time Temp','100 .42345679 300','']).segments[0];
        assert.deepEqual(source.matchLammpsRecord(1,{...log.rows[0],units:log.units}),{status:'matched',index:4});
        assert.equal(source.matchLammpsRecord(1,{step:100,units:'real'}).status,'units-conflict');
        const actual=await source.getFrame(4);
        assert.equal(actual.time,.423456789023);
        assert.equal(actual.sourceUnits,'metal');
        assert.equal(actual.atoms[0].charge,-.25);
        assert.equal(actual.atoms[0].moleculeId,4);
        assert.deepEqual(actual.atoms[0].velocity,[.1,.2,.3]);
    }
});

test('LAMMPS dump time compares after explicit unit confirmation',()=>{
    const source=parseLammps(frame(0,0)+frame(10,.1),'lammps-dump');
    assert.equal(source.matchLammpsRecord(0,{step:10,time:.1,units:'metal'}).status,'unknown-time-units');
    assert.deepEqual(source.matchLammpsRecord(0,{step:10,time:.1,units:'metal',trajectoryUnits:'metal'}),{status:'matched',index:1});
    assert.equal(source.matchLammpsRecord(0,{step:10,time:.1,units:'metal',trajectoryUnits:'real'}).status,'units-conflict');
});

test('LAMMPS linking separates complete appended files and ignores an open atom row',async()=>{
    const dump=frame(0,0,'metal')+frame(10,1)+frame(20,2,'metal')+frame(30,3).trimEnd();
    const bytes=new TextEncoder().encode(dump);
    const stream=await openMdStream({
        format:'lammps-dump',requireTerminatedDump:true,size:bytes.length,read:(start,count)=>bytes.slice(start,start+count)
    });
    assert.deepEqual(stream.getLammpsSegments().map(s=>[s.firstStep,s.lastStep]),[[0,10],[20,20]]);
    assert.deepEqual(stream.matchLammpsRecord(1,{step:30}),{status:'no-frame',nearestIndex:2,nearestStep:20});
    assert.deepEqual(parseLammps(dump,'lammps-dump').getLammpsSegments().map(s=>[s.firstStep,s.lastStep]),[[0,10],[20,30]]);
});
