const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {writeStructureBatch} = require('../electron/structure-batch.js');

const cell = [[10,0,0],[0,10,0],[0,0,10]];
const asSource = frames => ({count:frames.length,format:'xyz',getFrame:async i => frames[i]});
const atom = (id,element,position) => ({id,element,position});
const frame = (atoms,pbc=[true,true,true]) => ({atoms,cell,pbc,pbcKnown:[true,true,true],units:'angstrom',explicitIds:true});

test('supercell resize preserves only corresponding outside atoms and bonds',async()=>{
    const {createPeriodicVisibility,remapPeriodicOverrides}=await import('../web/structure/periodic-visibility.mjs');
    const {resizeSupercell}=await import('../web/structure/geometry-edit.mjs');
    const base=frame([atom(1,'Si',[.5,2,2]),atom(2,'O',[1.5,2,2])],[true,false,false]);
    const initial=resizeSupercell(base,[[0,2],[0,1],[0,1]],null,base);
    const scene=createPeriodicVisibility();scene.setFrame(initial.frame);
    const bond={i:0,j:1,shift:[0,0,0]};
    scene.set(scene.atom(0,[1,0,0]),'keep');
    scene.set(scene.atom(1,[1,0,0]),'hide');
    scene.set(scene.bond(bond,[1,0,0]),'keep');
    const reduced=resizeSupercell(base,[[0,1],[0,1],[0,1]],initial.expansion,initial.frame);
    const mapped=remapPeriodicOverrides(scene.entries(),initial.frame,reduced.frame,initial.expansion,reduced.expansion,[bond]);
    assert.equal(mapped.rows.length,3);
    assert.deepEqual(mapped.rows.map(row=>row.state),['keep','hide','keep']);
    assert.ok(mapped.rows.every(row=>row.atoms.every(key=>JSON.parse(key).slice(2).join(',')==='2,0,0')));
    const expanded=resizeSupercell(base,[[0,3],[0,1],[0,1]],initial.expansion,initial.frame);
    assert.deepEqual(remapPeriodicOverrides(scene.entries(),initial.frame,expanded.frame,initial.expansion,expanded.expansion),{rows:[],inside:3,unmatched:0});
    const moved={...reduced.frame,atoms:[{...reduced.frame.atoms[0],position:[.7,2,2]},reduced.frame.atoms[1]]};
    const mismatched=remapPeriodicOverrides(scene.entries(),initial.frame,moved,initial.expansion,reduced.expansion,[bond]);
    assert.equal(mismatched.rows.length,1);assert.equal(mismatched.unmatched,2);
});

test('working-copy comparison pairs internal IDs and distinguishes preserved, deleted and replicated sites',async()=>{
    const {compareWorkingCopy}=await import('../web/structure/comparison.mjs');
    const original={...frame([atom(1,'Si',[0,0,0]),atom(2,'O',[1,0,0]),atom(3,'C',[2,0,0])]),explicitIds:false};
    const edited={...original,atoms:[
        {...atom(1,'N',[.1,0,0]),movable:[false,false,false]},atom(6,'N',[9,0,0]),atom(7,'H',[3,0,0])
    ]};
    const {draftChanges,vectors}=compareWorkingCopy({original,frame:edited,replicaIds:new Set(['6']),removedIds:new Set(['2'])});
    assert.equal(vectors.length,1);
    assert.deepEqual([...draftChanges.before.values()],[['deleted'],['absent']]);
    assert.deepEqual([...draftChanges.after.values()],[['element','constraint','moved'],['replica'],['added']]);
});

