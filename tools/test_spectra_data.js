'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const f=require('./spectra-fixtures.cjs');
const read=n=>import('../web/structure/'+n+'.mjs');
const data=read('cohp-data'),thermal=read('thermal-results'),core=read('spectra-core'),vk=read('vaspkit-data'),geo=read('spectra-geometry');
const rows=s=>s.trim().split('\n').filter(r=>r&&!r.startsWith('#')).map(r=>r.split('\t'));
test('File dispatch is case-insensitive, including .gz, with no false positives for native Phonopy, VASP and CP2K names',async()=>{
    const {resultType:r,resultFamily:q}=await core;
    for(const file of ['TDOS.dat','itdos.dat.gz','BAND_REFORMATTED.dat','PBAND_Fe_UP.dat.gz','pDos_SUM.dat','KLABELS'])assert.equal(q('/case/'+file),'vaspkit');
    for(const file of ['COHPCAR.lobster.gz','ICOHPLIST.lobster','lobsterout'])assert.equal(q(file),'cohp');
    for(const file of ['thermal_properties.yaml-0','thermal_properties.yaml--4.gz','thermal_properties-0.yaml'])assert.equal(r(file),'thermal');
    for(const file of ['band.yaml','total_dos.dat','DOSCAR','vasp.log','COOPCAR.lobster','pdos.pdos','x.dat','band.dat.bak'])assert.equal(q(file),'');
    assert.equal(q('Cp-temperature_polyfit.dat'),'thermal');
});
test('Thermodynamics checks missing modes, T monotonicity, units, heat capacity and independent U=F+TS',async()=>{
    const {parseThermal}=await thermal;
    const d=parseThermal(f.thermal);
    assert.deepEqual(d.channels.map(c=>c.id),['F','S','Cv','U']);
    assert.equal(d.T.length,51);assert.deepEqual(d.warnings,['excluded']);assert.ok(d.maxResidual<.000001);
    assert.ok(parseThermal(f.thermal.replace('energy:        10','energy:        10').replace('  energy: 10\n','  energy: 100\n')).warnings.includes('identity'));
    for(const [s,e] of [[f.thermal.replace('20\n  free','0\n  free'),/temperature/],[f.thermal.replace('kJ/mol','Arbitrary'),/unit/],
        [f.thermal.replace('  energy: 10\n',''),/truncated/],[f.thermal+'\n'+f.thermal,/duplicate/],
        [f.thermal.replace('temperature: 0','temperature: .NaN'),/numeric/],[f.thermal.replace('2998','3001'),/modeCount/]])assert.throws(()=>parseThermal(s),e);
    const sparse=parseThermal('thermal_properties:\n- temperature: 1D+02\n  free_energy: 3.2');
    assert.deepEqual(sparse.warnings,['assumedUnits']);assert.equal(sparse.channels.length,1);assert.equal(sparse.T[0],100);
});
test('ZPE is not added twice. Normalization applies to extensive values and keeps original arrays intact',async()=>{
    const {parseThermal,thermalScale,thermalDat,nearestTemperature}=await thermal;
    const raw=parseThermal(f.thermal),d=thermalScale(raw,{basis:'atom',ev:true});
    assert.ok(Math.abs(d.zpe.values[0]-.0518213483)<1e-8);assert.equal(d.channels[0].values[0],d.zpe.values[0]);
    assert.equal(d.channels[1].values[5],raw.channels[1].values[5]/2);assert.equal(raw.channels[0].values[0],10);
    assert.equal(nearestTemperature(d.T,11),1);assert.equal(nearestTemperature(d.T,-14),0);assert.equal(nearestTemperature(d.T,8000),50);
    assert.throws(()=>thermalScale(raw,{basis:'formula',formulaUnits:3}),/normalization/);
    const out=thermalDat([{name:'test\nfoo',data:d}]);assert.equal(rows(out).length,d.T.length);
    assert.match(out,/basis=atom/);assert.match(out,/eV\/atom/);
});
test('QHA tables retain units, positive volume, monotone T and exact series alignment',async()=>{
    const {parseQha,thermalScale,thermalDat}=await thermal;
    const a=thermalScale(parseQha('0 -3\n300 -4','gibbs-temperature.dat'));
    const b=thermalScale(parseQha('0 0\n300 50','Cp-temperature.dat'));
    assert.equal(b.channels[0].id,'Cp');assert.equal(a.channels[0].unit,'eV/cell');
    assert.deepEqual(rows(thermalDat([{name:'G',data:a},{name:'Cp',data:b}])),[['0','-3','0'],['300','-4','50']]);
    assert.throws(()=>thermalScale(b,{basis:'atom'}),/normalization/);
    b.T[1]=301;assert.throws(()=>thermalDat([{name:'G',data:a},{name:'Cp',data:b}]),/tempGrid/);
    assert.throws(()=>parseQha('0 -2','volume-temperature.dat'),/volume/);
    assert.throws(()=>parseQha('0 0\n0 1','thermal_expansion.dat'),/temperature/);
});
test('LOBSTER checks independent spins, orbital totals, zero energy and raw signed ICOHP',async()=>{
    const {parseIcohp,parseCohp,combineCohp,cohpSeries,bondDat,curveDat}=await data;
    const list=parseIcohp(f.list),d=await parseCohp(gzipSync(f.cohp));
    const m=combineCohp(list,d);
    assert.equal(m.items.length,3);assert.equal(m.spins,2);assert.equal(m.compared,6);assert.equal(m.residual,0);
    assert.deepEqual(m.items[1].shift,[-1,0,0]);assert.equal(m.items[0].ico,-2);
    assert.equal(m.items[0].orbitals[0].orbital,'2p_x → 2s');
    assert.equal(m.items[1].orbitals[0].index,4);
    assert.equal(cohpSeries(d,1)[0].y[2],.36);assert.equal(cohpSeries(d,1,{quantity:'integral'})[0].y[2],-2);
    assert.equal(cohpSeries(d,1,{spin:'both'}).length,2);assert.equal(d.fermi,2.2);assert.equal(d.x[2],0);
    assert.deepEqual(rows(bondDat(m.items))[1].slice(5,9),['-1','0','0','1.5']);
    assert.equal(rows(curveDat(d,[{index:1,label:'B11'}]))[2].at(-1),'-2');
    assert.equal(combineCohp(null,d).items[0].ico,-2);
});
test('Separate spin blocks are matched by label, not line number. Six-column legacy counts do not create fake cell images',async()=>{
    const {parseIcohp,checkBondGeometry}=await data;
    const s='COHP# atomMU atomNU distance translation ICOHP (at) eF for spin ';
    const d=parseIcohp(s+'1\n2 N2 N1 2 0 1 0 -.5\n1 N1 N2 1 0 0 0 -.3\n'+s+'2\n1 N1 N2 1 0 0 0 -.1\n2 N2 N1 2 0 1 0 -.25');
    assert.equal(d.spins,2);assert.equal(d.items[0].ico,-.75);
    const legacy=parseIcohp(s+'1\n1 N1 N2 1.5 -.75 2');
    assert.equal(legacy.items[0].multiplicity,2);assert.equal(legacy.items[0].shift,null);
    assert.throws(()=>checkBondGeometry(({}),legacy.items),/geometry/);
    assert.throws(()=>parseIcohp(s+'1\n1 N1 N2 1 0 0 0 -.3\n'+s+'2\n1 N1 N2 1 1 0 0 -.3'),/spin/);
});
test('Pair matching refuses disagreeing sources, truncated records and pasted mixed tables',async()=>{
    const {parseIcohp,parseCohp,combineCohp}=await data,d=await parseCohp(f.cohp);
    assert.throws(()=>combineCohp(parseIcohp(f.list.replace('-1.1','-1.2')),d),/fermiMismatch/);
    assert.throws(()=>combineCohp(parseIcohp(f.list.replace('20 N1 N1','20 N2 N1')),d),/pairFiles/);
    assert.throws(()=>parseIcohp(f.list+'\n11 N1 N2 1.5 0 0 0 -.1 -.9'),/duplicate/);
    for(const [s,e] of [[f.cohp.split('\n').slice(0,-1).join('\n'),/truncated/],[f.cohp+'\n'+f.cohp,/trailing/],
        [f.cohp.replace('pCOHP','pCOOP'),/cohpType/],[f.cohp.replace('6 2 5','6 2 6'),/truncated/],
        [f.cohp.replace('-1.10000','***'),/numeric/],[f.cohp.replace('N1[2p_x]','N2[2p_x]'),/cohpOrbital/]])await assert.rejects(()=>parseCohp(s),e);
    const nonZero=await parseCohp(f.cohp.replace('\n0 ','\n0.02 '));
    assert.equal(combineCohp(null,nonZero).items[0].ico,undefined);
});
test('Selective matrix loads respect column mapping, skip no malformed records and report compressed-file errors',async()=>{
    const {parseCohp,cohpSeries}=await data;
    const d=await parseCohp(gzipSync(f.cohp),{only:[4]});
    assert.equal(d.arrays.length,1);assert.equal(cohpSeries(d,4,{quantity:'integral',spin:'down'})[0].y[2],-.2);
    assert.throws(()=>cohpSeries(d,1),/missingCurve/);
    await assert.rejects(()=>parseCohp(gzipSync(f.cohp).slice(0,-3)),/gzip/);
    await assert.rejects(()=>parseCohp(f.cohp,{only:[19]}),/pairFiles/);
    const {decodeText}=await read('spectra-text');
    await assert.rejects(()=>decodeText(gzipSync('a'.repeat(100000)),4096),/size/);
});
test('Spilling categories are not interchanged, and quality evidence cannot be spliced',async()=>{
    const {parseLobsterout}=await data;
    const q=parseLobsterout(f.log);assert.equal(q.version,'5.1.0');assert.equal(q.channels[0].abs_charge,1.6);
    assert.equal(q.channels[1].abs_total,4.2);assert.equal(q.finished,true);
    assert.throws(()=>parseLobsterout(f.log+'\n'+f.log),/duplicate/);
});
test('Equal length N–N neighbours keep their specified translations, including reversed and self-image bonds',async()=>{
    const {readResultGeometry,cohpScene,sameGeometry,matchBond}=await geo;
    const {parseIcohp,checkBondGeometry,filterCohp}=await data;
    const frame=readResultGeometry(f.atoms,'POSCAR'),m=parseIcohp(f.list),copy=structuredClone(frame);
    const byBond=checkBondGeometry(frame,m.items);
    assert.equal(byBond.size,3);assert.equal(matchBond(m.items,{i:1,j:0,shift:[1,0,0]}).id,17);
    const view=cohpScene(frame,m.items,17);assert.deepEqual(view.frame.atoms[2].position,[-1.5,0,0]);
    assert.equal(view.owners[3],0);assert.equal(view.options.selectedBond.resultId,17);
    assert.equal(filterCohp(m.items,{max:1.5,order:'ico'})[0].id,17);assert.deepEqual(copy,frame);
    copy.atoms[0].position[0]+=3;assert.equal(sameGeometry(frame,copy),false);
    assert.throws(()=>checkBondGeometry(copy,m.items),/bondDistance/);
    copy.atoms[0].element='Si';assert.throws(()=>checkBondGeometry(copy,m.items),/siteOrder/);
});
test('Wide, segmented, spin and projected VASPKIT bands keep repeated path endpoints and reversed blocks',async()=>{
    const {parseVaspkit,bandSelection,bandDat,parseKlabels,verifyKlabels}=await vk;
    const a=parseVaspkit(f.projected,'PBAND_A1.dat'),b=parseVaspkit(f.wide,'BAND_REFORMATTED.dat');
    const c=parseVaspkit(f.spinBand,'BAND.dat');
    assert.equal(a.nb,b.nb);assert.equal(c.bands.length,4);assert.equal(c.bands[1].spin,'down');
    assert.equal(a.bands[0].gaps[21],1);
    for(const [i,s] of a.bands.entries())assert.deepEqual(s.energy,i%2?b.bands[i].energy.slice().reverse():b.bands[i].energy);
    const subset=bandSelection(a,{from:1,to:1,orbitals:[0,1]});
    assert.ok(Math.abs(subset[0].weight[0]-.49)<1e-8);
    const out=rows(bandDat(subset,2,[],[{label:'s',index:0},{label:'py',index:1}]));
    assert.equal(out[21][2],'2');assert.equal(out[0].length,9);
    assert.deepEqual(verifyKlabels(a,parseKlabels(f.klabels)).map(v=>v.label),['Γ','X|L','Γ']);
    assert.throws(()=>verifyKlabels(a,parseKlabels(f.klabels.replace('GAMMA 2','GAMMA 3'))),/labelRange/);
});
test('VASPKIT rejects mixed headers, truncated strips, out-of-order DOS and duplicate band labels',async()=>{
    const {parseVaspkit}=await vk;
    for(const [s,e] of [[f.projected.replace('# Band-Index 2','# Band-Index 1'),/duplicate/],
        [f.projected+'\n#K-Path Energy tot',/headerChange/],[f.projected.replace('42 5','43 5'),/truncated/],
        [f.projected.slice(0,f.projected.lastIndexOf('\n')),/truncated/]])assert.throws(()=>parseVaspkit(s,'PBAND_A1.dat'),e);
    assert.throws(()=>parseVaspkit('0 -1\n1 0\n0 2','TDOS.dat'),/energyGrid/);
});
test('Relative energies never shift twice, and mirrored spin DOS preserves original values in DAT',async()=>{
    const {parseVaspkit,dosSelection,referenceShift,dosDat}=await vk;
    const d=parseVaspkit(f.dos,'TDOS.dat');
    assert.equal(referenceShift('relative',5),0);assert.equal(referenceShift('absolute',5),5);
    assert.throws(()=>referenceShift('absolute',NaN),/fermi/);
    const a=dosSelection(d,{style:'mirror'});assert.equal(a[1].spin,'down');
    assert.equal(a[1].y[0],-a[1].raw[0]);assert.ok(a[1].raw[0]>0);
    const out=rows(dosDat(d.x,a,2));assert.equal(out[0][1],'-8');assert.equal(out[0][5],'-'+out[0][4]);
    assert.deepEqual(dosSelection(parseVaspkit('#Energy s py\n-1 1 2\n0 3 4','PDOS_N_UP.dat'),{sum:true})[0].y,Float64Array.of(3,7));
});
test('A comparison keeps its own energy convention even when both numerical offsets are zero',async()=>{
    const {spectrumReference:ref,parseVaspkit,dosSelection,dosDat}=await vk;
    const main=ref('absolute',0),b=ref('relative',23,main);
    assert.equal(main.note,'Reference: absolute | shift_eV=0');
    assert.equal(b.note,'Reference: relative | shift_eV=0');
    assert.equal(ref('same',NaN,main),main);
    assert.equal(ref('same',NaN,ref('unknown')).mode,'unknown');
    assert.throws(()=>ref('relative',0,ref('unknown')),/fermi/);
    for(const value of [Infinity,NaN,undefined,null])assert.throws(()=>ref('absolute',value,main),/fermi/);
    assert.throws(()=>ref('same',0),/fermi/);
    const source=parseVaspkit(f.dos,'TDOS.dat'),negative=ref('absolute',-2.5,main);
    assert.equal(source.dosUnit,undefined);
    const dat=dosDat(source.x,dosSelection(source),negative.shift,[negative.note]);
    assert.match(dat,/Reference: absolute \| shift_eV=-2\.5/);
    assert.deepEqual(rows(dat)[0].slice(0,2),['-6','-3.5']);
    assert.equal(source.x[0],-6);
});
test('Atomic and elemental filenames map to separate selections, and a sum does not invent atom weights',async()=>{
    const {projectionSites,vaspkitProjection}=await vk;
    const {readResultGeometry}=await geo;
    const frame=readResultGeometry(f.atoms,'POSCAR');
    assert.deepEqual([...projectionSites(frame,vaspkitProjection('PBAND_A2_UP.dat'))],[1]);
    assert.deepEqual([...projectionSites(frame,vaspkitProjection('PDOS_N_DW.dat.gz'))],[0,1]);
    assert.equal(vaspkitProjection('PBAND_SUM.dat'),null);
    assert.throws(()=>projectionSites(frame,{site:3}),/siteOrder/);
    assert.throws(()=>projectionSites(frame,{element:'O'}),/siteOrder/);
});

