import test from 'node:test';
import assert from 'node:assert/strict';
import {parseElectronicSource,dosGridReport,dosChannel} from '../web/structure/vasp-electronic.mjs';
import {dosWindowCheck} from '../web/structure/vasp-dos-grid.mjs';
import {integrateDos,namedDosIntegrals,dosIntegralDat} from '../web/structure/vasp-electronic-quantities.mjs';

// Hand-computable, synthetic only. Column order per https://vasp.at/wiki/DOSCAR.
// This checks a reported sampling grid, not a physical DOS or its convergence.
const block=['-2 1 0','-1 1 1','1 1 3','2 1 4'];
const file=(header='5 -5 4 1.5 1',lines=block,sep='\n')=>
    ['1 1 0 0','0','0','CAR','synthetic',header,...lines].join(sep);
function parse(text,config) {
    const bytes=Buffer.from(text);
    return parseElectronicSource('dos',{size:bytes.length,read:(o,n)=>bytes.subarray(o,o+n),config});
}

test('DOS header is distinct from original, own Fermi and current reference windows',async()=>{
    const dos=await parse(file()),before=structuredClone(dos);
    assert.deepEqual(dos.header,{emin:-5,emax:5,nedos:4,fermi:1.5});
    assert.deepEqual(dosGridReport(dos,{offset:1.5}),{
        header:dos.header,offset:1.5,raw:[-2,2],relative:[-3.5,.5],current:[-3.5,.5],
        count:4,minStep:1,maxStep:2,window:[-3.5,.5],coverage:'full',covered:[-3.5,.5],
        matched:4,firstIndex:1,lastIndex:4,firstLine:7,lastLine:10,warnings:['endpoint-mismatch']
    });
    const shifted=dosGridReport(dos,{offset:-3,window:[1.5,4.75]});
    assert.deepEqual(shifted.current,[1,5]);
    assert.deepEqual(shifted.relative,[-3.5,.5]);
    assert.deepEqual(shifted.covered,[2,4]);
    assert.deepEqual(dos,before);
});

test('closed window coverage counts rows, not interpolated limits or plotted segments',async()=>{
    const dos=await parse(file());
    for (const [window,coverage,covered,first,last] of [
        [[-.49,.49],'none',null,null,null],
        [[-8,-3],'none',null,null,null],
        [[3,8],'none',null,null,null],
        [[-8,-2],'single',[-2,-2],1,1],
        [[1,1],'single',[1,1],3,3],
        [[1.5,8],'single',[2,2],4,4],
        [[-5,5],'partial',[-2,2],1,4],
        [[-4,0],'partial',[-2,-1],1,2],
        [[0,4],'partial',[1,2],3,4],
        [[-1.5,1.5],'full',[-1,1],2,3],
        [[-1,1],'full',[-1,1],2,3]
    ]) {
        const r=dosGridReport(dos,{window});
        assert.deepEqual([r.coverage,r.covered,r.firstIndex,r.lastIndex,r.matched],
            [coverage,covered,first,last,first===null?0:last-first+1]);
        assert.equal(r.firstLine,first===null?null:first+6);
        assert.equal(r.lastLine,last===null?null:last+6);
    }
    const row={energy:dos.energy,values:dos.density[0],kind:'total'};
    // Linear interpolation of the constant unit curve can still integrate a gap.
    const [integral]=integrateDos({dos:[row],energy:[-.5,.5],reference:{offset:0}});
    assert.equal(integral.value,1);
    assert.equal(dosGridReport(dos,{window:[-.5,.5]}).matched,0);
});

test('one-based physical lines account for blank records and different terminators',async()=>{
    for (const sep of ['\r','\n','\r\n']) {
        const dos=await parse(file('2 -2 4 1.5 1',['',block[0],' ',block[1],block[2],'\t','',block[3]],sep));
        assert.deepEqual([...dos.sourceLines],[8,10,11,14]);
        const r=dosGridReport(dos,{window:[-1,1]});
        assert.deepEqual([r.firstIndex,r.lastIndex,r.firstLine,r.lastLine],[2,3,10,11]);
        assert.deepEqual(r.warnings,[]);
    }
});