test('candidate-side projection matches the terminal planes and vacuum of a built slab',async()=>{
    const {buildSlab,slabPlaneFamily,slabCandidateProfile}=await import('../web/structure/surface-builder.mjs');
    const base=frame([atom(1,'Si',[0,0,0]),atom(2,'O',[1,1,3]),atom(3,'O',[4,2,6])]);
    const family=slabPlaneFamily(base,[0,0,2]);
    for (const option of family.options) for (const vacuumSide of ['split','upper','lower']) {
        const settings={indices:[0,0,2],layers:3,vacuum:8,vacuumSide,termination:option.offset};
        const planned=slabCandidateProfile(family,settings),actual=buildSlab(base,settings);
        assert.deepEqual(planned.bottom,actual.bottom);
        assert.deepEqual(planned.top,actual.top);
        assert.equal(planned.planes,actual.planes);
        assert.ok(Math.abs(planned.gap-option.gap)<1e-9);
        assert.ok(Math.abs(planned.lowerGap-actual.lowerGap)<1e-9 && Math.abs(planned.upperGap-actual.upperGap)<1e-9);
    }
});

test('RDF coordination includes sampled centers with no neighbor of the selected species',async()=>{
    const {computeRdf}=await import('../web/structure/rdf.mjs');
    const frames=[frame([atom(1,'Si',[0,0,0])]),frame([atom(1,'Si',[0,0,0]),atom(2,'O',[1,0,0])])];
    for (const mode of ['counts','bulk']) {
        const {series:[row]}=await computeRdf(asSource(frames),{
            start:0,end:1,stride:1,range:3,bins:12,cutoff:2,mode,pairs:[['Si','O']]
        });
        assert.deepEqual(row.distribution,[[0,1],[1,1]]);
        assert.equal(row.average,.5);
        assert.equal(row.integral.at(-1),.5);
        assert.equal(row.samples,mode==='counts' ? 2 : 1);
    }
});

test('large periodic deletion keeps earlier hidden and manually retained atoms through a session round-trip',async () => {
    const {createPeriodicVisibility,visibilityAtomKey}=await import('../web/structure/periodic-visibility.mjs');
    const geometry=frame(Array.from({length:505},(_,i)=>atom(i+1,'Si',[5,5,5])));
    const shift=[1,0,0];
    const visibility=createPeriodicVisibility();
    visibility.setFrame(geometry);
    assert.ok(visibility.set(visibility.atom(0,shift),'keep'));
    for (let i=1;i<geometry.atoms.length;i++) visibility.set(visibility.atom(i,shift),'hide');
    const saved=structuredClone(visibility.entries());
    assert.equal(saved.length,505);
    const restored=createPeriodicVisibility();
    restored.setFrame(geometry); restored.restore(saved);
    const scene=restored.view(false);
    assert.equal(restored.records().keptAtoms,1);
    assert.equal(restored.records().mirrors.size,504);
    assert.equal(scene.keptAtom(0,shift),true);
    assert.equal(scene.atom(1,shift),false);
    assert.equal(scene.atom(504,shift),false);
    const first=restored.records().mirrors.get(visibilityAtomKey(geometry.atoms[1]))[0];
    restored.remove(first);
    assert.equal(restored.view(false).atom(1,shift),true);
    assert.equal(restored.view(false).atom(504,shift),false);
});

test('saved mirror and bond picks resolve by atom identity and preserve the selected periodic occurrence',async () => {
    const {saveScenePicks,readScenePicks}=await import('../web/structure/selection-session.mjs');
    const atoms=[atom(1,'Si',[5,5,5]),atom(2,'O',[6,5,5])];
    const original={i:0,j:1,shift:[1,0,0]};
    const mirror={index:0,shift:[1,0,0]};
    const selection=saveScenePicks(atoms,[mirror],[{bond:original,shift:[2,0,0]}],{bond:original,bondImage:[2,0,0]});
    const reversed={i:0,j:1,shift:[-1,0,0]};
    const resolved=readScenePicks(atoms.slice().reverse(),selection,()=>[reversed]);
    assert.deepEqual(resolved.mirrors,[{index:1,shift:[1,0,0]}]);
    assert.deepEqual(resolved.edge,{bond:reversed,shift:[3,0,0]});
    assert.equal(readScenePicks(atoms,selection,()=>[]).edges.length,0);
    const mirrorOnly=saveScenePicks(atoms,[mirror],[],{mirror});
    assert.deepEqual(readScenePicks(atoms,mirrorOnly,()=>[]).mirror,mirror);
    mirrorOnly.mirrors[0][1]=[1,NaN,0];
    assert.deepEqual(readScenePicks(atoms,mirrorOnly,()=>[]).mirrors,[]);
});

