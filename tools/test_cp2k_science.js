const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs/promises');
const path=require('node:path');
const modules=Promise.all(['trajectory-events','cube-field','cp2k-vibration','cp2k-bands','cp2k-metadynamics','cp2k-builder']
  .map(name=>import('../web/structure/'+name+'.mjs')));
const byteInput=text=>{const bytes=Buffer.from(text);return {size:bytes.length,read:(offset,n)=>bytes.subarray(offset,offset+n)};};
const atoms=positions=>positions.map((x,i)=>({id:i+1,element:['O','H','O'][i],position:[x,0,0]}));

test('CP2K projected DOS rejects non-finite and unresolvable sampling settings',async()=>{
  const {cp2kPdosCurves}=await import('../web/structure/cp2k-pdos.mjs');
  const traces=[{block:{rows:[{energy:0,weights:[1]}],fermi:0},indices:[0]}];
  assert.throws(()=>cp2kPdosCurves(traces,{min:-1,max:1,sigma:5e-324}),/展宽/);
  assert.throws(()=>cp2kPdosCurves(traces,{min:-1,max:1,step:Infinity}),/步长/);
  assert.throws(()=>cp2kPdosCurves(traces,{min:1e15,max:1e15+1,step:.001}),/步长/);
  assert.ok(cp2kPdosCurves(traces,{min:-1,max:1,step:.5})[2].dos0>2);
});

test('trajectory events use minimum images, hysteresis and sustained observations without crossing clock resets',async()=>{
  const [{trajectoryEvents,trajectoryEventDat}]=await modules;
  const cell=[[10,0,0],[0,10,0],[0,0,10]];
  const d=[9.8,9.7,2.5,.2,2.6,2.7,.2];
  const frames=d.map((x,i)=>({atoms:atoms([.1,x]),cell,explicitIds:true,pbc:[true,true,true],
    pbcKnown:[true,true,true],units:'angstrom',title:'i = '+i+', time = '+(i===6 ? 0 : i*.5)+', E = -3'}));
  const result=await trajectoryEvents(i=>frames[i],{start:0,end:frames.length-1,kind:'distance',ids:['1','2'],
    clock:'cp2k',near:.6,far:1.8,dwell:.5,periodic:true});
  assert.ok(Math.abs(result.rows[0].value-.3)<1e-10);
  assert.deepEqual(result.events.map(event=>[event.kind,event.start.index,event.confirmed.index]),[['断键候选',4,5]]);
  assert.equal(result.rows.at(-1).breakBefore,true);
  assert.match(trajectoryEventDat(result),/time_fs/);
  const transfer=await trajectoryEvents(i=>({atoms:atoms([0,i<2 ? .9 : 2.1,3]),explicitIds:true}),
    {start:0,end:3,kind:'transfer',ids:['1','2','3'],clock:'frame',near:1.1,far:1.8,dwell:1});
  assert.equal(transfer.events[0].kind,'转移到受体');
  assert.equal(transfer.events[0].start.index,2);
});

test('CUBE preserves skew coordinates, checks grid equality and interpolates signed levels',async()=>{
  const [,{readCube,cubePoint,cubeSlice,cubeSurface,differenceCube}]=await modules;
  const text='Title\nDensity\n1 0 0 0\n-2 1 0 0\n-2 .2 1 0\n-2 0 0 1\n1 0 0 0 0\n-1 -1 -1 -1 1 1 1 1\n';
  const source=await readCube(byteInput(text));
  assert.deepEqual(cubePoint(source,[1,1,1]),[1.2,1,1]);
  assert.deepEqual([...cubeSlice(source,0,0,1).values],[1,1,1,1]);
  const {faces}=cubeSurface(source,0,[{value:.5},{value:-.5}]);
  assert.ok(faces.length>4);
  assert.equal(new Set(faces.map(face=>face.value)).size,2);
  for (const face of faces) for (const [x,y] of face.points) assert.ok(Math.abs(x-y*.2-(face.value+1)/2)<1e-10);
  assert.ok(differenceCube(source,source,source).values.every((value,i)=>source.values[i]===-value));
  assert.throws(()=>differenceCube(source,{...source,origin:[.01,0,0]},source),/原点/);
  await assert.rejects(readCube(byteInput(text.replace('1 1 1 1\n','1 1 1\n'))),/不完整/);
});

