import test from 'node:test';
import assert from 'node:assert/strict';
import {indexInterval,intervalStats,intervalDat,previousTurnSample} from '../web/structure/plot-interval.mjs';
import {readPlotTable,plotTableCurves,importPlotTable} from '../web/structure/plot-data.mjs';
import {areaProfile} from '../web/structure/plot-area.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {readStoredArchive} from '../web/structure/batch.mjs';

const turn='# turn_before_sample=4';
const summary=[
    '# MatHPC | X interval | raw finite pairs | inclusive bounds',
    '# lower=0 upper=2 axis=left runs=2 selected=all',
    '# count=5 x_min=0 x_max=2 min=0 max=2 mean=0.8 sample_sd=0.8366600265340756',
    '# fit=none reason=split',
    '# sample and run start at 1. A break starts a new run. Residual = measured - fitted.',
    '# units: ps\teV\t""\t""\t""',
    '# x\ty\tbreak_before\tsample\trun',
    '0\t0\t0\t1\t1','1\t1\t0\t2\t1','2\t2\t0\t3\t1',turn,'1\t1\t1\t4\t2','0\t0\t0\t5\t2',''
].join('\n');
const index=c=>indexInterval(c,-10,10);
const share=c=>intervalStats(index(c),2,{shareTurn:true});
const unpack=text=>importPlotTable(text)[0];
const hard=(curve,i)=>(curve.sourceGaps??curve.gaps)[i];

