// Synthetic, hand-checkable log text only. No engine, real run or external files.
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {parseLammpsThermo,createThermoParser,mapLammpsThermoSegment,mappedLammpsThermoReport,
    lammpsThermoRunKey,exportLammpsDat} from '../web/structure/lammps-thermo.mjs';
import {pressureSummary,pressureAt,pressureRows,principalPressureAt,principalPressureRows,pressureReportTable,
    principalPressureSummary,pressureOverview} from '../web/structure/lammps-pressure.mjs';
import {readPlotTable,plotTableCurves,pressurePlotTable} from '../web/structure/plot-data.mjs';

const parse=(...lines)=>parseLammpsThermo(lines.join('\n')+'\n');
const run=(...lines)=>parse(...lines).segments[0];
const native=(...lines)=>run('units metal','dimension 3',...lines);
const header='Step Pxx Pyy Pzz Press';
const anchor='0 2 4 6 4';
const pair=p=>[p.mean,p.diff];

test('pressure plots and exported DATs use the same full rows, units, default axes and missing values',async()=>{
    const data=[
        native('Step Time Press Pxx Pyy Pzz Pxy Pxz Pyz','10 1 4 2 4 6 0 0 0','20 2 8 3 4 6 nan 1 1'),
        run('units real','dimension 2','Step Time Press Pxx Pyy Pxy','0 5 1 3 5 1','NaN 7 4 1 2 0'),
        run('units metal','dimension 2','Step Press Pxx Pyy Pxy','0 1 3 nan 5','NaN 1 3 4 0'),
    ];
    for(const [index,seg] of data.entries())for(const principal of [false,true]){
        const summary=pressureOverview(seg);
        const report=pressureReportTable(seg,summary,principal);
        const text=['# LAMMPS '+(principal?'principal pressures':'pressure check')+'; test',
            '# columns: '+report.labels.join('\t'),'# units: '+report.units.join('\t'),
            ...Array.from(report.rows(),row=>row.join('\t'))].join('\n');
        const reference=readPlotTable(text);
        const table=await pressurePlotTable(report);
        assert.equal(table.xIndex,[3,4,0][index]);
        for(const key of ['names','plotNames','primary','other','axes','units','hard','skipped'])
            assert.deepEqual(table[key],reference[key],key);
        for(const xIndex of table.axes)
            assert.deepEqual(plotTableCurves(table,{xIndex}),plotTableCurves(reference,{xIndex}));
        assert.equal(table.units[5],index===1?'atm':'bar');
        assert.equal(table.columns[5].length,2);
        if(index===0&&principal){
            assert.deepEqual([...table.columns[5]],[2,NaN]);
            assert.deepEqual([...table.columns[8]],[4,NaN]);
        }
    }
});

test('direct pressure plotting stops obsolete paged reads and refuses a wholly unavailable tensor',async()=>{
    const seg=native(header,...Array.from({length:8193},(_,i)=>i+' 2 4 6 4'));
    const summary=pressureOverview(seg);
    const report=pressureReportTable(seg,summary,false);
    let yields=0;
    assert.equal(await pressurePlotTable(report,async()=>{yields++;return false;}),undefined);
    assert.equal(yields,1);
    const full=await pressurePlotTable(report);
    assert.equal(full.columns[3].at(-1),8192);
    assert.equal(full.columns[13].at(-1),0);
    await assert.rejects(pressurePlotTable(pressureReportTable(seg,summary,true)),/pressureUnavailable/);
});