test('RDF uses periodic neighbors and excludes same-atom pairs; projected RDF ignores height',async () => {
    const {computeRdf,rdfData} = await import('../web/structure/rdf.mjs');
    const bulk = frame([atom(1,'Li',[.2,1,1]),atom(2,'O',[9.8,1,1]),atom(3,'O',[9,1,1])]);
    const settings = {start:0,end:0,stride:1,range:2,bins:10,cutoff:.5,mode:'bulk',pairs:[['Li','O'],['O','O']]};
    const result = await computeRdf(asSource([bulk]),settings);
    assert.equal(result.series[0].average,1);
    assert.deepEqual(result.series[0].distribution,[[1,1]]);
    assert.equal(result.series[0].integral.at(-1),2);
    assert.equal(result.series[1].average,0);
    assert.equal(result.series[1].integral.at(-1),1);
    assert.match(rdfData(result,true),/Li-O\t1\t1\t1/);
    const slab = frame([atom(1,'Li',[0,0,1]),atom(2,'O',[.1,0,9])],[true,true,false]);
    const plane = await computeRdf(asSource([slab]),{...settings,mode:'plane',pairs:[['Li','O']]});
    const counts = await computeRdf(asSource([slab]),{...settings,mode:'counts',pairs:[['Li','O']]});
    assert.equal(plane.series[0].average,1);
    assert.equal(counts.series[0].average,0);
    await assert.rejects(computeRdf(asSource([slab]),settings),/周期轴/);
});

test('multi-origin MSD and selected directional diffusion fits use the correct factors',async () => {
    const {computeMsd,fitDiffusion,msdData} = await import('../web/structure/msd.mjs');
    const source = asSource([0,1,3,6].map(x => frame([atom(1,'Li',[x,0,0])])));
    const settings = {start:0,end:3,dt:1,stepsPerFrame:1,coordinates:'raw',timeBasis:'frames',groups:['all'],
        directions:['x','total'],elements:[],ids:[],averageOrigins:true};
    const average = await computeMsd(source,settings);
    assert.deepEqual([...average.channels[0].values],[0,14/3,17,36]);
    const linear = {...average,channels:average.channels.map(channel => ({...channel,values:[0,6,12,18]}))};
    const chosen = new Set(linear.channels.map(row => row.key));
    const fit = fitDiffusion(linear,chosen,1,3);
    assert.deepEqual(fit.fits.map(row => row.diffusion),[3,1]);
    assert.deepEqual(fit.fits.map(row => row.rSquared),[1,1]);
    assert.match(msdData(linear,chosen,fit),/Diffusion fit: 1–3 fs/);
});

test('offline symmetry standardizes FCC material with four conventional and one primitive atom',async () => {
    const {standardizeCrystal} = await import('../web/structure/standardize.mjs');
    const cubic = frame([atom(1,'Cu',[0,0,0]),atom(2,'Cu',[0,5,5]),atom(3,'Cu',[5,0,5]),atom(4,'Cu',[5,5,0])]);
    const sym = await standardizeCrystal(cubic,.001);
    assert.equal(sym.number,225);
    assert.equal(sym.primitive.atoms.length,1);
    assert.equal(sym.conventional.atoms.length,4);
    assert.equal(sym.primitive.atoms[0].element,'Cu');
    await assert.rejects(standardizeCrystal({...cubic,pbc:[true,true,false]},.001),/三个周期轴/);
});

