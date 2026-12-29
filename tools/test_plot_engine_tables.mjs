import test from 'node:test';
import assert from 'node:assert/strict';
import {cp2kDat,foundCurves} from '../web/structure/cp2k-series.mjs';
import {Groups,getAxis,outcarDat,scfDat} from '../web/structure/vasp-output-series.mjs';
import {importPlotTable,readPlotTable,plotTableCurves,tabularCurve} from '../web/structure/plot-data.mjs';
import {areaDat,areaProfile,areaUnit} from '../web/structure/plot-area.mjs';
import {indexInterval,intervalStats,intervalDat} from '../web/structure/plot-interval.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {displayColumns} from '../web/structure/plot-column-controls.mjs';
import {replicateMean} from '../web/structure/plot-uncertainty.mjs';
import {usesSeriesPicker} from '../web/structure/plot-series-picker.mjs';
import {exportLammpsDat,thermoColumnUnit} from '../web/structure/lammps-thermo.mjs';
import {thermoUnitGroup} from '../web/structure/lammps-thermo-units.mjs';

const cp=(rows,options={},curves=foundCurves(rows).flatMap(g=>g.curves))=>
    cp2kDat(rows,curves,{mode:'运行主序列',segment:1,...options});
const data=[{step:2,time:1,ordinal:1,potential:-3,scfOK:true},{step:4,time:2,ordinal:2,potential:-2,scfOK:false}];
const out=(rows,choice='ps',key='temperature',unit='K')=>outcarDat(rows,
    getAxis({kind:'md',settings:{POTIM:2.5}},choice,1),[{key,unit,value:r=>r.value}]);
const signals=cs=>cs.filter(c=>c.visible!==false);
const vasp=[{step:1,value:295},{step:2},{step:3,value:301}];

test('analysis curves retain declared units through fit, integration, averaging and package I/O',async()=>{
    const rows=[{t:0,v:2},{t:1,v:4},{t:2,v:6}];
    const curve=(unit,xUnit='ps')=>tabularCurve(rows,r=>r.t,r=>r.v,
        {label:'edited title',unit,xUnit,color:'#118866',control:{secret:'private-field'},hidden:true});
    const c=curve(' Ha '),ev=curve('eV');
    assert.deepEqual([c.xUnit,c.unit,areaUnit(c)],['ps','Ha','Ha · ps']);
    assert(!('control' in c||'hidden' in c));
    const stats=intervalStats(indexInterval(c,0,2));
    assert.deepEqual(readPlotTable(intervalDat(stats)).units,['ps','Ha','','','','Ha','Ha']);
    assert.deepEqual(readPlotTable(areaDat(areaProfile(stats))).units,['ps','Ha','','','','Ha','Ha','Ha · ps']);
    assert.throws(()=>replicateMean([c,ev]),{message:'errorUnit',axis:'Y',units:['Ha','eV']});
    assert.throws(()=>replicateMean([c,curve('Ha','fs')]),{message:'errorUnit',axis:'X',units:['ps','fs']});
    const mean=replicateMean([c,curve('Ha')]);
    assert.deepEqual([mean.xUnit,mean.unit,...mean.y],['ps','Ha',2,4,6]);
    const bytes=new Uint8Array(await (await plotArchive({curves:[c,ev]},{})).arrayBuffer());
    assert(!Buffer.from(bytes).includes('private-field'));
    const copy=(await readPlotArchive(bytes)).model.curves;
    assert.deepEqual(copy.map(s=>[s.xUnit,s.unit,...s.y]),[['ps','Ha',2,4,6],['ps','eV',2,4,6]]);
    assert.throws(()=>replicateMean(copy),{message:'errorUnit',axis:'Y'});
});

test('missing units stay undeclared and direct plots preserve row order, missing points and breaks',()=>{
    const rows=[{t:1,v:4},{t:1,v:3},{t:0},{t:2,v:1,breakBefore:true}];
    for(const unit of ['单位未确认','see velocity_unit','unknown',null,{},'—']){
        const c=tabularCurve(rows,r=>r.t,r=>r.v,{label:'Temp (K)',breakEqual:true,unit});
        assert.deepEqual([c.unit,c.xUnit,areaUnit(c)],['','','']);
        assert.deepEqual([...c.x],[1,1,0,2]);assert.deepEqual([...c.y],[4,3,NaN,1]);
        assert.deepEqual([...c.gaps],[0,1,1,1]);
    }
});

