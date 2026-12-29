import test from 'node:test';
import assert from 'node:assert/strict';
import * as plots from '../web/structure/plot-data.mjs';
import {curveSvg} from '../web/structure/analysis-figure.mjs';
import {indexInterval,intervalStats} from '../web/structure/plot-interval.mjs';
import {areaProfile} from '../web/structure/plot-area.mjs';
import {chainDat} from '../web/structure/restart-chain.mjs';
import {exportLammpsDat} from '../web/structure/lammps-thermo.mjs';
import {statisticsDat} from '../web/structure/md-study.mjs';
import {mdStatistics} from '../web/structure/md-statistics.mjs';

test('declared fields use their own separators and do not lose units when pasted across tools',()=>{
    for(const body of [',','\t',' '])for(const headers of [',','\t',' '])for(const units of [',','\t',' ']){
        const text=['# columns: '+['Time','"energy, A"','"energy B"'].join(headers),
            '# units: '+['ps','"kcal / mol"','"kcal / mol"'].join(units),[0,1,-3].join(body),[1,5,2].join(body)].join('\r\n');
        const t=plots.readPlotTable('\ufeff'+text);
        assert.deepEqual(t.names,['Time','energy, A','energy B']);
        assert.deepEqual(t.units,['ps','kcal / mol','kcal / mol']);
        const curves=plots.plotTableCurves(t);
        assert.equal(curves[1].xUnit,'ps');
        assert.equal(curves[1].unit,'kcal / mol');
    }
    assert.deepEqual(plots.readPlotTable('# units: \tK\t\n1,2,3\n4,5,6').units,['','K','']);
    assert.deepEqual(plots.readPlotTable('# columns: t,300,600\nt\t300\t600\n1\t5\t3\n').names,['t','300','600']);
    assert.deepEqual(plots.readPlotTable('# columns: "X axis",power\n0 1\n1 2').names,['X axis','power']);
    assert.deepEqual(plots.readPlotTable('# readings in joules\n0,1\n1,2\n').names,['X','data']);
});

test('conflicting declared fields stop before a unit can move onto the wrong quantity',()=>{
    const text='\ufeff# note\r\n% columns: time,"energy"\r\n# units: ps K\r\ntime,temperature\r\n0,300\r\n1,310';
    assert.throws(()=>plots.readPlotTable(text),e=>e.message==='line:2'&&e.fieldIssue?.kind==='headerConflict'&&
        e.fieldIssue.column===2&&e.fieldIssue.headerLine===4&&text.slice(...e.selection)==='energy');
    assert.deepEqual(plots.readPlotTable(text.replace('energy','temperature')).units,['ps','K']);
    for(const [kind,value] of [['units','ps K eV'],['columns','time,pressure,energy'],['units','ps'],['columns','t']]){
        const raw='# note\n# '+kind+': '+value+'\n0,1\n1,2';
        assert.throws(()=>plots.readPlotTable(raw),e=>e.message==='line:2'&&e.commentIssue?.kind===kind&&
            e.commentIssue.expected===2&&raw.slice(...e.selection)===value);
    }
    assert.throws(()=>plots.readPlotTable('# columns: "time" "Energy\n1,2\n'),e=>e.fieldIssue?.kind==='unclosed'&&e.fieldIssue.line===1);
});
test('a second declaration cannot silently relabel the first',()=>{
    const valid='# columns: time,Energy\n# units: ps,eV\n% columns: time\tEnergy\n% units: ps eV\n0 1\n1 2';
    assert.deepEqual(plots.readPlotTable(valid).units,['ps','eV']);
    for(const [column,kind,line,headerLine] of [['Temperature','headerConflict',3,1],['K','unitConflict',4,2]]){
        const text=valid.replace(column==='K'?'ps eV':'time\tEnergy',column==='K'?'ps K':'time\tTemperature');
        assert.throws(()=>plots.readPlotTable(text),e=>e.fieldIssue?.kind===kind&&e.fieldIssue.column===2&&
            e.fieldIssue.line===line&&e.fieldIssue.headerLine===headerLine&&text.slice(...e.selection)===column);
    }
    assert.deepEqual(plots.readPlotTable('# unit: eV\n# units: ps K\n0 1\n1 2').units,['ps','K']);
});

