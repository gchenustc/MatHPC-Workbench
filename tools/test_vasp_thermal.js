import test from 'node:test';
import assert from 'node:assert/strict';
import {parseVaspFrequencies as read,gasFromPoscar,vaspThermal as solve,thermalDat} from '../web/structure/vasp-thermal.mjs';
import {showVaspThermal} from '../web/structure/vasp-thermal-view.mjs';

const close=(a,b,eps=1e-10)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
const temperature=298.15,kB=8.617333262145179e-5;
const gas={temperature,pressure:1,atoms:2,model:'linear',mass:28.0101,moments:'8.73',sigma:1,multiplicity:1,reviewed:true};
const co=read('2143');
const poscar=(spec,coords)=>['Synthetic',1,'10 0 0','0 10 0','0 0 10',spec,'Cartesian',...coords].join('\n');
const block='Synthetic OUTCAR\n1 f  =   64.24 THz   403.69 2PiTHz    2143.0 cm-1   265.7 meV\n'+
    '      X Y Z dx dy dz\n2 f/i=   0.12 THz   0.75 2PiTHz     4.0 cm-1     0.5 meV\n';

test('OUTCAR mode sign, cm-1 column and repeated/partial sequences',()=>{
    assert.equal(typeof showVaspThermal,'function');
    assert.deepEqual(read(block),[...co,{id:2,frequency:-4,imaginary:true}]);
    assert.throws(()=>read(block+block),/sequence/);
    assert.throws(()=>read(block.replace('2 f/i','3 f/i')),/sequence/);
    assert.throws(()=>read(block.replace('4.0 cm-1','**** cm-1')),/frequency/);
    for(const s of ['','42 error 55','1 f = 5 meV','5 THz','1e999','NaN','1 '.repeat(3001)])assert.throws(()=>read(s));
    assert.deepEqual(read('1.0D+2, -15; 0').map(x=>x.frequency),[100,-15,0]);
});

test('single adsorbate harmonic unit check, 501 tutorial numerical benchmark',()=>{
    // https://vaspkit.com/tutorials.html (printed output rounded to six decimals)
    const result=solve(read('363.746154 361.160834 358.637024'),{temperature});
    close(result.zpe,.067171,1e-6);
    close(result.H,.095670,1e-6);
    close(result.G,.052342,1e-6);
    close(result.SJmol,14.021,.001);
    close(result.H,result.U);
    close(result.G,result.H-temperature*result.S);
    assert.ok(!result.gas&&!result.pV&&!result.sElec);
    const cold=solve(co,{temperature:.1});
    close(cold.G,cold.zpe);close(cold.S,0);
});

test('no implicit exclusion, no imaginary magnitude substitution, explicit low-mode floor',()=>{
    const modes=read('20 -10 0 500');
    assert.throws(()=>solve(modes,{temperature,reviewed:true}),/imaginary/);
    assert.throws(()=>solve(modes,{temperature,excluded:[2,3]}),/review/);
    assert.throws(()=>solve(modes,{temperature,excluded:[1,2,3,4],reviewed:true}),/empty/);
    assert.throws(()=>solve(modes,{temperature,excluded:[2,3,5],reviewed:true}),/sequence/);
    const options={temperature,excluded:[2,3],reviewed:true};
    const raw=solve(modes,options),floor=solve(modes,{...options,floor50:true});
    assert.equal(raw.records[0].used,20);
    assert.equal(floor.records[0].used,50);
    assert.ok(raw.S>floor.S&&raw.zpe<floor.zpe);
    assert.match(thermalDat(floor),/1\t20\t50\tfloored\n2\t-10\tNA\texcluded/);
    assert.throws(()=>solve(read('20'),{temperature}),/review/);
});

test('synthetic CO RRHO at 1 bar and standard-pressure dependence',()=>{
    // NIST CO, S° 197.66 J mol^-1 K^-1. https://webbook.nist.gov/cgi/cbook.cgi?ID=C630080&Mask=1
    const r=solve(co,gas);
    close(r.zpe,.132849,1e-6);close(r.SJmol,197.66,.1);
    close(r.H-r.U,temperature*kB);close(r.H-r.zpe-r.vibration,3.5*kB*temperature);
    close(solve(co,{...gas,pressure:10}).G-r.G,kB*temperature*Math.log(10));
    close(solve(co,{...gas,sigma:2}).S-r.S,-kB*Math.log(2));
    close(solve(co,{...gas,multiplicity:3}).S-r.S,kB*Math.log(3));
    assert.throws(()=>solve(co,{...gas,reviewed:false}),/review/);
    assert.throws(()=>solve(read('2143 100'),gas),/count/);
    const r2=solve(read(block),{...gas,excluded:[2]});
    close(r2.G,r.G);assert.doesNotMatch(thermalDat(r2),/Synthetic OUTCAR/);
});

test('principal moments are about COM; rotated linear gas and bent water',()=>{
    const g=gasFromPoscar(poscar('C O\n1 1',['5 5 5','5.8 5.8 5']));
    assert.equal(g.model,'linear');close(g.mass,28.01);
    close(g.moments[0],12.011*15.999/28.01*1.28);
    const w=gasFromPoscar(poscar('O H\n1 2',['0 0 0','0.9572 0 0','-0.239987 0.926627 0']));
    assert.equal(w.model,'nonlinear');close(w.moments[2],w.moments[0]+w.moments[1]);
    const r=solve(read('1595 3657 3756'),{...gas,...w,sigma:2});
    close(r.rotation,1.5*kB*temperature);
    close(r.SJmol,188.65,.1);
    assert.throws(()=>gasFromPoscar(poscar('C O\n1 1',['0 0 0','0 0 0'])),/geometry/);
    assert.throws(()=>gasFromPoscar(poscar('C O\n1 1',['0 0 0 F T T','1 0 0 T T T']).replace('Cartesian','Selective dynamics\nCartesian')),/geometry/);
});

test('reject incompatible geometry, invalid parameters or nonfinite values',()=>{
    for(const entry of [{temperature:0},{temperature:'Infinity'},{mass:-1},{atoms:1},{multiplicity:0},
        {sigma:1.2},{pressure:0},{mass:'abc'},{moments:'9 8'},{moments:'0'},{floor50:true},{model:'unknown'}])
        assert.throws(()=>solve(co,{...gas,...entry}));
    assert.throws(()=>solve(read('500 600 700'),{...gas,atoms:3,model:'nonlinear',moments:'1 2 10'}),/moments/);
});