test('only recognised engine record counters are distinct from physical time on the same grid',()=>{
    const t=readPlotTable(cp(data)),energy=xIndex=>plotTableCurves(t,{xIndex})[0];
    assert.equal(energy(2).xUnit,'step');assert.equal(energy(4).xUnit,'index');
    assert.throws(()=>replicateMean([energy(3),energy(4)]),{message:'errorUnit',axis:'X'});
    assert.equal(importPlotTable(out(vasp,'step'))[0].xUnit,'step');
    assert.equal(displayColumns(importPlotTable(out(vasp,'step')))[0].xLabel,'ionic_step');
    assert.equal(importPlotTable('# units: index\tK\n'+out(vasp,'step'))[0].xUnit,'index');
    for(const header of ['step','ionic_step','scf_iteration','evaluation'])
        assert.equal(importPlotTable(header+',Y\n0,1\n1,2')[0].xUnit,'');
});

test('qualify duplicate series by the original column and retain units across axis changes and ZIP',async()=>{
    const {displayColumns}=await import('../web/structure/plot-column-controls.mjs');
    const {plotArchive,readPlotArchive}=await import('../web/structure/plot-package.mjs');
    const {publicationSvg}=await import('../web/structure/publication-plot.mjs');
    const columns=[{name:'Step',unit:'step'},{name:'Temp',unit:'K'},{name:'Temp',unit:'K'},{name:'Press',unit:'bar'}];
    const source=exportLammpsDat({id:1,kind:'table',columns,rows:[0,1,2].map(i=>({line:50+i,values:[i,300+i,400+i,2*i]}))});
    const table=readPlotTable(source);
    const select=xIndex=>displayColumns(plotTableCurves(table,{xIndex}));
    assert.deepEqual(table.names.slice(2),['Step','Temp','Temp','Press']);
    assert.deepEqual(select(2).slice(0,3).map(c=>c.label),['#4 · Temp (K)','#5 · Temp (K)','Press (bar)']);
    assert.equal(select(3)[0].xLabel,'#4 · Temp (K)');
    assert.equal(select(3)[0].label,'Step');
    assert.equal(select(3)[1].label,'#5 · Temp (K)');
    const curves=select(2).slice(0,2),model={curves,xLabel:curves[0].xLabel};
    const blob=await plotArchive(model,{}),saved=await readPlotArchive(new Uint8Array(await blob.arrayBuffer()));
    assert.deepEqual(saved.model.curves.map(c=>[c.label,...c.y]),[['#4 · Temp (K)',300,301,302],['#5 · Temp (K)',400,401,402]]);
    assert.equal(publicationSvg(saved.model,saved.settings),publicationSvg(model));
});

test('long column captions retain both ends, avoid splitting Unicode pairs and reserve complete units',async()=>{
    const {displayColumns,caption}=await import('../web/structure/plot-column-controls.mjs');
    const long='a'.repeat(179)+'🌡'.repeat(20),unit='kcal/mol/atom';
    const col=[{name:'Step'},...['left','right'].map(end=>({name:long+'_'+end,unit}))];
    const source=exportLammpsDat({id:1,kind:'table',columns:col,rows:[0,1].map(i=>({line:1+i,values:[i,0,1]}))});
    const table=readPlotTable(source);
    const labels=displayColumns(plotTableCurves(table)).map(c=>c.label);
    for(const [i,suffix] of ['left','right'].entries()){
        const name=labels[i];
        assert(name.startsWith('#'+(i+4)+' · aaa'));
        assert(name.includes('…')&&name.endsWith('_'+suffix+' ('+unit+')'));
        assert(table.names[i+3].endsWith('_'+suffix));
        assert(name.length<=180);assert.doesNotMatch(name,/[\ud800-\udfff]/u);
    }
    for(let i=0;i<180;i++){
        const text=caption('B'.repeat(i)+'🌡'.repeat(96)+'_end',unit);
        assert(text.length<=180);assert(text.endsWith('_end ('+unit+')'));
        assert.doesNotMatch(text,/[\ud800-\udfff]/u);
    }
});

