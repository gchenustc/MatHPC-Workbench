const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');

test('large plots batch curve strokes and retain gaps and narrow extrema', async t => {
    const {paintOutcarPlot}=await import('../web/structure/vasp-output-plot.mjs');
    const oldDpr=globalThis.devicePixelRatio, oldStyle=globalThis.getComputedStyle;
    t.after(()=>{
        if (oldDpr===undefined) delete globalThis.devicePixelRatio;
        else globalThis.devicePixelRatio=oldDpr;
        if (oldStyle===undefined) delete globalThis.getComputedStyle;
        else globalThis.getComputedStyle=oldStyle;
    });
    globalThis.devicePixelRatio=1;
    globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});
    const strokes=[];
    let geometry=[];
    const noop=()=>{};
    const context={
        beginPath:()=>{geometry=[];},moveTo:(x,y)=>geometry.push({x,y,kind:'start'}),
        lineTo:(x,y)=>geometry.push({x,y,kind:'line'}),
        stroke(){if (this.strokeStyle==='probe') strokes.push(geometry);},
        measureText:()=>({width:30}), arc:noop, rect:noop, clip:noop, fill:noop, fillText:noop,
        save:noop, restore:noop, setTransform:noop, setLineDash:noop
    };
    const canvas={clientWidth:520,clientHeight:300,getContext:()=>context};
    const rows=Array.from({length:5000},(_,i)=>({
        step:i+(i>=2600?2:0), y:i===400?NaN:i===1001?100:i===1002?-100:0
    }));
    paintOutcarPlot(canvas,{rows,active:1002,axis:{label:'Step',value:row=>row.step},curves:[{color:'probe',value:row=>row.y}]});
    assert.equal(strokes.length,1,'one stroke for the entire series');
    const segments=strokes[0].filter(point=>point.kind==='start');
    assert.equal(segments.length,3,'missing data and skipped steps start new subpaths');
    assert.ok(strokes[0].some(point=>point.y<34),'short positive spike survives pixel reduction');
    assert.ok(strokes[0].some(point=>point.y>232),'short negative spike survives pixel reduction');
    assert.ok(strokes[0].length<2500,'only the pixel envelope is drawn');
    const arcs=[];
    context.arc=(x,y,r)=>arcs.push({x,y,r});
    const plotEvents=points=>paintOutcarPlot(canvas,{rows:points,axis:{label:'Step',value:row=>row.step},
        curves:[{pointsOnly:true,color:'probe',value:row=>row.y}]});
    plotEvents([{step:1,y:375},{step:2,y:400},{step:3},{step:4,y:525}]);
    assert.deepEqual(arcs.map(point=>point.r),[5,5,5]);
    assert.ok(strokes.at(-1).every(point=>point.kind==='start'),'adjacent rescale events have no connecting line');
    arcs.length=0;
    plotEvents(rows.map(row=>row.step%2 ? {step:row.step} : row));
    assert.ok(arcs.length<1800 && arcs.some(point=>point.y>232),'long runs retain the event envelope including a one-step extreme');
});

const header = (mode=0,nsw=4) => [
    ' vasp.5.4.4.18Apr17 (build) complex',
    ' NIONS = 2    IBRION = '+mode+' NSW = '+nsw,
    ' VRHFIN =O: p4', ' VRHFIN =H: p1', ' ions per type = 1 1',
    ' POTIM = 2.5; TEBEG = 300.0; TEEND = 300.0',
    ' NWRITE = 0 NELM = 2 ISIF = 2 ISPIN = 2 LORBIT = 11 EDIFFG = -0.02'
].join('\n')+'\n';

