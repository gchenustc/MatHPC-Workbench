'use strict';
const {test,before}=require('node:test'),assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {elastic:files,stiffness:C,elasticText}=require('./native-fixtures.cjs');
const m={};
before(async()=>{
    for(const file of ['elastic-input','elastic-tensor','spectra-core'])
        Object.assign(m,await import('../web/structure/'+file+'.mjs'));
});
const close=(a,b,r=1e-9)=>assert.ok(Math.abs(a-b)<=r*Math.max(1,Math.abs(b)),a+' ≠ '+b);
const read=text=>m.nativeElastic({elasticSource:'outcar',elasticOutcar:'OUTCAR.gz'},
    {bytes:()=>gzipSync(text),progress:()=>{}});
const table=files['ELASTIC_TENSOR.in'],opts={unit:'GPa',order:'voigt'};
test('OUTCAR maps both shear axes, including normal/shear couplings, and excludes ionic corrections',async()=>{
    const B=C.map(r=>[...r]);B[1][5]=B[5][1]=3;B[3][4]=B[4][3]=-4;
    const first=await read(files['OUTCAR.elastic'].split(' vasp.5.4.4')[1]);
    assert.equal(first.ionic,1);assert.equal(first.blocks[first.selected].kind,'total');
    const text=elasticText(B,'TOTAL',[3,1,4,0,5,2]).replace('450.0000','4.5D+2');
    const a=await read(text);
    assert.deepEqual(a.blocks[0].matrix,B);
    const row=text.split('\n');[row[3],row[7]]=[row[7],row[3]];
    assert.deepEqual((await read(row.join('\n'))).blocks[0].matrix,B);
    assert.equal(m.computeFamily('ELASTIC_TENSOR.in.gz'),'vaspkit');
    assert.equal(m.computeFamily('OUTCAR'),'');
});
test('A missing or truncated last VASP run does not imply the previous result is current',async()=>{
    const a=await read(files['OUTCAR.elastic']);
    assert.equal(a.selected,2);assert.equal(a.blocks[2].run,2);
    assert.equal(a.blocks[2].problem,'elasticRow');assert.equal(a.blocks[1].result.state,'positive');
    const b=await read(elasticText()+'vasp.6.3.0\nsome records\n');
    assert.equal(b.blocks[b.selected].problem,'elasticMissing');
    await assert.rejects(read('ISIF=2\n'),{problem:'elasticMissing'});
    for(const broken of [elasticText().replace('ZX','XX'),elasticText().replace('(kBar)','(psi)'),
        elasticText().replace('650.0000','******'),elasticText().replace(' XX   ',' ZZ   ')]){
        const x=await read(elasticText()+broken);
        assert.ok(x.blocks[x.selected].problem);assert.equal(x.blocks[x.selected].result,undefined);
    }
});
test('Matrix parser requires units, six finite rows, a consistent order and rejects two-dimensional data',()=>{
    const parsed=m.matrixElastic(table,opts);assert.deepEqual(parsed.matrix,C);
    const rows=elasticText().split('\n').slice(1,9).filter(s=>!/^-/.test(s));
    assert.deepEqual(m.matrixElastic(rows.join('\n'),{...opts,unit:'kbar'}).matrix,C);
    assert.deepEqual(m.matrixElastic(rows.slice(1).map(r=>r.trim().slice(2)).join('\n'),{unit:'kbar',order:'vasp'}).matrix,C);
    assert.throws(()=>m.matrixElastic(table,{...opts,unit:'kbar'}),{problem:'elasticUnit'});
    for(const text of [table+table,table.replace('60','NaN'),table.replace('65',''),table.replace('GPa','N/m'),table.replace('GPa','MPa')])
        assert.throws(()=>m.matrixElastic(text,opts));
});
test('Commented shear labels outrank the menu and a stale earlier total never supersedes a new clamped table',async()=>{
    const source=elasticText().split('\n');
    const clean=source.slice(3,9).map(r=>r.trim().slice(2)).join('\n');
    const ordered='# (kbar) XX YY ZZ XY YZ ZX\n'+clean;
    assert.deepEqual(m.matrixElastic(ordered,{unit:'kbar',order:'voigt'}).matrix,C);
    assert.deepEqual(m.matrixElastic('Elastic stiffness in GPa\n'+table,opts).matrix,C);
    for(const s of ['# eV/A^3\n','# N/m\n','# kPa\n'])assert.throws(()=>m.matrixElastic(s+table,opts),{problem:'elasticUnit'});
    assert.throws(()=>m.matrixElastic(ordered.replace('ZX','XX'),{unit:'kbar',order:'voigt'}),{problem:'elasticOrder'});
    assert.throws(()=>m.matrixElastic('# XX YY ZZ YZ ZX XY\n'+ordered,{unit:'kbar',order:'voigt'}),{problem:'elasticOrder'});
    const partial=await read(elasticText()+elasticText(C,'SYMMETRIZED'));
    assert.equal(partial.blocks[partial.selected].kind,'symmetrized');
});
test('Isotropic solid gives invariant E, G, ν, β and Kelvin shear eigenvalues 2G',()=>{
    const isotropic=C.map((r,i)=>r.map((_,j)=>i===j?i<3?160:50:i<3&&j<3?60:0));
    const a=m.elasticProperties(isotropic);assert.equal(a.state,'positive');
    close(a.anisotropy,0);close(a.values[0],100);close(a.values.at(-1),280);
    for(const scheme of [a.voigt,a.reuss,a.hill]){
        close(scheme.K,280/3);close(scheme.G,50);close(scheme.E,100*1.27272727272727);close(scheme.nu,3/11);
    }
    for(const p of [m.directionElastic(a.S,[2,-3,4],[3,2,0]),...m.elasticSections(a.S).flat()]){
        close(p.E,a.hill.E);close(p.nu,3/11);close(p.G,50);close(p.beta,1000/280);
    }
    for(const axis of [[0,0,0],[0,1,0],[0,NaN,1]])assert.throws(()=>m.directionElastic(a.S,axis,[0,1,0]),{problem:'elasticVector'});
});
test('Anisotropic compliance inverts C and directional shear maps to C66, C55, C44',()=>{
    const {S,voigt,reuss}=m.elasticProperties(C);
    assert.ok(voigt.K>reuss.K&&voigt.G>reuss.G);
    for(let i=0;i<6;i++)for(let j=0;j<6;j++)close(C[i].reduce((s,c,k)=>s+c*S[k][j],0),+(i===j));
    const paths=m.elasticSections(S);
    for(const [i,expected] of [65,50,45].entries()){
        close(paths[i][0].G,expected);close(paths[i][180].G,expected);
    }
    close(paths[0][0].E,1/S[0][0]);close(paths[0][90].E,1/S[1][1]);
    close(paths[0][0].nu,-S[0][1]/S[0][0]);
});
test('No polycrystalline numbers for an unstable, nearly singular or asymmetric stiffness',()=>{
    for(const [value,expected] of [[-5,'negative'],[1e-12,'singular'],[0,'singular']]){
        const B=C.map(r=>[...r]);B[5][5]=value;
        const result=m.elasticProperties(B);assert.equal(result.state,expected);assert.equal(result.S,undefined);
    }
    const B=C.map(r=>[...r]);B[1][2]=100;
    assert.equal(m.elasticProperties(B).state,'asymmetric');
    B[1][2]=60.1;close(m.elasticProperties(B).C[1][2],60.05);
});
test('Each elastic DAT identifies the selected block and uses one header per data column',async()=>{
    const x=await read(elasticText()),block=x.blocks[0],paths=m.elasticSections(block.result.S);
    for(const key of ['raw','stiffness','summary','compliance','angles','point']){
        const data=m.elasticDat('OUTCAR',block,key,paths,paths[0][0]);
        assert.match(data,/Run 1 .*total.*line 1.*kbar/);
        const lines=data.trim().split('\n'),header=lines.filter(s=>s.startsWith('#')).at(-1);
        const values=lines.filter(s=>!s.startsWith('#'));
        if(key==='angles')assert.equal(values.length,181);
        assert.ok(values.every(s=>s.split('\t').length===header.split('\t').length&&!s.includes('NaN')));
    }
});