test('comparison pairs shuffled IDs and returns periodic displacement vectors',async () => {
    const {compareStructures} = await import('../web/structure/comparison.mjs');
    const a = frame([atom(1,'Li',[.1,0,0]),atom(2,'O',[2,0,0])]);
    const b = frame([atom(2,'O',[2,0,0]),atom(1,'Li',[9.9,0,0])]);
    const comparison = compareStructures(a,b,{periodic:true});
    assert.equal(comparison.vectors[0].id,1);
    assert.ok(Math.abs(comparison.vectors[0].distance-.2)<1e-12);
    assert.ok(Math.abs(comparison.rms-.2/Math.sqrt(2))<1e-12);
    assert.equal(compareStructures({...a,explicitIds:false},b).vectors.length,0);
});

test('native batch preserves a conflicting file and rolls back the partial batch',async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(),'rdt-frame-export-test-'));
    t.after(async () => {
        for (const name of await fs.readdir(directory)) await fs.unlink(path.join(directory,name));
        await fs.rmdir(directory);
    });
    const files = [{name:'stru-2.vasp',text:'Frame 2\n'},{name:'stru-3.vasp',text:'Frame 3\n'}];
    await fs.writeFile(path.join(directory,files[1].name),'existing');
    assert.match((await writeStructureBatch(directory,files)).error,/stru-3/);
    assert.deepEqual(await fs.readdir(directory),[files[1].name]);
    assert.equal(await fs.readFile(path.join(directory,files[1].name),'utf8'),'existing');
    await fs.unlink(path.join(directory,files[1].name));
    assert.equal((await writeStructureBatch(directory,files)).count,2);
    assert.equal(await fs.readFile(path.join(directory,files[0].name),'utf8'),files[0].text);
    assert.deepEqual((await fs.readdir(directory)).sort(),files.map(file => file.name));
});

test('large batch streams one frame at a time, reports conflicts and stops after requested cancellation',async () => {
    const {streamBatch} = await import('../web/structure/batch.mjs');
    const entries = Array.from({length:1300},(_,i) => ({name:'stru-'+i}));
    const control = new AbortController();
    const seen = [];
    const outcome = await streamBatch(entries,{
        conflicts:['stru-0'],signal:control.signal,onConflicts:names => names[0] === 'stru-0',
        read:({name}) => { seen.push('read '+name); return name; },
        write:(name,text) => { seen.push('write '+text); if (name === 'stru-2') throw Error('fixture'); },
        onProgress:done => { if (done === 4) control.abort(); }
    });
    assert.deepEqual(seen,['read stru-1','write stru-1','read stru-2','write stru-2','read stru-3','write stru-3']);
    assert.deepEqual(outcome.written,['stru-1','stru-3']);
    assert.deepEqual(outcome.skipped,['stru-0']);
    assert.deepEqual(outcome.failed,[{name:'stru-2',error:'fixture'}]);
    assert.equal(outcome.remaining,1296);
});

test('FFT multi-origin MSD matches direct sums and fit diagnostics retain samples and time origins',async () => {
    const {computeMsd,suggestDiffusionRange,fitDiffusion,msdData} = await import('../web/structure/msd.mjs');
    const inputs = Array.from({length:257},(_,i) => [Math.sin(i*.17)+i*.03,Math.cos(i*.21),0]);
    const xyz = asSource(inputs.map(p => frame([atom(1,'Li',p)])));
    const result = await computeMsd(xyz,{start:0,end:256,dt:1,stepsPerFrame:1,coordinates:'raw',timeBasis:'frames',
        groups:['all'],directions:['total'],elements:[],ids:[],averageOrigins:true});
    for (const lag of [1,22,88,128,250,256]) {
        const expected = inputs.slice(lag).reduce((sum,p,i) => sum+p.reduce((n,x,j) => n+(x-inputs[i][j])**2,0),0)/(inputs.length-lag);
        assert.ok(Math.abs(result.channels[0].values[lag]-expected)<1e-10);
    }
    const chosen = new Set([result.channels[0].key]);
    const linear = {...result,channels:[{...result.channels[0],values:result.times.map(t=>6*t)}]};
    const candidate = suggestDiffusionRange(linear,chosen);
    const fit = fitDiffusion(linear,chosen,candidate.start,candidate.end);
    assert.deepEqual(fit.fits[0].sensitivity,[1,1]);
    assert.ok(fit.origins[0] < fit.origins[1]);
    assert.match(msdData(linear,chosen,fit),/\torigin_count/);
});