function step(n,options={}) {
    const {forces=true,temperature=280+n,md=true,stress=true}=options;
    const t=-100-n;
    return [
        '--- Iteration '+n+'( 1) ---',
        ' free energy TOTEN = '+(t+.5)+' eV',
        '--- Iteration '+n+'( 2) ---',
        ' free energy TOTEN = '+(t+.01)+' eV',
        ' number of electron  6.0 magnetization  -1.520000',
        ...(stress ? [' in kB 12.0 6.0 0.0 -1.0 2.0 3.0',' external pressure = 6.00 kB  Pullay stress = 0 kB'] : []),
        ' volume of cell : 120.0000',
        ' direct lattice vectors                 reciprocal lattice vectors',
        ' 4 0 0  .25 0 0',' 0 5 0  0 .2 0',' 0 0 6  0 0 .16',
        ...(forces ? [' POSITION TOTAL-FORCE (eV/Angst)',' -----',
            ' 0 0 0  -1.0 2.0 -2.0',' 1.0 1.0 1.0  4.0 0.0 0.0',' -----',
            ' magnetization (x)','',' # of ion s p d tot',' -----',
            ' 1 0.0 0.0 1.0 1.0',' 2 0.0 0.0 -2.0 -2.0',' -----',' tot 0 0 -1 -1'] : []),
        ' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',' -----',
        ' free  energy TOTEN = '+t+' eV',' energy without entropy = '+(t+.1)+' energy(sigma->0) = '+(t+.2),
        ...(md ? [' ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM (eV)',' -----',
            ' kinetic energy EKIN = 1.0D-1',...(temperature===null ? [] : [' kin. lattice EKIN_LAT=0.0 (temperature '+temperature+' K)']),
            ' total energy ETOTAL = '+(t+.11)+' eV'] : []),
        ' LOOP+: cpu time 1.0'
    ].join('\n')+'\n';
}
const timing=' General timing and accounting informations for this job:\n';
const source = text => {
    const bytes=Buffer.isBuffer(text) ? text : Buffer.from(text);
    return {size:bytes.length,read:async (start,length)=>bytes.subarray(start,start+length)};
};
const parser = () => import('../web/structure/vasp-output.mjs');

test('ionic and electronic energies stay separate; MD time preserves gaps and Origin cells stay empty',async()=>{
    const {parseOutcar,readOutcarScf,readIndexedForceOrMoment,readIndexedCell,readOutcarExcerpt} = await parser();
    const {getAxis,outcarDat} = await import('../web/structure/vasp-output-series.mjs');
    const sample=source(header()+step(1)+step(2,{forces:false,temperature:null})+step(4)+timing);
    const output=await parseOutcar(sample);
    assert.equal(output.runs[0].version,'5.4.4');
    assert.equal(output.runs[0].kind,'md');assert.equal(output.runs[0].missingSteps,1);
    assert.deepEqual(output.records.map(row=>[row.step,row.data.toten,row.data.forceMax,row.data.temperature]),
        [[1,-101,4,281],[2,-102,undefined,undefined],[4,-104,4,284]]);
    const [first]=output.records;
    assert.equal(first.data.forceRms,Math.sqrt(12.5));assert.equal(first.data.forceAtom,2);
    assert.equal(first.data.ekin,.1);assert.equal(first.data.magTotal,-1.52);
    assert.equal(first.data.pressure,6);assert.equal(first.data.szx,3);assert.equal(first.data.gamma,90);
    assert.deepEqual(await readIndexedForceOrMoment(sample.read,first.tables.force,'force',1,1),[[-1,2,-2]]);
    assert.deepEqual(await readIndexedForceOrMoment(sample.read,first.tables.force,'positions',2,2),[{position:[1,1,1],force:[4,0,0]}]);
    assert.deepEqual(await readIndexedCell(sample.read,first.geometryCell),[[4,0,0],[0,5,0],[0,0,6]]);
    assert.deepEqual(await readIndexedForceOrMoment(sample.read,first.tables.mx,'mx',2,2),[-2]);
    const scf=await readOutcarScf(sample.read,first);
    assert.deepEqual(scf.iterations.map(row=>row.energy),[-100.5,-100.99]);
    assert.match(await readOutcarExcerpt(sample.read,first.refs.force,sample.size),/^\s+\d+\s+POSITION TOTAL-FORCE/);
    const axis=getAxis(output.runs[0],'ps',1);
    const curve={key:'temperature',unit:'K',value:row=>row.data.temperature};
    assert.equal(outcarDat(output.records,axis,[curve]),'time_ps\tionic_step\ttemperature_K\n0\t1\t281\n0.0025\t2\t\n0.0075\t4\t284\n');
});

test('incremental scan releases completed steps, keeps static and restarted MD runs separate and excludes a cut-off MD step',async()=>{
    const {parseOutcar}=await parser();
    const filler=(' '.repeat(2046)+'\n').repeat(550);
    const text=header(-1,0)+step(1,{md:false})+timing+header()+step(1)+
        '--- Iteration 2( 1) ---\n'+filler+step(2).split('\n').slice(1,15).join('\n');
    const reports=[];
    const output=await parseOutcar({...source(text),report:batch=>reports.push(batch.records.map(row=>row.run+'-'+row.step))});
    assert.deepEqual(reports[0],['1-1','2-1']);
    assert.equal(output.runs.length,2);assert.equal(output.runs[0].kind,'static');
    assert.equal(output.runs[1].partial,true);
    assert.equal(output.records.length,2);
});