test('invalid, missing or reversed bounds are advisory; invalid counts and Fermi stay fatal',async()=>{
    for (const [pair,emin,emax] of [['*** -2',-2,null],['2 NaN',null,2],['-2 2',2,-2],['1 1',1,1]]) {
        const dos=await parse(file(pair+' 4 0 1'));
        assert.deepEqual(dos.header,{emin,emax,nedos:4,fermi:0});
        assert.deepEqual(dosGridReport(dos).warnings,['invalid-bounds']);
    }
    for (const head of ['2 -2 4.5 0 1','2 -2 4 Inf 1','2 -2 0 0 1','2 -2 300001 0 1','2 -2 5 0 1'])
        await assert.rejects(parse(file(head)));
    const old={energy:[-2,2],fermi:0};
    assert.deepEqual(dosGridReport(old).warnings,['missing-header']);
    assert.equal(dosGridReport(old).firstLine,null);
    assert.deepEqual(dosGridReport({...old,header:{emin:-2,emax:2,nedos:3,fermi:0}}).warnings,['count-mismatch']);
});

test('rounding intervals for DOS header and endpoint fields never expand the requested window',async()=>{
    const dos=await parse(file('2.000490 -2.000499 2 0.0 1',['-2.000 1 0','2.000D0 1 4']));
    assert.deepEqual(dosGridReport(dos).warnings,[]);
    const outer=dosGridReport(dos,{window:[2.0001,2.0005]});
    assert.equal(outer.coverage,'none');
    const fine=await parse(file('2.000490 -2.000499 2 0 1',['-2.00000 1 0','2.00000 1 4']));
    assert.deepEqual(dosGridReport(fine).warnings,['endpoint-mismatch']);
    const roundedHeader=await parse(file('2.000 -2.000 2 0 1',['-2.000499 1 0','2.000498 1 4']));
    assert.deepEqual(dosGridReport(roundedHeader).warnings,[]);
    const decimals=await parse(file('.5 .3 2 .2 1',['.3 1 0','.5 1 .2']));
    assert.equal(dosGridReport(decimals,{offset:.2,window:[.1,.3]}).coverage,'full');
    assert.equal(dosGridReport(decimals,{offset:.2,window:[.1,.1]}).firstIndex,1);
});

test('NEDOS 1, malformed grids, nonfinite references and malformed windows never invent data',async()=>{
    const single=await parse(file('2 -2 1 0 1',['1 0 0']));
    const r=dosGridReport(single);
    assert.deepEqual([r.coverage,r.matched,r.minStep,r.maxStep],['single',1,null,null]);
    for (const row of ['-1 2 3','-1.5 2 3','0 2 NaN','0 2','1 2 3 4 5','Infinity 1 2'])
        await assert.rejects(parse(file(undefined,[block[0],block[1],row,block[3]])));
    for (const window of [[2,1],[0,null],[NaN,0],['0',1],[0],[0,1,2],null])
        assert.throws(()=>dosGridReport(single,{window}),{code:'invalid-window'});
    for (const offset of [NaN,Infinity,'0',null])
        assert.throws(()=>dosGridReport(single,{offset}),{code:'invalid-offset'});
    for (const energy of [[],[1,NaN],[2,2],[2,1],[1,'2'],[-1e308,1e308]])
        assert.throws(()=>dosGridReport({energy,fermi:0}),{code:'invalid-grid'});
    assert.throws(()=>dosGridReport({energy:[1],fermi:NaN}),{code:'invalid-fermi'});
    assert.throws(()=>dosGridReport({energy:[1,2,100],fermi:0},{offset:1e17}),{code:'invalid-offset'});
    assert.throws(()=>dosGridReport({energy:[1,2,100],fermi:1e17}),{code:'invalid-fermi'});
});

test('spin rows and projections stay distinct; fallback, strict trailing checks and Fermi fast read remain intact',async()=>{
    const rows=['-1 2 3 4 5','1 6 7 8 9'],head='1 -1 2 0.5 1';
    const source=file(head,[...rows,head,'-1 1 2','1 3 4']);
    const dos=await parse(source);
    assert.deepEqual([...dosChannel(dos,{kind:'projected',ions:[1],orbital:'s'})[1]],[2,4]);
    assert.deepEqual([...dosChannel(dos,{kind:'integral'})[1]],[5,9]);
    assert.equal(dosGridReport(dos).count,2);
    const truncated=await parse(file(head,[...rows,head,'-1 1 2']));
    assert.ok(truncated.partialMessage);
    assert.equal(truncated.projected,undefined);
    assert.deepEqual(dosGridReport(truncated),dosGridReport(dos));
    await assert.rejects(parse(source+'\njunk',{strict:true}),{problem:'trailing'});
    const calls=[],bytes=Buffer.from(source+'\n'+'x'.repeat(70000));
    const ref=await parseElectronicSource('dos-fermi',{size:bytes.length,
        read:(o,n)=>{calls.push([o,n]);return bytes.subarray(o,o+n);}});
    assert.deepEqual(calls,[[0,65536]]);
    assert.deepEqual(ref,{nions:1,spin:2,fermi:.5});
});