test('RDF windows retain frame ranges and independent coordination values in DAT',async () => {
    const {computeRdfWindows,rdfData,rdfFirstShell} = await import('../web/structure/rdf.mjs');
    const sample = asSource([.5,1,1.5,2].map(x => frame([atom(1,'Li',[0,0,0]),atom(2,'O',[x,0,0])])));
    const result = await computeRdfWindows(sample,{start:0,end:3,stride:1,range:3,bins:30,cutoff:1,mode:'bulk',
        pairs:[['Li','O']],windows:[{name:'warm',start:0,end:1},{name:'steady',start:2,end:3}]});
    assert.deepEqual(result.series.map(row => row.average),[1,0]);
    assert.match(rdfData(result,true),/warm\tLi-O\t1\t2\t1/);
    assert.match(rdfData(result),/steady: frames 3–4; sampled=2/);
    const radii = [0,1,2,3,4,5,6,7,8];
    assert.deepEqual(rdfFirstShell({radii},{values:[0,1,4,5,3,1,1,3,4]}),{peak:3,valley:5});
});

test('overlapping RDF windows share each frame calculation and keep separate normalizations',async () => {
    const {computeRdf,computeRdfWindows,rdfRadiusLimit} = await import('../web/structure/rdf.mjs');
    const frames = [.5,.8,1.5,2].map(x => frame([atom(1,'Li',[0,0,0]),atom(2,'O',[x,0,0])]));
    const reads = [];
    const source = {count:frames.length,getFrame:async i => { reads.push(i); return frames[i]; }};
    const recipe = {stride:1,range:3,bins:24,cutoff:1,mode:'bulk',pairs:[['Li','O']]};
    const combined = await computeRdfWindows(source,{...recipe,windows:[{name:'a',start:0,end:2},{name:'b',start:1,end:3}]});
    assert.deepEqual(reads,[0,1,2,3]);
    assert.equal(combined.uniqueFrames,4);
    assert.equal(combined.total,6);
    const second = await computeRdf(asSource(frames),{...recipe,start:1,end:3});
    assert.deepEqual([...combined.series[1].values],[...second.series[0].values]);
    assert.equal(rdfRadiusLimit(frames[0]),5);
    assert.equal(rdfRadiusLimit({...frames[0],pbc:[false,false,false]}),null);
});

test('remote interruption pauses the batch and its checkpoint retries only failed or unwritten filenames',async () => {
    const {streamBatch} = await import('../web/structure/batch.mjs');
    const {remainingBatchEntries} = await import('../web/structure/batch-journal.mjs');
    const entries = ['a','b','c','d'].map(name => ({name}));
    const records = [];
    const first = await streamBatch(entries,{
        read:async entry => entry.name,
        write:async name => { if (name === 'c') throw Error('connection reset'); },
        pauseOnError:error => error.message === 'connection reset',onOutcome:item => records.push(item)
    });
    assert.ok(first.paused);
    assert.equal(first.remaining,1);
    assert.deepEqual(remainingBatchEntries(entries,records).map(row=>row.name),['c','d']);
});