test('a clipped OUTCAR restarted at the same ionic step cannot reuse force, pressure or SCF data',async()=>{
    const {parseOutcar,readOutcarScf,matchOszicar}=await parser();
    const initial=header(2)+' EDIFF = 1e-6\n'+step(1,{md:false}).replace(' LOOP+: cpu time 1.0\n','')
        .replace(' volume of cell',' total energy-change (2. order) : 1e-8 ( -2e-8 )\n aborting loop because EDIFF is reached\n volume of cell');
    const restarted=['--- Iteration 1( 1) ---',' free energy TOTEN = -2.4 eV',
        ' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',' free energy TOTEN = -2.5 eV',
        ' energy without entropy = -2.5 energy(sigma->0) = -2.5',' LOOP+: cpu time 1.0',''].join('\n');
    const sample=source(initial+restarted+timing);
    const output=await parseOutcar(sample);
    assert.deepEqual(output.records.map(r=>[r.run,r.step,r.data.toten,r.data.pressure,r.data.forceMax,r.scfConverged]),
        [[1,1,-101,6,4,true],[2,1,-2.5,undefined,undefined,false]]);
    const [a,b]=output.records;
    assert.equal(output.runs[0].partial,true);
    assert.equal(b.geometryCell,undefined);
    assert.equal(b.data.magTotal,undefined);
    assert.deepEqual(b.tables,{});
    assert.deepEqual((await readOutcarScf(sample.read,a)).iterations.map(i=>i.iteration),[1,2]);
    assert.deepEqual((await readOutcarScf(sample.read,b)).iterations.map(i=>i.energy),[-2.4]);
    const resumed=await parseOutcar({...sample,resume:await parseOutcar(source(initial))});
    assert.deepEqual(resumed.records,output.records);
    assert.deepEqual(resumed.runs,output.runs);
    assert.equal(matchOszicar(output,'1 F= -101\n1 F= -2.5\n').verified,2);
});

test('ISIF=1 ignores tensor columns, and matching OSZICAR fills only verified missing fields',async()=>{
    const {parseOutcar,matchOszicar}=await parser();
    const output=await parseOutcar(source(header().replace('ISIF = 2','ISIF = 1')+
        step(1,{temperature:null})+step(2,{temperature:null})+timing));
    assert.equal(output.records[0].data.pressure,6);
    assert.equal(output.records[0].data.sxx,undefined);
    const outcome=matchOszicar(output,' DAV: 1 -.1E+03 -.2E-01 -.10E-01\n   1 T= 284 E= -100.89 F= -101 E0= -100.8 EK= .1\n   2 T= 600 E= -200 F= -201 E0= -201\n');
    assert.equal(outcome.verified,1);assert.equal(outcome.conflicts,1);
    assert.equal(outcome.patches[0].data.temperature,284);
    assert.equal(outcome.patches[1].data,undefined);
    assert.equal(output.records[1].companion.conflict,true);
    const {studyModel}=await import('../web/structure/log-study.mjs');
    const study=()=>studyModel({engine:'VASP',run:output.runs[0],rows:output.records,fields:['temperature']},(_,en)=>en);
    const paired=study().read('temperature');
    assert.deepEqual([...paired.y],[284,NaN]);
    assert.deepEqual([...paired.oszicarLines],[2,0]);
    const mismatch=matchOszicar(output,'1 T= 5 F= -101 E0= -100.8\r1 T= 3 F= -101 E0= -100.8\r');
    assert.equal(mismatch.patches.length,2);
    assert.equal(output.records[0].supplement,undefined);
    assert.equal(output.records[1].companion,undefined);
    assert.ok(!study().channels.some(c=>c.id==='temperature'));
    assert.deepEqual([...paired.y],[284,NaN]);
    const reparsed=matchOszicar(output,'1 T= 285 F= -101 E0= -100.8\r2 T= 286 F= -102 E0= -101.8\r');
    assert.equal(reparsed.patches[0].data.temperature,285);
    assert.equal(reparsed.verified,2);
});