test('pressure overview decodes each record once and preserves independent scalar and tensor reasons',()=>{
    const table='Step Pxx Pyy Pzz Pxy Pxz Pyz Press';
    const full=native(table,'0 2 4 6 0 0 0 4','1 2 4 6 nan 0 0 8','2 nan 4 6 0 0 0 99','3 2 4 6 1 0 0 nan');
    for (const segment of [
        full,
        native(header,'0 nan 4 6 3','1 2 4 6 4'),
        native('Step Pxx Pxx Pyy Press','0 1 2 nan 3','1 4 5 6 nan'),
        run('units metal',table,'0 2 nan 6 0 0 0 0'),
        run('dimension 3','Step Pxx Pyy','0 1 nan','1 2 4'),
        run('units metal','dimension 2','Step Pxx Pyy Pxy','0 1 3 3','1 4 4 0'),
        native('Step Press','0 12','1 nan'),
        {...full,rows:[]}
    ]) for(const dimension of [undefined,2,3]) {
        const expected={...pressureSummary(segment,{dimension}),principal:principalPressureSummary(segment,{dimension})};
        let reads=0;
        const rows=new Proxy(segment.rows,{get(target,key,receiver) {
            if(typeof key==='string' && /^\d+$/.test(key)) reads++;
            return Reflect.get(target,key,receiver);
        }});
        assert.deepEqual(pressureOverview({...segment,rows},{dimension}),expected);
        assert.equal(reads,rows.length);
    }
    const result=pressureOverview(full);
    assert.equal(result.maxAbsDiff.line,5);
    assert.deepEqual(result.principal.reasons,{'non-finite':2});
    assert.equal(result.principal.maxSpan.line,7,'missing Press must not hide the maximum span');
    const none=native('Step Temp','0 210','1 240');
    const unread={length:none.rows.length,entries:()=>assert.fail('no pressure columns to count')};
    assert.deepEqual(pressureOverview({...none,rows:unread}),{...pressureSummary(none),principal:principalPressureSummary(none)});
});

test('actual generated input + synthetic echoed output: hand check 2D and 3D, no guess from box or Pzz',()=>{
    const frame={sourceUnits:'metal',units:'angstrom',pbc:[true,true,true],cell:[[10,0,0],[0,10,0],[0,0,10]],
        atoms:[{id:1,element:'Ar',mass:40,position:[1,1,1]}]};
    const job=buildLammpsProject(frame,{units:'metal',job:'run0',thermoCell:true,thermoPressureTensor:true});
    const s=run(job.script,'Step Temp PotEng KinEng TotEng Press Volume Lx Ly Lz Xy Xz Yz Pxx Pyy Pzz Pxy Pxz Pyz',
        '0 300 -1 1 0 4 1000 10 10 10 0 0 0 2 4 6 -1 0 1','Loop time of 1 on 1 procs');
    assert.deepEqual(s.columns.map(c=>c.key),job.outputSchedule.thermoColumns);
    const original=exportLammpsDat(s);
    for (const dimension of [undefined,null,0,4,'3',NaN]) {
        const before=pressureSummary(s,{dimension});
        assert.equal(before.dimension,null);
        assert.deepEqual(before.reasons,{'dimension-required':1});
        assert.equal(before.valid,0);
        assert.equal(before.maxAbsDiff,null);
        assert.equal(before.components.pzz.count,1);
    }
    const d3=pressureSummary(s,{dimension:3});
    assert.deepEqual([d3.unit,d3.valid,d3.compared],['bar',1,1]);
    assert.deepEqual(pair(d3.maxAbsDiff),[4,0]);
    const d2=pressureAt(s,0,{dimension:2});
    assert.deepEqual(pair(d2),[3,-1]);
    assert.deepEqual([d2.pxx,d2.pyy,d2.pzz,d2.pxy,d2.pxz,d2.pyz],[2,4,6,-1,0,1]);
    assert.equal(exportLammpsDat(s),original);
    assert.equal(s.dimension,null);
    const defaults=buildLammpsProject(frame,{units:'metal',job:'run0'});
    assert.equal(defaults.outputSchedule.thermoColumns.includes('pxx'),false);
});

test('explicit dimension and renamed, permuted columns; arbitrary custom values cannot masquerade as Pxx',()=>{
    const s=run('units real','dimension 2','thermo_style custom step press pyy pxx c_other',
        'thermo_modify colname pxx "Normal X" colname press Ref','run 0','Step Ref Pyy Normal X c_other',
        '0 4 4 2 77');
    const point=pressureAt(s,0);
    assert.deepEqual([point.unit,point.dimension,point.pxx,point.pyy,point.pzz,...pair(point)],['atm',2,2,4,null,3,-1]);
    assert.equal(pressureSummary(s).components.pxx.index,3);
    assert.equal(pressureAt(s,0,{dimension:3}).reason,'dimension-conflict');
    for (const selector of ['2','-4','c_other']) {
        const unclear=native('thermo_modify colname '+selector+' Pxx',header,anchor);
        const p=pressureAt(unclear,0);
        assert.deepEqual([p.pxx,p.reason],[null,'unverified-column']);
        assert.equal(unclear.rows[0].values[1],2);
    }
    assert.equal(pressureAt(native('Step c_myP[1] Pyy Pzz Press',anchor),0).reason,'missing-column');
    assert.equal(pressureAt(run('units metal','dimension 3 trailing',header,anchor),0).reason,'dimension-required');
});

