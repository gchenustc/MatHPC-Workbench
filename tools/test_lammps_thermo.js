import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseLammpsThermo,exportLammpsDat,mapLammpsThermoSegment,mappedLammpsThermoReport,lammpsThermoRunKey} from '../web/structure/lammps-thermo.mjs';
import {parseLammps} from '../web/structure/md.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {dumpColumnKey} from '../web/structure/lammps-columns.mjs';
import {readLammpsLog} from '../web/structure/lammps-source.mjs';
import {lammpsDumpRunKey,verifiedLammpsClock} from '../web/structure/lammps-session.mjs';

const parse = lines => parseLammpsThermo(lines.join('\n'),{incompleteTail:true});

test('LAMMPS header lookahead keeps parallel warnings and a missing first value without losing the run',()=>{
    const prefix=['units metal','thermo_style custom step time temp','run 200','Step Time Temp'];
    const tail=['100 0.1 299','200 0.2 300','Loop time of 1 on 1 procs',''];
    for (const warning of ['WARNING on proc 0: test','WARNING: other','WARNING on proc 31 : sample']) {
        const {segments:[run],diagnostics}=parse([...prefix,warning,'# comment','',...tail]);
        assert.deepEqual(run.rows.map(row=>[row.line,row.step]),[[8,100],[9,200]]);
        assert.equal(run.complete,true);
        assert.deepEqual(diagnostics,[{line:5,message:warning}]);
    }
    const {segments:[run],diagnostics}=parse([...prefix,'WARNING on proc 7: test','***** 0 300',...tail]);
    assert.deepEqual(run.rows.map(row=>row.step),[null,100,200]);
    assert.equal(run.rows[0].values[2],300);
    assert.match(diagnostics[1].message,/invalid numeric value: Step/);
    assert.match(exportLammpsDat(run,[0,2]),/^1\t6\tNaN\t300$/m);
    assert.equal(parse([...prefix,'ERROR on proc 0: stopped',...tail]).segments.length,0);
});

test('LAMMPS manual roles separate restarts with stable source, export and trajectory identities',()=>{
    const lines=['units metal','run 200','Cycle Clock Temp','10 .01 310','20 .02 320','0 0 300','5 .005 305',
        '5 .006 306','6 .002 302','Loop time of 1 on 1 procs','run 10','Step Temp','0 301',''];
    const report=parse(lines);
    const [table,other]=report.segments;
    const rawKey=lammpsThermoRunKey(table);
    const mappings=new Map([[rawKey,{step:0,time:1}]]);
    const {segments,diagnostics}=mappedLammpsThermoReport(report,mappings);
    assert.deepEqual(segments.map(run=>[run.id,run.startLine,run.endLine,run.complete,run.rows.map(r=>r.step)]),[
        [1,3,5,false,[10,20]],[2,6,7,false,[0,5]],[3,8,8,false,[5]],[4,9,9,true,[6]],[5,12,13,false,[0]]
    ]);
    assert.deepEqual(diagnostics.map(warn=>warn.line),[6,8,9]);
    const keys=segments.map(lammpsThermoRunKey);
    assert.equal(new Set(keys).size,5);
    assert.equal(keys.includes(rawKey),false);
    assert.equal(keys[4],lammpsThermoRunKey(other));
    assert.ok(segments.slice(0,4).every(segment=>segment.mappingSource===table));
    assert.equal(table.rows[0].step,null,'the original table can be restored by clearing the mapping');
    assert.equal(mappedLammpsThermoReport(report,new Map()),report);
    const appended=mappedLammpsThermoReport(parse([...lines,'10 310','']),mappings);
    assert.deepEqual(appended.segments.map(lammpsThermoRunKey),keys);
    const dat=exportLammpsDat(segments[1],[0,1,2]);
    assert.match(dat,/^2\t7\t5\t0\.005\t305$/m);
    assert.doesNotMatch(dat,/310|320|306/);
    const onlyClock=mappedLammpsThermoReport(report,new Map([[rawKey,{step:-1,time:1}]]));
    assert.deepEqual(onlyClock.segments.map(item=>item.startLine),[3,6,9,12]);
});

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