test('variable-cell MD compares EK with both kinetic terms without overwriting either component',async()=>{
    const {parseOutcar,matchOszicar}=await parser();
    const {outcarDat,Groups}=await import('../web/structure/vasp-output-series.mjs');
    const md=header().replace('ISIF = 2','ISIF = 3');
    const block=step(1).replace('1.0D-1','2.000000').replace('EKIN_LAT=0.0','EKIN_LAT= 0.500040D+00');
    const pair=(data,ek)=>matchOszicar(data,'1 T= 281 F= -101 EK= '+ek+'\n');
    const output=await parseOutcar(source(md+block+timing));
    assert.equal(pair(output,'0.25000E+01').conflicts,0);
    assert.equal(pair(output,'0.20000E+01').conflicts,1);
    assert.deepEqual(output.records[0].companion.disagrees,['ekin']);
    const curves=Groups.energy[2].filter(([k])=>k.startsWith('ekin')).map(([key])=>({key,unit:'eV',value:r=>r.data[key]}));
    assert.equal(outcarDat(output.records,{},curves),
        'ionic_step\tionic_kinetic_energy_eV\tlattice_kinetic_energy_eV\n1\t2\t0.50004\n');
    for (const partial of [block.replace('2.000000','******'),block.replace('0.500040D+00','0.5D+'),step(1,{temperature:null})]) {
        const parsed=await parseOutcar(source(md+partial+timing));
        assert.equal(pair(parsed,'0.25000E+01').conflicts,0);
        assert.equal(parsed.records[0].supplement.ekin,undefined);
    }
    assert.equal(pair(await parseOutcar(source(header()+step(1)+timing)),'0.25000E+01').conflicts,1);
});

test('OSZICAR supplements noncollinear moments as three components and a magnitude',async()=>{
    const {parseOutcar,matchOszicar}=await parser();
    const text=header(-1,0).replace('ISPIN = 2','ISPIN = 1 LNONCOLLINEAR = T')+
        step(1,{md:false}).replace('number of electron  6.0 magnetization  -1.520000','')+timing;
    const result=await parseOutcar(source(text));
    const data=matchOszicar(result,'1 F= -101 E0= -100.8 mag= 0.0 -3.0 4.0\n').patches[0].data;
    assert.deepEqual(data,{magX:0,magY:-3,magZ:4,magNorm:5});
    assert.deepEqual(matchOszicar(result,'1 F= -101 E0= -100.8 mag= 0.0\n').patches[0].data,{});
});

test('OSZICAR separates the SCF trace after a restart or invalid ionic summary',async()=>{
    const {parseOszicar}=await parser();
    const [segment]=parseOszicar([
        'DAV: 1 -9 .1 .01','DAV: 2 -8 .1 .01',
        'DAV: 1 -7 .1 .01','RMM: 2 -6 .1 .01','1 F= -6 E0= -6',
        'DAV: 1 -5 .1 .01','2 F= ***** E0= -5',
        '3 F= -4 E0= -4',''
    ].join('\n'));
    assert.deepEqual(segment.get(1).scf.map(row=>row.energy),[-7,-6]);
    assert.deepEqual(segment.get(3).scf,[]);
});