test('generated column labels do not collide with literal names, whitespace aliases, or unit-qualified columns',async()=>{
    const {displayColumns}=await import('../web/structure/plot-column-controls.mjs');
    for(const headings of [['a','a','#2 · a'],['U  1','U 1','V'],['Temp','Temp (K)','Temp [K]']]){
        const source='# units: step\tK\tK\tK\nTime\t'+headings.join('\t')+'\n0\t1\t2\t3\n1\t4\t5\t6\n';
        const t=readPlotTable(source),curves=displayColumns(plotTableCurves(t));
        assert.deepEqual(t.names.slice(1),headings);
        assert.equal(new Set(curves.map(c=>c.label.replace(/\s+/g,' '))).size,3);
        assert.deepEqual(curves.map(c=>c.y[1]),[4,5,6]);
    }
});

test('locate an invalid CP2K flag or value after a literal mode field containing quotes',()=>{
    const lines=cp(data,{mode:'private "4?", 2'}).trimEnd().split('\n');
    const row=lines.pop().split('\t');
    for(const [index,value,kind] of [[5,'2','scf'],[6,'4?','number'],[6,'2D-400','underflow']]){
        const cells=row.slice();cells[index]=' '+value+' ';
        const raw=[...lines,cells.join('\t')].join('\r\n');
        assert.throws(()=>readPlotTable(raw),e=>{
            assert.deepEqual(e.fieldIssue??e.numericRange,{kind,line:lines.length+1,column:index+1});
            assert.equal(e.selection[0],raw.lastIndexOf(' '+value+' ')+1);
            assert.equal(raw.slice(...e.selection),value);
            assert(!JSON.stringify(e).includes('private'));
            return true;
        });
    }
    row[5]='';
    assert.equal(readPlotTable([...lines,row.join('\t')].join('\n')).engine,'CP2K');
});

test('CP2K data use the reported time and curve units without persisting text metadata',()=>{
    const text=cp(data,{mode:'private / 帧 3, "温度"',metadata:['energy change'],sources:['private-original.inp']});
    const table=readPlotTable('\ufeff'+text.replaceAll('\n','\r\n'));
    assert.equal(table.xIndex,3);assert.equal(table.engine,'CP2K');
    assert.deepEqual(table.primary,[6]);assert(!table.axes.includes(1));
    assert(!table.skipped.includes('mode'));assert(!JSON.stringify(table).includes('private'));
    const curves=plotTableCurves(table),[e]=curves;
    assert.equal(signals(curves).length,1);
    assert.equal(e.unit,'Ha');assert.equal(e.xUnit,'fs');
    assert.deepEqual([...e.x],[1,2]);assert.deepEqual([...e.y],[-3,-2]);
    assert.deepEqual([...plotTableCurves(table,{xIndex:2})[0].x],[2,4]);
    assert.throws(()=>plotTableCurves(table,{xIndex:1}),/columns/);
    const [s]=importPlotTable(cp(data,{mode:'MD'},[{key:'potential',unit:'hartree'}]));
    assert.equal(s.unit,'hartree');
});

test('CP2K chooses step, evaluation or an explicit file-order index without filling gaps',()=>{
    const a=[{...data[0],time:undefined},data[1]];
    const step=readPlotTable(cp(a));assert.equal(step.xIndex,2);assert(!step.axes.includes(3));
    assert(Number.isNaN(step.columns[3][0]));
    assert.equal(readPlotTable(cp(data.map(r=>({...r,time:0})))).xIndex,2);
    const evals=a.map(r=>({...r,time:undefined,step:undefined}));
    assert.equal(readPlotTable(cp(evals,{mode:'单次力评估'})).xIndex,4);
    const bare=readPlotTable(cp(evals.map(r=>({...r,ordinal:undefined}))));
    assert.equal(bare.names[bare.xIndex],'record_index');
    assert.equal(bare.indexDerived,true);assert.deepEqual([...plotTableCurves(bare)[0].x],[1,2]);
    assert.deepEqual([...plotTableCurves(bare)[0].y],[-3,-2]);
});