test('plot table reports unrepresentable observations without turning a nonzero value into a zero',()=>{
    for(const end of ['\r\n','\n','\r']){
        for(const [header,row,token,column,kind] of [
            ['X Y','  +.02D-500  4','+.02D-500',1,'underflow'],
            ['X,Y,Z','0,"  -2.1d-999  ",3','-2.1d-999',2,'underflow'],
            ['X\tA\tB','0\t\t+1E+700','+1E+700',3,'overflow'],
            ['X,Y','1,0.'+'0'.repeat(400)+'4','0.'+'0'.repeat(400)+'4',2,'underflow'],
            ['x,y,break_before','1,4,1e-500','1e-500',3,'underflow']
        ]){
            const raw=['\ufeff# raw','',header,row].join(end);
            assert.throws(()=>plots.readPlotTable(raw),error=>{
                assert.equal(error.message,'line:4');
                assert.deepEqual(error.numericRange,{kind,line:4,column});
                assert.equal(raw.slice(...error.selection),token);
                assert.ok(!JSON.stringify(error).includes(token));
                return true;
            });
        }
    }
    assert.throws(()=>plots.readPlotTable('X,Y\n1e-500,1e-500'),e=>e.numericRange?.column===1&&e.selection[0]===4);
    const repeated='X,Y,Z\n101e-324,1e-324,1e-324';
    assert.throws(()=>plots.readPlotTable(repeated),e=>e.numericRange?.column===2&&e.selection[0]===repeated.indexOf(',1e-324')+1);
    const ok=plots.readPlotTable('X,1e-500\n0D-500,-.000e-500\n-0.0E999,5e-324\n0,1.79e308');
    assert.equal(ok.names[1],'1e-500');
    assert.deepEqual(Array.from(ok.columns[0]),[0,-0,0]);
    assert.deepEqual(Array.from(ok.columns[1]),[-0,Number.MIN_VALUE,1.79e308]);
});

test('locate a bad field on its physical line without echoing the record',()=>{
    for(const eol of ['\n','\r','\r\n']){
        for(const [header,row,kind,column,selected] of [
            ['X,Y,Z','1,,  wrong  ','number',3,'wrong'],
            ['X,Y,Z','1,"2", "  2""A  " ','number',3,'2""A'],
            ['X Y Z','  .4   2  " 4? "  ','number',3,'4?'],
            ['X\tY\tZ','1\tNA\t"7\t8"','number',3,'7\t8'],
            ['X,Y','  "   ",5','axis',1,''],
            ['X,Y',',5','axis',1,''],
            ['X,Y','NaN,5','axis',1,'NaN'],
            ['X,Y,break_before','1,4,','flag',3,''],
            ['X,Y,break_before','1,4,2','flag',3,'2'],
            ['X,Y','1,"4','unclosed',2,''],
            ['X,Y','1,4"','quote',2,'"'],
            ['X,Y','1,"4"x','quote',2,'x']
        ]){
            const text=['\ufeff# 📊 private','',header,row].join(eol);
            assert.throws(()=>plots.readPlotTable(text),e=>{
                assert.equal(e.message,'line:4');
                assert.deepEqual(e.fieldIssue,{kind,line:4,column});
                assert.equal(text.slice(...e.selection),selected);
                if(!selected)assert.equal(e.selection[0],text.length-(column===1?(row.startsWith(',')?2:3):0));
                assert(!JSON.stringify(e).includes('private'));
                return true;
            },row);
        }
    }
});

