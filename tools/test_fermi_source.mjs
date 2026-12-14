import test from 'node:test';
import assert from 'node:assert/strict';
import {parseElectronicSource} from '../web/structure/vasp-electronic.mjs';
import {nativeElectronic} from '../web/structure/native-electronic.mjs';
import fixture from './native-fixtures.cjs';

// Synthetic OUTCAR excerpts; this parser reads the final explicit Fermi
// record, not the ionic convergence state or all other output fields.
const head='vasp.5.4.4\nIBRION = -1\n E-fermi : 0.9500 XC(G=0): -0.5\n --- Iteration 1( 2) ---\n';
async function read(text) {
    const bytes=Buffer.from(text);
    return parseElectronicSource('fermi',{size:bytes.length,read:async(o,n)=>bytes.subarray(o,o+n)});
}

test('a damaged latest OUTCAR Fermi record must not revive an earlier reference',async()=>{
    for (const suffix of ['E-fermi : ******** XC(G=0): -0.5',' E-fermi : ', 'Fermi energy: .2E-',
        'E-fermi: NaN','E-fermi: Infinity','Fermi energy: -1.2D+999',' E-fermi : 1.25??']) {
        const data=await read(head+suffix);
        assert.equal(data.fermi,undefined,suffix);
        assert.equal(data.line,5,suffix);
    }
});

test('the last valid record wins, including zero, D exponents and a repaired tail; new runs reset provenance',async()=>{
    assert.deepEqual(await read(head+' E-fermi : ********\n Fermi energy : -1.25D+00 eV\n'),
        {fermi:-1.25,mode:-1,line:6});
    assert.deepEqual(await read(head+' E-fermi : 0'),{fermi:0,mode:-1,line:5});
    assert.deepEqual(await read(head+' Other record: text mentioning E-fermi : ***'),
        {fermi:.95,mode:-1,line:3});
    assert.deepEqual(await read(head+'vasp.6.4.2\n'),{fermi:undefined,mode:undefined,line:undefined});
});

test('native electronic analysis also rejects an invalid OUTCAR instead of shifting to the earlier line',async()=>{
    const params={task:'bands',eigenval:'EIGENVAL',poscar:'POSCAR.elec',kpoints:'KPOINTS',incar:'INCAR',
        reference:'outcar',refOutcar:'OUTCAR'};
    const run=out=>nativeElectronic(params,{text:n=>n==='OUTCAR'?out:fixture.electrons[n],progress:()=>{}});
    await assert.rejects(run(head+' E-fermi : ********\n'),/fermi/);
    const valid=await run(head+' E-fermi : 1.25\n');
    assert.equal(valid.fermi,1.25);
    assert.equal(valid.refName,'OUTCAR #5');
});