test('CP2K segments, mode changes and a clock reset remain separated after X or connection changes',()=>{
    const body=cp(data,{mode:'MD'}).trimEnd();
    const line=body.split('\n').at(-1);
    const tail=['2\tMD\t6\t3','2\tMD\t8\t4','2\tMD\t10\t1','2\tGEO_OPT\t12\t2']
        .map(pre=>pre+'\t'+line.split('\t').slice(4).join('\t'));
    const table=readPlotTable(body+'\n'+tail.join('\n'));
    for(const xIndex of [2,3,4])for(const connect of ['auto','rows']){
        const [c]=plotTableCurves(table,{xIndex,connect});
        assert.deepEqual([...c.gaps],[0,0,1,0,1,1]);
    }
});

test('velocity provenance stays out of curves and conflicting speeds never share an axis',()=>{
    const rows=data.map((r,i)=>({...r,maxSpeed:5+i,rmsSpeed:3+i,velocityUnit:'m/s',velocityUnitSource:'header',
        velocityMatch:i?'ener':'log',refs:{velocity:{line:3+i*4}}}));
    const text=cp(rows);
    const table=readPlotTable(text);
    assert.deepEqual(table.primary,[6,7,8]);
    const curves=plotTableCurves(table);assert.deepEqual(signals(curves).map(c=>c.unit),['Ha','m/s','m/s']);
    assert(!curves.some(c=>c.label.startsWith('velocity_')));
    const mixed=text.replace('\tm/s\theader','\tnm/ps\theader');
    const filtered=readPlotTable(mixed);
    assert.deepEqual(filtered.primary,[6]);assert.equal(filtered.velocityConflict,true);
    assert(!filtered.axes.includes(7));assert(!plotTableCurves(filtered).some(c=>/Speed/.test(c.label)));
    const speed=cp(rows,{},[{key:'maxSpeed',unit:'m/s'}]);
    for(const bad of [speed.replace('\tm/s\t','\tunknown\t'),speed.replace('\theader\t','\tconflict\t'),speed.replace('[m/s]','[nm/ps]')])
        assert.throws(()=>readPlotTable(bad),/velocityUnits/);
    const unknown=cp(rows.map(r=>({...r,velocityUnit:'unknown',velocityUnitSource:'unknown'})),{},[{key:'maxSpeed',unit:'单位未确认'}]);
    assert.equal(importPlotTable(unknown)[0].unit,'');
});

test('VASP OUTCAR DAT preserve ionic steps as optional X, time units and missing samples',()=>{
    const text=out(vasp);assert.equal(text,'time_ps\tionic_step\ttemperature_K\n0\t1\t295\n0.0025\t2\t\n0.005\t3\t301\n');
    const table=readPlotTable(text),curves=plotTableCurves(table);
    assert.equal(table.engine,'VASP');assert.deepEqual(table.primary,[2]);assert.deepEqual(table.other,[1]);
    assert.deepEqual(table.axes,[0,1]);assert.equal(curves[0].unit,'K');assert.equal(curves[0].xUnit,'ps');
    assert.deepEqual([...curves[0].y],[295,NaN,301]);assert.deepEqual([...curves[0].x],[0,.0025,.005]);
    assert.deepEqual([...plotTableCurves(table,{xIndex:1})[0].x],[1,2,3]);
    assert.equal(readPlotTable(text.replace('0\t1\t','\t1\t')).xIndex,1);
    assert.equal(importPlotTable(out(vasp,'fs'))[0].xUnit,'fs');
    assert.equal(importPlotTable(out(vasp,'step'))[0].unit,'K');
});

test('every OUTCAR group round-trips its writer units and max force atom stays auxiliary',()=>{
    for(const [,base,definitions] of Object.values(Groups)){
        for(const unit of base==='kbar'?[base,'GPa']:[base]){
            const curves=definitions.map(([key])=>({key,unit,value:r=>r.value}));
            curves.push({key:'forceAtom',unit:'',value:()=>2});
            const selected=signals(importPlotTable(outcarDat(vasp,{},curves)));
            assert.equal(selected.length,definitions.length);
            assert(selected.every(c=>c.unit===unit&&c.y[0]===295));
        }
    }
    const [a]=importPlotTable(out(vasp,'step','pressure','GPa'));
    const [b]=importPlotTable(out(vasp,'step','pressure','kbar'));
    assert.throws(()=>replicateMean([a,b]),/errorUnit/);
});