test('missing or duplicated tensor and scalar keys are independent; 2D ignores absent zz',()=>{
    const a=native('Step Pxx Pyy Pzz PXX Press','0 2 4 6 2 4');
    const x=pressureSummary(a);
    assert.deepEqual([x.components.pxx.index,x.valid,x.compared,x.components.pxx.reason],[null,0,0,'duplicate-column']);
    assert.equal(pressureAt(a,0).pxx,null);
    const b=native('Step Pxx Pyy Press','0 2 4 4');
    assert.equal(pressureAt(b,0).reason,'missing-column');
    const c=run('units si','dimension 2','Step Pxx Pyy Press','0 2 4 4');
    assert.deepEqual(pair(pressureAt(c,0)),[3,-1]);
    assert.equal(pressureSummary(c).components.pzz.reason,'missing-column');
    for (const [s,reason] of [[native('Step Pxx Pyy Pzz','0 2 4 6'),'missing-column'],
        [native(header+' Press',anchor+' 4'),'duplicate-column']]) {
        const r=pressureSummary(s);
        assert.deepEqual([r.valid,r.compared,r.maxAbsDiff],[1,0,null]);
        assert.deepEqual([...pair(pressureAt(s,0)),pressureAt(s,0).reason],[4,null,reason]);
    }
});

test('unknown units, explicit unit mapping, incompatible columns and non-pressure remap',()=>{
    const raw=run('dimension 3',header,anchor);
    const p=pressureAt(raw,0);
    assert.deepEqual([p.unit,p.press,p.mean,p.diff,p.reason],[null,4,null,null,'unknown-unit']);
    const selected=mapLammpsThermoSegment(raw,{units:'lj',step:-1,time:-1});
    assert.equal(pressureSummary(selected).unit,'reduced LJ pressure');
    assert.deepEqual(pair(pressureAt(selected,0)),[4,0]);
    assert.equal(pressureAt(raw,0).unit,null);
    assert.equal(pressureAt(mapLammpsThermoSegment(raw,{units:'real',step:-1,time:1}),0).reason,'missing-column');
    const s=native(header,anchor);
    s.columns[4].unit='atm';
    assert.deepEqual([...pair(pressureAt(s,0)),pressureAt(s,0).reason],[4,null,'unit-mismatch']);
    s.columns[2].unit=null;
    assert.equal(pressureAt(s,0).reason,'unknown-unit');
    s.columns[2].unit='Pa';
    assert.equal(pressureAt(s,0).reason,'unit-mismatch');
});

test('partial coverage, NaN/overflow placeholders and signed extrema preserve source line gaps and ties',()=>{
    const s=native(header+' Pxy Pxz Pyz',anchor+' NaN 0 -2','1 *** 4 6 4 1 2 3',
        'WARNING: on next row','2 2 +Inf 6 4 1 2 3','3 2 4 6 NaN 1 2 3','4 2 4',
        '5 0 0 0 9 1 2 3','6 0 0 0 -9 1 2 3','7 -6 -4 -2 -4 0 0 0');
    const r=pressureSummary(s);
    assert.deepEqual([r.total,r.valid,r.compared],[7,5,4]);
    assert.deepEqual(r.reasons,{'non-finite':3});
    assert.deepEqual(['pxx','pyy','pzz','pxy','pxz','pyz','press'].map(k=>r.components[k].count),[6,6,7,6,7,7,6]);
    assert.equal(r.components.pxy.reason,'non-finite');
    assert.deepEqual([r.maxAbsDiff.index,r.maxAbsDiff.line,r.maxAbsDiff.step,...pair(r.maxAbsDiff)],[4,10,5,0,-9]);
    assert.deepEqual([...pressureRows(s)].map(pair),[[4,0],[null,null],[null,null],[4,null],[0,-9],[0,9],[-4,0]]);
    assert.equal(pressureAt(s,1).pxx,null);
    for (const i of [-1,.5,7,NaN,Infinity,'0',null]) {
        const p=pressureAt(s,i);
        assert.deepEqual([p.index,p.line,p.pxx,p.diff,p.reason],[null,null,null,null,'out-of-range']);
    }
    assert.equal(pressureSummary({...s,rows:[]}).maxAbsDiff,null);
});

