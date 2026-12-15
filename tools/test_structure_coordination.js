import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStructure} from '../web/structure/index.mjs';
import {trajectoryEvents} from '../web/structure/trajectory-events.mjs';
import {atomCoordination} from '../web/structure/particle-analysis.mjs';
import {computeRdf,computeRdfWindows,rdfData,rdfRadiusLimit,rdfRadiusSettings} from '../web/structure/rdf.mjs';

const atom = (element,x) => ({element,position:[x,0,0]});
const frame = (...atoms) => ({atoms,units:'angstrom'});
const source = (...frames) => ({count:frames.length,getFrame:i=>frames[i]});
const settings = {start:0,end:0,stride:1,mode:'counts',range:4,bins:8,cutoff:1.25,pairs:[['Li','O']]};
const columns = result => rdfData(result).trim().split('\n').filter(row=>!row.startsWith('#')).slice(1).map(row=>row.split('\t'));

test('cumulative RDF counts distances through the actual displayed radius, not the whole shell',async()=>{
    const trajectory = source(frame(atom('Li',0),atom('O',1.4)));
    const result = await computeRdf(trajectory,settings);
    const [row] = result.series;
    assert.equal(row.values[2],1);
    assert.equal(row.integral[result.coordinationRadii.indexOf(1.25)],0);
    assert.equal(row.integral[result.coordinationRadii.indexOf(1.75)],1);
    assert.equal(row.average,0);
    assert.match(rdfData(result,true),/Li-O\t0\t1\t1/);
    const dat = columns(result);
    assert.deepEqual(dat[2],['1.25','1','0']);
    assert.deepEqual(dat.at(-1),['4','','1']);
    assert.equal(dat.length,settings.bins+1);
});

test('RDF samples the exact cutoff and endpoint, including ties, in every window',async()=>{
    const sample = source(frame(atom('Li',0),atom('O',1.4),atom('O',4)),
        frame(atom('Li',0),atom('Li',1.4)));
    const result = await computeRdfWindows(sample,{...settings,cutoff:1.4,pairs:[['Li','O'],['Li','Li']],
        windows:[{name:'both',start:0,end:1},{name:'first',start:0,end:0}]});
    const dat = columns(result);
    assert.deepEqual(dat.map(row=>+row[0]),result.coordinationRadii);
    assert.deepEqual(dat.filter(row=>row[1]!=='').map(row=>+row[0]),result.radii);
    assert.deepEqual(result.series.map(row=>row.average),[1/3,2/3,1,0]);
    for (const [i,row] of result.series.entries()) {
        assert.equal(row.integral[result.coordinationRadii.indexOf(1.4)],row.average);
        assert.deepEqual(dat.map(line=>+line[2*i+2]),[...row.integral]);
        assert.deepEqual(dat.filter(line=>line[1]!=='').map(line=>+line[2*i+1]),[...row.values]);
    }
    assert.equal(result.series[0].integral.at(-1),2/3);
});

test('adopting the half-cell radius clamps a default cutoff equal to the limit',async()=>{
    const periodic = {...frame(atom('Li',0),atom('O',1.4)),cell:[[6,0,0],[0,6,0],[0,0,6]],pbc:[true,true,true]};
    const limit = rdfRadiusLimit(periodic);
    const adjusted = rdfRadiusSettings(limit,3);
    assert.equal(limit,3);
    assert.ok(adjusted.range < limit);
    assert.equal(adjusted.cutoff,adjusted.range);
    assert.equal(rdfRadiusSettings(limit,1.5).cutoff,1.5);
    const result = await computeRdf(source(periodic),{...settings,mode:'bulk',...adjusted});
    assert.equal(result.coordinationRadii.length,settings.bins+1);
    assert.equal(result.series[0].integral.at(-1),1);
});