test('VASP SCF traces use electronic iterations and separate ionic steps even in row order',()=>{
    const rows=[{iteration:1,energy:-10,delta:-.1},{iteration:2,energy:-11,delta:-1}];
    const table=readPlotTable(scfDat(rows,6)+scfDat(rows,7).split('\n').slice(1).join('\n'));
    assert.equal(table.xIndex,1);assert.deepEqual(table.primary,[2,3]);
    const [e]=plotTableCurves(table,{connect:'rows'});
    assert.equal(e.xUnit,'iteration');
    assert.equal(displayColumns([e])[0].xLabel,'scf_iteration');
    assert.equal(e.unit,'eV');assert.deepEqual([...e.x],[1,2,1,2]);assert.deepEqual([...e.gaps],[0,0,1,0]);
    assert.deepEqual(table.skipped,['eigenvalue_energy_change_eV']);
});

test('matching is structural, generic tables stay strict and bad values point to their source lines',()=>{
    for(const s of ['time_ps\tionic_step\tfoo_K\n0\t1\t2','time_ps,ionic_step,temperature_K\n0,1,2',
        'ionic_step\tscf_iteration\tenergy_eV\n1\t2\t3','time_fs\tpressure_GPa\n1\t12']){
        const table=readPlotTable(s);assert(!table.engine);assert(table.units.every(u=>!u));
        assert.equal(table.primary[0],1);
    }
    const text=cp(data,{mode:'MD'});
    assert.throws(()=>readPlotTable(text.replace('# CP2K','# Data')),/line:3/);
    assert.throws(()=>readPlotTable(text.replace('scf_converged','flag')),/line:3/);
    for(const bad of ['2\tMD\t4x\t2\t2\t0\t-2','1\tMD\t4\t2\t2\t0\tinvalid','1\tMD\t4\t2\t2\t3\t-2'])
        assert.throws(()=>readPlotTable(text.trimEnd().split('\n').slice(0,-1).join('\n')+'\n'+bad),/line:4/);
    assert.throws(()=>readPlotTable(out(vasp).replace('295','overflow')),/line:2/);
    assert.throws(()=>readPlotTable('# units: ps\tindex\tbar\n'+out(vasp)),/tableUnits/);
    assert.equal(readPlotTable('# units: ps\tindex\tK\n'+out(vasp)).units[1],'index');
});

test('complete multi-quantity summaries keep all channels without relaxing the generic 25-column bound',()=>{
    const all=Object.values(Groups).flatMap(([,unit,items])=>items.map(([key])=>({unit,key,value:r=>r.value})));
    const outcar=outcarDat(vasp,getAxis({kind:'md',settings:{POTIM:1}},'fs',1),all);
    const table=readPlotTable(outcar);
    assert(table.primary.length>25);
    assert(usesSeriesPicker(table));
    assert.equal(table.primary.length,all.length);
    const [last]=plotTableCurves(table).filter(c=>c.sourceIndex===all.length+1);
    assert.deepEqual([...last.y],[295,NaN,301]);assert.equal(last.unit,'eV');
    const keys='potential kinetic mechanical conserved energyChange trajectoryEnergy potentialAverage kineticAverage temperature temperatureAverage pressure pressureAverage targetPressure pressureDeviation pressureTolerance a b c alpha beta gamma volume volumeAverage sxx syy szz sxy sxz syx syz szx szy maxForce rmsForce maxGradient rmsGradient cpu'.split(' ');
    const full=cp(data.map((r,i)=>({...r,...Object.fromEntries(keys.map((k,j)=>[k,100*i+j]))})));
    const summary=readPlotTable(full);
    assert.equal(summary.primary.length,keys.length);assert.equal(summary.units[summary.names.indexOf('sxy [GPa]')],'GPa');
    assert.equal(summary.localNames[summary.names.indexOf('sxy [GPa]')],'FORCE_EVAL xy');
    assert.equal(table.localNames[table.names.indexOf('temperature_K')],'瞬时温度');
    const declared=table.units.map((s,i)=>i===table.names.indexOf('temperature_K')?'K2':s);
    assert.throws(()=>readPlotTable('# units: '+declared.join('\t').trimEnd()+'\n'+outcar),/tableUnits/);
    assert.deepEqual([...plotTableCurves(summary).find(c=>c.label==='cpu').y],[36,136]);
    for(const bad of [outcar.replace('TOTEN_eV','unrelated_eV'),full.replace('# CP2K','# test'),
        Array.from({length:26},(_,i)=>'S'+i).join('\t')+'\n'+Array(26).fill('1').join('\t')])
        assert.throws(()=>readPlotTable(bad),/columns/);
    assert.throws(()=>readPlotTable(full.trimEnd()+'\textra\n'),/line:4/);
});