test('MD diagnostics fits actual timestamps, retains sparse statistics and exports bounded fits',async()=>{
    const {compareMdIntervals,intervalSummaryDat,intervalCurvesDat,fitEnergyDrift}=await import('../web/structure/vasp-md-diagnostics.mjs');
    const rows=[
        {step:1,t:0,data:{etotal:-10000,temperature:300,pressure:10,volume:5,forceMax:.1}},
        {step:3,t:.2,data:{etotal:-9998,temperature:310,volume:7}},
        {step:6,t:.5,data:{etotal:-9995,pressure:30},supplement:{temperature:320}},
        {step:9,t:.8,data:{temperature:330}},
        {step:11,t:1,data:{etotal:-9970,temperature:345}}
    ],axis={value:row=>row.t};
    const intervals=compareMdIntervals(rows,{axis,energyKey:'etotal',atomCount:20,pressureUnit:'GPa',
        intervals:[{key:'A',start:0,end:.5},{key:'B',start:.5,end:1}]});
    const [a,b]=intervals;
    assert.equal(a.samples,3);assert.equal(a.stats.temperature.mean,310);assert.equal(a.stats.pressure.mean,2);
    assert.equal(a.stats.pressure.n,2);assert.equal(a.stats.volume.std,1);assert.equal(a.stats.forceMax.mean,.1);
    assert.ok(Math.abs(a.fit.slope-10)<1e-10);assert.ok(Math.abs(a.slopePerAtom-500)<1e-8);
    assert.equal(a.fit.rSquared,1);assert.equal(a.fit.delta,5);
    assert.equal(b.energySamples,2);assert.equal(b.fit,null);
    assert.match(intervalSummaryDat(intervals),/^interval\ttime_start_ps\ttime_end_ps\trecords/);
    const curves=intervalCurvesDat(rows,axis,intervals,'etotal').split('\n');
    assert.match(curves[0],/ETOTAL_eV\tETOTAL_fit_A_eV\tETOTAL_fit_B_eV/);
    assert.equal(curves[1],'0\t1\t-10000\t-10000\t');
    assert.equal(curves[4],'0.8\t9\t\t\t');
    assert.equal(fitEnergyDrift([[0,1],[.5,1],[.8,1]]).rSquared,undefined);
    assert.equal(fitEnergyDrift([[0,1],[0,2],[0,4]]),null);
});

test('OUTCAR checkpoint reparses only the tail, including a new run, with exactly the original offsets',async()=>{
    const {parseOutcar}=await parser();
    const {collectAnchorHashes,compareSnapshot}=await import('../web/structure/range-index-cache.mjs');
    const head=header()+step(1)+step(2);
    const tail=step(4);
    const cut=tail.indexOf(' ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM');
    const initial=source(head+tail.slice(0,cut));
    const prior=await parseOutcar(initial);
    const fullText=head+tail+timing+header()+step(1,{temperature:420});
    const next=source(fullText),reads=[];
    const previous={size:initial.size,mtime:20,anchors:await collectAnchorHashes(initial.read,initial.size,prior.checkpoint.offset)};
    assert.equal(await compareSnapshot(previous,{size:initial.size,mtime:20},initial.read),'cached');
    assert.equal(await compareSnapshot(previous,{size:next.size,mtime:22},next.read),'append');
    assert.equal(await compareSnapshot(previous,{size:next.size,mtime:22},source(fullText.replace('NIONS = 2','NIONS = 1')).read),'replace');
    assert.equal(await compareSnapshot(previous,{size:2,mtime:22},next.read),'replace');
    const incremental=await parseOutcar({...next,resume:prior,read:async (offset,length)=>{reads.push(offset);return next.read(offset,length);}});
    const exact=await parseOutcar(next);
    assert.equal(reads[0],prior.checkpoint.offset);
    assert.deepEqual(incremental.records,exact.records);
    assert.deepEqual(incremental.runs,exact.runs);
});

test('XDATCAR append reuses the frame offsets and recovers an incomplete frame',async()=>{
    const {openVaspStream}=await import('../web/structure/vasp-stream.mjs');
    const head='A\n1\n5 0 0\n0 5 0\n0 0 5\nLi H\n1 1\nDirect configuration= 2\n0 0 0\n.2 .2 .2\n';
    const fragment='Direct configuration= 7\n.1 .1 .1\n';
    const initial=await openVaspStream(source(head+fragment));
    const next=source(head+fragment+'.21 .22 .23\n');
    const offsets=[];
    const resumed=await openVaspStream({...next,resume:initial.scan,read:async (offset,length)=>{offsets.push(offset);return next.read(offset,length);}});
    assert.equal(offsets[0],Buffer.byteLength(head));
    assert.equal(resumed.count,2);assert.equal(resumed.findStep(7),1);
    assert.deepEqual((await resumed.getFrame(1)).atoms.map(row=>row.position),[[.5,.5,.5],[1.05,1.1,1.1500000000000001]]);
});

test('cross-file frame matching verifies cells, periodic positions, identities and uniqueness',async()=>{
    const {trajectoryStepCandidates,framesMatch,findVerifiedLink}=await import('../web/structure/vasp-frame-link.mjs');
    const a={cell:[[5,0,0],[1,5,0],[0,0,5]],atoms:[{id:1,element:'Li',position:[1,2,1]}]};
    const b={...a,atoms:[{...a.atoms[0],position:[2,7,1]}]};
    const c={...a,atoms:[{...a.atoms[0],position:[2,8,1]}]};
    assert.deepEqual(trajectoryStepCandidates(40,10),[40,4]);
    assert.equal(framesMatch(a,b),true);assert.equal(framesMatch(a,c),false);
    assert.equal(await findVerifiedLink([40,4],a,async id=>id===40 ? c : b),4);
    await assert.rejects(findVerifiedLink([40,4],a,async()=>b),/多个/);
});

