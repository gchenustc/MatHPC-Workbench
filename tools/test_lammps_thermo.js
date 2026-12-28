import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseLammpsThermo,createThermoParser,exportLammpsDat,mapLammpsThermoSegment,mappedLammpsThermoReport,lammpsThermoRunKey} from '../web/structure/lammps-thermo.mjs';
import {parseLammps} from '../web/structure/md.mjs';
import {openMdStream} from '../web/structure/md-stream.mjs';
import {dumpColumnKey} from '../web/structure/lammps-columns.mjs';
import {readLammpsLog} from '../web/structure/lammps-source.mjs';
import {lammpsDumpRunKey,packLammpsClock,verifiedLammpsClock} from '../web/structure/lammps-session.mjs';
import {thermoPlot,uniqueThermoStep,thermoLineIndex} from '../web/structure/lammps-rows.mjs';
import {paintOutcarPlot} from '../web/structure/vasp-output-plot.mjs';

const parse = lines => parseLammpsThermo(lines.join('\n'),{incompleteTail:true});

test('the selected temperature follows the original record, including repeated times and missing values',()=>{
    const {rows}=parse(['units metal','run 60','Step Time Temp','0 0 200','10 1 210','20 1 nan','30 1 290','40 2 300','']).segments[0];
    const plot=thermoPlot(rows,'time',2,800);
    function marked(index) {
        const markers=[];
        const ctx=new Proxy({
            measureText:t=>({width:String(t).length*6}),
            arc:(x,y,r)=>{if (r===3.6) markers.push(y);}
        },{get:(o,k)=>o[k]??(()=>{})});
        const {top,h,ymin,ymax}=paintOutcarPlot({getContext:()=>ctx},{
            ...plot.selection(index),active:rows[index].time,axis:{label:'Time',value:r=>r.time},
            curves:[{color:'#fff',value:r=>r.values[2]}],breakBefore:()=>false
        },{width:800,height:400});
        return markers.map(y=>Math.round(ymax-(y-top)*(ymax-ymin)/h));
    }
    assert.deepEqual(marked(1),[210]);
    assert.deepEqual(marked(2),[]);
    assert.deepEqual(marked(3),[290]);
});

test('thermo cursor reads original rows between plotted samples and finds the first valid tie',()=>{
    const rows=Array.from({length:12289},(_,i)=>({line:i+4,step:2*i,time:i/2,values:[i]}));
    rows[257].values[0]=null;
    rows[2048].time=null;
    rows[4096].step=null;
    rows[8192].breakBefore=true;
    const plot=thermoPlot(rows,'index',0,200);
    assert.ok(plot.rows.length<rows.length);
    const skipped=3463;
    assert.ok(!plot.rows.some(r=>r.ordinal===skipped));
    assert.equal(plot.nearest(skipped+1),skipped);
    const selected=plot.selection(skipped);
    assert.equal(selected.activeRow.index,skipped+1);
    assert.equal(selected.activeRow.values[0],skipped);
    assert.ok(selected.rows.includes(selected.activeRow));
    assert.equal(selected.rows.length,plot.rows.length+1);
    assert.ok(selected.rows.every((r,i)=>!i || r.ordinal>selected.rows[i-1].ordinal));
    assert.ok(!plot.rows.some(r=>r.ordinal===skipped),'temporary marker must not alter the cached curve');
    assert.equal(plot.selection(0).activeRow,plot.rows[0]);
    assert.equal(plot.selection(257).rows,plot.rows);
    assert.equal(plot.nearest(258),256);
    assert.equal(plot.nearest(8192.5),8191);
    assert.equal(thermoPlot(rows,'time',0,200).nearest(1024),2047);
    assert.equal(thermoPlot(rows,'step',0,200).nearest(8192),4095);
    assert.equal(plot.nearest(-100),0);
    assert.equal(plot.nearest(1e8),rows.length-1);
    assert.equal(plot.nearest(NaN),-1);
    assert.equal(thermoPlot(rows,'time',1,200).nearest(0),-1);
    assert.equal(thermoPlot(rows.slice(0,4),'step',0,800).nearest(3),1);
    assert.equal(thermoPlot([],'step',0,800).nearest(3),-1);
    assert.equal(uniqueThermoStep(rows,8192),-1);
    assert.equal(uniqueThermoStep(rows,514),257,'a missing plotted value does not invalidate a step');
    assert.equal(thermoLineIndex(rows,8196),8192);
    assert.equal(thermoLineIndex(rows,1),-1);
    assert.equal(thermoLineIndex(rows,99999),-1);
});