test('engine summaries have a bounded header and the picker preserves the generic table workflow',()=>{
    const encoded=n=>cp(data.map((r,i)=>({...r,...Object.fromEntries(Array.from({length:n},(_,k)=>['metric'+k,k+i]))})),{},
        Array.from({length:n},(_,k)=>({key:'metric'+k,unit:'eV'})));
    const widest=readPlotTable(encoded(90));
    assert.equal(widest.names.length,96);assert(usesSeriesPicker(widest));
    assert.throws(()=>readPlotTable(encoded(91)),/columns/);
    assert(!usesSeriesPicker(readPlotTable(Array(25).fill('2').join('\t'))));
    assert(!usesSeriesPicker(readPlotTable(out(vasp))));
});

function thermoFixture(total,options={}){
    const columns=Array.from({length:total-2},(_,i)=>({name:i===2?'Step':i===0?'Temp':'v_signal_'+i,unit:i===0?'K':i===2?'step':'unknown'}));
    if(options.punctuation){
        columns[1]={name:'v_"left, right"',unit:'eV/atom'};
        columns[3]={name:'break_before',unit:'bar'};
    }
    const rows=[2,4,0,2].map((step,j)=>({line:80+j,values:columns.map((_,i)=>i===2?step:i===0?300+j:100*j+i)}));
    return {id:1,kind:'table',units:'metal',columns,rows};
}

test('thermo picker groups match the writer for every unit style without guessing custom quantities',()=>{
    for(const style of ['metal','real','electron','si','cgs','lj','nano','micro']){
        for(const [key,group] of Object.entries({step:'time',time:'time',pe:'energy',temp:'temperature',press:'pressure',
            density:'density',vol:'cell',lx:'cell',cellgamma:'cell',fmax:'force'})){
            for(const dim of [null,2,3])for(const norm of [null,'per-atom'])
                assert.equal(thermoUnitGroup(thermoColumnUnit(key,style,norm,dim)),group);
        }
    }
    assert.equal(thermoUnitGroup('unknown'),undefined);
});

test('wide thermo DAT keeps custom names, unknown units, numeric holes and step resets',()=>{
    for(const width of [6,25,26,96]){
        const segment=thermoFixture(width,{punctuation:true});
        segment.rows[1].values[1]=null;
        const raw=exportLammpsDat(segment,undefined,{sourceName:'source "1".lammps'});
        const t=readPlotTable('\ufeff# User mapping: old = Temp\r\n'+raw.replaceAll('\n','\r\n'));
        assert.equal(t.engine,'LAMMPS');assert(t.thermo);
        assert.equal(t.names.length,width);
        assert.equal(t.xIndex,4);assert.deepEqual([...t.hard],[0,0,1,0]);
        assert.deepEqual(t.names.slice(2),segment.columns.map(c=>c.name));
        assert.deepEqual(t.units.slice(2),segment.columns.map(c=>c.unit));
        assert.deepEqual(t.primary,Array.from({length:width-2},(_,i)=>i+2).filter(i=>i!==4));
        assert(!t.axes.includes(3));assert.deepEqual([...t.columns[3]],[1,NaN,201,301]);
        const cs=plotTableCurves(t);
        assert.deepEqual([...cs[0].x],[2,4,0,2]);assert.equal(cs[0].xLabel,'Step');
        assert.equal(cs[1].label,'v_"left, right"');assert.equal(cs[1].unit,'eV/atom');
        assert.deepEqual([...cs[1].gaps],[0,0,1,0]);
        assert(cs.filter(c=>c.sourceIndex<2).every(c=>c.visible===false));
        if(width>6){
            assert(usesSeriesPicker(t));
            assert.deepEqual([...t.columns[5]],[3,103,203,303]);
            const projected=plotTableCurves(t,{xIndex:2});
            assert.equal(projected.find(c=>c.sourceIndex===4).y,t.columns[4]);
        }
    }
});