test('comparison aligns each MD segment from its physical origin and exports escaped scientific plots',async()=>{
    const {comparisonSeries,comparisonDat}=await import('../web/structure/vasp-run-compare.mjs');
    const {figureSvg}=await import('../web/structure/analysis-figure.mjs');
    const items=[
        {path:'/a<&/OUTCAR',run:{id:1,kind:'md',settings:{POTIM:2,NIONS:2}},
            records:[{step:12,data:{toten:-20}},{step:13,data:{toten:-19}},{step:15,data:{toten:-17}}]},
        {path:'/b/OUTCAR',run:{id:2,kind:'md',settings:{POTIM:1,NIONS:4}},
            records:[{step:55,data:{toten:-40}},{step:60,data:{toten:-39}}]},
        {path:'/c/OUTCAR',run:{id:1,kind:'static',settings:{}},records:[{step:1,data:{toten:-31}}]}
    ];
    const model=comparisonSeries(items,{metric:'toten',alignment:'ps',normalize:true,relative:true});
    assert.equal(model.curves.length,2);
    assert.deepEqual(model.curves[0].x,[0,.002,.006]);assert.deepEqual(model.curves[0].y,[0,.5,1.5]);
    assert.deepEqual(model.curves[1].x,[0,.005]);assert.deepEqual(model.curves[1].y,[0,.25]);
    assert.deepEqual(model.curves[0].gaps,[false,false,true]);
    assert.match(comparisonDat(model),/run\tionic_step\ttime_ps\tTOTEN_eV_per_atom_relative/);
    assert.match(comparisonDat(model),/\/b\/OUTCAR\t2\t60\t0\.005\t0\.25/);
    const svg=figureSvg(model,{width:900,height:490});
    assert.match(svg,/<svg xmlns=/);assert.match(svg,/a&lt;&amp;\/OUTCAR/);assert.doesNotMatch(svg,/NaN|Infinity/);
});

if (process.env.RDT_VASP_PUBLIC_FIXTURES) test('public VASP 5.4.4, noncollinear and NWRITE=0 records match independently inspected source lines',async()=>{
    const {parseOutcar,readIndexedForceOrMoment,readIndexedCell}=await parser();
    async function open(relative) {
        let bytes=await fs.readFile(path.join(process.env.RDT_VASP_PUBLIC_FIXTURES,relative));
        if (relative.endsWith('.gz')) bytes=gunzipSync(bytes);
        const sample=source(bytes);
        return {sample,output:await parseOutcar(sample)};
    }
    const water=await open('dpdata/tests/poscars/OUTCAR.h2o.md.10');
    assert.equal(water.output.runs[0].version,'5.4.4');
    assert.equal(water.output.records.length,10);
    assert.deepEqual(water.output.records.slice(0,3).map(r=>[r.data.toten,r.data.temperature,r.data.etotal]),
        [[-28.38622624,12.64,-28.378058],[-28.43873965,85.61,-28.38341],[-28.4665584,123.81,-28.386537]]);
    assert.deepEqual(await readIndexedForceOrMoment(water.sample.read,water.output.records[0].tables.force,'force',1,1),
        [[-.141986,-.573729,.356515]]);
    assert.deepEqual((await readIndexedForceOrMoment(water.sample.read,water.output.records[0].tables.force,'positions',1,1))[0].position,
        [4.34854,4.20903,5.2]);
    assert.deepEqual(await readIndexedCell(water.sample.read,water.output.records[0].geometryCell),
        [[10,0,0],[-.011409,10,0],[.1411083,-.0595569,10]]);
    const staticRun=await open('dpdata/tests/poscars/OUTCAR.Ge.vdw');
    assert.equal(staticRun.output.runs[0].kind,'static');assert.equal(staticRun.output.records.length,1);
    const rare=await open('dpdata/tests/poscars/Ti-aimd-nwrite0/OUTCAR');
    assert.deepEqual(rare.output.records.filter(row=>row.tables.force).map(row=>row.step),[1,10]);
    const magnet=await open('pymatgen/tests/files/io/vasp/outputs/OUTCAR_merged_numbers2');
    assert.equal(magnet.output.records[0].data.magTotal,2.0000001);
    assert.equal(magnet.output.records[0].data.pressure,-107.31);
    assert.equal(magnet.output.records[0].tables.mx.count,96);
    const soc=await open('pymatgen/tests/files/io/vasp/outputs/OUTCAR.NiO_SOC.gz');
    assert.deepEqual(Object.keys(soc.output.records[0].tables),['force','mx','my','mz']);
});

