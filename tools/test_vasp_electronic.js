const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const fixture=require('./electronic_fixture.js');

async function read(format,source,config) {
    const {parseElectronicSource}=await import('../web/structure/vasp-electronic.mjs');
    const bytes=Buffer.from(source);
    return parseElectronicSource(format,{size:bytes.length,read:(o,n)=>Promise.resolve(bytes.subarray(o,o+n)),config});
}
test('spin-polarized DOS, orbital and atom DOS, validated k paths and observed gap',async()=>{
    const {bandPath,observedGap,dosChannel}=await import('../web/structure/vasp-electronic.mjs');
    const [dos,band,k,cell]=await Promise.all([
        read('dos',fixture.dos),read('band',fixture.eigenval),read('kpoints',fixture.kpoints),read('structure',fixture.poscar)
    ]);
    assert.equal(dos.fermi,.8);
    assert.deepEqual([...dosChannel(dos,{kind:'integral'})[1]],[0,.5,1,1.5,2]);
    assert.deepEqual([...dosChannel(dos,{kind:'projected',ions:[2],orbital:'p'})[0]],[2,3,4,5,6]);
    assert.deepEqual([...dosChannel(dos,{kind:'projected',ions:[2],orbital:'p'})[1]],[3,4,5,6,7]);
    const axis=bandPath(band,k,cell);
    assert.equal(axis.kind,'line');
    assert.equal(axis.ticks[1].label,'X|Y');
    assert.equal(axis.gaps[3],true);
    assert.ok(Math.abs(axis.positions.at(-1)-Math.PI/4)<1e-10);
    assert.equal(bandPath(band,{...k,count:4},cell).kind,'unknown');
    assert.equal(observedGap(band,axis).scope,'所绘 k 路径');
    assert.ok(Math.abs(observedGap(band,axis).gap-2.7)<1e-8);
    band.occupations[0][0]=.35;
    assert.match(observedGap(band,axis).status,/部分占据/);
});
test('band-edge pair, minimum direct gap, partial occupation and smearing retain sampled indices',async()=>{
    const {bandPath,observedGap}=await import('../web/structure/vasp-electronic.mjs');
    const band=await read('band',fixture.eigenval), path=bandPath(band,{kind:'grid'});
    assert.equal(observedGap(band,path).kind,'direct'); // Equivalent reciprocal points may repeat.
    band.energies[1][4]=-1.2;
    const result=observedGap(band,path);
    assert.equal(result.kind,'indirect');
    assert.equal(result.vIndex.k,3);
    assert.equal(result.cIndex.k,1);
    assert.ok(Math.abs(result.direct.gap-2.46)<1e-10);
    assert.deepEqual([result.direct.valence.k,result.direct.conduction.k],[3,3]);
    band.occupations[0][3]=.5;
    const occupied=observedGap(band,path);
    assert.equal(occupied.gap,undefined);
    assert.deepEqual([occupied.partial.k,occupied.partial.band,occupied.partial.occupation,occupied.partialCount],[2,2,.5,1]);
    const settings=await read('incar','ISMEAR=0; SIGMA=5d-2\n# SIGMA=.4\nSIGMA = 0.025');
    assert.deepEqual([settings.smear,settings.sigma],[0,.025]);
});
test('PROCAR indexes non-projection text out of repeated reads and keeps projected spins and orbitals exact',async()=>{
    const {parseElectronicSource}=await import('../web/structure/vasp-electronic.mjs');
    const bands=await read('band',fixture.eigenval);
    const config={bands,ions:[2],orbital:'p'};
    const dense=await read('procar-index',fixture.procar,config);
    assert.ok(dense.index.values instanceof Float32Array);
    const denseResult=await parseElectronicSource('procar-select',{config:{index:dense.index,ions:[1],orbital:'d'},
        read:()=>assert.fail('compact index should not reread source data')});
    assert.ok(Math.abs(denseResult.weights[1][5]-.3)<1e-7);
    const source=fixture.procar.replaceAll('tot 0.150 0.290 0.410 0.850','tot 0.150 0.290 0.410 0.850\n'+('phase content\n'.repeat(10000))).replace(/\n/g,'\r\n');
    const indexed=await read('procar-index',source,{...config,compactLimit:0});
    assert.ok(indexed.index.starts instanceof Uint32Array);
    assert.ok(indexed.index.widths[0]>0);
    const bytes=Buffer.from(source);
    let readBytes=0;
    const result=await parseElectronicSource('procar-select',{config:{index:indexed.index,ions:[1],orbital:'d'},
        read:(offset,length)=>{readBytes+=length;return Promise.resolve(bytes.subarray(offset,offset+length));}});
    assert.equal(result.weights[1][5],denseResult.weights[1][5]);
    assert.ok(readBytes<bytes.length/100);
    const variable=await read('procar-index',fixture.procar.replaceAll(' 2 0.050','    2 0.050'),{...config,compactLimit:0});
    assert.equal(variable.index.widths[0],0);
    const selected=await read('procar-select',fixture.procar.replaceAll(' 2 0.050','    2 0.050'),
        {index:variable.index,ions:[2],orbital:'p'});
    assert.ok(Math.abs(selected.weights[0][0]-.09)<1e-8);
});
test('Origin table keeps native aligned samples and interpolates only when requested',async()=>{
    const {originDosTable}=await import('../web/structure/vasp-electronic-origin.mjs');
    const {electronicDat}=await import('../web/structure/vasp-electronic-figure.mjs');
    const first={label:'Si p up',source:'/si/DOSCAR',spin:'up',energy:[1,2,3],values:[6,8,10],divisor:2,unit:'态 / eV / 原子',
        reference:{offset:2,source:'/si/OUTCAR',kind:'fermi'}};
    const second={...first,label:'O d down',source:'/o/DOSCAR',spin:'down',sign:-1,energy:[10.5,11.5],values:[4,12],
        reference:{offset:11,source:'/o/OUTCAR',kind:'fermi'}};
    const model={energy:[-1,1],dos:[first,second],reference:{offset:0},style:{},sources:{},alignmentLabel:'各算例费米能'};
    const rows=text=>text.split('\n').filter(line=>line && !line.startsWith('#')).slice(1);
    assert.deepEqual(rows(originDosTable(model)),['-1\t3\t','-0.5\t\t-2','0\t4\t','0.5\t\t-6','1\t5\t']);
    assert.deepEqual(rows(originDosTable(model,'first')),['-1\t3\t','0\t4\t-4','1\t5\t']);
    assert.match(electronicDat('dos',model),/10\.5\t-0\.5\t4\t-2.+\t11\t\/o\/OUTCAR\tfermi/);
});
test('missing optional projections, partial data and source-aware dataset exports',async()=>{
    const {bandPath}=await import('../web/structure/vasp-electronic.mjs');
    const {electronicFigure,electronicDat}=await import('../web/structure/vasp-electronic-figure.mjs');
    const truncated=await read('dos',fixture.dos.split('\n').slice(0,-3).join('\n'));
    assert.equal(truncated.density[0].length,5);
    assert.equal(truncated.projected,undefined);
    assert.match(truncated.partialMessage,/未写完/);
    const band=await read('band',fixture.eigenval);
    const projection=await read('procar',fixture.procar,{bands:band,ions:[2],orbital:'p'});
    assert.ok(Math.abs(projection.weights[1][5]-.09)<1e-8);
    await assert.rejects(read('procar',fixture.procar.replace('0.25 0 0 weight','0.26 0 0 weight'),{bands:band,ions:[2],orbital:'p'}),/不匹配/);
    const dos=await read('dos',fixture.dos),reference=await read('fermi',fixture.outcar);
    assert.deepEqual(reference,{fermi:.95,mode:-1,line:3});
    const model={mode:'joint',band,projection,path:bandPath(band,await read('kpoints',fixture.kpoints),await read('structure',fixture.poscar)),
        dos:[{label:'DOS down',source:'/scf/DOSCAR',spin:'down',caseIndex:0,energy:dos.energy,values:dos.density[1],sign:-1}],
        sources:{band:'/bands/EIGENVAL',procar:'/bands/PROCAR',kpoints:'/bands/KPOINTS'},dosKind:'total',
        energy:[-5,4],style:{title:'测试 <图>',line:1.3,spin:'down',mirror:true},reference:{offset:.95,source:'/scf/OUTCAR · 第 3 行'}};
    const figure=electronicFigure(model);
    assert.match(figure,/clipPath id="eb"/);
    assert.match(figure,/clipPath id="ed"/);
    assert.match(figure,/X\|Y/);
    assert.match(figure,/测试 &lt;图&gt;/);
    assert.match(figure,/\/scf\/OUTCAR · 第 3 行/);
    const dosDat=electronicDat('dos',model);
    assert.match(dosDat,/-4\t-4\.95\t1\t-1/);
    const bandDat=electronicDat('band',model);
    assert.match(bandDat,/# path_kind=line; projection_source=\/bands\/PROCAR/);
    assert.match(bandDat,/\tdown\t1\t-1\.8\t-2\.75\t1\t0\.090000/);
    assert.doesNotMatch(bandDat,/\tup\t/);
});
test('independent DOS series retain unscaled values, spin filters, normalization and compatibility details',async()=>{
    const {buildDosSeries,dosValue,sourceCheck}=await import('../web/structure/vasp-electronic-series.mjs');
    const data=await read('dos',fixture.dos),structure=await read('structure',fixture.poscar);
    const original={path:'/scf/DOSCAR',data,atoms:structure,structure,spin:2,settings:{soc:false,noncollinear:false}};
    const another={...original,path:'/other/DOSCAR',structure:{...structure,cell:[[8.2,0,0],...structure.cell.slice(1)],elements:['O','Si']},
        atoms:{...structure,elements:['O','Si']},settings:{soc:true,noncollinear:true}};
    const definitions=[
        {path:original.path,kind:'projected',element:'O',atoms:'',orbital:'p',spin:'up',visible:true,color:'#a02f52'},
        {path:another.path,kind:'projected',element:'O',atoms:'',orbital:'d',spin:'down',visible:true,color:'#2767a8'}
    ];
    const result=buildDosSeries([original,another],definitions,{basis:'atom',mirror:true});
    assert.deepEqual(result.series.map(row=>[row.spin,row.color,row.values[0],dosValue(row,0)]),
        [['up','#a02f52',2,1],['down','#2767a8',4,-2]]);
    const {electronicFigure}=await import('../web/structure/vasp-electronic-figure.mjs');
    const namedCurves=['Si · d ↑','O · p ↓'].map((suffix,i)=>({...result.series[i],
        label:'very-long-calculation-directory/DOSCAR '+suffix}));
    const sampleFigure=electronicFigure({dos:[...namedCurves,...namedCurves],dosUnit:result.unit,energy:[-4,4],
        reference:{offset:0},style:{font:22,title:'DOS',line:1}},{width:850,height:630});
    assert.match(sampleFigure,/<text[^>]*>[^<]*…[^<]*Si · d ↑<\/text>/);
    assert.match(sampleFigure,/<text[^>]*>[^<]*…[^<]*O · p ↓<\/text>/);
    assert.match(sampleFigure,/<title>very-long-calculation-directory\/DOSCAR Si · d ↑<\/title>/);
    const larger={...original,data:{...data,nions:4},atoms:{...structure,elements:['Si','Si','O','O']}};
    const normalized=buildDosSeries([larger],[{...definitions[0],kind:'total'}],{basis:'formula'});
    assert.equal(normalized.series[0].divisor,2);
    assert.match(normalized.unit,/化学式单元/);
    const check=sourceCheck(original,another);
    assert.deepEqual(check.differences,['晶胞矢量不同','元素排列顺序不同','自旋设置不同（共线自旋极化 / 非共线）','SOC 设置不同']);
});
test('band inspection returns an original k point, spin, occupation and PROCAR weight',async()=>{
    const {bandPath}=await import('../web/structure/vasp-electronic.mjs');
    const {electronicPlotGeometry}=await import('../web/structure/vasp-electronic-figure.mjs');
    const {pickBandSample,nearestIndex}=await import('../web/structure/vasp-electronic-interaction.mjs');
    const band=await read('band',fixture.eigenval),path=bandPath(band,await read('kpoints',fixture.kpoints),await read('structure',fixture.poscar));
    const projection=await read('procar',fixture.procar,{bands:band,ions:[2],orbital:'p'});
    const model={band,path,projection,dos:[],energy:[-4,3],reference:{offset:.95},style:{spin:'all'}};
    const g=electronicPlotGeometry(model,1100,700);
    const point=pickBandSample(model,g,g.bandX(path.positions[0]),g.y(-2.95));
    assert.deepEqual([point.k,point.band,point.spin,point.energy,point.raw,point.occupation],[1,1,'up',-2.95,-2,1]);
    assert.ok(Math.abs(point.weight-.09)<1e-8);
    assert.equal(nearestIndex([-2,0,2],1.3),2);
    assert.equal(pickBandSample(model,g,g.left+12,g.y(2.9)),undefined);
});

test('band comparison validates the segment endpoints and exports both sources',async()=>{
    const {bandPath,observedGap}=await import('../web/structure/vasp-electronic.mjs');
    const {comparedBands,bandComparisonFigure,bandComparisonDat}=await import('../web/structure/vasp-band-comparison.mjs');
    const [band,structure,settings]=await Promise.all([read('band',fixture.eigenval),read('structure',fixture.poscar),read('kpoints',fixture.kpoints)]);
    const path=bandPath(band,settings,structure),edges=observedGap(band,path);
    const entry={band,path,edges,structure,source:{path:'/a/EIGENVAL'},reference:{offset:.6,source:'/a/OUTCAR'}};
    const other={...entry,source:{path:'/b/EIGENVAL'},reference:{offset:1,source:'/b/OUTCAR'}};
    const compare=comparedBands(entry,other,{title:'并排或叠加',line:1,spin:'all'},[-5,5],'auto');
    assert.equal(compare.overlay,true);
    assert.match(bandComparisonFigure(compare),/b\/EIGENVAL ↑/);
    assert.match(bandComparisonDat(compare),/^\/b\/EIGENVAL\t1\t\/b\/OUTCAR/m);
    const changed={...other,structure:{...structure,cell:[[8.2,0,0],...structure.cell.slice(1)]}};
    const split=comparedBands(entry,changed,compare.main.style,[-5,5],'auto');
    assert.equal(split.overlay,false);
    assert.match(bandComparisonFigure(split),/id="eb0"[\s\S]*id="eb1"/);
    const unrelated={...other,band:{...band,points:[[.01,0,0,0],...band.points.slice(1)]}};
    assert.equal(comparedBands(entry,unrelated,compare.main.style,[-5,5],'auto').overlay,false);
});
test('DOS integral clips to measured support, uses native densities and ignores mirrored display',async()=>{
    const {integrateDos,dosIntegralDat}=await import('../web/structure/vasp-electronic-quantities.mjs');
    const row={source:'/case/DOSCAR',label:'d ↓',spin:'down',kind:'projected',energy:[0,1,2],values:[0,2,4],
        divisor:2,unit:'态 / eV / 原子',sign:-1,reference:{offset:1,source:'/case/OUTCAR'}};
    const model={dos:[row,{...row,kind:'integral'}],energy:[-.5,2],reference:{offset:0}};
    const [total,alreadyIntegrated]=integrateDos(model);
    assert.deepEqual([total.start,total.end,total.raw,total.value,total.unit,total.partial],[-.5,1,3.75,1.875,'态 / 原子',true]);
    assert.equal(alreadyIntegrated.value,undefined);
    assert.match(dosIntegralDat(model),/\t3.75\t1.875\t态 \/ 原子\t1\t\/case\/OUTCAR/);
});
test('LOCPOT planar averages follow x-fastest order and locate two asymmetric vacuum platforms',async()=>{
    const {parseLocpot,vacuumSurfaces,vacuumDat}=await import('../web/structure/vasp-locpot.mjs');
    const parse=async source=>{
        const data=Buffer.from(source);
        return parseLocpot({size:data.length,read:(i,n)=>Promise.resolve(data.subarray(i,i+n))});
    };
    const data=await parse(fixture.locpot);
    assert.deepEqual(data.grid,[2,2,80]);
    assert.ok(Math.abs(data.axes[2].potential[0]-4.85)<1e-9);
    assert.ok(Math.abs(data.axes[0].potential[1]-data.axes[0].potential[0]-.02)<1e-9);
    const {surfaces}=vacuumSurfaces(data.axes[2]);
    assert.deepEqual(surfaces.map(row=>Number(row.level.toFixed(5))),[5.25,4.85]);
    assert.match(vacuumDat({data,axisNumber:2,surfaces,path:'/slab/LOCPOT',fermi:.95,fermiSource:'/slab/OUTCAR'}),
        /vacuum_plus_eV=5\.25[0-9]*; work_function_eV=4\.3/);
    const skew=await parse(fixture.locpot.replace('0 0 20','4 2 20'));
    assert.equal(skew.axes[2].length,20);
    const paired=await parse(fixture.locpot+'\n'+fixture.vacuumFixture(n=>n+.5));
    assert.equal(paired.blocks,2);
    assert.ok(vacuumSurfaces(paired.axes[2]).surfaces.every(row=>row.level===undefined));
    await assert.rejects(parse(fixture.locpot.trimEnd().split('\n').slice(0,-1).join('\n')),/截断/);
});
test('VASP convergence uses final static states, mesh labels and the selected reference',async()=>{
    const {changedConvergenceAxes,convergenceSeries,convergenceDat}=await import('../web/structure/vasp-convergence.mjs');
    const {parseOutcar}=await import('../web/structure/vasp-output.mjs');
    const make=async(path,cutoff,energy)=>{
        const bytes=Buffer.from(fixture.staticRun(cutoff,energy));
        const result=await parseOutcar({size:bytes.length,read:(i,n)=>Promise.resolve(bytes.subarray(i,i+n))});
        return {path,run:result.runs[0],records:result.records};
    };
    const [baseline,lower]=await Promise.all([make('/base/OUTCAR',600,-10),make('/lower/OUTCAR',450,-9.94)]);
    const a=await read('kpoints','k\n0\nGamma\n6 6 1\n0 0 0\n'),b=await read('kpoints','k\n0\nGamma\n4 4 1\n0 0 0\n');
    const structure=await read('structure',fixture.poscar);
    const metadata=new Map([[baseline.path,{grid:a,structure}],[lower.path,{grid:b,structure}]]);
    assert.deepEqual(changedConvergenceAxes([baseline,lower],metadata),['encut','mesh']);
    const cut=convergenceSeries([baseline,lower],{axis:'encut',referencePath:baseline.path,metadata,threshold:1});
    assert.equal(cut.rows[1].within,false);
    assert.deepEqual(cut.rows[1].conflicts,['k 网格同时改变']);
    assert.deepEqual(cut.curves[0].x,[450,600]);
    assert.ok(Math.abs(cut.rows[1].y-30)<1e-8);
    assert.match(cut.rows[1].notes.join(' · '),/k 网格同时改变/);
    const mesh=convergenceSeries([baseline,lower],{axis:'mesh',referencePath:lower.path,metadata,threshold:30});
    assert.equal(mesh.rows[0].within,true);
    assert.deepEqual(mesh.curves[0].x,[16,36]);
    assert.match(convergenceDat(mesh),/6×6×1 Γ\t36\t-30\tENCUT 不同/);
});
test('snapshot cache validates changed versions and evicts older large arrays',async()=>{
    const {createElectronicSnapshotCache}=await import('../web/structure/electronic-snapshot-cache.mjs');
    const cache=createElectronicSnapshotCache(120);
    const value=new Float32Array([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]);
    cache.set('DOSCAR','v1',value);
    assert.equal(cache.get('DOSCAR','v1'),value);
    assert.equal(cache.get('DOSCAR','v2'),undefined);
    cache.set('LOCPOT','v2',value);
    cache.set('EIGENVAL','v2',value);
    assert.equal(cache.get('LOCPOT','v2'),undefined);
    assert.equal(cache.get('EIGENVAL','v2'),value);
});
test('band-edge deltas require a declared shared reference and keep both sample indices',async()=>{
    const {bandDifferenceRows}=await import('../web/structure/vasp-band-comparison.mjs');
    const edges=(shift,gap,k)=>({vbm:-1+shift,cbm:-1+shift+gap,gap,
        vIndex:{energy:-1+shift,k,band:1,spin:0},cIndex:{energy:-1+shift+gap,k,band:2,spin:0}});
    const main={edges:edges(0,2,1),reference:{offset:0,source:'',kind:'raw'},sources:{band:'/a/EIGENVAL'}};
    const peer={edges:edges(.4,2.6,2),reference:{offset:0,source:'',kind:'raw'},sources:{band:'/b/EIGENVAL'}};
    const raw=bandDifferenceRows({main,peer});
    assert.ok(Math.abs(raw[0].delta-.6)<1e-8);
    assert.equal(raw[1].delta,undefined);
    main.reference={offset:1,kind:'vacuum',source:'/a/LOCPOT'};
    peer.reference={offset:1.3,kind:'vacuum',source:'/b/LOCPOT'};
    const matched=bandDifferenceRows({main,peer});
    assert.ok(Math.abs(matched[1].delta-.1)<1e-8);
    assert.deepEqual([matched[1].main[0].k,matched[1].peer[0].k],[1,2]);
});
test('named DOS intervals retain their own bounds across a changed plot range',async()=>{
    const {namedDosIntegrals,dosIntegralDat}=await import('../web/structure/vasp-electronic-quantities.mjs');
    const model={energy:[.45,.55],reference:{offset:0},dos:[{kind:'total',source:'/DOSCAR',label:'A',spin:'up',
        energy:[0,1,2],values:[1,1,1],unit:'态 / eV',divisor:1}]};
    const result=namedDosIntegrals(model,[{name:'low',range:[0,.8]},{name:'high',range:[1.1,1.7]}]);
    assert.equal(result[0].value,.8);
    assert.ok(Math.abs(result[1].value-.6)<1e-8);
    assert.match(dosIntegralDat(model,result),/\t0\t0\.8\t0\t0\.8\t.+\tlow$/m);
});
test('manual vacuum measurement exports the selected interval and rejects potential across the slab',async()=>{
    const {parseLocpot,manualVacuumWindow,vacuumDat}=await import('../web/structure/vasp-locpot.mjs');
    const bytes=Buffer.from(fixture.locpot);
    const data=await parseLocpot({size:bytes.length,read:(i,n)=>Promise.resolve(bytes.subarray(i,i+n))});
    const axis=data.axes[2];
    const chosen=manualVacuumWindow(axis,[15,19],'plus');
    assert.deepEqual([chosen.level,chosen.slope,chosen.spread,chosen.reason],[5.25,0,0,'']);
    const mixed=manualVacuumWindow(axis,[3,17],'minus');
    assert.equal(mixed.level,undefined);
    assert.match(mixed.reason,/原子层/);
    assert.match(vacuumDat({path:'/LOCPOT',data,axisNumber:2,surfaces:[chosen],fermi:.95,fermiSource:'/OUTCAR'}),
        /mode=manual; selected_A=15,19; average_eV=5.25; spread_eV=0; slope_eV_A=0/);
    const ramp={...axis,potential:axis.potential.map((value,i)=>value+.1*axis.x[i])};
    const slope=manualVacuumWindow(ramp,[15,19],'plus');
    assert.ok(Math.abs(slope.slope-.1)<1e-10);
    assert.match(slope.reason,/峰谷差/);
});
const publicData=process.env.RDT_ELECTRONIC_SAMPLES || path.resolve(__dirname,'../test-run/electronic-public');
test('public spin EIGENVAL parses independently',async t=>{
    const file=path.resolve(publicData,'EIGENVAL.ispin2.gz');
    if (!fs.existsSync(file)) {t.skip('Public EIGENVAL fixture is optional.');return;}
    const data=zlib.gunzipSync(fs.readFileSync(file));
    const band=await read('band',data);
    assert.equal(band.spin,2);
    assert.equal(band.nk,1);
    assert.equal(band.nb,840);
    assert.equal(band.energies[1][0],-18.915461);
});

test('public VASP 5.4.4 PROCAR keeps the projection table and ignores phase tables',async t=>{
    const file=path.resolve(publicData,'PROCAR.new_format_5.4.4.gz');
    if (!fs.existsSync(file)) {t.skip('Public PROCAR fixture is optional.');return;}
    const text=zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
    const head=/# of k-points:\s*(\d+)\s*# of bands:\s*(\d+)/.exec(text);
    const nk=Number(head[1]),nb=Number(head[2]);
    const points=[...text.matchAll(/^\s*k-point\s+\d+\s*:\s*(.*?)\s+weight\s*=/gim)]
        .map(row=>row[1].replace(/(\d)-(?=\d)/g,'$1 -').trim().split(/\s+/).map(Number));
    const energies=[...text.matchAll(/^\s*band\s+\d+\s*#\s*energy\s+(\S+)/gim)].map(row=>Number(row[1]));
    assert.equal(points.length,2*nk);
    assert.equal(energies.length,2*nk*nb);
    const band={nk,nb,points:points.slice(0,nk),spin:2,energies:[energies.slice(0,nk*nb),energies.slice(nk*nb)]};
    const standalone=await read('procar-band',text);
    assert.equal(standalone.nk,nk);assert.equal(standalone.spin,2);
    assert.deepEqual(Array.from(standalone.energies[1]),band.energies[1]);
    const selected=await read('procar',text,{bands:band,ions:[3],orbital:'s'});
    assert.ok(Math.abs(selected.weights[0][0]-.339)<1e-7);
    const indexed=await read('procar-index',text,{bands:band,ions:[3],orbital:'s'});
    assert.deepEqual(indexed.projection,selected);
});