test('thermo DAT uses record number if Step is incomplete, repeated, constant or the only signal',()=>{
    for(const which of ['missing','duplicate','constant','single']){
        const segment=thermoFixture(30);
        if(which==='missing')segment.rows[1].values[2]=null;
        if(which==='duplicate')segment.columns[1].name='STEP';
        if(which==='constant')segment.rows.forEach(row=>row.values[2]=0);
        const t=readPlotTable(exportLammpsDat(segment,which==='single'?[2]:undefined));
        assert.equal(t.xIndex,0);assert.equal(t.names[t.xIndex],'record_index');
        assert.deepEqual([...plotTableCurves(t)[0].x],[1,2,3,4]);
        if(which==='missing')assert.deepEqual([...t.hard],[0,0,1,0]);
    }
    const broken=thermoFixture(30);
    broken.rows.forEach(r=>r.values.fill(null));
    assert.throws(()=>readPlotTable(exportLammpsDat(broken)),/^Error: empty$/);
});

test('only a complete tab-separated LAMMPS thermo schema qualifies for the wider limit',()=>{
    assert.deepEqual(readPlotTable('# LAMMPS thermo\nStep Temp\n0 300').names,['Step','Temp']);
    const text=exportLammpsDat(thermoFixture(26));
    assert.throws(()=>readPlotTable(exportLammpsDat(thermoFixture(97))),/columns/);
    for(const bad of [text.replace('LAMMPS thermo','LAMMPS thermal'),text.replace('LAMMPS thermo','free'),
        text.replace('source_line','other'),text.replace('index\tline','index\tstep'),text.replaceAll('\t',','),
        text.replace(/# units:.+\n/,'')])assert.throws(()=>readPlotTable(bad));
    assert.throws(()=>readPlotTable(text.replace('1\t80\t300','1\t300')),e=>e.widthIssue?.expected===26&&e.widthIssue.actual===25);
    assert.throws(()=>readPlotTable(text.replace('1\t80\t300','0\t80\t300')),e=>e.fieldIssue?.kind==='record');
    assert.throws(()=>readPlotTable(text.replace('index\tline','index\tstep')),e=>e.thermoHeader===true);
    const bad=text.replace('1\t80\t300','1\t80\t1E400');
    assert.throws(()=>readPlotTable(bad),e=>e.numericRange?.column===3&&bad.slice(...e.selection)==='1E400');
    const blank=thermoFixture(26);
    for(const row of blank.rows)row.values[11]=null;
    const t=readPlotTable(exportLammpsDat(blank));
    assert.deepEqual(t.skipped,['v_signal_11']);
    assert(!t.primary.includes(13));assert(!t.axes.includes(13));
});

test('a clock reset after an unreported CP2K time stays separated and VASP empty cells remain missing',()=>{
    const rows=[10,undefined,5].map((time,i)=>({time,step:i,E:i-1}));
    const t=readPlotTable(cp(rows,{mode:'MD'},[{key:'E',unit:'eV'}]));
    assert.deepEqual([...t.hard],[0,0,1]);assert.equal(t.xIndex,2);
    const v=readPlotTable('ionic_step\tTOTEN_eV\ttemperature_K\n1\t-1\t300\n2\t-2\t\n3\t-3\tNaN\n');
    assert.deepEqual([...v.columns[2]],[300,NaN,NaN]);assert.equal(v.primary.length,2);
});

const pressureDat=(type,rows,unit='bar')=>{
    const axes=type==='check'?'Pxx Pyy Pzz Pxy Pxz Pyz Press mean delta':type==='2d'?'P1 P2 span':'P1 P2 P3 span';
    const header=('record_index source_line source_end_line Step Time '+axes+' reason').split(' ');
    const units=['index','line','line','step','ps',...axes.split(' ').map(()=>unit),'code'];
    return ['# LAMMPS '+(type==='check'?'pressure check; same-row comparison only, not a pass/fail test.':
        'principal pressures; ascending signed eigenvalues of the printed pressure tensor.'),
        '# columns: '+header.join('\t'),'# units: '+units.join('\t'),...rows.map(s=>s.replaceAll(' ','\t'))].join('\n');
};

test('LAMMPS check tables reopen by measured step, keeping units and missing values but not status codes',()=>{
    const text=pressureDat('check',[
        '1 7 7 10 0 2 4 6 0 0 0 4 4 0 compared',
        '2 8 9 20 2 3 5 7 0 0 0 NaN 5 NaN non-finite',
        '3 10 10 30 4 4 6 8 0 0 0 9 6 -3 compared'
    ]);
    const t=readPlotTable('\ufeff'+text.replaceAll('\n','\r\n'));
    assert.equal(t.engine,'LAMMPS');
    assert.equal(t.xIndex,3);
    assert.deepEqual(t.primary.map(i=>t.names[i]),['Press','mean','delta','Pxx','Pyy','Pzz','Pxy','Pxz','Pyz']);
    const lines=plotTableCurves(t);
    assert.deepEqual([...lines[0].x],[10,20,30]);
    assert.deepEqual([...lines[0].y],[4,NaN,9]);
    assert.deepEqual([...lines[2].y],[0,NaN,-3]);
    assert.equal(lines[2].unit,'bar');
    assert(t.axes.includes(4));
    for(const id of [1,2,14]){
        assert(!t.axes.includes(id));
        assert(!lines.some(c=>c.sourceIndex===id));
    }
    assert(!JSON.stringify(t).includes('compared'));
    assert(usesSeriesPicker(t));
    const first=text.split('\n').slice(0,4).join('\n');
    assert.throws(()=>readPlotTable(first.replace('\tcompared','')),e=>e.widthIssue?.expected===15&&e.widthIssue.actual===14);
    assert.throws(()=>readPlotTable(first.replace('compared','7')),e=>e.fieldIssue?.kind==='reason'&&e.fieldIssue.column===15);
    assert.throws(()=>readPlotTable(first.replace('\n1\t','\nNaN\t')),e=>e.fieldIssue?.kind==='record');
    assert.throws(()=>readPlotTable(first.replace('Pxx','Bad').replace('compared','2')),e=>e.pressureHeader===true);
    assert.throws(()=>readPlotTable(text.replace('4\t0\tcompared','4\terror\tcompared')),e=>e.fieldIssue.column===14);
    for(const bad of [text.replace('# LAMMPS pressure check;','# X;'),text.replace('Pxy','Other'),
        text.replace('\tcode','\tnumber'),text.replace('reason','some_label'),text.replace('pressure check;','principal pressures;')])
        assert.throws(()=>readPlotTable(bad),/line:4/);
});

test('LAMMPS principal pressure curves split at time resets and never fill unavailable values',()=>{
    for(const type of ['2d','3d']){
        const t=readPlotTable(pressureDat(type,[
            '1 9 9 0 1 2 4 8 6 ok',
            '2 10 10 1 NaN NaN NaN NaN NaN missing-column',
            '3 12 12 2 0 3 5 9 6 ok'
        ].map(s=>type==='2d'?s.replace('2 4 8 6 ok','2 4 2 ok').replace('3 5 9 6 ok','3 5 2 ok')
            .replace('NaN NaN NaN NaN missing-column','NaN NaN NaN missing-column'):s),'atm'));
        const curves=plotTableCurves(t);
        assert.deepEqual(t.primary.map(i=>t.names[i]),type==='2d'?['P1','P2','span']:['P1','P2','P3','span']);
        assert.deepEqual([...curves[0].y],[2,NaN,3]);assert.equal(curves[0].unit,'atm');
        assert.deepEqual([...curves[0].gaps],[0,0,1]);
    }
    const t=readPlotTable(pressureDat('2d',['1 5 5 NaN 1 2 4 2 ok','2 6 6 NaN 2 1 4 3 ok']));
    assert.equal(t.xIndex,4);assert.equal(t.units[4],'ps');
    const recorded=readPlotTable(pressureDat('2d',['1 5 5 NaN NaN 2 4 2 ok','2 6 6 NaN NaN 1 4 3 ok']));
    assert.equal(recorded.xIndex,0);
    assert.throws(()=>readPlotTable(pressureDat('3d',['1 5 5 0 0 NaN NaN NaN NaN missing-column'])),/pressureUnavailable/);
});