test('anchor alignment zeros the chosen atom and keeps other Cartesian displacement components',async () => {
    const {compareStructures} = await import('../web/structure/comparison.mjs');
    const a = frame([atom(1,'Li',[1,0,0]),atom(2,'O',[2,0,0])]);
    const b = frame([atom(2,'O',[5,2,0]),atom(1,'Li',[4,1,0])]);
    const result = compareStructures(a,b,{alignment:'anchor',anchor:0});
    assert.deepEqual(result.translation,[-3,-1,0]);
    assert.deepEqual(result.vectors.find(row=>row.id === 1).delta,[0,0,0]);
    assert.deepEqual(result.vectors.find(row=>row.id === 2).delta,[0,1,0]);
});

test('crystal review gives volumes, and preserves only unambiguous attributes of equivalent sites',async () => {
    const {standardizeCrystal} = await import('../web/structure/standardize.mjs');
    const cube = frame([[0,0,0],[0,5,5],[5,0,5],[5,5,0]].map((position,i) => ({
        ...atom(i+1,'Cu',position),mass:63.546,type:1,movable:i === 0 ? [false,true,false] : [false,false,false]
    })));
    const sym = await standardizeCrystal(cube,.001);
    assert.equal(sym.original.volume,1000);
    assert.ok(Math.abs(sym.primitive.standardization.volume-250)<1e-9);
    assert.equal(sym.primitive.atoms[0].mass,63.546);
    assert.equal(sym.conventional.atoms.filter(a=>a.type === 1).length,4);
    assert.equal(sym.primitive.atoms[0].movable,undefined);
    assert.equal(sym.primitive.standardization.annotations.find(row=>row.key === 'movable').review,1);
});

test('integer supercells enumerate true lattice cosets and remap lattice-based constraints',async () => {
    const {matrixSupercell} = await import('../web/structure/surface-builder.mjs');
    const {coordinateTransform} = await import('../web/structure/geometry-edit.mjs');
    const src = frame([{...atom(59,'Si',[1,2,3]),movable:[true,false,false]},atom(60,'O',[4,5,6])]);
    const shear = [[1,1,0],[-1,1,0],[0,0,1]];
    assert.throws(()=>matrixSupercell(src,shear,{constraintBasis:'lattice'}),/部分固定方向/);
    const transform = matrixSupercell(src,shear,{constraintBasis:'lattice',dropAmbiguous:true});
    assert.equal(transform.determinant,2);
    assert.equal(transform.frame.atoms.length,4);
    assert.equal(new Set(transform.frame.atoms.map(a=>a.id)).size,4);
    assert.equal(transform.dropped,2);
    const old = coordinateTransform(src.cell), next = coordinateTransform(transform.frame.cell);
    for (const a of transform.frame.atoms) {
        assert.ok(next.toFractional(a.position).every(v=>v>=-1e-12 && v<1));
        const base = src.atoms.find(atom=>atom.element===a.element);
        assert.ok(old.toFractional(a.position).every((v,i)=>{
            const d=v-old.toFractional(base.position)[i]; return Math.abs(d-Math.round(d))<1e-10;
        }));
    }
    const swapped = matrixSupercell(src,[[0,1,0],[1,0,0],[0,0,1]],{constraintBasis:'lattice'});
    assert.deepEqual(swapped.frame.atoms[0].movable,[false,true,false]);
    assert.throws(()=>matrixSupercell({...src,pbc:[false,true,true]},shear),/非周期/);
});