test('distinguish missing, extra and empty columns without counting truncated cells',()=>{
    for(const [bad,expected] of [['3,4',{expected:3,actual:2}],['3,4,5,6,7',{expected:3}],['3,4,"5",6',{expected:3}]]){
        const text='X,Y,Z\n0,1,2\n'+bad;
        assert.throws(()=>plots.readPlotTable(text),e=>{
            assert.equal(e.message,'line:3');
            assert.deepEqual(e.widthIssue,expected);
            assert.equal(e.selection[0],text.indexOf(bad)+Math.min(5+(bad.includes('"')?2:0),bad.length));
            assert.equal(e.selection[0],e.selection[1]);
            return true;
        });
    }
    assert.throws(()=>plots.readPlotTable('X,Y,Z\n1,,4\n2,NA,5'),e=>e.message==='empty'&&e.emptyColumn===2);
    assert.deepEqual([...plots.readPlotTable('X,Y,Z\n1,,4\n2,3,5').columns[1]],[NaN,3]);
});

const byName=curves=>curves.map(c=>c.label);
const visible=curves=>curves.filter(c=>c.visible!==false);
const xy=c=>[[...c.x],[...c.y]];
const gap=c=>[...c.gaps];
const project=(table,xIndex,connect='auto')=>plots.plotTableCurves(table,{xIndex,connect});

test('a restart export keeps its break and hides bookkeeping on numeric reimport',()=>{
    const text=chainDat({blocked:false,metric:{quantity:'Temperature',unit:'K'},stride:1,
        segments:[0,1].map(index=>({index,source:{name:'run '+index,segment:index},overlap:0})),
        points:[0,1,2,3].map((step,i)=>({step,value:[1,2,4,5][i],index:i<2?0:1,record:i+1,gap:i===2}))},true);
    const curves=plots.importPlotTable(text),[c]=curves;
    assert.deepEqual(gap(c),[0,0,1,0]);
    assert.deepEqual(byName(visible(curves)),['value']);
    assert.deepEqual(byName(curves),['value','segment','record']);
    assert.deepEqual(xy(c),[[0,1,2,3],[1,2,4,5]]);
    assert.equal(curveSvg(c,x=>x,y=>y,1).split('"')[1].match(/M/g).length,2);
    assert.deepEqual(gap(project(plots.readPlotTable(text),0,'rows')[0]),gap(c));
});

test('thermo DAT names, units and actual Step survive a units comment and column reordering',()=>{
    const segment={id:1,kind:'table',columns:[{name:'Temp',unit:'K'},{name:'Step'},{name:'PotEng',unit:'eV'}],
        rows:[{line:12,values:[300,1000,-7.4]},{line:24,values:[320,1025,-7.5]}]};
    const text=exportLammpsDat(segment,[0]);
    const [temp,source]=plots.importPlotTable(text);
    assert.equal(temp.label,'Temp');assert.equal(temp.unit,'K');
    assert.equal(temp.xLabel,'record_index');assert.deepEqual(xy(temp),[[1,2],[300,320]]);
    assert.equal(source.label,'source_line');assert.equal(source.visible,false);
    const all=plots.importPlotTable(exportLammpsDat(segment));
    assert.deepEqual(byName(visible(all)),['Temp','PotEng']);
    assert.equal(all[0].xLabel,'Step');
    assert.deepEqual(xy(all[1]),[[1000,1025],[-7.4,-7.5]]);
    assert.equal(all[1].unit,'eV');
    const generic=plots.importPlotTable('# columns: time\t"signal, A"\n# units: fs\tK\n# author\tline\n0\t1\n2\t3\n');
    assert.equal(generic[0].label,'signal, A');assert.equal(generic[0].unit,'K');
    assert.equal(generic[0].xUnit,'fs');
});

test('plot package DAT keeps binary breaks, ignores them as signals and never bridges an invalid flag',()=>{
    const input='\ufeff# x\ty\tbreak_before\r0\t3\t0\r1\t4\t1.0\r2\t5\t0\r';
    const [c,...others]=plots.importPlotTable(input);
    assert.deepEqual(gap(c),[0,1,0]);assert.equal(others.length,0);
    for(const bad of ['-1','2','NaN','','0.1'])assert.throws(()=>plots.importPlotTable(input.replace('1.0',bad)),/line:3/);
    assert.deepEqual(byName(plots.importPlotTable('step,break_before\n0,2\n1,3')),['break_before']);
    assert.throws(()=>plots.importPlotTable('X,Y,break_before,break_before\n0,1,1,0\n'),/columns/);
    assert.deepEqual(byName(plots.importPlotTable('x,y,break_limit\n0,1,2')),['y','break_limit']);
    const [missing]=plots.importPlotTable('# x\ty\tbreak_before\n0\t2\t0\n1\t4\t0\nNaN\t6\t0\n3\t5\t0\n4\t2\t0\n');
    assert.deepEqual([...missing.x],[0,1,NaN,3,4]);
    assert.equal(curveSvg(missing,x=>x,y=>y,1).split('"')[1].match(/M/g).length,2);
    assert.throws(()=>plots.importPlotTable('time,signal\n0,8\nNaN,7'),/line:3/);
});