test('sparse lookup does not assume sorted external data or silently pick duplicate steps',()=>{
    const rows=Array.from({length:8301},(_,i)=>({line:3*i+4,step:i,time:i,values:[i]}));
    rows[0].time=10000;
    rows[7280].step=255;
    rows[7281].time=8;
    rows[8000].step=1.25;
    for(let i=255;i<768;i++)rows[i].values[0]=null;
    const plot=thermoPlot(rows,'time',0,340);
    assert.equal(plot.nearest(8),8);
    assert.equal(plot.nearest(10000),0);
    assert.equal(plot.nearest(511),254);
    assert.equal(plot.nearest(511.25),768);
    assert.equal(uniqueThermoStep(rows,255),-1);
    assert.equal(uniqueThermoStep(rows,7280),-1);
    assert.equal(uniqueThermoStep(rows,1.25),-1);
    assert.equal(uniqueThermoStep(rows,8001),8001);
    assert.equal(thermoLineIndex(rows,900),-1);
});

test('paged thermo lookup follows mapped segments, keeps its own fork and does not decode the whole table on every click',()=>{
    const parser=createThermoParser('paged lookup',true);
    parser.write(['units metal','thermo_style custom v_i v_t temp','run 12000','v_i v_t Temp',
        ...Array.from({length:8705},(_,i)=>(i===4095?'NaN':i)+' '+i+' '+(290+i%21))]);
    const tail=parser.fork();
    tail.write(['8704 8705 299','8705 8706 300']);
    const mapped=p=>{
        const report=p.end();
        return mappedLammpsThermoReport(report,new Map([[lammpsThermoRunKey(report.segments[0]),{step:0,time:1}]])).segments;
    };
    const [original]=mapped(parser);
    const [before,after]=mapped(tail);
    assert.deepEqual([original.rows.length,before.rows.length,after.rows.length],[8705,8705,2]);
    const rows=original.rows;
    let decodes=0;
    const counted=rows.view(r=>{decodes++;return r});
    const plot=thermoPlot(counted,'step',2,340);
    decodes=0;
    assert.equal(plot.nearest(4095),4094);
    assert.equal(uniqueThermoStep(counted,4096),4096);
    assert.equal(uniqueThermoStep(counted,4095),-1);
    assert.equal(thermoLineIndex(counted,4101),4096);
    assert.ok(decodes<1024,'decoded '+decodes+' rows on repeated lookups');
    const full=thermoPlot(rows,'step',2,3000).selection(4096);
    assert.equal(full.rows[4096],full.activeRow,'decoded rows must keep a stable identity for drawing');
    assert.equal(uniqueThermoStep(before.rows,8704),8704);
    assert.equal(uniqueThermoStep(after.rows,8704),0);
    assert.equal(uniqueThermoStep(original.rows,8705),-1);
    assert.equal(uniqueThermoStep(after.rows,8705),1);
    assert.match(exportLammpsDat(original,[0,2],{rowIndices:[4096]}),/^4097\t4101\t4096\t291$/m);
});

test('run boundaries survive missing readings and reset both clocks on either reversal',()=>{
    const head=['units metal','run 15','Step Time Temp'];
    const rows=['5 2.5 300','10 NaN 303','15 1 250','***** 1.1 251','15 NaN 252',
        '16 .25 253','17 .25 254','NaN .1 255','1 .2 256'];
    const lines=[...head,...rows,'Loop time of 1 on 1 procs','run 1','Step Time Temp','0 0 270'];
    const signature=report=>report.segments.map(run=>Array.from(run.rows,row=>row.line));
    const report=parse([...lines,'']);
    assert.deepEqual(signature(report),[[4,5],[6,7],[8,9,10],[11,12],[16]]);
    assert.deepEqual(report.diagnostics.filter(d=>d.message.includes('reversed')).map(d=>d.line),[6,8,11]);
    assert.equal(report.segments[0].rows[1].time,null);
    assert.deepEqual(report.segments.map(s=>s.complete),[false,false,false,true,false]);
    assert.match(exportLammpsDat(report.segments[1]),/^2\t7\tNaN\t1.1\t251$/m);
    const stream=createThermoParser('restart',true);
    for (let i=0;i<lines.length;i++) {
        stream.write([lines[i]]);
        assert.deepEqual(signature(stream.fork().end()),signature(parse([...lines.slice(0,i+1),''])));
    }
    assert.deepEqual(signature(stream.end()),signature(report));
});