test('compact bands only when their files and energy references match',async()=>{
    const {spectraFigure}=await read('spectra-figure');
    const source={file:'band.dat',axis:'y',mode:'absolute',shift:0};
    const refs=[source,{...source},{...source,file:'other.dat'},{...source,shift:3},{...source,mode:'relative'},undefined];
    const curves=refs.map(energyReference=>({label:'up',x:[0,1],y:[-1,2],unit:'eV',band:true,energyReference}));
    const bands=spectraFigure({curves}).curves;
    assert.deepEqual(bands.map(c=>c.energyReference),refs.slice(1));
    assert.deepEqual([...bands[0].gaps],[0,0,1,0]);
});
test('band compaction keeps declared axis units and separates incompatible or unknown sources',async()=>{
    const {spectraFigure}=await read('spectra-figure');
    const {plotArchive,readPlotArchive}=await read('plot-package');
    const band=(xUnit,unit)=>({label:'A',band:true,x:[0,1],y:[1,2],xUnit,unit});
    const input=[band('Å⁻¹','eV'),band('Å⁻¹','eV'),band('Å⁻¹','meV'),band('index','eV'),band(undefined,'eV'),band(),band()];
    const model=spectraFigure({curves:input});
    const saved=await readPlotArchive(new Uint8Array(await (await plotArchive(model,{})).arrayBuffer()));
    for(const {curves} of [model,saved.model]){
        assert.deepEqual(curves.map(c=>[c.xUnit||'',c.unit||'']),[['Å⁻¹','eV'],['Å⁻¹','meV'],['index','eV'],['','eV'],['','']]);
        for(const index of [0,4]){
            assert.deepEqual([...curves[index].gaps],[0,0,1,0]);
            assert.deepEqual([...curves[index].y],[1,2,1,2]);
        }
    }
});
test('Plot studio preserves scatter, weighted bands, reciprocal labels and Fermi zero across a package round trip',async()=>{
    const {spectraFigure}=await read('spectra-figure');
    const {publicationSvg}=await read('publication-plot');
    const {plotArchive,readPlotArchive}=await read('plot-package');
    const band=i=>({band:true,label:'N ↑',x:[0,1,1,2],y:[i,i+.1,i+.2,i+.3],gaps:[0,0,1,0],radii:[2,4,0,3],markers:true});
    const model=spectraFigure({curves:Array.from({length:85},(_,i)=>band(i)),xTicks:['Γ','X|L','Γ'].map((label,value)=>({label,value})),hlines:[{value:0}]});
    assert.equal(model.curves.length,1);assert.deepEqual([...model.curves[0].gaps.slice(0,8)],[0,0,1,0,1,0,1,0]);
    const svg=publicationSvg(model);
    assert.match(svg,/X\|L/);assert.match(svg,/7 6/);assert.equal(svg.match(/<circle /g).length,3*85+1);
    const bytes=new Uint8Array(await (await plotArchive(model,{})).arrayBuffer());
    const copy=await readPlotArchive(bytes);assert.equal(publicationSvg(copy.model,copy.settings),svg);
    assert.deepEqual(new Uint8Array(await (await plotArchive(copy.model,copy.settings)).arrayBuffer()),bytes);
    const scatter=spectraFigure({curves:[{label:'ICOHP',x:[1.5,1.5,2.0],y:[-1,-2,1],pointsOnly:true}]});
    const saved=await readPlotArchive(new Uint8Array(await (await plotArchive(scatter,{})).arrayBuffer()));
    const clean=publicationSvg(saved.model).split('<g clip-path="url(#plot)">')[1].split('</g>')[0];
    assert.doesNotMatch(clean,/<path/);assert.equal(clean.match(/<circle /g).length,3);
    assert.throws(()=>spectraFigure({curves:[{x:{length:120001},pointsOnly:true}]}),/plotLimit/);
    await assert.rejects(plotArchive({...scatter,axisAnnotations:{hlines:[{value:'a'}]}},{}),/packageInvalid/);
    await assert.rejects(plotArchive({curves:[{x:[1],y:[1],radii:[-4]}]},{}),/packageInvalid/);
});
