'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const core=import('../web/structure/phonon-data.mjs');
const {lattice,recip,dos,data,outcar}=require('./phonon-fixtures.cjs');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,JSON.stringify([a,b]));
test('Phonopy segments keep path breaks, near-zero negatives, and named endpoints distinct',async()=>{
    const {parsePhonopy,inspectModes,phononSpectrum,phononModesDat}=await core;
    const d=parsePhonopy(data());assert.equal(d.qs.length,51);
    assert.deepEqual(d.ticks.map(t=>t.label),['Γ','X','M|R','Γ']);
    assert.deepEqual(d.gaps,[17,34]);assert.equal(d.qs.at(-1).x,3);
    const stats=inspectModes(d,.1);assert.ok(stats.small>=2);
    assert.ok(stats.minimum.frequency<-.9 && stats.affected>1 && stats.gamma===0);
    assert.equal(inspectModes(d,2).imaginary.length,0);
    assert.equal(phononModesDat(d).trim().split('\n').length,308);
    assert.equal(phononModesDat(d,{onlyFlagged:true}).trim().split('\n').length,stats.imaginary.length+2);
    const p=phononSpectrum(d);assert.equal(p.curves[0].gaps[17],1);assert.equal(p.curves[0].gaps[18],0);
    assert.equal(phononSpectrum(parsePhonopy(data({bands:false}))).curves[0].pointsOnly,true);
});
test('phonon plots retain the displayed frequency unit and distinguish path coordinates from indices',async()=>{
    const {parsePhonopy,parseVaspPhonon,phononSpectrum}=await core;
    const band=parsePhonopy(data()),mesh=parsePhonopy(data({bands:false})),gamma=parseVaspPhonon(outcar(false));
    for(const [unit,factor] of [['THz',1],['cm⁻¹',1e10/299792458],['meV',4.135667696923859]]){
        for(const d of [band,mesh,gamma]){
            const {curves}=phononSpectrum(d,{unit,scale:.5});
            assert.ok(curves.every(c=>c.unit===unit&&c.xUnit===(d===band?undefined:'index')));
            close(curves[0].y[0],d.qs[0].modes[0].frequency*factor*.5);
        }
    }
});
test('Mode animation uses complex phase of the full atomic position, common scale and physical mass ratios',async()=>{
    const {parsePhonopy,makePhononMode}=await core;
    const d=parsePhonopy(data());
    const mode=makePhononMode(d,16,0,[2,1,1]);
    assert.equal(mode.commensurate,true);assert.equal(mode.frame().atoms.length,4);
    assert.deepEqual(mode.frame().cell[0],[8,0,0]);
    const x=phase=>mode.frame(phase,1).atoms.map(a=>a.position[0]);
    close(x(0)[0],1);close(x(0)[1],2);close(x(0)[2],3);close(x(0)[3],6);
    close(x(Math.PI/2)[1],2.5);close(x(Math.PI/2)[3],5.5);
    close(makePhononMode(d,16,3).frame(0,1).atoms[1].position[0],1.5);
    assert.equal(makePhononMode(d,16,3).commensurate,false);
    assert.match(mode.dat(),/primitive_site/);
    assert.throws(()=>makePhononMode(d,1,0,[1,0,1]),/replicas/);
});
test('Missing cell or eigenvectors disables animation. Companion primitive must match the reciprocal cell',async()=>{
    const {parsePhonopy,phononGeometry,attachPhononGeometry,makePhononMode}=await core;
    const x=parsePhonopy(data({points:false,bands:false}));
    assert.throws(()=>makePhononMode(x,0,0),/noGeometry/);
    const cell='primitive_cell:\n'+lattice.split('\n').map(a=>'  '+a).join('\n')+'\nunit_cell:\nnot: used\n';
    const host=phononGeometry(cell);
    assert.equal(attachPhononGeometry(x,host).natom,2);
    assert.throws(()=>attachPhononGeometry(x,phononGeometry(cell.replace('4,0,0','6,0,0'))),/cellMismatch/);
    assert.throws(()=>makePhononMode(parsePhonopy(data({vectors:false})),1,1),/noVectors/);
    assert.throws(()=>parsePhonopy(data().replace(recip,recip.replace('.25','.45'))),/cellMismatch/);
});
test('VASP dynamical matrix blocks distinguish f/i and vectors already divided by sqrt(mass)',async()=>{
    const {parseVaspPhonon,makePhononMode}=await core;
    for(const scaled of [false,true]){
        const d=parseVaspPhonon(outcar(scaled));
        assert.equal(d.massScaled,scaled);assert.equal(d.qs[0].modes[5].frequency,-1);
        close(makePhononMode(d,0,5).frame(0,1).atoms[1].position[0],2.5);
    }
    assert.throws(()=>parseVaspPhonon(outcar()+outcar()),/multiple/);
    assert.throws(()=>parseVaspPhonon(outcar().trimEnd().split('\n').slice(0,-1).join('\n')),/truncated/);
    assert.throws(()=>parseVaspPhonon('vasp.5.4.4\n NIONS = 1\n'),/noVasp/);
});
test('DOS frequency conversion preserves its integral. Malformed and incomplete input fails closed',async()=>{
    const {parsePhononDos,phononDosDat,parsePhonopy}=await core;
    assert.equal(parsePhononDos(dos()).x.length,221);
    const d=parsePhononDos('0 1 4\n1 3 2\n');
    const row=phononDosDat(d,'meV').trimEnd().split('\n')[2].split('\t').map(Number);
    close(row[0]*row[1],3);close(row[0]*row[2],2);
    for(const s of ['0 0\n0 1','0 2\n1 NaN','a\nb','0 0 0\n1 1'])assert.throws(()=>parsePhononDos(s));
    for(const s of [data().replace('nqpoint: 51','nqpoint: 50'),data()+data(),data().replace('frequency:','frequency: bad'),
        data().replace('    eigenvector:',''),data().trimEnd().split('\n').slice(0,-1).join('\n'),data().replace('- 17','- 19')])
        assert.throws(()=>parsePhonopy(s));
});