test('oriented slabs produce finite physical surfaces with requested vacuum and surface composition',async () => {
    const {buildSlab,slabCutPlane,slabTerminations} = await import('../web/structure/surface-builder.mjs');
    const {coordinateTransform} = await import('../web/structure/geometry-edit.mjs');
    const src = frame([atom(1,'Na',[0,0,0]),atom(2,'Cl',[5,5,5])]);
    const slab = buildSlab(src,{indices:[2,2,2],layers:2,vacuum:13,termination:.15});
    assert.deepEqual(slab.indices,[1,1,1]);
    assert.equal(slab.planes,4);
    assert.deepEqual(slab.frame.pbc,[true,true,false]);
    assert.equal(slab.frame.atoms.length,4);
    assert.ok(Math.abs(slab.gap-13)<1e-10);
    assert.ok(slab.frame.cell.slice(0,2).every(v=>Math.abs(v.reduce((sum,x,i)=>sum+x*slab.frame.cell[2][i],0))<1e-9));
    assert.deepEqual(slab.composition,[['Cl',2],['Na',2]]);
    assert.notDeepEqual(slab.bottom,slab.top);
    const out = coordinateTransform(slab.frame.cell,slab.frame.origin);
    const z = slab.frame.atoms.map(atom=>out.toFractional(atom.position)[2]*slab.height);
    assert.ok(Math.abs(Math.min(...z)-6.5)<1e-9);
    assert.ok(Math.abs(slab.height-Math.max(...z)-6.5)<1e-9);
    assert.equal(slab.layerHeights.length,slab.planes);
    assert.deepEqual([slab.lowerGap,slab.upperGap].map(v=>Number(v.toFixed(8))),[6.5,6.5]);
    const origin = [3,-2,5];
    const shifted = {...src,origin,atoms:src.atoms.map(atom=>({...atom,position:atom.position.map((value,i)=>value+origin[i])}))};
    const candidates = slabTerminations(shifted,[-1,1,1]);
    assert.equal(candidates.length,2);
    for (const candidate of candidates) {
        const modeled = buildSlab(shifted,{indices:[-1,1,1],layers:2,vacuum:7,termination:candidate.offset});
        assert.deepEqual(modeled.bottom,candidate.bottom);
        assert.deepEqual(modeled.top,candidate.top);
        assert.ok(candidate.gap>0);
    }
    const uneven = {...shifted,atoms:[atom(1,'Na',origin),atom(2,'Cl',[3,-2,7])]};
    const recommendation = slabTerminations(uneven,[0,0,2]).sort((a,b)=>b.gap-a.gap)[0];
    assert.ok(Math.abs(recommendation.offset-.6)<1e-10);
    assert.equal(recommendation.gap,8);
    const cut = slabCutPlane(uneven,[0,0,2],recommendation.offset);
    assert.equal(cut.polygon.length,4);
    assert.ok(cut.polygon.every(point=>Math.abs(point[2]-11)<1e-10),'the recommended preview follows the shifted cell origin and reduced Miller indices');
    for (const [vacuumSide,lower,upper] of [['lower',13,0],['upper',0,13]]) {
        const oneSide=buildSlab(shifted,{indices:[-1,1,1],layers:2,vacuum:13,vacuumSide,termination:.15});
        const transform=coordinateTransform(oneSide.frame.cell,oneSide.frame.origin);
        const heights=oneSide.frame.atoms.map(site=>transform.toFractional(site.position)[2]*oneSide.height);
        assert.ok(Math.abs(Math.min(...heights)-lower)<1e-9);
        assert.ok(Math.abs(oneSide.height-Math.max(...heights)-upper)<1e-9);
    }
});

test('atom properties count repeated periodic neighbors and match displaced particles by stable ID',async () => {
    const {atomCoordination,atomDisplacements} = await import('../web/structure/particle-analysis.mjs');
    const crystal = {...frame([atom(1,'Na',[0,0,0])]),cell:[[2,0,0],[0,2,0],[0,0,2]]};
    const coordination = await atomCoordination(crystal,{cutoff:2});
    assert.deepEqual([...coordination.values],[6]);
    const initial = frame([atom(1,'Li',[9.5,0,0]),atom(2,'O',[2,0,0])]);
    const displaced = frame([atom(2,'O',[2,0,0]),atom(1,'Li',[.5,0,0])]);
    assert.deepEqual([...atomDisplacements(displaced,initial).values],[0,1]);
});