test('CP2K CUBE reads adjacent signed E13.5 values without relaxing header, field or count checks',async()=>{
  const [,{readCube}]=await modules;
  const head='-Quickstep-\r\nHartree\r\n1 0 0 0\r\n2 1 0 0\r\n2 0 1 0\r\n2 0 0 1\r\n1 1 0 0 0\r\n';
  const first=' 0.10000E+001-0.25000E+001-0.30000E+001 0.40000E+001-0.50000E-001-0.60000E+001';
  const last='-0.70000D+001-0.80000D+001';
  const input=first+'\r\n'+last;
  for (const precise of [false,true]) {
    const data=await readCube({...byteInput(head+input),precise});
    const Type=precise ? Float64Array : Float32Array;
    assert.deepEqual(data.values,new Type([1,-2.5,-3,4,-.05,-6,-7,-8]));
  }
  for (const malformed of [input.slice(1),input.replace('E-001','E--01'),input.replace('-0.25000','-0.25'),
    input+'\n0',first,first+'\n-7-8',first+'\nNaN 8']) {
    await assert.rejects(readCube(byteInput(head+malformed)),/CUBE/);
  }
  await assert.rejects(readCube(byteInput(head.replace('1 1 0 0 0',first)+input)),/原子坐标/);
});

test('Molden displacements link to a unique frequency block and preserve imaginary modes',async()=>{
  const [,,{parseMoldenVibration,parseCp2kVibrationLog,joinVibrationData,displacedVibration,vibrationDat}]=await modules;
  const molden=parseMoldenVibration('[Molden Format]\n[FREQ]\n-33.5\n[FR-COORD]\nH 0 0 0\n[FR-NORM-COORD]\nvibration 1\n1 0 0\n');
  const log=parseCp2kVibrationLog(' VIB|Frequency (cm^-1)  33.5i\n VIB|Intensities  12\n');
  const joined=joinVibrationData(molden,log);
  assert.equal(joined.rows[0].frequency,-33.5);
  assert.equal(joined.rows[0].intensity,12);
  assert.equal(joined.rows[0].intensityUnit,'source');
  assert.equal(parseCp2kVibrationLog(' VIB|Frequency (cm^-1)  33.5\n VIB|IR int (KM/Mole) 12\n')[0][0].intensityUnit,'km/mol');
  assert.equal(displacedVibration(joined.frame,joined.rows[0],.4,Math.PI/2).atoms[0].position[0],.4);
  assert.match(vibrationDat(joined.rows,'vibration.out',true),/1\t-33.5\t1\t12\tsource/);
  assert.throws(()=>joinVibrationData(molden,[...log,...log]),/唯一/);
});

test('band paths respect sets, occupation evidence and one shared plotting reference',async()=>{
  const [,,,{parseCp2kBands,bandPath,sampledBandEdges,cp2kBandSvg,cp2kBandDat}]=await modules;
  const block=(id,occupation='2')=>'# Set '+id+': 2 special points, 2 k-points, 2 bands\n'+
    '# Special point 1 0 0 0 GAMMA\n# Special point 2 .5 0 0 X\n# Point 1 Spin 1: 0 0 0 .5\n1 -2 '+occupation+
    '\n2 1 0\n# Point 2 Spin 1: .5 0 0 .5\n1 -3 2\n2 0 0\n';
  const parsed=parseCp2kBands(block(1)+block(2)+block(1).slice(0,-6));
  assert.equal(parsed.dropped,1);
  const graph=bandPath(parsed.groups[0]),edges=sampledBandEdges(graph.paths);
  assert.equal(graph.paths.length,2);
  assert.equal(edges.gap,2);
  assert.equal(sampledBandEdges(bandPath(parseCp2kBands(block(1,'1')).groups[0]).paths).partial,true);
  assert.match(cp2kBandSvg({path:graph,edges,low:-6,high:4,zero:.3}).text,/Γ/);
  assert.match(cp2kBandDat(graph,{source:'chain.bs',zero:-1,low:-3,high:3}),/\t-2\t-1\t2/);
});

