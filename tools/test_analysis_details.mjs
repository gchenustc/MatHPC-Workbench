import test from 'node:test';
import assert from 'node:assert/strict';
import fx from './spectra-fixtures.cjs';
import nf from './native-fixtures.cjs';
import {parseCohp,combineCohp,parseIcohp} from '../web/structure/cohp-data.mjs';
import {groupedBonds} from '../web/structure/cohp-group.mjs';
import {bondBins,compareSelection,binMembersDat} from '../web/structure/cohp-compare.mjs';
import {observedGap} from '../web/structure/vasp-electronic.mjs';
import {partialStatePage,partialPageSize} from '../web/structure/partial-states.mjs';
import {nativeElastic} from '../web/structure/elastic-input.mjs';
import {directionElastic,elasticDat} from '../web/structure/elastic-tensor.mjs';
import {validElasticCell,directVector,directPair,resolveElasticCell} from '../web/structure/elastic-lattice.mjs';

test('bin drilldown honors A/B shared leaders, reversed aliases, and record counts',async()=>{
    const data=await parseCohp(fx.cohp),rows=combineCohp(parseIcohp(fx.list),data).items;
    const last=rows.at(-1);
    rows.push({...last,shift:[-1,0,0],id:21,index:6});
    data.arrays.push({...structuredClone(data.arrays.find(a=>a.index===last.index)),index:6});
    const lookup=new Map(rows.map(row=>[row.id,row])),settings={by:'length',width:5};
    for(const [count,exclusive,expected] of [['unique',false,[[11,20],[17,20]]],
        ['unique',true,[[11],[17]]],['records',false,[[11,20],[17,21]]]]){
        const plan=compareSelection(rows,[{ids:'11,20'},{ids:'17,21'}],{count,exclusive});
        const result=await groupedBonds(data,plan.rows,{low:-2,high:0,count,membership:plan.membership});
        const bins=bondBins(result,lookup,settings);
        assert.deepEqual(bins.map(bin=>bin.members.map(x=>x.id)),expected);
        for(const bin of bins){
            assert.equal(bin.n,bin.members.length);
            assert.equal(bin.net,bin.members.reduce((n,m)=>n+m.net,0));
            assert.ok(bin.members.includes(bin.top));
        }
        const dat=binMembersDat(bins,result,settings,lookup,[],plan);
        const records=dat.split('\n').filter(row=>/^[AB]\t/.test(row));
        assert.equal(records.length,expected.flat().length);
        if(!exclusive&&count==='unique'){
            assert.deepEqual(bins[0].members[1].ids,[20,21]);
            assert.equal(records.filter(row=>row.includes('A:20,B:21')).length,2);
        }
    }
});

test('partial occupation pages use exactly the sampled k/spin/band order, with no inferred gap',()=>{
    const samples=partialPageSize+5;
    const bands={spin:2,nk:samples,nb:2,points:Array.from({length:samples},(_,i)=>[0,0,0,+(i!==1)]),
        occupations:[[],[]],energies:[[],[]]};
    for(let k=0;k<samples;k++)for(let s=0;s<2;s++){
        bands.occupations[s].push(1,s===0&&k%2===0?.25:s===1?.75:0);
        bands.energies[s].push(-1,k+s/10);
    }
    for(const weightedOnly of [true,false]){
        const gap=observedGap(bands,{kind:'grid'},{weightedOnly});
        const states=[...gap.partialStarts.keys()].flatMap(i=>partialStatePage(gap,bands,i));
        const expected=bands.points.flatMap((point,i)=>weightedOnly&&point[3]===0?[]:
            (i%2===0?[0,1]:[1]).map(s=>({k:i+1,spin:s,band:2,energy:i+s/10,occupation:s?.75:.25})));
        assert.deepEqual(states,expected);
        assert.equal(gap.partialCount,states.length);
        assert.deepEqual(gap.partial,states[0]);
        assert.equal(gap.gap,undefined);
        assert.equal(gap.vIndex,undefined);
        assert.deepEqual(partialStatePage(gap,bands,999),[]);
    }
});