test('compare shifted windows against an independent integer scan of an uneven hand fixture',()=>{
    // Each integer is 1/8 eV. No floating conversion in the oracle.
    const ticks=[-12,-9,0,1,2,7,14,23];
    const dos={energy:Float64Array.from(ticks,v=>v/8),fermi:1.5};
    for (let k=-20;k<=20;k+=2) {
        const shifted=ticks.map(v=>v-k);
        for (let l=-40;l<=40;l++) for (let h=l;h<=40;h++) {
            const r=dosGridReport(dos,{offset:k/8,window:[l/8,h/8]});
            const hits=shifted.map((v,i)=>v>=l && v<=h ? i+1 : 0).filter(Boolean);
            const outside=l<shifted[0] || h>shifted.at(-1);
            const coverage=!hits.length?'none':hits.length===1?'single':outside?'partial':'full';
            assert.equal(r.coverage,coverage);
            assert.equal(r.matched,hits.length);
            assert.equal(r.firstIndex,hits[0] ?? null);
            assert.equal(r.lastIndex,hits.at(-1) ?? null);
        }
    }
});

test('parse a dense CRLF grid at the DOS cap and locate a one-sample zoom',async()=>{
    const rows=Array.from({length:300000},(_,i)=>i+' 1 1');
    const dos=await parse(file('299999 0 300000 124 1',rows,'\r\n'));
    const r=dosGridReport(dos,{offset:124,window:[299870,299874]});
    assert.equal(r.count,300000);
    assert.deepEqual([r.matched,r.firstLine,r.lastLine,r.minStep,r.maxStep],[5,300001,300005,1,1]);
    const check=dosWindowCheck(dos,{offset:124});
    assert.deepEqual(check.rawCheck,{trapezoid:299999,deltaIdos:0,difference:299999});
    assert.equal(check.lastLine,300006);
    const one=dosGridReport(dos,{offset:124,window:[299875,299875]});
    assert.deepEqual([one.firstIndex,one.lastIndex,one.lastLine,one.coverage],[300000,300000,300006,'single']);
});

test('integration and sampling share endpoint rounding without extending or extrapolating',()=>{
    const dos={energy:[.1,.2,.3],fermi:.2,values:[2,2,2]};
    function integral(d,window) {
        const [row]=integrateDos({dos:[d],energy:window,reference:{offset:d.fermi}});
        const r=dosGridReport(d,{offset:d.fermi,window});
        assert.deepEqual([row.coverage,row.matched],[r.coverage,r.matched]);
        return row;
    }
    const full=integral(dos,[-.1,.1]);
    assert.deepEqual([full.coverage,full.matched,full.partial,full.status],['full',3,false,'']);
    assert.equal(full.end,.3-.2);
    assert.ok(Math.abs(full.value-.4)<1e-15);
    const clipped=integral(dos,[-.1,.1000000001]);
    assert.deepEqual([clipped.coverage,clipped.partial,clipped.value],['partial',true,full.value]);
    assert.ok(clipped.status);
    const touch=integral({...dos,energy:[.3,.4,.5]},[0,.1]);
    assert.deepEqual([touch.matched,touch.overlap,touch.value],[1,null,undefined]);
    const dense=integral({...dos,fermi:1e15,energy:[1e15,1e15+.125,1e15+.25]},[0,.3]);
    assert.deepEqual([dense.partial,dense.value],[true,.5]); // tolerance stays below one step
    for (const row of [{...dos,values:[2,NaN,2]},{...dos,divisor:0},{...dos,energy:[0,0,1]}]) {
        const [bad]=integrateDos({dos:[row],energy:[-.1,.1],reference:{offset:.2}});
        assert.equal(bad.value,undefined);
        assert.ok(bad.status);
    }
});