test('marked interval summary shares the measured turn once, without joining the drawn runs',()=>{
    for(const text of [summary,'\uFEFF'+summary.replaceAll('\n','\r\n'),summary.replaceAll('\n','\r')]){
        const curve=unpack(text),s=share(curve);
        assert.deepEqual([...curve.gaps],[0,0,0,1,0]);
        assert.deepEqual([...curve.sourceGaps],[0,0,0,0,0]);
        assert.deepEqual([s.sharedTurn,s.n,s.fit.slope,areaProfile(s).net],[2,3,1,2]);
        assert.equal(intervalStats(index(curve),0,{shareTurn:true}).n,5);
        assert.deepEqual([curve.xUnit,curve.unit],['ps','eV']);
        const selected=intervalDat(s);
        assert.match(selected,/# shared_turn_sample=3 from_run=1/);
        assert.doesNotMatch(selected,/turn_before_sample=/);
    }
});

test('physical blank lines, displaced notes, old exports and other tables remain hard breaks',()=>{
    for(const marker of ['', '\n'+turn,turn+'\n',turn+'\n# unrelated','  \t\n'+turn,turn+'\n \t',
        turn+'\n'+turn,turn+'0',turn+'.0',turn+'e0','# turn_before_sample=9007199254740992']){
        const curve=unpack(summary.replace(turn,marker)),s=share(curve);
        assert.deepEqual([hard(curve,3),s.sharedTurn,s.n,areaProfile(s).net],[1,null,2,.5],marker);
    }
    for(const text of [
        summary.slice(summary.indexOf('# x\t')),summary.replace('X interval','other'),
        summary.replace('selected=all','selected=2'),summary.replace('runs=2','runs=3'),
        summary.replace('count=5','count=6'),summary.replace('sample\trun','run\tsample'),
        summary.replace('upper=2','upper=1'),summary.replace('lower=0','lower=NaN'),
        summary.replace('1\t1\t1\t4\t2','1\t1\t1.00000000000000001\t4\t2'),
        summary.replace(turn+'\n','').replace('2\t2\t0\t3\t1',turn+'\n2\t2\t0\t3\t1'),
        summary.replace('1\t1\t1\t4\t2','1\t1\t1\t4\t3'),summary.replace('0\t0\t0\t5\t2','0\t0\t0\t6\t2'),
        summary.replace('2\t2\t0\t3\t1','2\t2\t0\t2\t1'),summary.replace('1\t1\t1\t4\t2','1\t1\t1\t4.0000000000000001\t2'),
        summary.replace(turn,turn+'\n# note\n'+turn),summary+turn+'\n',
        summary.replace('0\t0\t0\t1\t1',turn+'\n0\t0\t0\t1\t1')
    ])assert.equal(hard(unpack(text),3),1,text);
    for(const zero of ['0','0D0']){
        const text=summary.replace('1\t1\t1\t4\t2','1\t1\t'+zero+'\t4\t2');
        assert.throws(()=>readPlotTable(text),e=>e.fieldIssue?.kind==='flag'&&e.fieldIssue.line===12&&
            e.fieldIssue.column===3&&text.slice(...e.selection)===zero);
    }
});

test('comments after an interval header cannot turn an explicit break into a measured turn on DAT or ZIP reload',async()=>{
    const x=[0,2,1,0],gaps=[0,0,1,0];
    const text=intervalDat(intervalStats(indexInterval({x,y:x,gaps},0,2)));
    const header='# x\ty\tbreak_before\tsample\trun';
    for(const note of ['# extra','# turn_before_sample =3','% note','\t# a\tb\tc\td\te']){
        const table=readPlotTable(text.replace(header,header+'\n'+note));
        assert.deepEqual(table.names,['x','y','break_before','sample','run'],note);
        assert.deepEqual([...table.hard],gaps);
        for(const connect of ['rows','auto']){
            const [c]=plotTableCurves(table,{connect});
            const zip=await plotArchive({curves:[c]},{});
            const [copy]=(await readPlotArchive(await zip.arrayBuffer())).model.curves;
            for(const curve of [c,copy]){
                const s=share(curve);
                assert.deepEqual([...curve.gaps],gaps);
                assert.deepEqual([hard(curve,2),s.sharedTurn,s.n,areaProfile(s).net],[1,null,2,.5]);
                assert.doesNotMatch(intervalDat(intervalStats(index(curve))),/turn_before_sample=/);
            }
        }
    }
    assert.equal(share(unpack(summary.replace(header,header+'\n# extra'))).sharedTurn,2);
    const conflict=text.replace(header,header+'\n# columns: x y value sample run');
    assert.throws(()=>readPlotTable(conflict),e=>e.fieldIssue?.kind==='headerConflict'&&
        e.fieldIssue.column===3&&conflict.slice(...e.selection)==='value');
    const ordinary=header+'\n# a\tb\tc\td\te\n0\t1\t2\t3\t4';
    assert.deepEqual(readPlotTable(ordinary).names,['a','b','c','d','e']);
});

test('a repeated interval declaration cannot grant permission to borrow a sample',()=>{
    for(const text of [
        summary.replace('count=5','count=5 count=9'),summary.replace('sample_sd=','selected=2 sample_sd='),
        summary.replace('# fit=none','# count=9\n# fit=none'),summary.replace('# fit=none','# lower=1\n# fit=none'),
        summary.replace('# fit=none','% runs = 3\n# fit=none'),summary.replace(turn,'# upper=1\n'+turn)
    ]){
        const c=unpack(text);
        assert.deepEqual([hard(c,3),share(c).sharedTurn],[1,null],text);
    }
});

test('interval bounds reject rounded nonzeroes, while true zeros and representable subnormals remain usable',()=>{
    for(const value of ['1e-324','-2D-324','+.02d-500','0.'+'0'.repeat(400)+'4']){
        const c=unpack(summary.replace('lower=0','lower='+value));
        assert.deepEqual([hard(c,3),share(c).sharedTurn],[1,null],value);
    }
    const x=[-2,0,-1,-2],text=intervalDat(intervalStats(indexInterval({x,y:x},-2,0)));
    assert.equal(share(unpack(text.replace('upper=0','upper=-1e-324'))).sharedTurn,null);
    for(const value of ['0D-500','-0.00e-324','-5e-324'])
        assert.equal(share(unpack(summary.replace('lower=0','lower='+value))).sharedTurn,2,value);
    assert.equal(share(unpack(summary.replace('lower=0','lower=5e-324'))).sharedTurn,null);
});

test('invalid sharing metadata cannot bypass the check for a missing draw break',()=>{
    const noBreak=summary.replace('1\t1\t1\t4\t2','1\t1\t0\t4\t2');
    for(const text of [noBreak.replace('lower=0','lower=1e-324'),noBreak.replace('count=5','count=5 count=9'),
        noBreak.replace(turn,'# count=9\n'+turn)]){
        assert.throws(()=>readPlotTable(text),e=>e.fieldIssue?.kind==='flag'&&
            e.fieldIssue.column===3&&text.slice(...e.selection)==='0');
    }
});

test('a note cannot bridge missing or excluded samples or make a repeat, reset or jitter a sweep',()=>{
    const jump=summary.replace(turn,'# turn_before_sample=5').replace('1\t1\t1\t4\t2','1\t1\t1\t5\t2')
        .replace('0\t0\t0\t5\t2','0\t0\t0\t6\t2');
    for(const text of [jump,summary.replace('2\t2\t0\t3\t1','2\tNA\t0\t3\t1'),
        summary.replace('1\t1\t1\t4\t2','2\t1\t1\t4\t2'),
        summary.replace('1\t1\t1\t4\t2','0\t1\t1\t4\t2').replace('0\t0\t0\t5\t2','1\t0\t0\t5\t2'),
        summary.replace('0\t0\t0\t5\t2','1.5\t0\t0\t5\t2')]){
        const c=unpack(text);
        assert.equal(hard(c,3),1,text);
        assert.equal(share(c).sharedTurn,null);
    }
});

test('only the original X/Y pair can use the annotation, independent of axis changes and connection mode',()=>{
    const t=readPlotTable(summary);
    for(const connect of ['rows','auto']){
        for(const xIndex of [0,1,3,4,0]){
            for(const c of plotTableCurves(t,{xIndex,connect})){
                const original=xIndex===0&&c.sourceIndex===1;
                assert.equal(c.gaps[3],1);
                assert.equal(hard(c,3),original?0:1);
            }
            assert.equal(t.hard[3],1);
        }
    }
});

test('writer marks only return sweeps in a mixed summary, preserved across three archive cycles',async()=>{
    const input='x,y\n0,0\n1,1\n2,2\n1,3\n0,4\n\n1,5\n2,6\n1,7\n0,8';
    const text=intervalDat(intervalStats(index(unpack(input))));
    assert.deepEqual(text.split('\n').filter(s=>s.startsWith('# turn_before_sample=')),[turn,'# turn_before_sample=8']);
    let c=unpack(text);
    for(let i=0;i<3;i++){
        const archive=await plotArchive({curves:[c]},{}),buffer=await archive.arrayBuffer();
        const files=await readStoredArchive(new Uint8Array(buffer),{limit:64*1024*1024,maxEntries:68,
            allowName:name=>/^(?:figure\.json|figure\.svg|README\.txt|SHA256SUMS|series-\d\d\.dat)$/.test(name)});
        const meta=JSON.parse(new TextDecoder().decode(files.get('figure.json')));
        assert.equal(meta.series[0].automaticBreaks,'101');
        [c]=(await readPlotArchive(buffer)).model.curves;
        const idx=index(c);
        assert.deepEqual([1,2,3,4].map(r=>previousTurnSample(idx,r)),[null,2,null,6]);
    }
});

test('filtered source indices need not start at one, and a true gap can skip sample IDs',()=>{
    const x=[9,2,1,0,1,2,9,2,1,0,1,2],y=x.slice();
    const text=intervalDat(intervalStats(indexInterval({x,y},0,2)));
    assert.deepEqual(text.split('\n').filter(s=>s.startsWith('# turn_before_sample=')),
        ['# turn_before_sample=5','# turn_before_sample=11']);
    const idx=index(unpack(text));
    assert.deepEqual([1,2,3,4].map(r=>previousTurnSample(idx,r)),[null,2,null,7]);
    const next=index(unpack(intervalDat(intervalStats(idx))));
    assert.deepEqual([1,2,3,4].map(r=>previousTurnSample(next,r)),[null,2,null,7]);
});

test('prefixed interval reports preserve declared hard breaks but do not authorize turn sharing',async()=>{
    const x=[0,2,1,0],gaps=[0,0,1,0];
    const text=intervalDat(intervalStats(indexInterval({x,y:x,gaps},0,2)));
    const header='# x\ty\tbreak_before\tsample\trun';
    for(const prefix of ['\n','# lab instrument\n','\uFEFF% note\r\n\r\n']){
        const [curve]=importPlotTable(prefix+text.replace(header,header+'\n# extra'));
        const zip=await plotArchive({curves:[curve]},{}),[copy]=(await readPlotArchive(await zip.arrayBuffer())).model.curves;
        for(const c of [curve,copy]){
            assert.deepEqual([...c.gaps],gaps);
            assert.equal(share(c).sharedTurn,null);
            assert.equal(areaProfile(share(c)).net,.5);
        }
        // Prefixing a real turn also disables its optional annotation.
        assert.equal(share(unpack(prefix+summary.replace(header,header+'\n# extra'))).sharedTurn,null);
    }
});

test('duplicate headings and conflicting declarations cannot erase a measured break',()=>{
    const x=[0,2,1,0],header='# x\ty\tbreak_before\tsample\trun';
    const hardReport=intervalDat(intervalStats(indexInterval({x,y:x,gaps:[0,0,1,0]},0,2)));
    const conflict=hardReport.replace(header,header+'\nx\ty\tflag\tsample\trun');
    assert.throws(()=>readPlotTable(conflict),e=>e.fieldIssue?.kind==='headerConflict'&&
        e.fieldIssue.column===3&&conflict.slice(...e.selection)==='flag');
    const repeated=hardReport.replace(header,header+'\n'+header.slice(2));
    assert.equal(share(unpack(repeated)).sharedTurn,null);
    const report=intervalDat(intervalStats(indexInterval({x,y:x},0,2)));
    for(const extra of [';count=9',',count=9','COUNT = 9'])
        assert.equal(share(unpack(report.replace('count=4','count=4 '+extra))).sharedTurn,null);
    const missing=report.replace('lower=0','lower=0 lower=1').replace('1\t1\t1\t3\t2','1\t1\t0\t3\t2');
    assert.throws(()=>readPlotTable(missing),e=>e.fieldIssue?.kind==='flag');
});