test('full and empty tolerance boundaries are not partial; scalar and spinor conventions remain distinct',()=>{
    const bands={spin:1,nk:1,nb:4,points:[[0,0,0,1]],occupations:[[2,.005,-.005,1]],energies:[[-1,1,2,3]]};
    const scalar=observedGap(bands,{kind:'grid'});
    assert.deepEqual(partialStatePage(scalar,bands,0).map(s=>s.band),[4]);
    const spinor=observedGap(bands,{kind:'grid'},{noncollinear:true});
    assert.deepEqual(partialStatePage(spinor,bands,0).map(s=>s.band),[1]);
});

const skew=[[2,0,0],[1,2,0],[0,0,4]];
const lattice=(vectors=skew)=>'direct lattice vectors                 reciprocal lattice vectors\n'+
    vectors.map(v=>v.join(' ')+' 0 0 0').join('\n')+'\n';
const structure=['skew','1','2 0 0','1 2 0','0 0 4','Si','1','Direct','0 0 0',''].join('\n');
const read=(text,chosen)=>nativeElastic({elasticSource:'outcar',elasticOutcar:'OUTCAR',elasticCell:chosen?'POSCAR':''},
    {bytes:()=>new TextEncoder().encode(text),text:()=>chosen,progress:()=>{}});

test('skew direct basis: [0 1 0] = (1,2,0), [5 -2 0] = (8,-4,0), with Cartesian-equivalent response',async()=>{
    const out=await read(lattice()+nf.elasticText(),structure),block=out.blocks[0];
    const cell=block.directionCell;
    assert.equal(cell.kind,'matched');assert.equal(cell.line,1);
    const converted=directPair(cell.vectors,[0,1,0],[5,-2,0]);
    assert.deepEqual(converted.n.vector,[1,2,0]);assert.deepEqual(converted.m.vector,[8,-4,0]);
    assert.ok(Math.abs(converted.cosine)<1e-10);
    const point=directionElastic(block.result.S,converted.n.vector,converted.m.vector);
    assert.deepEqual(point,directionElastic(block.result.S,[1,2,0],[2,-1,0]));
    const dat=elasticDat(out.source,block,'point',undefined,{...point,crystal:{cell,load:converted.load,cross:converted.cross}});
    assert.match(dat,/cell matched.*POSCAR.*lattice line 1/);
    assert.match(dat,/n_uvw = 0 1 0.*m_uvw = 5 -2 0/);
    assert.match(dat,/b_A = 1 2 0/);
});

test('missing, distorted, invalid and mismatched lattices never silently fall back to another run or Cartesian',async()=>{
    const out=await read('vasp.6.1.0\n'+lattice()+nf.elasticText()+
        'vasp.6.1.0\n'+nf.elasticText()+lattice()+lattice([[3,0,0],...skew.slice(1)])+nf.elasticText());
    assert.equal(out.blocks[0].directionCell.kind,'run');
    assert.equal(out.blocks[1].directionCell.issue,'missing');
    assert.equal(out.blocks[2].directionCell.issue,'ambiguous');
    assert.equal(resolveElasticCell(out.blocks[2],{vectors:skew}).kind,'chosen');
    assert.equal((await read(lattice()+nf.elasticText(),structure.replace('2 0 0','3 0 0'))).blocks[0].directionCell.issue,'mismatch');
    const invalid=(await read(lattice()+nf.elasticText(),'invalid')).blocks[0];
    assert.equal(invalid.directionCell.issue,'invalid');assert.ok(invalid.result.S);
    assert.equal(validElasticCell([[1,0,0],[2,0,0],[0,0,1]]),false);
    assert.throws(()=>directVector(skew,[0,0,0]),/zero/);
    assert.throws(()=>directVector(skew,[.5,1,1]),/indices/);
    const p=directPair(skew,[1,0,0],[0,1,0]);
    assert.throws(()=>directionElastic(invalid.result.S,p.n.vector,p.m.vector),{problem:'elasticVector'});
});