test('named windows distinguish gap interpolation, one sample, touching and clipped support',()=>{
    const d={energy:[-2,-1,1,2],fermi:0,density:[[2,2,2,2]],integrated:[[0,2,6,8]]};
    const model={dos:[{...d,values:d.density[0]}],reference:{offset:0}};
    const windows=[[-.5,.5],[-1.5,-.5],[-3,-2],[3,4],[0,3]].map((range,i)=>({range,name:String(i)}));
    const rows=namedDosIntegrals(model,windows);
    assert.deepEqual(rows.map(r=>[r.matched,r.overlap,r.interpolationOnly,r.partial,r.value]),[
        [0,[-.5,.5],true,false,2],[1,[-1.5,-.5],false,false,2],
        [1,null,false,false,undefined],[0,null,false,false,undefined],[2,[0,2],false,true,4]
    ]);
    const dat=dosIntegralDat(model,rows);
    assert.match(rows[0].status,/仅插值/);
    assert.match(rows[1].status,/一个实采点/);
    assert.ok(dat.includes(rows[0].status));
    for (const row of rows) {
        const check=dosWindowCheck(d,{window:row.range});
        assert.deepEqual([check.matched,check.overlap,check.partial,check.interpolationOnly],
            [row.matched,row.overlap,row.partial,row.interpolationOnly]);
        if (row.matched<2) {
            assert.equal(check.reason,row.matched?'single-sample':'no-samples');
            assert.deepEqual([check.trapezoid,check.deltaIdos,check.difference],[null,null,null]);
        } else {
            assert.deepEqual(check.covered,[1,2]);
            assert.deepEqual(check.rawCheck,{trapezoid:2,deltaIdos:2,difference:0});
        }
    }
});

test('DOS versus IDOS uses original lines, same-spin nonuniform intervals and one normalization',async()=>{
    const triangle=await parse(file('1 -1 3 0 1',['-1 0 0','','0 2 1','1 0 2']));
    const simple=dosWindowCheck(triangle);
    assert.deepEqual([simple.firstLine,simple.lastLine,simple.matched,simple.covered],[7,10,3,[-1,1]]);
    assert.deepEqual(simple.rawCheck,{trapezoid:2,deltaIdos:2,difference:0});
    const d=await parse(file('2 -1 4 .5 1',['-1 1 4 0 0','0 3 2 2 1','.5 1 6 4 4','2 6 1 8 9']));
    const before=structuredClone(d),options={offset:.5,window:[-2,.5],divisor:3};
    const up=dosWindowCheck(d,{...options,spin:'up'}),down=dosWindowCheck(d,{...options,spin:'down'});
    assert.deepEqual([down.firstLine,down.lastLine,down.overlap,down.covered],[7,9,[-1.5,.5],[-1.5,0]]);
    assert.deepEqual(up.rawCheck,{trapezoid:3,deltaIdos:4,difference:-1});
    assert.deepEqual(down.rawCheck,{trapezoid:5,deltaIdos:4,difference:1});
    assert.deepEqual([up.difference,down.trapezoid,down.deltaIdos,down.difference],[-1/3,5/3,4/3,1/3]);
    const rows=[{...d,values:d.density[1],reference:{offset:.5},sign:-1,divisor:3},
        {...triangle,values:triangle.density[0],reference:{offset:0}}];
    const results=integrateDos({dos:rows,energy:[-1.5,0],reference:{offset:99}});
    assert.deepEqual(results.map(r=>[r.matched,r.raw,r.value,r.partial]),[[3,5,5/3,false],[2,1,1,true]]);
    assert.deepEqual(d,before);
});

test('unsupported spin, projection-only or missing columns cannot supply an IDOS check',()=>{
    const d={energy:[-1,1],fermi:0,spin:2,density:[[1,1],[2,2]],integrated:[[0,2],[0,4]]};
    for (const [data,options,reason] of [
        [d,{spin:'total'},'invalid-spin'],[d,{divisor:NaN},'invalid-divisor'],
        [{...d,kind:'projected'},{},'missing-density'],[{...d,density:[[1,1]]},{},'missing-density'],
        [{...d,integrated:[[0,2]]},{},'missing-idos'],[{...d,integrated:[[0,2],[0,NaN]]},{},'missing-idos'],
        [{...d,density:[[1,1],[1e308,1e308]]},{},'nonfinite-result']
    ]) {
        const check=dosWindowCheck(data,{spin:'down',...options});
        assert.equal(check.reason,reason);
        assert.deepEqual(check.rawCheck,{trapezoid:null,deltaIdos:null,difference:null});
        assert.deepEqual([check.trapezoid,check.deltaIdos,check.difference],[null,null,null]);
    }
});
