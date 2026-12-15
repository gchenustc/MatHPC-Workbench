import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from './electronic_fixture.js';
import {manualVacuumWindow,parseLocpot,vacuumDat,vacuumSurfaces} from '../web/structure/vasp-locpot.mjs';

// Hand-checkable slab: z = 7, 13 Å, on a 20 Å period. Mean xy correction
// (0.02+0.04+0.06+0.08)/4 = 0.05 eV; EF = 0.95 eV.
async function slab(text=fixture.locpot) {
    const bytes=Buffer.from(text);
    return parseLocpot({size:bytes.length,read:async(i,n)=>bytes.subarray(i,i+n)});
}
const rejected=row=>{
    assert.equal(row.level,undefined);
    assert.match(row.reason,/半个真空间隙/);
};
test('opposite-side manual plateaus retain diagnostics but never assign work functions or DAT surface indices',async()=>{
    const data=await slab(),axis=data.axes[2];
    const surfaces=[manualVacuumWindow(axis,[1,5],'plus'),manualVacuumWindow(axis,[15,19],'minus')];
    surfaces.forEach(rejected);
    assert.deepEqual(surfaces.map(row=>[Number(row.average.toFixed(2)),row.spread,row.slope]),[[4.85,0,0],[5.25,0,0]]);
    const lines=vacuumDat({data,axisNumber:2,surfaces,path:'LOCPOT',fermi:.95,fermiSource:'OUTCAR'}).trimEnd().split('\n');
    assert.match(lines[2],/vacuum_plus_eV=; work_function_eV=; .*average_eV=4\.85; .*status=.*半个真空间隙/);
    assert.match(lines[3],/vacuum_minus_eV=; work_function_eV=; .*average_eV=5\.25; .*status=.*半个真空间隙/);
    assert.ok(lines.slice(5).every(line=>!line.split('\t')[3]));
});
test('correct wrapped sides, normal-projected lengths, and narrow valid windows survive',async()=>{
    const data=await slab(fixture.locpot.replace('0 0 20','4 2 20')),axis=data.axes[2];
    assert.equal(axis.length,20);
    const surfaces=[manualVacuumWindow(axis,[15,19],'plus'),manualVacuumWindow(axis,[1,5],'minus')];
    for (const rows of [surfaces,vacuumSurfaces(axis).surfaces]) {
        assert.deepEqual(rows.map(row=>Number((row.level-.95).toFixed(2))),[4.30,3.90]);
    }
    assert.equal(manualVacuumWindow(axis,[19.25,20],'plus',{minWidth:.5}).level,5.25);
    assert.equal(manualVacuumWindow(axis,[0,.5],'minus',{minWidth:.5}).level,4.85);
    const text=vacuumDat({data,axisNumber:2,surfaces,path:'LOCPOT',fermi:.95,fermiSource:'OUTCAR'});
    assert.match(text,/vacuum_plus_eV=5\.25; work_function_eV=4\.3;/);
    assert.match(text,/vacuum_minus_eV=4\.85; work_function_eV=3\.9;/);
});
test('a flat potential cannot hide crossing the gap midpoint, even between samples or on an offset slab',async()=>{
    const axis=(await slab()).axes[2];
    axis.potential.fill(5);
    axis.atoms=[.05,.95]; // non-wrapping largest gap 1..19 Å, midpoint 10 Å
    for (const side of ['plus','minus']) rejected(manualVacuumWindow(axis,[8,12],side));
    rejected(manualVacuumWindow(axis,[9.99,13],'minus')); // first sample exactly at 10
    assert.equal(manualVacuumWindow(axis,[10,13],'minus').level,5);
    assert.equal(manualVacuumWindow(axis,[7,9.75],'plus').level,5);
    axis.atoms=[.1,.3]; // largest gap 6..22 Å; + before 14 Å, − beyond it
    assert.equal(manualVacuumWindow(axis,[10,13],'plus').level,5);
    assert.equal(manualVacuumWindow(axis,[15,18],'minus').level,5);
    for (const side of ['plus','minus']) rejected(manualVacuumWindow(axis,[12,16],side));
    rejected(manualVacuumWindow(axis,[10,13],'bad'));
    const {surfaces}=vacuumSurfaces(axis);
    assert.ok(surfaces[1].end<surfaces[1].start,'automatic negative plateau crosses the cell boundary');
    for (const row of surfaces) for (const i of row.indices) {
        const z=axis.x[i];
        assert.equal(row.side,z>=6 && z<14 ? 'plus' : 'minus');
    }
});
