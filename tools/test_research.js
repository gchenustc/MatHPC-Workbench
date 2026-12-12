'use strict';
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let summary,source,job,cases,plots,tables,changes;
before(async()=>{
    [summary,source,job,cases,plots,tables,changes]=await Promise.all(
        ['calculation-summary','calculation-source','job-progress','case-summary-view','publication-plot','plot-data','structure-changes']
            .map(k=>import('../web/structure/'+k+'.mjs')));
});
const scan=(engine,text,trace)=>{
    const bytes=new TextEncoder().encode(text);
    return summary.summarizeCalculation(engine,{trace,size:bytes.length,read:async(offset,length)=>bytes.slice(offset,offset+length)});
};
const vaspStart='vasp.5.4.4.18Apr17\n NIONS = 1 IBRION = 0 NSW = 10 ISPIN = 2\n POTIM = 2 NELM = 4 ISIF = 2\n';
const step=(n,time,details=true)=>['--- Iteration '+n+'( 1) ---',' free energy TOTEN = -999 eV',
    '--- aborting loop because EDIFF is reached ---',
    ...(details ? [' number of electron 1 magnetization -1.25',' volume of cell : 512.0',' external pressure = 6.00 kB',
        ' POSITION TOTAL-FORCE (eV/Angst)',' -------',' 0 0 0  3 4 0',' ------']:[]),
    ' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',' free  energy TOTEN = -'+(40+n)+' eV',
    ' energy without entropy = -39.0 energy(sigma->0) = -39.1',
    ' ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM (eV)',' kin. lattice EKIN_LAT=0.0 (temperature 305.1 K)',
    ' total energy ETOTAL = -40 eV',' LOOP+: cpu time 100: real time '+time,''].join('\n');
const cpStart=' **** PROGRAM STARTED AT 2026-01-01\n CP2K| version string: CP2K version 9.1\n GLOBAL| Run type MD\n MD_PAR| Number of time steps  80\n';
const cpStep=(n,seconds,scf='converged in 3 steps')=>[' *** SCF run '+scf+' ***',
    ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -'+n,' MD| Step number    '+n,
    ' MD| Potential energy [hartree]    -'+n+'   -9',' MD| Temperature [K]    300   290',
    ' MD| CPU time per MD step [s]    '+seconds+' 200',' MD| *******',''].join('\n');
const lm='LAMMPS (29 Sep 2021)\nunits metal\nrun 1000\nSetting up Verlet run ...\nStep Temp PotEng Press Volume Fmax CPU CPULeft Timeremain\n'+
    '200 305 -103 2 30 4 0 0 60\n300 306 -104 3 29 5 10 96 50\n';