test('a plot-package scan preserves the writer’s explicit row topology at a turnaround',()=>{
    const input='# x\ty\tbreak_before\n0\t1\t0\n1\t2\t0\n2\t3\t0\n1\t4\t0\n0\t5\t0\n0\t3\t1\n';
    const table=plots.readPlotTable(input);
    assert.deepEqual(gap(plots.importPlotTable(input)[0]),[0,0,0,0,0,1]);
    assert.equal(table.connect,'rows');
    // Only an explicit switch to Auto adds a split. The last two points
    // before the saved break are both on the same descending branch.
    assert.deepEqual(gap(project(table,0,'auto')[0]),[0,0,0,1,0,1]);
    assert.deepEqual(gap(project(table,0,'rows')[0]),[0,0,0,0,0,1]);
    assert.equal(plots.readPlotTable('x y\n0 1\n1 2').connect,'auto');
});

test('statistics tables prefer the physical axis, omit unavailable diagnostics and preserve gaps',()=>{
    const result={start:0,stop:2,n:3,slots:[0,1,2],avg:6,trend:{center:2,slope:.5},rolling:[NaN,NaN,NaN],
        blocks:[{from:0,to:1,avg:5.5},{from:2,to:2,avg:7,breakBefore:true}],dt:2,acf:[1,.6,0]};
    const options={source:'fixture',axis:{basis:'time',unit:'fs',x:[0,2,4]},result,
        series:{label:'Temperature',unit:'K',y:[5,6,7],steps:[1,2,3],gaps:[0,1,0]}};
    const read=view=>plots.readPlotTable(statisticsDat({...options,view}));
    const table=read('raw'),raw=project(table);
    assert.equal(raw[0].xLabel,'x[fs]');assert.deepEqual(xy(raw[0]),[[0,2,4],[5,6,7]]);
    assert.deepEqual(gap(raw[0]),[0,1,0]);assert.deepEqual(table.skipped,['trailing_mean']);
    assert.deepEqual(byName(visible(raw)),['value','drift_fit']);
    const tableBlocks=read('blocks'),blocks=project(tableBlocks);
    assert.deepEqual(byName(visible(blocks)),['block_mean']);
    assert.deepEqual(xy(blocks[0]),[[1,4],[5.5,7]]);assert.deepEqual(gap(blocks[0]),[0,1]);
    assert.equal(blocks[0].xLabel,'block_center');
    assert.equal(blocks[0].xUnit,'fs');assert.equal(blocks[0].unit,'K');
    assert.deepEqual(xy(project(tableBlocks,2)[0]),[[0,4],[5.5,7]]);
    assert.deepEqual(xy(project(tableBlocks,3)[0]),[[2,4],[5.5,7]]);
    assert.deepEqual(gap(project(tableBlocks,3)[0]),[0,1]);
    assert.equal(raw[0].unit,'K');
    const acf=project(read('acf'));
    assert.deepEqual(byName(visible(acf)),['autocorrelation']);
    assert.deepEqual(xy(acf[0]),[[0,2,4],[1,.6,0]]);
    assert.equal(acf[0].unit,'');
});

