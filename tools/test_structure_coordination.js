import test from 'node:test';
import assert from 'node:assert/strict';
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