test('CP2K band sweeps skip incomplete spin pairs without affecting a separate spin-restricted sweep',async()=>{
  const [,,,{parseCp2kBands}]=await modules;
  const block=(id,spins)=>`# Set ${id}: 1 special points, 1 k-points, 2 bands\n# Special point 1 0 0 0 GAMMA\n`+
    spins.map(spin=>`# Point 1 Spin ${spin}: 0 0 0 1\n1 -2 1\n2 1 0\n`).join('');
  const {groups,dropped}=parseCp2kBands(block(1,[1,2])+block(2,[1])+block(1,[1]));
  assert.equal(dropped,1);
  assert.deepEqual(groups.map(group=>group.map(set=>[set.id,set.spins])),[[[1,[1,2]]],[[1,[1]]]]);
});

test('COLVAR and native HILLS use the correct time, extended columns and WT energy scaling',async()=>{
  const [,,,,{parseColvar,parseCp2kHills,cvHistogram,reconstructCp2kFes,matchColvarFrame}]=await modules;
  const table=parseColvar('0 2 3 0 0 0 0 0 0 0 0\n5 4 6 0 0 0 0 0 0 0 0\n',{mode:'cp2k-extended',count:1});
  assert.deepEqual(table.rows[1].values,[6,4]);
  assert.equal(cvHistogram(table.rows,0,1).values.reduce((sum,n)=>sum+n,0),2);
  assert.equal(parseColvar('#! FIELDS time R\n0.001 2\n',{mode:'plumed',clock:'ps'}).rows[0].time,1);
  const hills=parseCp2kHills('0 0 .2 0.001\n1 0 .2 0.001\n',1);
  const fes=reconstructCp2kFes(hills,{mode:'well-tempered',temperature:300,deltaTemperature:300,ranges:[[-1,1]],counts:11});
  assert.equal(fes.factor,2);
  assert.equal(fes.rows[5].fes,0);
  const standard=reconstructCp2kFes(hills,{mode:'standard',ranges:[[-1,1]],counts:11});
  assert.ok(Math.abs(fes.rows[5].hillSum-.054422772491976)<1e-10);
  assert.ok(Math.abs(fes.rows[5].bias-.027211386245988)<1e-10);
  assert.ok(Math.abs(fes.rows[0].fes-.054422772491976*(1-Math.exp(-12.5)))<1e-10);
  assert.equal(fes.rows[0].fes,standard.rows[0].fes);
  assert.equal(fes.rows[0].early,standard.rows[0].early);
  assert.equal(fes.rms,standard.rms);
  assert.equal(fes.rows[5].bias,standard.rows[5].bias/2);
  assert.throws(()=>parseCp2kHills('1 0 .2 .001\n1 0 .2 .001\n',1),/重复/);
  assert.equal(matchColvarFrame([{rows:[{trajectoryIndex:4,time:1.0001}]}],1).trajectoryIndex,4);
  assert.throws(()=>matchColvarFrame([{rows:[{trajectoryIndex:4,time:1},{trajectoryIndex:8,time:1}]}],1),/多个/);
});