test('trajectory sampling preserves intermediate periodic crossings and exports frame step and ID',async () => {
    const {computePaths,pathData} = await import('../web/structure/particle-analysis.mjs');
    const frames = [1,4,7,0].map((x,i)=>({...frame([atom(1,'Li',[x,0,0])]),step:10*i}));
    const read = [];
    const src = {count:frames.length,format:'xyz',getFrame:async i=>{read.push(i);return frames[i];}};
    const result = await computePaths(src,{start:0,end:3,stride:3,items:[{id:'1',element:'Li',index:0}],explicit:true,coordinates:'auto'});
    assert.deepEqual(read,[0,1,2,3]);
    assert.deepEqual(result.frames.map(x=>x.ordinal),[0,3]);
    assert.deepEqual([...result.tracks[0].points],[1,0,0,10,0,0]);
    assert.match(pathData(result),/4\t30\t1\tLi\t10\t0\t0/);
    assert.match(pathData(result),/stride=3; frames read=4; sampled frames=2/);
});

test('variable-cell paths use recorded unwrapped coordinates and reject a later periodic boundary in auto mode',async()=>{
    const {computePaths}=await import('../web/structure/particle-analysis.mjs');
    const frames=[{...frame([atom(1,'Li',[9.5,0,0])]),pbc:[false,false,false]},
        {...frame([atom(1,'Li',[.5,0,0])]),cell:[[12,0,0],[0,10,0],[0,0,10]]}];
    const source={count:2,getFrame:async i=>frames[i]};
    const recipe={start:0,end:1,stride:1,items:[{id:'1',element:'Li',index:0}],explicit:true};
    await assert.rejects(computePaths(source,{...recipe,coordinates:'auto'}),/第 2 帧.*变胞轨迹/);
    await assert.rejects(computePaths(source,{...recipe,coordinates:'file'}),/起始帧缺少/);
    frames[0]={...frames[0],coordinateKind:'unwrapped'};
    frames[1]={...frames[1],coordinateKind:'image',atoms:[{...frames[1].atoms[0],unwrappedPosition:[12.5,0,0]}]};
    const result=await computePaths(source,{...recipe,coordinates:'file'});
    assert.deepEqual([...result.tracks[0].points],[9.5,0,0,12.5,0,0]);
});

test('resizing discards styles on retired replicas and keeps surviving rows by site ID',async()=>{
    const {remapPrimaryAppearance,visibilityAtomKey}=await import('../web/structure/periodic-visibility.mjs');
    const a=atom(7,'Si',[1,1,1]),b=atom(2,'Si',[2,1,1]),c=atom(3,'Si',[13,1,1]);
    const keep='["7","2",0,0,0]',retire='["3","2",0,0,0]';
    const hiddenAtoms=new Set([2,3]),hiddenPrimaryBonds=new Set([keep,retire]);
    const atomOpacities=new Map([[visibilityAtomKey(a),.3],[visibilityAtomKey(c),.1]]);
    const bondOpacities=new Map([[keep,.5],[retire,.4]]);
    const colors=[{kind:'group',explicit:false,color:'#ffff00',items:[a,c].map((site,i)=>({
        id:String(site.id),element:site.element,index:i*2}))}];
    const before=structuredClone(colors);
    const next=remapPrimaryAppearance([b,a],{hiddenAtoms,hiddenPrimaryBonds,atomOpacities,bondOpacities,colors});
    assert.deepEqual([...hiddenAtoms],[2]);
    assert.deepEqual([...hiddenPrimaryBonds],[keep]);
    assert.deepEqual([...atomOpacities],[[visibilityAtomKey(a),.3]]);
    assert.deepEqual([...bondOpacities],[[keep,.5]]);
    assert.deepEqual(next[0].items,[{id:'7',element:'Si',index:1}]);
    assert.deepEqual(colors,before,'the undo snapshot is independent');
});