test('translated Li-O at a decimal edge keeps its RDF bin, inclusive cutoff, endpoint, DAT and atom count',async()=>{
    const cutoff=2.8;
    const pairs=[[0,2.8],[.3,3.1],[.3,3.1-1e-10],[.3,3.1+1e-10],[9.7,2.5]];
    const dump='ITEM: UNITS\nmetal\n'+pairs.map(([x,y],i)=>
        'ITEM: TIMESTEP\n'+i+'\nITEM: NUMBER OF ATOMS\n2\nITEM: BOX BOUNDS pp pp pp\n0 10\n0 10\n0 10\n'+
        'ITEM: ATOMS id element x y z\n1 Li '+x+' 0 0\n2 O '+y+' 0 0\n').join('');
    const trajectory=parseStructure(dump,'lammps-dump');
    const windows=pairs.map((_,i)=>({start:i,end:i,name:'sample'+i}));
    const opts={...settings,windows,cutoff,mode:'bulk',bins:40};
    const histogram=await computeRdfWindows(trajectory,opts);
    const endpoint=await computeRdfWindows(trajectory,{...opts,range:cutoff,bins:28});
    const expected=[1,1,1,0,1];
    assert.deepEqual(histogram.series.map(row=>row.values.findIndex(Boolean)),[28,28,27,28,28]);
    assert.deepEqual(endpoint.series.map(row=>row.values.findIndex(Boolean)),[27,27,27,-1,27]);
    for(const result of [histogram,endpoint]){
        assert.deepEqual(result.series.map(row=>row.average),expected);
        const col=result.coordinationRadii.indexOf(cutoff);
        assert.deepEqual(result.series.map(row=>row.integral[col]),expected);
        assert.deepEqual(columns(result).find(row=>+row[0]===cutoff).slice(2).filter((_,i)=>!(i%2)).map(Number),expected);
        const lines=rdfData(result,true).trim().split('\n').filter(row=>row.startsWith('sample'));
        assert.deepEqual(lines.map(row=>+row.split('\t')[2]),expected);
    }
    for(const [index,count] of expected.entries()){
        const {values}=await atomCoordination(trajectory.getFrame(index),{cutoff,neighbor:'O'});
        assert.deepEqual([...values],[count,0]);
    }
});

test('hand fixture: Li-O coordination under large translations and across a periodic face',async()=>{
    // The direct distance is y-x; for the periodic rows it is 10-(y-x).
    // Use decimal literals, including representable neighbors on both sides.
    const cutoff=2.8;
    for (const [x,y,periodic,bin,count] of [
        [130,132.8,false,28,1], [512,514.8,false,28,1],
        [130,132.79999999999998,false,27,1], [130,132.80000000000004,false,28,0],
        [130,137.2,true,28,1], [512,519.2,true,28,1],
        [130,137.2000000001,true,27,1], [130,137.1999999999,true,28,0],
    ]) {
        const f=frame({...atom('Li',x),id:1},{...atom('O',y),id:2});
        f.explicitIds=true;
        if (periodic) Object.assign(f,{cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true]});
        const label=x+' / '+y, opts={...settings,cutoff,bins:40};
        const r=await computeRdf(source(f),opts);
        const [row]=r.series;
        assert.equal(row.values.findIndex(Boolean),bin,label);
        assert.equal(row.average,count,label);
        assert.equal(row.integral[r.coordinationRadii.indexOf(cutoff)],count,label);
        const endpoint=await computeRdf(source(f),{...opts,range:cutoff,bins:28});
        assert.equal(endpoint.series[0].integral.at(-1),count,label);
        assert.deepEqual([...(await atomCoordination(f,{cutoff})).values],[count,count],label);
        const events=await trajectoryEvents(()=>f,{start:0,end:1,kind:'coordination',ids:['1'],
            clock:'frame',cutoff,element:'O',periodic});
        assert.deepEqual(events.rows.map(row=>row.value),[count,count],label);
    }
});

test('public SPC/E geometry, analytic single-water placement across tilted c: two O-H neighbors at 1 A',async()=>{
    // NIST sections 2 and 6, configuration 4: 1 A O-H, 109.47 degrees,
    // a=b=c=36 A, beta=60 degrees. The placement and counts are analytical,
    // not measured NIST RDF data.
    // https://www.nist.gov/mml/csd/chemical-informatics-group/spce-water-reference-calculations-non-cuboid-cell-10a-cutoff
    const angle=109.47*Math.PI/180, c=[18,0,18*Math.sqrt(3)];
    const water={units:'angstrom',cell:[[36,0,0],[0,36,0],c],pbc:[true,true,true],atoms:[
        {element:'O',position:[0,0,0]},{element:'H',position:[18,1,c[2]]},
        {element:'H',position:[0,Math.cos(angle),Math.sin(angle)]}]};
    for(const cutoff of [1,1-1e-10]){
        const expected=cutoff===1?2:0;
        const result=await computeRdf(source(water),{...settings,mode:'bulk',pairs:[['O','H']],cutoff});
        assert.equal(result.series[0].average,expected);
        assert.equal(result.series[0].integral[result.coordinationRadii.indexOf(cutoff)],expected);
        assert.equal((await atomCoordination(water,{cutoff,neighbor:'H'})).values[0],expected);
    }
});