test('CP2K 9.1 and 2026.2 native hill amplitudes already include the WT factor',async()=>{
  const [,,,,{parseCp2kHills,reconstructCp2kFes}]=await modules;
  // Single H2 distance, 300 K, WW=0.00010 Ha. First deposit from both binaries.
  const ev=27.211386245988;
  const grid={ranges:[[.92381,1.72381]],counts:5};
  const wt={mode:'well-tempered',temperature:300};
  for (const [settings,height,ratio] of [
    [{mode:'standard'},.00010,1],[{...wt,deltaTemperature:300},.00020,2],
    [{...wt,deltaTemperature:600},.00015,1.5],[{mode:'well-tempered',wtGamma:3},.00015,1.5]
  ]) {
    const native=parseCp2kHills('0.5 1.32381 .20000 '+height,1);
    const out=reconstructCp2kFes(native,{...grid,...settings});
    assert.equal(out.biasToFes,ratio);
    assert.ok(Math.abs(out.rows[2].bias/ev-.00010)<1e-12);
    assert.ok(Math.abs(out.rows[0].fes/ev-height*(1-Math.exp(-2)))<1e-12);
    assert.equal(out.rows[0].early,out.rows[0].fes);
    assert.equal(out.values[0],out.rows[0].fes);
  }
  const native=parseCp2kHills('0.5 1.32381 .20000 .00020\n1 1.38989 .20000 .00018\n1.5 1.49612 .20000 .00017',1);
  // CP2K writes both tables at five decimals. Keep the printed HILLS and
  // the higher-precision restart as separate references for the same run.
  const restart=parseCp2kHills('0.5 1.3238071651306091 .2 .0002\n1 1.3898865813870007 .2 .00018102774163064912\n1.5 1.4961211420352429 .2 .00017122144401079996',1);
  const printedSums=[.0001,.000184688078569322,.00023215447004928916];
  const cvs=[1.32381,1.38989,1.49612],biases=[.00010,.00019,.00023];
  for (const [i,x] of cvs.entries()) {
    const {rows}=reconstructCp2kFes(native.slice(0,i+1),{...wt,deltaTemperature:300,counts:5,ranges:[[x-.02,x+.02]]});
    assert.ok(Math.abs(rows[2].bias/ev-printedSums[i])<1e-14);
    const exactX=restart[i].center[0];
    const ref=reconstructCp2kFes(restart.slice(0,i+1),{...wt,deltaTemperature:300,counts:5,ranges:[[exactX-.02,exactX+.02]]});
    assert.equal(Number((ref.rows[2].bias/ev).toFixed(5)),biases[i]);
  }
  for (const bad of [{wtGamma:1},{wtGamma:0},{wtGamma:Infinity},{wtGamma:3,deltaTemperature:600},
    {deltaTemperature:Infinity},{deltaTemperature:-1},{deltaTemperature:300,temperature:0}])
    assert.throws(()=>reconstructCp2kFes(native,{...wt,...bad}),/WTGAMMA|温度/);
  assert.throws(()=>parseCp2kHills('0.5 1.32 .2 .0002\n1 1.39',1),/第 2 行/);
  assert.throws(()=>parseCp2kHills('#! FIELDS time s sigma height\n0.5 1.32 .2 .0002',1),/PLUMED/);
});

test('native two-dimensional periodic WT maps preserve relative FES and scale the bias only',async()=>{
  const [,,,,{parseCp2kHills,reconstructCp2kFes}]=await modules;
  const hills=parseCp2kHills('0 0 -2 .5 .2 .00015\n1 0 -2 .5 .2 .00015',2);
  const grid={counts:5,ranges:[[-1,1],[-2,2]],periods:[0,4]};
  const wt=reconstructCp2kFes(hills,{...grid,mode:'well-tempered',wtGamma:3});
  const std=reconstructCp2kFes(hills,{...grid,mode:'standard'});
  assert.deepEqual(wt.values,std.values);
  assert.equal(wt.values[2],0);
  assert.equal(wt.values[22],0);
  assert.ok(Math.abs(wt.rows[2].bias/27.211386245988-.0002)<1e-12);
  assert.ok(Math.abs(wt.rows[0].fes/27.211386245988-.0003*(1-Math.exp(-2)))<1e-12);
  assert.equal(wt.rows[0].early,wt.rows[0].fes/2);
  assert.ok(wt.rms>0);
  assert.equal(wt.rms,std.rms);
});