test('block centers are derived only for complete MD bounds, including previous releases',()=>{
    const tag='# MatHPC | old sample\n# observable=Temperature (K) axis=file unit=fs\n';
    const header='# first_sample\tlast_sample\tfirst_x\tlast_x\tblock_mean\tbreak_before\n';
    const rows='1\t2\t0\t2\t11\t0\n3\t4\t4\t6\t22\t0\n5\t6\t8\t10\t33\t1\n';
    const old=plots.readPlotTable(tag+header+rows),[curve]=project(old);
    assert.deepEqual(xy(curve),[[1,5,9],[11,22,33]]);
    assert.deepEqual(gap(curve),[0,0,1]);assert.equal(curve.xUnit,'fs');
    assert.deepEqual(old.axes,[6,0,1,2,3,4]);
    for(const i of old.axes){
        const projected=project(old,i);
        assert.equal(new Set(projected.map(c=>c.sourceIndex)).size,5);
        assert.ok(projected.every(c=>c.sourceIndex!==i));
    }
    const unrelated=plots.readPlotTable(header+rows);
    assert.equal(unrelated.xIndex,2);assert.equal(unrelated.names.length,6);
    const partial=plots.readPlotTable(tag+header+rows.replace('\t6\t22','\tNaN\t22'));
    assert.ok(!partial.names.includes('block_center'));
    const explicit=plots.readPlotTable(tag+header.trimEnd()+'\tblock_center\n1\t2\t0\t2\t11\t0\t42\n');
    assert.equal(explicit.names.filter(n=>n==='block_center').length,1);
    const large=plots.importPlotTable(tag+header+'1\t2\t1e308\t1.2e308\t6\t0\n')[0];
    assert.equal(large.x[0],1.1e308);
});

test('MD raw and block DAT round trips preserve close times, measurement precision and line fit',()=>{
    const x=Array.from({length:10},(_,i)=>1e12+i/8192);
    const y=x.map(t=>1+2*(t-x[0]));
    const result=mdStatistics({x,y},{window:2,block:2});
    const emit=view=>statisticsDat({view,source:'fixture',axis:{x,unit:'fs',basis:'file'},result,
        series:{y,label:'Energy (fit)',unit:'eV/atom'}});
    const [raw,,trend]=plots.importPlotTable(emit('raw'));
    assert.deepEqual(xy(raw),[x,y]);
    assert.deepEqual([...trend.y],y);
    assert.equal(trend.unit,'eV/atom');
    const blocks=plots.readPlotTable(emit('blocks'));
    assert.deepEqual([...blocks.columns[2]],x.filter((_,i)=>!(i%2)));
    assert.deepEqual([...blocks.columns[3]],x.filter((_,i)=>i%2));
    assert.deepEqual([...project(blocks)[0].x],result.blocks.map(b=>(x[b.from]+x[b.to])/2));
});

test('axis projection swaps roles by source column without sorting, copying or filling missing cells',()=>{
    const text='sample,t,signal,noise,break_before\r\n0,1,4,0.1,0\r\n1,2,,0.2,0\r\n2,1,8,0.3,0\r\n3,0,7,0.2,1\r\n\r\n4,-1,5,0.1,0';
    const table=plots.readPlotTable(text,'trace'),original=project(table);
    assert.deepEqual(table.axes,[0,1,3]);
    const [sample,c]=project(table,1);
    assert.deepEqual(gap(c),[0,0,1,1,1]);
    assert.deepEqual(xy(sample),[[1,2,1,0,-1],[0,1,2,3,4]]);
    assert.equal(c.sourceIndex,2);assert.equal(c.y,original[1].y);assert.equal(sample.x,c.x);assert.equal(sample.gaps,c.gaps);
    const rowOrder=project(table,1,'rows')[1];
    assert.deepEqual(gap(rowOrder),[0,0,0,1,1]);
    assert.ok(Number.isNaN(rowOrder.y[1]));assert.deepEqual(gap(c),[0,0,1,1,1]);
    for(const invalid of [2,4,5,-1,NaN])assert.throws(()=>project(table,invalid),/columns/);
    assert.throws(()=>project(table,1,'unknown'),/columns/);
});