test('finite extreme pressures do not become Infinity or erase cancellation residuals',()=>{
    const max=Number.MAX_VALUE;
    const s=native(header,'0 '+[max,max,max,max].join(' '),'1 '+[max,max,max,-max].join(' '),
        '2 1e300 3 -1e300 1','3 1e400 2 3 4');
    assert.deepEqual(pair(pressureAt(s,0)),[max,0]);
    assert.deepEqual([...pair(pressureAt(s,1)),pressureAt(s,1).reason],[max,null,'overflow']);
    assert.deepEqual(pair(pressureAt(s,2)),[1,0]);
    assert.deepEqual([...pair(pressureAt(s,3)),pressureAt(s,3).reason],[null,null,'non-finite']);
    const d2=run('units metal','dimension 2',header,'0 '+[max,max,0,max].join(' '));
    assert.deepEqual(pair(pressureAt(d2,0)),[max,0]);
});

test('native restart, read_restart and manual step/time mapping retain independent runs',()=>{
    const raw=parse('units metal','dimension 3',header,anchor,'1 2 4 6 10','0 2 4 6 -14',
        'read_restart restart','run 0',header,anchor);
    assert.equal(raw.segments.length,3);
    assert.deepEqual(raw.segments.map(s=>pressureSummary(s).maxAbsDiff?.diff),[-6,18,undefined]);
    assert.equal(pressureSummary(raw.segments[2]).dimension,null);
    assert.equal(pressureSummary(raw.segments[2]).unit,null);
    const alias=parse('dimension 3','run 5','Cycle Clock Pxx Pyy Pzz Press','0 0 2 4 6 4','1 1 2 4 6 5',
        '0 0 2 4 6 1','1 1 2 4 6 3','2 0 2 4 6 9');
    const map=new Map([[lammpsThermoRunKey(alias.segments[0]),{step:0,time:1,units:'real'}]]);
    const mapped=mappedLammpsThermoReport(alias,map);
    assert.deepEqual(mapped.segments.map(s=>{
        const {total,maxAbsDiff:p}=pressureSummary(s);
        return [total,p.unit,p.line,p.index,p.step,p.time,p.diff];
    }),[[2,'atm',5,1,1,1,-1],[2,'atm',6,0,0,0,3],[1,'atm',8,0,2,0,-5]]);
});

test('YAML and native multi-line records expose original provenance, not expanded row numbers',()=>{
    const {segments:[multi,yaml]}=parse('units metal','dimension 3','thermo_style custom pxx pyy pzz press',
        '---------------- Step 8 ----- CPU = 0.0000 (sec) ----------------',
        'Pxx = 2 Pyy = 4 Pzz = 6','Press = 3','Loop time of 1 on 1 procs',
        '---',"keywords: ['Step','Pyy','Pzz','Pxx','Press']",'data:','- [9,4,6,2,7]','...');
    const where=s=>{const p=pressureAt(s,0);return [p.line,p.endLine,p.step,p.mean,p.diff];};
    assert.deepEqual(where(multi),[4,6,8,4,1]);
    assert.deepEqual(where(yaml),[11,11,9,4,-3]);
});