test('VASP summary uses ionic energy, signed moment, vector norm and real wall-clock timing',async()=>{
    const [r]=await scan('VASP',vaspStart+step(1,2)+step(2,80)+step(3,3));
    assert.equal(r.count,3);assert.equal(r.scf,'converged');assert.equal(r.metrics.energy.value,-43);
    assert.equal(r.metrics.temperature.value,305.1);assert.equal(r.metrics.moment.value,-1.25);
    assert.equal(r.metrics.force.value,5);assert.equal(r.metrics.pressure.value,6);assert.equal(r.metrics.volume.value,512);
    assert.deepEqual(summary.estimateProgress(r),{target:10,left:7,source:'NSW',eta:21});
});
test('VASP gaps, dangling electronic cycle and concatenated outputs never transfer old values',async()=>{
    const a=vaspStart+step(1,3)+step(3,2,false)+'--- Iteration 4( 1) ---\n free energy TOTEN = -500 eV\n';
    const [r]=await scan('VASP',a,{metric:'energy',segment:1});
    assert.deepEqual([...r.curve.gaps],[0,1]);assert.equal(r.metrics.moment,undefined);
    assert.equal(r.metrics.pressure,undefined);assert.equal(r.pending.step,4);assert.equal(r.step,3);
    const runs=await scan('VASP',a+vaspStart+step(1,4)+'VERY BAD NEWS!\n');
    assert.equal(runs.length,2);assert.equal(runs[1].count,1);assert.equal(runs[1].failed,true);
    assert.deepEqual(summary.estimateProgress(runs[1]),{});
    const [relax]=await scan('VASP',vaspStart.replace('IBRION = 0','IBRION = 2')+step(1,4));
    assert.deepEqual(summary.estimateProgress(relax),{});
});
test('CP2K explicit SCF evidence survives later success. Missing final MD summary stays out of the curve',async()=>{
    const [r]=await scan('CP2K',cpStart+cpStep(1,10,'NOT converged')+cpStep(2,4)+' MD| Step number    3\n MD| Potential energy [hartree]    -3   -9\n',
        {metric:'energy',segment:1});
    assert.equal(r.step,2);assert.equal(r.partial,true);assert.equal(r.scfFailures,1);assert.equal(r.scfReports,2);
    assert.equal(r.scf,'unconverged');assert.deepEqual([...r.curve.y],[-1,-2]);assert.equal(r.metrics.energy.unit,'Ha');
    assert.deepEqual(summary.estimateProgress(r),{target:80,left:78,source:'MD_PAR',eta:546});
});
test('CP2K restart counters, force evaluations and incomplete timing are not a new MD run',async()=>{
    const [r]=await scan('CP2K',cpStart+cpStep(110,2)+cpStep(111,4));
    assert.deepEqual(summary.estimateProgress(r),{});
    assert.deepEqual(summary.estimateProgress(r,121),{target:121,left:10,source:'manual',eta:30});
    assert.equal(summary.estimateProgress(r,100).invalid,true);
    const [e]=await scan('CP2K',cpStart+' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -2\n');
    assert.equal(e.evaluations,true);assert.equal(e.step,undefined);assert.deepEqual(summary.estimateProgress(e),{});
});
test('LAMMPS run start, upto and CPULeft are distinct from timeremain and fmax is a component',async()=>{
    const [r]=await scan('LAMMPS',lm);
    assert.equal(r.step,300);assert.equal(r.metrics.energy.value,-104);
    assert.equal(r.metrics.force.quantity,'max |Fᵢ|');assert.equal(r.timing.seconds,.1);
    assert.deepEqual(summary.estimateProgress(r),{target:1200,left:900,source:'run',eta:96,reported:true});
    const [u]=await scan('LAMMPS',lm.replace('run 1000','run 1000 upto').replace('CPULeft','v_unknown'));
    assert.deepEqual(summary.estimateProgress(u),{target:1000,left:700,source:'run',eta:70});
    const [m]=await scan('LAMMPS',lm.replace('run 1000','run $N').replace('CPULeft','v_unknown'));
    assert.deepEqual(summary.estimateProgress(m),{});
});
test('LAMMPS tail, restarts and errors are kept separate in the report',async()=>{
    const rows=await scan('LAMMPS',lm+'Loop time of 10 on 1 procs for 100 steps with 4 atoms\n'+
        'run 200\nStep Temp TotEng\n0 302 -10\n10 303 -11\n20 30',{metric:'temperature',segment:2});
    assert.equal(rows[0].ended,true);assert.deepEqual(summary.estimateProgress(rows[0]),{});
    assert.equal(rows[1].partial,true);assert.equal(rows[1].metrics.energy.quantity,'Etot');
    assert.deepEqual([...rows[1].curve.y],[302,303]);assert.equal(rows[1].metrics.force,undefined);
    const [err]=await scan('LAMMPS','LAMMPS (29 Sep 2021)\nERROR: missing pair style\n');
    assert.equal(err.failed,true);
});

test('case sort keeps units and quantities distinct, missing metrics last and DAT columns aligned',()=>{
    const row=(label,value,quantity,unit)=>({folder:label,name:'file\twith\nnewline',metrics:value!==undefined ? {energy:{quantity,unit,value}} : {}});
    const input=[row('Z'),row('B',2,'Epot','Ha'),row('A',1,'Epot','Ha'),row('C',-100,'Epot','eV'),row('D',-110,'Etot','eV')];
    const out=cases.sortResults(input,'energy',-1);
    assert.equal(out.at(-1).folder,'Z');assert.equal(out.indexOf(input[2])-out.indexOf(input[1]),1);
    const [,header,...rows]=summary.resultsDat(out).slice(0,-1).split('\n');
    assert.equal(rows.length,5);
    for (const line of rows) assert.equal(line.split('\t').length,header.split('\t').length);
    assert.ok(rows.at(-1).includes('NaN'));
});
test('candidate files, stdout deduplication, remote scope and waiting states',()=>{
    const entries=['OUTCAR','test.out','test.out.gz','log.lammps','POSCAR','result.log'].map(name=>({name}));
    entries.push({name:'sub.log',dir:true},{name:'link.out',link:true});
    assert.equal(source.outputCandidates(entries).length,4);
    assert.equal(job.progressSources('/x','/x/test.out',entries,(f,n)=>f+'/'+n).length,4);
    for (const path of ['../x','/x','..','a\\b','\0','']) assert.equal(source.validBasename(path),false);
    for (const code of ['PENDING','CONFIGURING','Q','H']) assert.equal(job.jobPhase(code),'waiting');
    assert.equal(job.jobPhase('R'),'running');assert.equal(job.duration(3610,true),'1 h 10 s');
});
test('automatic large-file guard closes the source without fetching bytes',async()=>{
    const calls=[];
    const reader=source.calculationSource({server:'demo',join:(a,b)=>a+'/'+b,rpc:async action=>{
        calls.push(action);return {size:1e8,source:'temporary'};
    }});
    await assert.rejects(reader.read({folder:'/',name:'OUTCAR'},new AbortController().signal,{autoLimit:32*1024*1024}),e=>e.large);
    assert.deepEqual(calls,['structureStat','structureClose']);
});