test('complete MD block numbering separates nearly identical steps in both directions',async()=>{
    const {parseOutcar,outcarBatch}=await parser();
    const {indexedXdatcarSampling,usesIonicNumbers}=await import('../web/structure/vasp-md-evidence.mjs');
    const {trajectoryStepCandidates,ionicStepCandidates,findVerifiedLink}=await import('../web/structure/vasp-frame-link.mjs');
    const {openVaspStream}=await import('../web/structure/vasp-stream.mjs');
    const {parseStructure}=await import('../web/structure/index.mjs');
    const block=' NBLOCK = 2; KBLOCK = 1   inner block; outer block\n';
    const text=header()+block+[1,2,3,4].map(n=>step(n)).join('')+timing;
    const parsed=await parseOutcar(source(text));
    const [run]=outcarBatch(parsed).runs;
    assert.equal(run.settings.KBLOCK,1);
    const head='link\n1\n4 0 0\n0 5 0\n0 0 6\nO H\n1 1\n';
    const entry=n=>'Direct configuration= '+n+'\n'+(n*.0001)+' 0 0\n0.25 0.2 0.16666667\n';
    const xd=head+entry(2)+entry(4);
    const trajectory=parseStructure(xd,'xdatcar');
    const cached=await openVaspStream(source(xd));
    const fromCache=await openVaspStream({...source(xd),cached:cached.scan});
    const expected={count:2,stride:2};
    for(const s of [trajectory,cached,fromCache])assert.deepEqual(indexedXdatcarSampling(s),expected);
    assert.ok(usesIonicNumbers(run,expected));
    const get=n=>trajectory.getFrame(n/2-1);
    await assert.rejects(findVerifiedLink(ionicStepCandidates(2,2),get(2),get),/多个/);
    await assert.rejects(findVerifiedLink(trajectoryStepCandidates(4,2),get(4),get),/多个/);
    for(const n of [2,4]){
        assert.equal(await findVerifiedLink(ionicStepCandidates(n,2,run,expected),get(n),get),n);
        assert.equal(await findVerifiedLink(trajectoryStepCandidates(n,2,run,expected),get(n),get),n);
    }
    assert.deepEqual(trajectoryStepCandidates(3,2,run,expected),[]);
    assert.deepEqual(ionicStepCandidates(3,2,run,expected),[]);
    assert.deepEqual(ionicStepCandidates(6,2,run,expected),[]);
    const other=get(2);
    other.atoms[0].position[0]+=.1;
    await assert.rejects(findVerifiedLink(ionicStepCandidates(2,2,run,expected),other,get),/未匹配/);
    const extended=xd+entry(6);
    const appended=await openVaspStream({...source(extended),resume:cached.scan});
    assert.deepEqual(indexedXdatcarSampling(appended),{count:3,stride:2});
    assert.equal(usesIonicNumbers(run,indexedXdatcarSampling(appended)),false);
    for(const labels of [[1,2],[2],[2,6],[2,4,2],[2,2],[4,2],[0,2,4]]){
        const candidate=parseStructure(head+labels.map(entry).join(''),'xdatcar');
        assert.equal(indexedXdatcarSampling(candidate),undefined,labels.join(','));
    }
    for(const patch of [{indexing:true},{indexError:'truncated'},{warnings:['incomplete']}]){
        assert.equal(indexedXdatcarSampling({...trajectory,...patch}),undefined);
    }
    for(const patch of [{finished:false},{partial:true},{failed:true},{missingSteps:1},{count:3},{kind:'static'},
        {conflictingHeader:true},{settings:{...run.settings,KBLOCK:3}},{settings:{...run.settings,NBLOCK:1}}]){
        assert.equal(usesIonicNumbers({...run,...patch},expected),false,JSON.stringify(patch));
    }
    const wrongHeader=outcarBatch(await parseOutcar(source(text.replace(block,block+' NBLOCK = 1; NBLOCK = 2\n')))).runs[0];
    assert.ok(wrongHeader.conflictingMdHeader);
    assert.equal(usesIonicNumbers(wrongHeader,expected),false);
    const offset=outcarBatch(await parseOutcar(source(header()+block+[2,3,4,5].map(n=>step(n)).join('')+timing))).runs[0];
    assert.equal(offset.missingSteps,0);
    assert.ok(offset.irregularSteps);
    assert.equal(usesIonicNumbers(offset,expected),false);
    const clipped=outcarBatch(await parseOutcar(source(header()+block+step(1)+step(4)+timing))).runs[0];
    assert.deepEqual(ionicStepCandidates(2,2,clipped,expected),[2,4]);
    assert.deepEqual(trajectoryStepCandidates(4,2,clipped,expected),[4,2]);
});