test('a gap spanning a compact page never hides an older clock, including user-selected time',()=>{
    const rows=Array.from({length:4096},(_,i)=>i+' '+i+' 300');
    for(const mapped of [false,true]){
        const stream=createThermoParser('paged',true);
        stream.write(['units metal','run 4200',mapped?'Step v_clock Temp':'Step Time Temp',...rows,
            '4096 NaN 301','4097 ***** 302','4098 NaN 303']);
        const branch=stream.fork();
        branch.write(['4099 4500 304']);
        stream.write(['4099 1 305','4100 2 306']);
        const result=parser=>{
            const raw=parser.end();
            if(!mapped)return raw;
            const source=raw.segments[0];
            assert.equal(source.rows[0].time,null);
            return mappedLammpsThermoReport(raw,new Map([[lammpsThermoRunKey(source),{time:1}]]));
        };
        assert.deepEqual(result(branch).segments.map(s=>s.rows.length),[4100]);
        const report=result(stream);
        assert.deepEqual(report.segments.map(s=>s.rows.length),[4099,2]);
        assert.equal(report.segments[1].startLine,4103);
        assert.equal(report.segments[0].rows.at(-1).time,null);
        assert.equal(report.segments[1].rows[0].time,1);
        assert.equal(report.diagnostics.filter(d=>d.message.includes('reversed')).length,1);
    }
});

test('YAML and multi keep a simulation clock through invalid samples without manufacturing values',()=>{
    const data=[[0,'2.5'],[1,'NaN'],[2,'****'],[3,'1']];
    for(const lines of [
        ['---','keywords: [Step, Time, Temp]','data:',...data.map(([i,t])=>'- ['+i+', '+t+', 300]'),'...'],
        data.flatMap(([i,t])=>['----- Step '+i+' ----- CPU = 0 (sec) -----','Time = '+t+' Temp = 300'])
    ]) {
        const report=parse(['units metal','run 3',...lines,'']);
        assert.deepEqual(report.segments.map(r=>r.rows.map(row=>row.time)),[[2.5,null,null],[1]]);
    }
});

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