test('publication SVG has unique ordinate labels, gaps, dots, escaped notes and annotations',()=>{
    const c={x:[0,1,2,3,4],y:[-9999.00002,-9999,NaN,-9999.00001,-9999],gaps:[0,0,0,0,1],label:'A < B "C"',color:'#882233'};
    const svg=plots.publicationSvg({curves:[c],title:'<script>&',note:'a\u0000b',guides:[{x:3}],regions:[{lo:0,hi:2}]},
        {lineWidth:5,legend:'bottom',font:'Georgia',transparent:true});
    assert.match(svg,/font-family="Georgia/);assert.match(svg,/&lt;script&gt;&amp;/);
    assert.doesNotMatch(svg,/<script|NaN|Infinity|\0|fill="white"/);
    assert.equal((svg.match(/<circle/g)||[]).length,2);
    const values=[...svg.matchAll(/text-anchor="end"[^>]*>([^<]+)/g)].map(m=>m[1]);
    assert.ok(values.length>=3);assert.equal(new Set(values).size,values.length);
    assert.match(svg,/stroke-width="5"/);assert.match(svg,/clip-path="url\(#plot\)"/);
});
test('numeric table overlays handle D exponents and break at missing samples or counter resets',()=>{
    const [a,b]=tables.importPlotTable('\ufeff# columns: Step\tFirst\tSecond\r\n0\t-1D-1\t3\r\n1\t2\t\r\n\r\n2\t4\t6\r\n1\t5\t6\r\n');
    assert.equal(a.label,'First');assert.equal(b.label,'Second');
    assert.deepEqual([...a.y],[-.1,2,4,5]);assert.deepEqual([...a.gaps],[0,0,1,1]);assert.ok(Number.isNaN(b.y[1]));
    assert.equal(tables.importPlotTable('X,"A"\n1,2\n')[0].label,'A');
    const [descending]=tables.importPlotTable('Binding Energy,eV\n8,2\n7,3\n5,1\n4,-2\n');
    assert.equal(descending.xLabel,'Binding Energy');
    assert.deepEqual([...descending.gaps],[0,0,0,0]);
    assert.throws(()=>tables.importPlotTable('step X\n1 2\n3 4 5'),/line:3/);
    assert.throws(()=>tables.importPlotTable('0,,\n1,2,\n'),/empty/);
    const trace=tables.tabularCurve([{x:0,y:null},{x:1,y:7,breakBefore:true},{x:0,y:8}],r=>r.x,r=>r.y);
    assert.ok(Number.isNaN(trace.y[0]));assert.deepEqual([...trace.gaps],[0,1,1]);
});
test('figure style schema excludes files and data, validates ranges and stops excessive ticks',()=>{
    const curve={x:[1,2,3],y:[4,5,6],label:'private.log',color:'#123456',dash:true};
    const preset=plots.plotStyle({xstep:1,filename:'private.log'},[curve]);
    assert.equal(preset.settings.xstep,undefined);assert.doesNotMatch(JSON.stringify(preset),/private/);
    assert.equal(plots.plotStyle({xstep:1},[curve],true).settings.xstep,1);
    const plot=config=>plots.publicationSvg({curves:[curve]},config);
    assert.throws(()=>plot({xmin:2,xmax:1}),/range/);
    assert.throws(()=>plot({xstep:1e-80}),/ticks/);
    assert.throws(()=>plot({xmin:234}),/outside/);
    assert.throws(()=>plot({width:5000,height:5000}),/dimensions/);
    assert.throws(()=>plot({font:'Arial"'}),/style/);
    assert.throws(()=>plot({lineWidth:-1}),/sizes/);
    assert.throws(()=>plots.publicationSvg({curves:[{...curve,visible:false}]}),/empty/);
});
test('publication curves retain narrow peaks and remain bounded for dense monotonic traces',()=>{
    const x=Float64Array.from({length:200000},(_,i)=>i),y=new Float64Array(x.length);
    y[37]=3;y[38]=-4;
    const svg=plots.publicationSvg({curves:[{label:'peaks',x,y}]},{ymin:-4,ymax:3});
    const path=svg.match(/<path d="(M[^"]+)" fill="none" stroke="#17649c"/)?.[1];
    assert.ok(path && path.length<120000);
    assert.ok(new Set([...path.matchAll(/(?:M|L)\S+ ([\d.]+)/g)].map(m=>m[1])).size===3);
});