test('an endpoint recorded twice starts a complete reverse sweep without breaking a flat or isolated reset',()=>{
    const series=x=>plots.readPlotTable('x,y\n'+x.map((v,i)=>v+','+i).join('\n'));
    for(const sign of [1,-1]){
        const table=series([0,2,5,5,2,0].map(v=>sign*v));
        assert.deepEqual(gap(project(table,0)[0]),[0,0,0,1,0,0]);
        assert.deepEqual(gap(project(table,0,'rows')[0]),[0,0,0,0,0,0]);
        assert.deepEqual([...table.hard],[0,0,0,0,0,0]);
    }
    assert.deepEqual(gap(project(series([0,2,5,5,6,7]),0)[0]),[0,0,0,0,0,0]);
    assert.deepEqual(gap(project(series([0,2,5,5,2,7]),0)[0]),[0,0,0,0,1,0]);
    assert.deepEqual(gap(project(series([0,2,5,5,2,0,0,2,5]),0)[0]),[0,0,0,1,0,0,1,0,0]);
});

test('a two-step return keeps both measured rows in one run without duplicating the turning point',()=>{
    const read=xs=>plots.readPlotTable('x,y,z\n'+xs.map((v,i)=>[v,i,i+10].join(',')).join('\n'));
    for(const sign of [1,-1]){
        const xs=[0,1,2,1,0].map(v=>sign*v||0);
        const t=read(xs),[c,z]=project(t,0);
        assert.deepEqual(gap(c),[0,0,0,1,0]);
        assert.equal(z.gaps,c.gaps);
        assert.deepEqual(xy(c),[xs,[0,1,2,3,4]]);
        assert.deepEqual(gap(project(t,0,'rows')[0]),[0,0,0,0,0]);
        assert.deepEqual([...t.hard],[0,0,0,0,0]);
        const index=indexInterval(c,-2,2);
        assert.deepEqual([...index.spans],[0,3,3,5]);
        assert.equal(index.count,5);
        assert.equal(intervalStats(index).reason,'split');
        assert.equal(intervalStats(index,1).fit.slope,sign);
        const back=intervalStats(index,2);
        assert.equal(back.reason,'short');
        assert.equal(back.mean,3.5);
        assert.equal(areaProfile(back,{baseline:'fixed',value:0}).net,3.5);
        assert.match(curveSvg(c,x=>sign*x,y=>y,1),/M1\.00 3\.00 L0\.00 4\.00/);
        assert.deepEqual(gap(project(read([0,1,3,2,0,2,3,2,1].map(v=>sign*v)),0)[0]),[0,0,0,1,0,1,0,1,0]);
    }
});

test('short returns do not use evidence across a hard split or missing X and do not change isolated resets',()=>{
    const auto=text=>gap(plots.importPlotTable(text)[0]);
    assert.deepEqual(auto('x y\n0 0\n1 1\n2 2\n1 3\n4 4'),[0,0,0,1,0]);
    assert.deepEqual(auto('x y\n0 0\n1 1\n2 2\n1 3\n\n0 4\n1 5'),[0,0,0,1,1,0]);
    const saved=plots.readPlotTable('x y break_before\n0 0 0\n1 1 0\n2 2 0\n1 3 0\n0 4 1\n1 5 0');
    assert.deepEqual(gap(project(saved,0,'auto')[0]),[0,0,0,1,1,0]);
    assert.deepEqual(gap(project(saved,0,'rows')[0]),[0,0,0,0,1,0]);
    assert.deepEqual(auto('x y\n0 0\n1 1\n2 2\n2 3\n1 4\n\n0 5'),[0,0,0,0,1,1]);
    const t=plots.readPlotTable('n,x,y\n0,0,0\n1,1,1\n2,2,2\n3,1,3\n4,0,4\n5,0,5');
    t.columns[1][4]=NaN;
    assert.deepEqual(gap(project(t,1)[0]),[0,0,0,1,0,0]);
    assert.deepEqual(auto('x y\n0 0\n1 1\n2 2\n2 3\n1 4\n0 5\n1 6\n2 7'),[0,0,0,1,0,0,1,0]);
});