test('manually mapped time keeps trailing decimal places for exact dump matching',()=>{
    const {segments:[run]}=parse(['units metal','TimeAlias Step Temp','0.123400000000 100 300','']);
    const [row]=mapLammpsThermoSegment(run,{step:-1,time:0}).rows;
    assert.equal(row.time,.1234);
    assert.equal(row.timeTolerance,5e-13);
    const close=parseLammps(frame(100,.1234000000004,'metal'),'lammps-dump');
    const wrong=parseLammps(frame(100,.123400004,'metal'),'lammps-dump');
    assert.equal(close.matchLammpsRecord(0,{...row,units:'metal'}).status,'matched');
    assert.equal(wrong.matchLammpsRecord(0,{...row,units:'metal'}).status,'time-conflict');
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

test('LAMMPS quoted column labels and printf precision are retained through frame matching',()=>{
    const first=frame(100,.123456789,'metal');
    const source=parseLammps(first,'lammps-dump');
    const log=parse([
        'units metal','thermo_style custom step time temp','thermo_modify colname time "Sim time" format float %12.4f',
        'run 100','Step   Sim time  Temp','0 .0000 299.0000','100 .1235 300.0000',''
    ]).segments[0];
    assert.deepEqual(log.columns.map(col=>col.name),['Step','Sim time','Temp']);
    assert.equal(log.rows[1].timeTolerance,.00005);
    assert.deepEqual(source.matchLammpsRecord(0,{...log.rows[1],units:log.units}),{status:'matched',index:0});
    assert.equal(source.matchLammpsRecord(0,{...log.rows[1],time:.1236,units:log.units}).status,'time-conflict');
    const layout=parse(['units real','thermo_style custom step time temp','thermo_modify format line "%ld, %.2f, %.4g"',
        'run 20','Step Time Temp','0, 0.00, 299','20, 20.01, 301','']).segments[0];
    assert.deepEqual(layout.rows[1].values,[20,20.01,301]);
    assert.equal(layout.rows[1].timeTolerance,.005);
});

test('LAMMPS can preserve numeric records when an unknown header needs a manual schema',()=>{
    const {segments,diagnostics}=parse(['units lj','Step  Slow average  Temp','0 .111111 1','5 .2 1.01','']);
    assert.equal(segments[0].rawHeader,'Step  Slow average  Temp');
    assert.equal(segments[0].normalization,'per-atom');
    assert.equal(segments[0].normalizationSource,'default');
    assert.match(diagnostics[0].message,/Confirm step and time/);
    const mapped=mapLammpsThermoSegment(segments[0],{step:0,time:1});
    assert.deepEqual(mapped.rows.map(row=>[row.step,row.time]),[[0,.111111],[5,.2]]);
});

test('LAMMPS manual time mapping uses the time unit of the run',()=>{
    const {segments:[original]}=parse(['units real','run 1','Step Temp','0 300','1 301','Loop time of 1 on 1 procs','']);
    const mapped=mapLammpsThermoSegment(original,{step:0,time:1});
    assert.equal(original.columns[1].unit,'K');
    assert.equal(mapped.columns[1].unit,'fs');
    assert.deepEqual(mapped.rows.map(row=>row.time),[300,301]);
    assert.match(exportLammpsDat(mapped,[1]),/^# units: index\tline\tfs$/m);
});

test('LAMMPS dump maps custom scaled coordinates by name even after reordering, and protects the valid prefix',async()=>{
    const input=frame(0,0,'metal')
        .replace('id type x y z q vz mol vx vy','tag type Xpos Ypos Zpos q vz mol vx vy')
        .replace('5 2 1 3 5','5 2 .25 .5 .75');
    const second=input.replace('ITEM: UNITS\nmetal\n','').replace('ITEM: TIMESTEP\n0','ITEM: TIMESTEP\n50')
        .replace('tag type Xpos Ypos','tag type Ypos Xpos').replace('.25 .5 .75','.5 .25 .75');
    const bad=second.replace('ITEM: TIMESTEP\n50','ITEM: TIMESTEP\n100').replace('.5 .25 .75','.5 fail .75');
    const columns='tag type Xpos Ypos Zpos q vz mol vx vy'.split(' ');
    const mapping={header:dumpColumnKey(columns),position:['Xpos','Ypos','Zpos'],mode:'scaled',id:'tag'};
    assert.throws(()=>parseLammps(input,'lammps-dump'),error=>error.dumpColumns.includes('Xpos'));
    const bytes=new TextEncoder().encode(input+second+bad);
    const source=await openMdStream({format:'lammps-dump',size:bytes.length,requireTerminatedDump:true,recoverDumpPrefix:true,
        dumpMappings:[mapping],read:(start,count)=>bytes.slice(start,start+count)});
    assert.equal(source.count,2);
    assert.match(source.indexError,/Invalid position/);
    const atom=(await source.getFrame(1)).atoms[0];
    assert.equal(atom.id,5);
    assert.deepEqual(atom.position,[2,4,6]);
    assert.equal(source.matchLammpsRecord(0,{step:100}).status,'no-frame');
});

test('LAMMPS clock joins sparse observations only in the chosen run',()=>{
    const source=parseLammps(frame(0,0,'metal')+frame(10,1)+frame(0,2)+frame(10,3),'lammps-dump');
    const run=source.getLammpsSegments()[1];
    const clock=verifiedLammpsClock(source,{runKey:lammpsDumpRunKey(run),units:'metal',rows:[{step:0,time:2},{step:10,time:3}]},{start:2,end:3});
    assert.deepEqual([...clock.times],[[2,2],[3,3]]);
    const duplicate=verifiedLammpsClock(source,{runKey:lammpsDumpRunKey(run),units:'metal',
        rows:[{step:0},{step:0,time:2},{step:10,time:3}]},{start:2,end:3});
    assert.deepEqual([...duplicate.times],[[3,3]]);
    assert.equal(verifiedLammpsClock(source,{runKey:lammpsDumpRunKey(run),units:'metal',rows:[]},{start:1,end:3}),null);
});

test('LAMMPS live refresh reuses complete bytes, re-reads the open line, and handles replacement',async()=>{
    const calls=[];
    const make=text=>new TextEncoder().encode(text);
    let body=make('Step Temp\n0 250\nWARNING: 轨迹');
    let mtime=1;
    const rpc=async (action,args)=>{
        calls.push([action,args.offset,args.length]);
        if (action==='structureStat') return {size:body.length,mtime,source:String(mtime)};
        if (action==='structureClose') return {};
        if (action==='structureChunk') return {base64:Buffer.from(body.subarray(args.offset,args.offset+args.length)).toString('base64')};
        throw new Error(action);
    };
    const settings={rpc,server:'test',path:'/log',signal:new AbortController().signal};
    const first=await readLammpsLog(settings);
    assert.equal(first.completeBytes,16);
    body=make('Step Temp\n0 250\nWARNING: 轨迹\n5 251\n');mtime++;
    const next=await readLammpsLog({...settings,previous:first});
    assert.equal(next.mode,'append');
    assert.ok(calls.some(([action,offset])=>action==='structureChunk' && offset===first.completeBytes));
    assert.match(next.text,/WARNING: 轨迹\n5 251\n$/);
    body=make('Step Temp\n0 100\n');mtime++;
    const replacement=await readLammpsLog({...settings,previous:next});
    assert.equal(replacement.mode,'replace');
    assert.doesNotMatch(replacement.text,/251/);
});