const root=process.env.RDT_CP2K_NEW_SAMPLES;
test('real CP2K 9.1 CUBE, band, Molden and MetaD outputs use the implemented formats', {skip:!root},async()=>{
  const [,{readCube},vibration,bands,meta]=await modules;
  const load=async(dir,name)=>fs.readFile(path.join(root,dir,name),'utf8');
  const cube=await readCube(byteInput(await load('band','chain-ELECTRON_DENSITY-1_0.cube')));
  assert.equal(cube.atoms.length,2);assert.equal(cube.values.length,512);
  const graph=bands.bandPath(bands.parseCp2kBands(await load('band','chain.bs')).groups[0]);
  assert.equal(graph.paths[0].points.length,6);
  const mol=vibration.parseMoldenVibration(await load('vib','waterlike-VIBRATIONS-1.mol'));
  const result=vibration.joinVibrationData(mol,vibration.parseCp2kVibrationLog(await load('vib','cp2k.out')));
  assert.equal(result.rows.length,1);
  assert.ok(result.rows[0].frequency>0);
  const names=await fs.readdir(path.join(root,'meta'));
  const merge=async pattern=>(await Promise.all(names.filter(name=>pattern.test(name)).sort().map(name=>load('meta',name)))).join('\n');
  const cv=meta.parseColvar(await merge(/COLVAR.*metadynLog/i),{mode:'cp2k',count:1});
  const hills=meta.parseCp2kHills(await merge(/HILLS.*metadynLog/i),1);
  assert.equal(cv.rows[0].values.length,1);assert.ok(hills.length>=2);
  const last=cv.rows.at(-1).values[0];
  const reconstructed=meta.reconstructCp2kFes(hills,{mode:'well-tempered',temperature:300,deltaTemperature:300,
    ranges:[[last-.05,last+.05]],counts:11});
  assert.equal(reconstructed.factor,2);
  assert.ok(Math.abs(reconstructed.rows[5].hillSum/27.211386245988-.00027)<1e-5);
  const finalBias=Number((await merge(/COLVAR.*metadynLog/i)).trim().split(/\r?\n/).at(-1).trim().split(/\s+/)[4]);
  assert.ok(Math.abs(reconstructed.rows[5].bias/27.211386245988-finalBias)<1e-5);
});

test('vibrational generation writes finite differences, Molden and an explicit molecular IR switch',async()=>{
  const [,,,,,{defaultCp2kOptions,buildCp2kInput}]=await modules;
  const frame={atoms:[{id:1,element:'H',position:[0,0,0]},{id:2,element:'H',position:[.75,0,0]}],units:'angstrom'};
  const draft=buildCp2kInput(frame,{...defaultCp2kOptions(frame,'modes'),run:'VIBRATIONAL_ANALYSIS',vibrationDx:.015,vibrationIr:true});
  assert.match(draft.text,/RUN_TYPE VIBRATIONAL_ANALYSIS/);
  assert.match(draft.text,/DX \[bohr\] 0\.015/);
  assert.match(draft.text,/MOLDEN_VIB ON/);
  assert.match(draft.text,/INTENSITIES TRUE/);
  const binary=process.env.RDT_CP2K_BINARY,data=process.env.RDT_CP2K_DATA_DIR,dir=process.env.RDT_CP2K_DIRECTORY;
  if (binary && data && dir) {
    const {checkCp2kInWsl}=require('../electron/cp2k-check');
    const checked=await checkCp2kInWsl({text:draft.text,executable:binary,dataDirectory:data,directory:dir,dependencies:[]});
    assert.match(checked.text ?? '',/SUCCESS, the input could be parsed correctly/);
  }
});
test('trajectory event analysis uses CP2K PDB timestamps and skips unspecified elements in element-filtered coordination',async()=>{
  const [{trajectoryEvents}]=await modules;
  const settings={start:0,end:1,kind:'coordination',ids:['1'],clock:'cp2k',cutoff:2,element:'O',periodic:false};
  const result=await trajectoryEvents(i=>({units:'angstrom',explicitIds:true,time:i*2.5,title:'CP2K PDB',atoms:[
    {id:1,element:'Si',position:[0,0,0]},{id:2,element:null,position:[1,0,0]},{id:3,element:'O',position:[0,1,0]}
  ]}),settings);
  assert.deepEqual(result.rows.map(row=>[row.time,row.value]),[[0,1],[2.5,1]]);
});