const common={units:'Å',cell:[[4,0,0],[0,4,0],[0,0,4]],pbc:[true,true,true]};
const atom=(id,x,element='Si',movable)=>({id,element,position:[x,0,0],movable});
test('draft reports match stable IDs through reorder, replicas, constrained substitutions and deletes',()=>{
    const original={...common,atoms:[atom(4,0),atom(7,2),atom(9,3)]};
    const frame={...common,cell:[[8,0,0],[0,4,0],[0,0,4]],atoms:[
        atom(9,3,'Si',[true,true,true]),atom(4,1,'Al',[false,true,false]),atom(10,4),atom(11,6)]};
    const source={original,frame,removedIds:new Set(['7']),replicaIds:new Set(['10'])};
    const saved=JSON.stringify(source);
    const r=changes.structureChanges(source);
    assert.deepEqual(r.counts,{element:1,constraint:1,moved:1,deleted:1,replica:1,added:1});
    assert.equal(r.nMatched,2);assert.equal(r.rows.length,5);assert.equal(r.maxId,4);
    assert.equal(r.rms,Math.SQRT1_2);assert.equal(r.latticeChanged,true);assert.equal(r.after.volume,128);
    assert.equal(r.canWrap,false);assert.throws(()=>changes.structureChanges(source,{periodic:true}),/晶胞/);
    const subset=changes.selectChanges(r,{type:'constraint',query:'al'});
    assert.equal(subset.length,1);assert.equal(subset[0].after.flags,'FTF');
    assert.equal(changes.selectChanges(r,{min:.2}).length,1);
    assert.match(changes.changesDat(r,subset),/Atom rows exported: 1 \/ 5/);
    assert.equal(JSON.stringify(source),saved);
});
test('minimum-image report changes displacements only for known periodic axes and preserves raw coordinates',()=>{
    const source={original:{...common,atoms:[atom(1,3.75)]},frame:{...common,atoms:[atom(1,.25)]}};
    const direct=changes.structureChanges(source),mic=changes.structureChanges(source,{periodic:true});
    assert.equal(direct.max,3.5);assert.equal(mic.max,.5);assert.deepEqual(mic.rows[0].delta,[.5,0,0]);
    assert.deepEqual(mic.rows[0].after.position,[.25,0,0]);assert.equal(source.frame.atoms[0].position[0],.25);
    const r=changes.structureChanges({...source,frame:{...source.frame,pbc:[false,true,true],origin:[1,0,0]}});
    assert.equal(r.canWrap,false);assert.equal(r.boundaryChanged,true);assert.equal(r.originChanged,true);
    assert.throws(()=>changes.structureChanges({...source,frame:{...common,atoms:[atom(1,0),atom(1,1)]}}),/ID/);
});

test('a multi-run overlay collects requested traces in one scan without crossing a segment boundary',async()=>{
    const input=cpStart+cpStep(1,4)+cpStep(2,6)+' PROGRAM ENDED AT 2026-01-01\n'+
        cpStart+cpStep(5,4)+cpStep(6,8)+' PROGRAM ENDED AT 2026-01-01\n'+cpStart+cpStep(8,3);
    const runs=await scan('CP2K',input,{metric:'energy',segments:[1,3]});
    assert.equal(runs.length,3);
    assert.deepEqual([...runs[0].curve.y],[-1,-2]);assert.equal(runs[1].curve,undefined);assert.deepEqual([...runs[2].curve.y],[-8]);
});
test('the latest pending VASP step is independent of an earlier gap in the same file',async()=>{
    const pending=n=>'--- Iteration '+n+'( 1) ---\n free energy TOTEN = -500 eV\n';
    const [r]=await scan('VASP',vaspStart+step(1,2)+pending(2)+step(3,3)+pending(4));
    assert.equal(r.step,3);assert.equal(r.pending.step,4);assert.equal(r.metrics.energy.value,-43);
    const [finished]=await scan('VASP',vaspStart+step(1,2)+pending(2)+step(3,3)+pending(4)+step(5,4));
    assert.equal(finished.step,5);assert.equal(finished.pending,undefined);
});
test('CP2K spin maxima remain separate from a whole-cell magnetic moment',async()=>{
    const population=' Mulliken Population Analysis\n # Atom Element Kind Net charge Spin moment\n'+
        ' 1 H 1 0 -0.2\n 2 H 1 0 0.5\n # Total charge and spin 0 0.3\n';
    const [r]=await scan('CP2K',cpStart+cpStep(1,1).replace(' ENERGY|',population+' ENERGY|'));
    assert.deepEqual(r.metrics.moment,{quantity:'Mulliken max |Mᵢ|',unit:'μB',value:.5});
});