test('compact pages, live fork, mapped slices and open tail preserve ordinals',()=>{
    const parser=createThermoParser('synthetic',true);
    parser.write(['dimension 3','run 9999','Cycle Pxx Pyy Pzz Press',
        ...Array.from({length:8193},(_,i)=>[i,i===4095?'NaN':2,4,6,i===4096?99:4].join(' '))]);
    const preview=parser.fork().end(false);
    parser.write(['0 2 4 6 -999','1 2 4 6 4'],true);
    const complete=parser.end(false);
    const map=new Map([[lammpsThermoRunKey(preview.segments[0]),{step:0,time:-1,units:'metal'}]]);
    const [a,b]=mappedLammpsThermoReport(complete,map).segments;
    const before=mappedLammpsThermoReport(preview,map).segments[0];
    const summary=pressureSummary(a);
    assert.equal(Array.isArray(a.rows),false);
    assert.deepEqual(summary,pressureSummary(before));
    assert.deepEqual([summary.total,summary.valid,summary.maxAbsDiff.index,summary.maxAbsDiff.line],[8193,8192,4096,4100]);
    assert.equal(pressureAt(a,4095).pxx,null);
    assert.deepEqual(pair(pressureAt(a,4096)),[4,-95]);
    assert.deepEqual(pair(pressureAt(b,0)),[4,1003]);
    const open=parseLammpsThermo('units real\ndimension 3\n'+header+'\n'+anchor+'\n1 2 4 6 99',{incompleteTail:true});
    assert.equal(pressureSummary(open.segments[0]).total,1);
});

const tensor='Step Pxx Pyy Pzz Pxy Pxz Pyz';
const expected=[3-Math.SQRT2,3+Math.SQRT2,6];
function nearValues(actual,want) {
    assert.equal(actual?.length,want.length);
    const tolerance=Math.max(...want.map(Math.abs))*5e-14;
    want.forEach((x,i)=>assert.ok(Math.abs(actual[i]-x)<=tolerance,actual[i]+' vs '+x));
}

test('principal pressures: signed ascending spectrum, same-row provenance and independent scalar',()=>{
    const s=native(tensor+' Press','0 2 4 6 1 0 0 NaN','5 -6 -4 -2 0 0 0 -4','10 2 4 6 NaN 0 0 4');
    const dat=exportLammpsDat(s);
    const [a,b,c]=[...principalPressureRows(s)];
    nearValues(a.values,expected);
    assert.deepEqual([a.index,a.step,a.line,a.endLine,a.unit,a.dimension,a.reason],[0,0,4,4,'bar',3,null]);
    assert.equal(a.span,a.values[2]-a.values[0]);
    assert.deepEqual(b.values,[-6,-4,-2]);
    assert.deepEqual([c.values,c.span,c.reason],[null,null,'non-finite']);
    assert.deepEqual(pair(pressureAt(s,2)),[4,0]);
    assert.equal(pressureSummary(s).compared,2);
    assert.deepEqual(principalPressureSummary(s),{dimension:3,unit:'bar',total:3,valid:2,
        reasons:{'non-finite':1},maxSpan:a});
    assert.equal(exportLammpsDat(s),dat);
    const noPress=native(tensor,'0 2 4 6 1 0 0');
    nearValues(principalPressureAt(noPress,0).values,expected);
    assert.equal(pressureAt(noPress,0).reason,'missing-column');
    const noShear=native(header,anchor);
    assert.deepEqual(pair(pressureAt(noShear,0)),[4,0]);
    assert.equal(principalPressureSummary(noShear).maxSpan,null);
    for (const i of [0,-1,'0',null,.5,NaN,1])
        assert.equal(principalPressureAt(noShear,i).reason,i===0?'missing-column':'out-of-range');
});

