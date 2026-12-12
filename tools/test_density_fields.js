'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const mod=Promise.all(['density-field','cube-field'].map(n=>import('../web/structure/'+n+'.mjs')));
function source(s){
    const bytes=Buffer.from(s);
    return {size:bytes.length,read:async(i,n)=>bytes.subarray(i,i+n)};
}
const bohr=.529177210903;
const chg=(seq,header='Si',dims='2 3 4')=>['nonorthogonal','-24','2 0 0','1 3 0','0 2 4',header,
    '1','Selective dynamics','Direct','0.25 0.5 0.75 T F T','','   '+dims,
    ...seq.map((x,i)=>i%2?x:String(x)+'D0')].join('\r\n');
const indices=Array.from({length:24},(_,i)=>i);
const close=(a,b,tol=1e-11)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);

test('CHGCAR first grid is normalized, a-fastest, independent of augmentation and spin data',async()=>{
    const [{readChgcar,isVolumeFile,isChargeFile},{cubeValue,cubePoint,cubeSlice}]=await mod;
    for(const name of ['CHGCAR','CHG','/a/CHGCAR.fragment-1','subdir/CHG_2','CHGCAR-f'])assert.ok(isChargeFile(name));
    for(const name of ['CHGCAR.gz','CHG.zip','chgcar.cube','charge','potcar','CHGCAR.'])assert.ok(!isChargeFile(name),name);
    assert.ok(isVolumeFile('CHGCAR.cube'));
    const a=await readChgcar(source('\uFEFF'+chg(indices)+'\r\naugmentation occupancies   1 20 \n0.3\n  2 3 4\n'+indices.reverse().join(' ')));
    indices.reverse();
    assert.deepEqual(a.dimensions,[2,3,4]);assert.equal(a.nFields,1);
    assert.deepEqual(a.cell,[[2,0,0],[1,3,0],[0,2,4]]);
    assert.deepEqual(a.atoms[0].position,[1,3,3]);assert.equal(a.atoms[0].element,'Si');
    for(let k=0;k<4;k++)for(let j=0;j<3;j++)for(let i=0;i<2;i++){
        close(cubeValue(a,i,j,k,0),(i+2*j+6*k)/24);
        const [x,y,z]=cubePoint(a,[i,j,k]);
        close(x,i+j/3);close(y,j+k*.5);close(z,k);
        close(cubeSlice(a,0,1,j).values[k*2+i],(i+2*j+6*k)/24);
    }
    close(a.values.reduce((a,b)=>a+b,0),11.5);
    const old=await readChgcar(source(chg(indices,'').replace('\r\n\r\n1','\r\n1')));
    assert.equal(old.values.length,24);
});

test('signed slab integrals use actual plane normals and mixed electron-density units',async()=>{
    const [{readChgcar,densityDifference,planeProfile,densityDat,densityCube,readScalarField},{sameCubeGrid}]=await mod;
    const a=await readChgcar(source(chg(indices.map(i=>i<12?8:4))));
    const b=await readChgcar(source(chg(indices.map(()=>3))));
    const c={...b,kind:'cube',atoms:[],unit:undefined,values:b.values.map(x=>x*bohr**3)};
    const order=[];
    const result=await densityDifference(a,[async()=>{order.push('B');return b;},async()=>{order.push('C');return c;}],
        {units:['angstrom','angstrom','bohr']});
    assert.deepEqual(order,['B','C']);assert.ok(result.composition);
    assert.deepEqual(result.contributions.map(c=>Math.round(c.electrons)),[6,3,3]);
    close(a.values[0],8/24);
    for(const axis of [0,1,2]){
        const p=planeProfile(result,axis);
        close(p.total,0);close(p.negative,-1);close(p.positive,1);
        close(p.dx*p.area*p.x.length,24);close(p.cumulative.at(-1),0);
        if(axis===2){
            close(p.area,6);close(p.dx,1);close(p.cumulative[1],1);
            assert.deepEqual([...p.x],[0,1,2,3]);close(p.mean[0],2/24);
            const table=densityDat(result,p,['/tmp/CHGCAR','B','C']);
            assert.match(table,/layer\tdistance_A\tdelta_n_A\^-3\tcumulative_electrons/);
            assert.doesNotMatch(table,/tmp/);
            assert.equal(table.split('\n').filter(x=>x && !x.startsWith('#')).length,4);
        }
    }
    const cube=await densityCube(result);
    assert.match(cube,/bohr\^-3/);
    const copy=await readScalarField({...source(cube),kind:'cube'});
    assert.ok(sameCubeGrid(a,copy));
    for(const k of [0,1,2])close(copy.atoms[0].position[k],a.atoms[0].position[k],1e-9);
    for(const [i,x] of result.values.entries())close(copy.values[i]/bohr**3,x,1e-10);
    await assert.rejects(densityDifference(a,[copy],{units:['','bohr']}),/其他物理场/);
});

test('rejects truncated or corrupt density grids without guessing units, components or changed axes',async()=>{
    const [{readChgcar,densityDifference,planeProfile,densityCube}]=await mod;
    for(const s of [chg(indices.slice(0,23)),chg([],'Si','2 2 0'),chg([],'Si','12 200 12000'),chg(['NaN']),chg(['bad']),chg([],'Si','1.0 1 1')])
        await assert.rejects(readChgcar(source(s)));
    const a=await readChgcar(source(chg(indices)));
    const cube={...a,unit:undefined,kind:'cube'};
    await assert.rejects(densityDifference(a,[cube]),/单位/);
    for(const part of [{vectors:[a.vectors[1],a.vectors[0],a.vectors[2]]},{origin:[0,0,.02]},
        {dimensions:[4,3,2]},{cell:a.cell.map(v=>v.map(n=>n*1.1))}])
        await assert.rejects(densityDifference(a,[{...a,...part}]),/网格不匹配/);
    for(const part of [{title:'CP2K · Spin density'},{nFields:2},{datasetIds:[3]}])
        await assert.rejects(densityDifference(a,[{...cube,...part}],{units:['','bohr']}),/轨道/);
    const diff=await densityDifference(a,[{...a,atoms:[{...a.atoms[0],element:'C'}]}]);
    assert.equal(diff.composition,false);close(planeProfile(diff,0).total,0);
    const signal=AbortSignal.abort(Error('cancel'));
    await assert.rejects(densityDifference(a,[a],{signal}),/cancel/);
    await assert.rejects(readChgcar({...source(chg(indices)),signal}),/cancel/);
    await assert.rejects(densityCube(diff,{signal}),/cancel/);
});