test('a second descending sweep after a blank or explicit gap is one connected line',()=>{
    const [c]=plots.importPlotTable('x,y\n0,1\n1,2\n2,3\n\n2,3\n1,2\n0,1');
    assert.deepEqual(gap(c),[0,0,0,1,0,0]);
    const [d]=plots.importPlotTable('x y break_before\n0 1 0\n1 2 0\n7 5 1\n6 4 0\n5 3 0');
    assert.deepEqual(gap(d),[0,0,1,0,0]);
    assert.deepEqual(gap(plots.importPlotTable('x y break_before\n0 1 0\n1 2 0\n7 5 1\n6 4 0')[0]),[0,0,1,0]);
    assert.deepEqual(gap(plots.importPlotTable('x y\n0 2\n1 3\n0 4\n1 5')[0]),[0,0,1,0]);
});

test('ordinary numeric inputs remain strict and quoted labels do not shift the data',()=>{
    for(const cell of ['1x','0xf','Infinity','1e999','-0b01'])assert.throws(()=>plots.importPlotTable('# note\r\nA,B\r\n1,'+cell),/line:3/);
    assert.throws(()=>plots.importPlotTable('0,,\n1,2,\n'),/empty/);
    assert.throws(()=>plots.importPlotTable('0\n1'),/columns/);
    assert.throws(()=>plots.importPlotTable('a'.repeat(12*1024*1024+1)),/fileSize/);
    const c=plots.importPlotTable('# columns: t,300,"600, K"\r\n# units: ps,K,K\r\n0,-1D-1,".5"\r\n');
    assert.deepEqual(byName(c),['300','600, K']);assert.equal(c[0].y[0],-.1);
    assert.equal(c[1].y[0],.5);
});

test('temperature and pressure column headings are labels, including quoted and scientific numbers',()=>{
    for(const [head,delimiter] of [['x',','],['Time (ps)','\t'],['时间 [ps]',','],['step',' ']]){
        const table=plots.readPlotTable([head,'300','6.0D2','control'].join(delimiter)+'\r\n'+
            [0,5,6,7].join(delimiter)+'\r\n'+[1,8,9,10].join(delimiter));
        assert.deepEqual(table.names,[head,'300','6.0D2','control']);
        assert.deepEqual([...table.columns[0]],[0,1]);
        assert.deepEqual([...project(table,2)[0].x],[6,9]);
    }
    const table=plots.readPlotTable('# units: ps,GPa,GPa\n"x","300","600"\n0,1,2\n1,3,4');
    assert.deepEqual(table.units,['ps','GPa','GPa']);
    assert.deepEqual(byName(project(table,0)),['300','600']);
    assert.deepEqual(plots.readPlotTable('# columns: x,300,600\n0,5,6').names,['x','300','600']);
    assert.deepEqual([...plots.readPlotTable('0,300,600\n1,5,6').columns[1]],[300,5]);
});

test('ambiguous numeric labels need confirmation of the exact first physical row',()=>{
    const text='# note\r\n\r\n样品编号,300,600\r\n0,5,6\r\n1,7,8';
    assert.throws(()=>plots.readPlotTable(text),error=>{
        assert.deepEqual(error.headerCandidate,{line:3,names:['样品编号','300','600']});
        return error.message==='line:3';
    });
    const confirm=(input,headerLine=3)=>plots.readPlotTable(input,'data',{headerLine});
    assert.throws(()=>confirm(text,1),/line:3/);
    assert.deepEqual(confirm(text).names,['样品编号','300','600']);
    assert.throws(()=>confirm(text+'\r\nbad,1,2'),/line:6/);
    for(const row of ['NaN,1','NA,1',',300','Infinity,2','3e500,2','x,3e500','x,1,NA','x,300,+Infinity','x,300,-NaN']){
        assert.throws(()=>confirm(row+'\n0,1',1),e=>e.message==='line:1'&&!e.headerCandidate,row);
    }
    assert.throws(()=>confirm('# columns: x,y\nbad,1\n0,1',2),e=>e.message==='line:2'&&!e.headerCandidate);
    assert.throws(()=>confirm('bad,1',1),e=>e.message==='line:1'&&!e.headerCandidate);
});