test('principal pressures: only mapped, unambiguous native components in known units and dimension',()=>{
    const s=run('units real','Step Pyy Pxx Pxy Pzz','7 4 2 -1 NaN');
    assert.equal(principalPressureAt(s,0).reason,'dimension-required');
    const p=principalPressureAt(s,0,{dimension:2});
    nearValues(p.values,expected.slice(0,2));
    assert.equal(p.unit,'atm');
    assert.equal(principalPressureAt(s,0,{dimension:3}).reason,'non-finite');
    const xy='Step Pxx Pyy Pxy';
    const d2=run('units si','dimension 2',xy,'0 2 4 1');
    assert.equal(principalPressureAt(d2,0,{dimension:3}).reason,'dimension-conflict');
    assert.equal(principalPressureAt(run('dimension 2',xy,'0 2 4 1'),0).reason,'unknown-unit');
    d2.columns[3].unit='atm';
    assert.equal(principalPressureAt(d2,0).reason,'unit-mismatch');
    const duplicate=native(tensor+' Pxy','0 2 4 6 1 0 0 1');
    assert.equal(principalPressureAt(duplicate,0).reason,'duplicate-column');
    const unclear=native('thermo_modify colname 5 Pxy',tensor,'0 2 4 6 1 0 0');
    assert.equal(principalPressureAt(unclear,0).reason,'unverified-column');
    const projected=native('thermo_modify line multi colname 6 Pxy',
        '----- Step 2 ----- CPU = 0 (sec) -----','Pxx = 2 Pyy = 4 Pzz = 6','Pxy = 1 Pxz = 0 Pyz = 0');
    assert.equal(principalPressureAt(projected,0).reason,'unverified-column');
    const mixed=native(tensor.replace('Pyz','c_ID[6]'),'0 2 4 6 1 0 0');
    assert.equal(principalPressureAt(mixed,0).reason,'missing-column');
});

test('principal pressures: rotations, repeated roots, ties, scale and overflow',()=>{
    // Q = I - 2 vv^T, v = (1,2,2)/3. Q diag(-4,2,8) Q^T has all three shears.
    const q=[[7,-4,-4],[-4,1,-8],[-4,-8,1]];
    const spectrum=[-4,2,8];
    const at=(i,j)=>q[i].reduce((sum,a,k)=>sum+a*spectrum[k]*q[j][k],0)/81;
    const rotated=[at(0,0),at(1,1),at(2,2),at(0,1),at(0,2),at(1,2)];
    for (const scale of [1,1e-290,1e290]) {
        const s=native(tensor,'0 '+rotated.map(x=>x*scale).join(' '));
        nearValues(principalPressureAt(s,0).values,spectrum.map(x=>x*scale));
    }
    const max=Number.MAX_VALUE;
    const s=native(tensor,'0 -2 -2 -2 0 0 0','1 1 1 1 1 1 1','2 1 1 1 1 1 1');
    assert.deepEqual(principalPressureAt(s,0).values,[-2,-2,-2]);
    assert.equal(principalPressureAt(s,0).span,0);
    nearValues(principalPressureAt(s,1).values,[0,0,3]);
    assert.equal(principalPressureSummary(s).maxSpan.index,1);
    const extreme=native(tensor,'0 1e300 3 1e-300 0 0 0','1 '+[max,max,max,0,0,0].join(' '),
        '2 '+[-max,max,0,0,0,0].join(' '));
    assert.deepEqual(principalPressureAt(extreme,0).values,[1e-300,3,1e300]);
    assert.deepEqual(principalPressureAt(extreme,1).values,[max,max,max]);
    const overflow=principalPressureAt(extreme,2);
    assert.deepEqual([overflow.values,overflow.span,overflow.reason],[null,null,'overflow']);
});

test('principal pressures: compact pages and multiline aliases keep original row keys and ranges',()=>{
    const parser=createThermoParser('synthetic',true);
    parser.write(['units metal','dimension 3',tensor,...Array.from({length:4098},(_,i)=>
        [i,2,4,6,i===4095?'***':i===4096?9:0,0,0].join(' '))]);
    const s=parser.end(false).segments[0];
    const {valid,total,maxSpan}=principalPressureSummary(s);
    assert.deepEqual([valid,total,maxSpan.index,maxSpan.line],[4097,4098,4096,4100]);
    assert.deepEqual(maxSpan,principalPressureAt(s,4096));
    const multi=native('thermo_style custom step cpu pxx pyy pzz pxy pxz pyz','thermo_modify line multi colname 6 Shear',
        '----- Step 2 ----- CPU = 0 (sec) -----','Pxx = 2 Pyy = 4 Pzz = 6','Shear = 1 Pxz = 0 Pyz = 0');
    const p=principalPressureAt(multi,0);
    assert.deepEqual([p.line,p.endLine,p.step],[5,7,2]);
    nearValues(p.values,expected);
});