test('rescale targets are sparse and use the original whole run even after a range selection',async()=>{
    const {parseOutcar,outcarBatch}=await parser();
    const {rescaleSchedule,constantReferenceK,rescaleEvent,rescaleDat}=await import('../web/structure/vasp-md-evidence.mjs');
    const {outcarDat,getAxis}=await import('../web/structure/vasp-output-series.mjs');
    const input=header().replace('TEEND = 300.0','TEEND = 600.0')+' NBLOCK = 2; KBLOCK = 1; SMASS = -1\n';
    const text=input+step(1,{temperature:375})+step(2,{temperature:375.02})+step(3,{temperature:null})+step(4,{temperature:524.97})+timing;
    const {runs:[run],records:rows}=outcarBatch(await parseOutcar(source(text)));
    const plan=rescaleSchedule(run);
    assert.ok(plan);
    assert.deepEqual([0,1,2,3,4,5,1.5,NaN].map(i=>plan.target(i)),[undefined,375,undefined,525,undefined,undefined,undefined,undefined]);
    assert.equal(constantReferenceK(run),undefined);
    assert.equal(rescaleEvent(plan,rows,2),undefined);
    assert.deepEqual(rescaleEvent(plan,rows,0),{step:1,planned:2,target:375,actual:375,source:'OUTCAR'});
    assert.equal(rescaleDat(plan,rows).split('\n')[2],'3\t525\t\t\t4');
    rows[2].supplement={temperature:525.1};
    assert.equal(rescaleDat(plan,rows).split('\n')[2],'3\t525\t525.1\tOSZICAR\t4');
    rows[0].supplement={temperature:555};
    assert.equal(rescaleDat(plan,rows).split('\n')[1],'1\t375\t375\tOUTCAR\t2');
    assert.throws(()=>rescaleDat(plan,rows.slice(1)),/变化/);
    assert.equal(outcarDat(rows.slice(1),getAxis(run,'step',1),
        [{key:'temperatureRescale',unit:'K',value:row=>plan.target(row.step)}]),
        'ionic_step\testimated_rescale_target_K\n2\t\n3\t525\n4\t\n');
    const withSettings=changes=>({...run,settings:{...run.settings,...changes}});
    for(const changes of [{SMASS:-3},{SMASS:-2},{SMASS:0},{MDALGO:2},{ISIF:3},{TEBEG:NaN},{TEEND:-1},{KBLOCK:undefined},{KBLOCK:0}])
        assert.equal(rescaleSchedule(withSettings(changes)),undefined,JSON.stringify(changes));
    for (const changes of [{version:'6.5.0'},{partial:true},{failed:true},{finished:false},{count:3},{conflictingMdHeader:true}])
        assert.equal(rescaleSchedule({...run,...changes}),undefined);
    for(const SMASS of [-1,-2,-3])assert.equal(constantReferenceK(withSettings({SMASS,TEEND:300})),undefined);
    assert.equal(constantReferenceK(withSettings({SMASS:0,TEEND:300})),300);
    const cooling=rescaleSchedule(withSettings({TEBEG:600,TEEND:300,NBLOCK:1}));
    assert.deepEqual(rows.map(row=>cooling.target(row.step)),[525,450,375,300]);
    const uniform=rescaleSchedule(withSettings({TEEND:300,NBLOCK:4}));
    assert.deepEqual(rows.map(row=>uniform.target(row.step)),[300,undefined,undefined,undefined]);
});