test('LAMMPS pressure identity: explicit aliases vs unresolved renamed columns; reject malformed metadata',()=>{
    const table=(...setup)=>parse([...setup,'run 0','Step Pxx Pyy Pzz Press','0 2 4 6 4','']).segments[0];
    const named=table('units metal # checked','dimension 2 # checked','thermo_style custom step pyy pxx pzz press',
        'thermo_modify colname 2 Pxx colname 3 Pyy');
    assert.deepEqual(named.columns.map(c=>c.key),['step','pyy','pxx','pzz','press']);
    assert.equal(named.columns.some(c=>c.unverifiedPressure),false);
    assert.equal(named.dimension,2);
    assert.equal(named.units,'metal');
    const unknown=table('units metal trailing','dimension 3 trailing','thermo_modify colname 2 Pxx');
    assert.equal(unknown.dimension,null);
    assert.equal(unknown.units,null);
    assert.equal(unknown.columns[1].unverifiedPressure,true);
    assert.equal(unknown.columns[1].name,'Pxx');
    assert.equal(unknown.columns[2].unverifiedPressure,undefined);
    assert.deepEqual(unknown.rows[0].values,[0,2,4,6,4]);
    const byName=table('thermo_modify colname pxy Pxx');
    assert.equal(byName.columns[1].key,'pxy');
    assert.equal(byName.columns[1].unverifiedPressure,undefined);
    const other=table('thermo_style custom step temp pyy pzz press','thermo_modify colname 2 Pxx');
    assert.equal(other.columns[1].key,'temp');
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

test('only the requested dump step range travels to the worker, without filling clock gaps or rounding step IDs',()=>{
    const source=parseLammps(frame(0,0,'metal')+frame(10,1)+frame(20,2)+frame(30,3)+frame(40,4),'lammps-dump');
    const runKey=lammpsDumpRunKey(source.getLammpsSegments()[0]);
    const rows=[{step:null,time:0},{step:0,time:0},{step:10,time:0.999,timeTolerance:0.0011},
        {step:20,time:null},{step:30,time:3.2,timeTolerance:0.001},{step:40,time:4}];
    const range={start:1,end:3};
    const samples=packLammpsClock(rows,source.stepAt(1),source.stepAt(3));
    assert.ok(samples instanceof Float64Array);
    assert.equal(samples.buffer.byteLength,3*3*Float64Array.BYTES_PER_ELEMENT);
    const packed=structuredClone({runKey,units:'metal',samples},{transfer:[samples.buffer]});
    assert.equal(samples.byteLength,0);
    const clock=verifiedLammpsClock(source,packed,range);
    assert.deepEqual([...clock.times],[[1,0.999]]);
    assert.deepEqual(clock,verifiedLammpsClock(source,{runKey,units:'metal',rows},range));
    assert.equal(verifiedLammpsClock(source,{...packed,runKey:'other'},range),null);
    assert.equal(verifiedLammpsClock(source,{...packed,units:'real'},range).times.size,0);
    assert.equal(verifiedLammpsClock(source,{...packed,samples:new Float64Array(2)},range),null);
    assert.equal(packLammpsClock([{step:Number.MAX_SAFE_INTEGER,time:-1}])[0],Number.MAX_SAFE_INTEGER);
    assert.equal(packLammpsClock([{step:Number.MAX_SAFE_INTEGER+1,time:0},{step:null,time:2}]).length,0);
    assert.equal(packLammpsClock(rows,20,10).length,0);
    assert.equal(rows[3].time,null);
});

test('a missing timestamp on a duplicate step still blocks that step in a packed log',()=>{
    const source=parseLammps(frame(0,0,'metal')+frame(10,1)+frame(20,2),'lammps-dump');
    const runKey=lammpsDumpRunKey(source.getLammpsSegments()[0]);
    for (const [rows,first,last,expected] of [
        [[{step:0,time:0},{step:0},{step:10,time:1}],0,20,[[1,1]]],
        [[{step:20,time:2},{step:0,time:0},{step:10,time:1},{step:20},{step:0,time:0}],0,20,[[1,1]]],
        [Array.from({length:5},()=>({step:10,time:1})),10,10,[]]
    ]) {
        const samples=packLammpsClock(rows,first,last);
        assert.equal(samples.length,rows.length*3);
        const clock=verifiedLammpsClock(source,{runKey,units:'metal',samples},{start:0,end:2});
        assert.deepEqual([...clock.times],expected);
    }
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

const title=step=>'----- Step '+step+' ----- CPU = 0 (sec) -----';
const diag='Pxx = 2 Pyy = 4 Pzz = 6';
const loop='Loop time of 0.1 on 1 procs for 10 steps with 2 atoms';
const setup=['units metal','dimension 3','thermo_style custom pxx pyy pzz press','thermo_modify line multi','run 10'];
const block=(step,scalar='Press = 4')=>[title(step),diag,scalar];
const locations=report=>report.segments.map(s=>s.rows.map(r=>[r.step,r.line,r.endLine]));

test('multi: trust checked custom layout, not the first short record, and preserve source provenance',()=>{
    const full=[...setup,...block(0),...block(5),...block(10),loop,''];
    const control=parse(full);
    assert.deepEqual(locations(control),[[[0,6,8],[5,9,11],[10,12,14]]]);
    assert.deepEqual(control.diagnostics,[]);
    assert.equal(control.segments[0].targetStep,10);
    const first=parse(full.toSpliced(7,1));
    assert.deepEqual(locations(first),[[[5,8,10],[10,11,13]]]);
    assert.deepEqual(first.diagnostics.map(d=>d.line),[6]);
    assert.equal(first.segments[0].targetStep,undefined);
    assert.equal(first.segments[0].complete,true);
    assert.deepEqual(first.segments[0].rows[0].values,[5,0,2,4,6,4]);
    assert.match(exportLammpsDat(first.segments[0]),/^1\t8\t5\t0\t2\t4\t6\t4$/m);
    const mid=parse(full.toSpliced(10,1));
    assert.deepEqual(locations(mid),[[[0,6,8],[10,11,13]]]);
    assert.equal(mid.segments[0].rows[1].breakBefore,true);
    assert.deepEqual(mid.diagnostics.map(d=>d.line),[9]);
    const last=parse(full.toSpliced(13,1));
    assert.deepEqual(locations(last),[[[0,6,8],[5,9,11]]]);
    assert.deepEqual(last.diagnostics.map(d=>d.line),[12]);
    const failed=parse([...setup,title(0),diag,...block(5),'ERROR: stopped','']);
    assert.equal(failed.segments[0].failureLine,11);
    assert.deepEqual(locations(failed),[[[5,8,10]]]);
});

test('multi: projected title fields and colname selectors use the original declared indices',()=>{
    for (const selector of ['press','6','-1']) {
        const prefix=['units metal','dimension 3','thermo_style custom step cpu pxx pyy pzz press',
            'thermo_modify line multi colname '+selector+' "Pressure value" colname 3 XX','run 10'];
        for (const repeated of [false,true]) {
            const body=(step)=>(repeated?'Step = '+step+' CPU = 0 ':'')+diag.replace('Pxx','XX');
            const result=parse([...prefix,title(0),body(0),title(5),body(5),'Pressure value = 4',loop,'']);
            assert.deepEqual(locations(result),[[[5,8,10]]]);
            assert.deepEqual(result.diagnostics.map(d=>d.line),[6]);
            const columns=result.segments[0].columns;
            assert.deepEqual(columns.slice(-4).map(c=>c.key),['pxx','pyy','pzz','press']);
            assert.equal(columns.filter(c=>c.key==='step').length,1);
            assert.equal(columns.at(-1).unit,'bar');
        }
    }
});

test('multi: no declaration needs two corroborating records, never another run or a restart',()=>{
    const first=[title(0),diag], wider=[...block(5),...block(10)];
    const consensus=parse([...first,...wider,loop,'']);
    assert.deepEqual(locations(consensus),[[[5,3,5],[10,6,8]]]);
    assert.deepEqual(consensus.diagnostics.map(d=>d.line),[1]);
    const partial=parse([...first,...block(5),loop,'']);
    assert.deepEqual(locations(partial),[[[0,1,2]],[[5,3,5]]]);
    assert.match(partial.diagnostics[0].message,/Unconfirmed/);
    const single=parse([...first,'']);
    assert.deepEqual(locations(single),[[[0,1,2]]]);
    assert.deepEqual(single.diagnostics.map(d=>d.line),[1]);
    const changed=parse([...first,loop,'thermo_style custom pxx pyy pzz press','run 5',...wider,loop,'']);
    assert.deepEqual(locations(changed),[[[0,1,2]],[[5,6,8],[10,9,11]]]);
    const newColumns=parse([...first,title(1),diag,...wider,loop,'']);
    assert.deepEqual(locations(newColumns),[[[0,1,2],[1,3,4]],[[5,5,7],[10,8,10]]]);
    const restart=parse([title(10),diag,...wider,loop,'']);
    assert.deepEqual(locations(restart),[[[10,1,2]],[[5,3,5],[10,6,8]]]);
    assert.deepEqual(restart.diagnostics.map(d=>d.line),[3]);
    const fresh=parse([...setup,...block(0),'clear','units real',title(0),'Temp = 295',loop,'']);
    assert.deepEqual(fresh.segments.map(s=>[s.units,s.columns.at(-1).key]),[['metal','press'],['real','temp']]);
});

test('multi: live forks at each line agree with full reads; a half-written pressure is never filled',()=>{
    for (const prefix of [setup,['units metal','dimension 3','run 10']]) {
        const lines=[...prefix,title(0),diag,...block(5),...block(10),loop];
        const parser=createThermoParser('synthetic',true);
        const signature=report=>[locations(report),report.diagnostics];
        for (let i=0;i<lines.length;i++) {
            parser.write([lines[i]]);
            const preview=parser.fork().end(false);
            assert.deepEqual(signature(preview),signature(parse([...lines.slice(0,i+1),''])));
        }
        const complete=parser.end(false);
        assert.deepEqual(complete.segments[0].rows.map(r=>r.step),[5,10]);
        assert.deepEqual(complete.diagnostics.map(d=>d.line),[prefix.length+1]);
    }
    const growing=[...setup,...block(0),title(5),diag];
    const half=parse([...growing,'Press = ']);
    assert.deepEqual(locations(half),[[[0,6,8]]]);
    assert.deepEqual(half.diagnostics.map(d=>d.line),[9,11]);
    assert.deepEqual(locations(parse([...growing,'Press = 4',''])),[[[0,6,8],[5,9,11]]]);
});
