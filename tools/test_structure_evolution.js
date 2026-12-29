'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const modules=Promise.all(['network-graph','network-rings'].map(n=>import('../web/structure/'+n+'.mjs')));
const frame=(points,box=0,step=0)=>({units:'angstrom',step,origin:[0,0,0],explicitIds:true,
    cell:box?(typeof box==='number'?[[box,0,0],[0,box,0],[0,0,box]]:box):null,pbc:Array(3).fill(!!box),
    atoms:points.map(([x,y=0,z=0,element='N',id],i)=>({element,id:id??i+1,position:[x,y,z]}))});
async function inspect(f,uniform,max=8,opts={}){
    const [{periodicGraph,components},{shortestRings}]=await modules;
    const graph=periodicGraph(f,{uniform,...opts});
    return {graph,parts:components(graph),rings:shortestRings(graph,max)};
}

test('finite fragments, chemical formulae, explicit pair overrides and disconnected singletons',async()=>{
    const f=frame([[0,0,0,'O'],[1,0,0,'H'],[0,1,0,'H'],[7,0,0,'C'],[10],[11]]);
    const {parts,graph}=await inspect(f,1.05);
    assert.deepEqual([...parts.species],[['H2O',1],['C',1],['N2',1]]);
    assert.equal(parts.stats.isolated,1);assert.equal(parts.stats.molecules,2);
    assert.equal(parts.stats.largest,3);assert.equal(graph.byPair.get('H–O'),2);
    assert.deepEqual([...(await inspect(f,1.05,0,{overrides:[['N–N',0]]})).parts.species],[['H2O',1],['C',1],['N',2]]);
    await assert.rejects(inspect({...f,units:'native'},0),/截断/);
    await assert.rejects(inspect(frame([[0],[2]],2),1),/重合/);
});
test('a bonded pair across a cell face remains a finite molecule even with distant images',async()=>{
    const {parts,graph,rings}=await inspect(frame([[.1],[29.9]],10),.4);
    assert.equal(graph.edges.length,1);assert.equal(graph.edges[0].shift[0],-3);
    assert.deepEqual([...parts.species],[['N2',1]]);
    assert.deepEqual([...parts.dim],[0,0]);assert.equal(rings.total,0);
});
test('rank, winding and primitive cell multiplicity on a chain, square net and 3D simple cubic lattice',async()=>{
    const f=frame([[0]],1);
    for(let d=1;d<=3;d++){
        f.pbc=[true,d>=2,d>=3];
        const {graph,parts,rings}=await inspect(f,1.01,6);
        assert.equal(graph.edges.length,d);assert.equal(parts.cn[0],2*d);
        assert.equal(parts.dim[0],d);assert.equal(parts.stats.molecules,0);
        assert.equal(rings.counts[4],d*(d-1)/2);assert.equal(rings.counts[6],d===3?4:0);
        assert.equal(rings.members[4][0],4*rings.counts[4]);
        assert.equal(rings.total,rings.counts[4]+rings.counts[6]);
    }
    const chain=await inspect(frame([[0],[1],[2]],[[3,0,0],[0,10,0],[0,0,10]]),1.01);
    assert.equal(chain.rings.total,0);assert.equal(chain.parts.stats.chains,1);
    assert.equal((await inspect(f,1.01,6,{boundary:'open'})).parts.stats.isolated,1);
});
test('triclinic triangular lattice and a translated, skew primitive cell have the same rings',async()=>{
    for(const cell of [[[1,0,0],[.5,Math.sqrt(.75),0],[0,0,8]],[[1,0,0],[7.5,Math.sqrt(.75),0],[0,0,8]]]){
        const {parts,rings}=await inspect(frame([[0]],cell),1.01,6);
        assert.equal(parts.stats.sheets,1);assert.equal(parts.cn[0],6);
        assert.equal(rings.counts[3],2);assert.equal(rings.total,2);
    }
});
test('a finite ring crossing a boundary is counted once. A chord or shorter external path rejects the long loop',async()=>{
    const square=frame([[4.5,0],[.5,0],[.5,1],[4.5,1]],5);
    const {rings,parts}=await inspect(square,1.01);
    assert.equal(rings.total,1);assert.equal(rings.counts[4],1);assert.equal(parts.dim[1],0);
    assert.deepEqual([...rings.members[4]],[1,1,1,1]);
    const dense=await inspect(square,1.45);
    assert.equal(dense.rings.counts[3],4);assert.equal(dense.rings.total,4);
    const hex=Array.from({length:6},(_,i)=>[Math.cos(i*Math.PI/3),Math.sin(i*Math.PI/3)]);
    assert.equal((await inspect(frame(hex),1.02)).rings.counts[6],1);
    assert.equal((await inspect(frame([...hex,[0]]),1.02)).rings.counts[6],0);
    const [,{shortestRings}]=await modules;
    assert.deepEqual(shortestRings(dense.graph,8,{budget:4}),{limited:true});
});
test('ring counts match an independent exhaustive enumeration of 90 small random graphs',async()=>{
    const [,{shortestRings}]=await modules;
    let seed=8284;
    const random=()=>((seed=(seed*48271)%2147483647)/2147483647);
    for(let t=0;t<90;t++){
        const n=4+t%5,max=3+(t%6),adj=Array.from({length:n},()=>[]);
        const dist=adj.map((_,i)=>adj.map((_,j)=>i===j?0:Infinity));
        for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)if(random()<.48){
            dist[i][j]=dist[j][i]=1;
            adj[i].push({j,s:[0,0,0]});adj[j].push({j:i,s:[0,0,0]});
        }
        for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)dist[i][j]=Math.min(dist[i][j],dist[i][k]+dist[k][j]);
        const counts=Array(max+1).fill(0);
        function walk(path){
            const m=path.length;
            for(const {j} of adj[path.at(-1)]){
                if(j===path[0] && m>=3 && path[1]<path.at(-1)){
                    if(path.every((a,u)=>path.every((b,v)=>dist[a][b]===Math.min(Math.abs(u-v),m-Math.abs(u-v)))))counts[m]++;
                }else if(m<max && j>path[0] && !path.includes(j))walk([...path,j]);
            }
        }
        for(let i=0;i<n;i++)walk([i]);
        assert.deepEqual(shortestRings({adj},max).counts,counts);
    }
});

const series=import('../web/structure/network-series.mjs');
async function scan(input,opts={}){
    const {networkScan}=await series;
    const scan=networkScan({uniform:1.2,persistence:2,...opts});
    input.forEach((f,i)=>scan.append(f,i));
    return scan.finish();
}
const pairFrame=(x,i)=>frame([[0],[x]],10,i*10);
test('confirmed events use first changed sample, bridge short oscillations and censor both edges',async()=>{
    const observations=[4,1,4,1,1,3,1,4,4,1,1,3];
    const data=await scan(observations.map(pairFrame));
    assert.deepEqual(data.events.map(e=>[e.k,e.formed]),[[3,true],[7,false],[9,true]]);
    assert.deepEqual(data.intervals.map(x=>[x.first,x.last,x.seen,x.end]),[[3,6,3,7],[9,10,2,null]]);
    assert.deepEqual(data.rows.map(row=>row.bonds),observations.map(x=>+(x===1)));
    assert.deepEqual(data.rows.map(row=>row.species.get('N2')||0),observations.map(x=>+(x===1)));
    assert.equal(data.rows[3].formed,1);assert.equal(data.rows[7].broken,1);
    const flicker=await scan(observations.map(pairFrame),{persistence:1});
    assert.equal(flicker.events.length,8);
    const left=await scan([1,1,2,2].map(pairFrame));
    assert.deepEqual(left.events,[{ref:0,k:2,formed:false}]);
    assert.equal(left.intervals[0].first,0);
});
test('stable IDs across permutations and face crossings do not manufacture bond changes',async()=>{
    const {currentSites}=await series;
    const frames=[.5,9.5,.7,9.6].map((x,k)=>frame([[0],[x],[5]],10,k));
    frames[1].atoms.reverse();frames[2].atoms.push(frames[2].atoms.shift());
    const s=await scan(frames);
    assert.equal(s.events.length,0);assert.equal(s.intervals.length,1);
    assert.deepEqual([...currentSites(s,frames[1])],[2,1,0]);
    assert.equal(s.rows[2].cn,2/3);
    const double=frame([[0],[1]],[[2,0,0],[0,6,0],[0,0,6]],4);
    double.atoms.push({element:'N',position:[0,3,3],id:3});
    const a=await scan([...frames,double]);
    assert.equal(a.excluded,1);assert.equal(a.intervals.length,0);
    assert.equal(a.rows.at(-1).chains,1);assert.equal(a.rows.at(-1).bonds,2);
});
test('order, clock, boundary and identity guards reject ambiguous scans',async()=>{
    const input=[1,1,1].map(pairFrame);
    await assert.rejects(scan([...input,...input]),/回退/);
    await assert.rejects(scan(input,{persistence:4}),/持续/);
    input[1].pbc[0]=false;
    await assert.rejects(scan(input),/周期边界/);input[1].pbc[0]=true;
    input[2].atoms[0].id=2;await assert.rejects(scan(input),/重复/);
    input[2].explicitIds=false;await assert.rejects(scan(input),/ID/);
    for(const f of input)f.explicitIds=false;
    await assert.rejects(scan(input),/顺序/);
    assert.equal((await scan(input,{assumeOrder:true})).intervals.length,1);
    input[2].atoms[0].element='O';await assert.rejects(scan(input,{assumeOrder:true}),/元素/);
});
test('read only explicit CP2K XYZ step headers, CP2K PDB fields and known LAMMPS clocks',async()=>{
    const {networkInput}=await series;
    const model={...pairFrame(1,1),title:' i =   10, time =   5.000, E = -1.23D+02'};
    assert.equal(networkInput(model).cp2kEnergy,-123);assert.equal(networkInput(model).time,5);
    assert.equal(networkInput({...model,step:11}).time,undefined);
    const pdb={...pairFrame(1,0),energy:-12,time:5};
    assert.equal(networkInput(pdb).cp2kEnergy,-12);
    assert.equal(networkInput({...pdb,lammps:true,sourceUnits:'metal'}).time,5000);
    assert.equal(networkInput({...pdb,lammps:true}).time,undefined);
    assert.equal(networkInput({...pdb,lammps:true,sourceUnits:'lj'}).timeUnit,'τ');
});

const stats=import('../web/structure/md-statistics.mjs');
test('MD correlation agrees with direct sums. Moving and block means use observed values only',async()=>{
    const {mdStatistics}=await stats;
    const x=Array.from({length:127},(_,i)=>5e5+i*.25),y=x.map((_,i)=>Math.sin(i*.71)+i*.001);
    const s=mdStatistics({x,y},{window:5,block:6});
    assert.equal(s.remainder,1);assert.equal(s.blocks.length,21);
    assert.ok(Number.isNaN(s.rolling[3]));
    assert.ok(Math.abs(s.rolling[4]-y.slice(0,5).reduce((a,b)=>a+b)/5)<1e-12);
    assert.ok(Math.abs(s.blocks[1].avg-y.slice(6,12).reduce((a,b)=>a+b)/6)<1e-12);
    const d=y.reduce((a,v)=>a+(v-s.avg)**2,0);
    s.acf.forEach((v,k)=>{
        const direct=y.slice(k).reduce((a,t,i)=>a+(t-s.avg)*(y[i]-s.avg),0)/d;
        assert.ok(Math.abs(direct-v)<1e-10);
    });
    assert.ok(s.effective>1 && s.effective<s.n);
    assert.equal(s.tau,s.g*.125);
    const linear=mdStatistics({x,y:x.map(v=>4*v-8)});
    assert.equal(linear.candidate,undefined);assert.equal(linear.trend.slope,4);
    assert.equal(mdStatistics({x,y:x.map(()=>1)}).reason,'constant');
});
test('diagnostic curves keep finite nonconstant ranges and distinct tick labels near a large offset',async()=>{
    const {plotBounds}=await import('../web/structure/evolution-chart.mjs');
    const {ticks}=await import('../web/structure/science-plot.mjs');
    for(const [low,high] of [[1e12,1e12+1/8192],[-1e12,-1e12+7/8192],[0,1e-14],[800,800+1e-10]]){
        assert.deepEqual(plotBounds([[NaN,low],[high]]),[low,high]);
        const axis=ticks(low,high);
        assert.ok(axis.length>=2);
        assert.equal(new Set(axis.map(t=>t.label)).size,axis.length);
        assert.ok(axis.every((t,i)=>t.value>=low&&t.value<=high&&(!i||t.value>axis[i-1].value)));
    }
    for(const n of [0,1e12,-1e12]){
        const [a,b]=plotBounds([[n,n]]);
        assert.ok(a<n&&b>n);
    }
    assert.deepEqual(plotBounds([[NaN]]),[0,1]);
    assert.deepEqual(ticks(-2,2,4).map(t=>t.label),['-2','-1','0','1','2']);
});
test('large observable baselines preserve sample SD, block SEM, fitted values and correlation',async()=>{
    const {mdStatistics}=await stats;
    const {statisticsDat}=await import('../web/structure/md-study.mjs');
    const x=Array.from({length:8},(_,i)=>i),d=1/8192;
    for(const origin of [1e12,-1e12,1e12+d]){
        const r=mdStatistics({x,y:x.map(i=>origin+i%2*d)},{block:1});
        assert.ok(Math.abs(r.sd/d-Math.sqrt(2/7))<1e-12);
        assert.ok(Math.abs(r.sem/d-Math.sqrt(1/28))<1e-12);
        assert.ok(Math.abs(r.acf[1]+.875)<1e-12);
        const blocks=mdStatistics({x,y:[0,1,0,0,1,0,1,1].map(i=>origin+i*d)},{block:2});
        assert.ok(Math.abs(blocks.sem/d-Math.sqrt(1/24))<1e-12);
        const y=x.map(i=>origin+i*d),linear=mdStatistics({x,y});
        const dat=statisticsDat({series:{label:'E',y},axis:{basis:'file',unit:'fs',x},result:linear,view:'raw',source:'fixture'});
        assert.deepEqual(dat.trim().split('\n').filter(line=>!line.startsWith('#')).map(line=>Number(line.split('\t')[4])),y);
    }
});
test('equilibration suggestions reject drift and guard short, uneven and discontinuous intervals',async()=>{
    const {mdStatistics}=await stats;
    const x=Array.from({length:720},(_,i)=>i*2);
    let seed=42;
    const y=x.map((_,i)=>{seed=seed*48271%2147483647;return seed/2147483647+Math.max(160-i,0);});
    const s=mdStatistics({x,y});
    assert.ok(s.candidate.start>=140 && s.candidate.start<240,JSON.stringify(s.candidate));
    assert.equal(mdStatistics({x,y},{start:672,stop:679}).reason,'short');
    assert.equal(mdStatistics({x,y,gaps:x.map((_,k)=>k===456)}).reason,'gap');
    assert.throws(()=>mdStatistics({x,y},{window:721}),/滑动/);
    assert.throws(()=>mdStatistics({x,y},{block:361}),/分块/);
    y[478]=NaN;
    const missing=mdStatistics({x,y});
    assert.equal(missing.missing,1);assert.equal(missing.reason,'gap');assert.equal(missing.acf,undefined);
    assert.equal(missing.dt,undefined);assert.equal(missing.interruptions,1);
    const sparse=mdStatistics({x,y:y.map((v,i)=>i%2?v:NaN)});
    assert.equal(sparse.dt,4);assert.equal(sparse.missing,360);
    x[23]=x[22];assert.throws(()=>mdStatistics({x,y}),/回退/);
});
test('a large clock origin cannot flatten an exact linear trend or hide irregular sampling',async()=>{
    const {mdStatistics}=await stats;
    for(const origin of [0,-1e12,1e12]){
        const x=Array.from({length:10},(_,i)=>origin+i/8192);
        const y=x.map(t=>1+2*(t-origin));
        const r=mdStatistics({x,y});
        assert.equal(r.trend.slope,2);
        assert.equal(r.change,y.at(-1)-y[0]);
        assert.equal(r.dt,1/8192);
        const uneven=[0,1,2,3,10,11,12,13,14,15].map(i=>origin+i/2048);
        const skipped=mdStatistics({x:uneven,y});
        assert.equal(skipped.reason,'irregular');assert.equal(skipped.dt,undefined);
        assert.equal(skipped.acf,undefined);assert.equal(skipped.candidate,undefined);
    }
    const x=Array.from({length:10},(_,i)=>1e12+i/10);
    assert.ok(Math.abs(mdStatistics({x,y:x.map((_,i)=>i%3)}).dt-.1)<1e-12);
});

const thermo=import('../web/structure/evolution-thermo.mjs');
async function readLog(engine,text,format){
    const {summarizeCalculation}=await import('../web/structure/calculation-summary.mjs');
    const data=Buffer.from(text);
    return summarizeCalculation(engine,{size:data.length,read:async(i,n)=>data.subarray(i,i+n),trace:{network:true,format}});
}
test('VASP 5.4.4 tables distinguish TOTEN from ETOTAL and align by ionic step, not file row',async()=>{
    const sample=['vasp.5.4.4','NIONS = 2 IBRION = 0 POTIM = 2.5 NSW = 8',...[2,3,6].flatMap(n=>[
        '--- Iteration '+n+'( 1) ---','free energy TOTEN = -2 eV','FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
        'free energy TOTEN = -'+n+' eV','energy without entropy = -'+n+' energy(sigma->0) = -'+n,
        'ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM (eV)','kin. lattice EKIN_LAT=0.0 (temperature 303 K)',
        'total energy ETOTAL = -2 eV','LOOP+: cpu time 1']),''].join('\n');
    const [result]=await readLog('VASP',sample);
    const {matchThermo,scanAxis}=await thermo;
    const rows=[2,3,4,6].map((step,index)=>({step,index,n:2,frame:index+1}));
    const table=matchThermo(rows,result);
    assert.equal(table.matches,3);
    assert.deepEqual([...table.columns.find(c=>c.id==='log-energy').values],[-2,-3,NaN,-6]);
    assert.deepEqual([...table.columns.find(c=>c.id==='log-total').values],[-2,-2,NaN,-2]);
    assert.deepEqual([...table.times],[0,2.5,NaN,10]);
    assert.equal(scanAxis(rows,table).unit,'step');
    assert.equal(scanAxis(rows.filter(r=>r.step!==4),matchThermo(rows.filter(r=>r.step!==4),result)).unit,'fs');
    assert.throws(()=>matchThermo(rows,{...result,atoms:11}),/原子数/);
});
test('CP2K 9.1 logs and .ener restarts stay separate. Duplicate steps or inconsistent time fail closed',async()=>{
    const sample=['CP2K| version string: CP2K version 9.1','GLOBAL| Run type MD',...[0,10].flatMap(n=>[
        ' MD| Step number   '+n,' MD| Time [fs]          '+n,' MD| Temperature [K]    301.0    300.0',
        ' MD| Potential energy [hartree]                  -4.25',' MD| *********']),' PROGRAM ENDED AT 12:00',''].join('\n');
    const [result]=await readLog('CP2K',sample);
    assert.deepEqual([...result.columns.find(c=>c.id==='temperature').values],[301,301]);
    const text='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n0 0 1 340 -5 -4 0.2\n10 10 1 350 -5 -4 0.2\n';
    const runs=await readLog('CP2K',text+text.replace('350','555'),'ener');
    assert.equal(runs.length,2);
    const {matchThermo,scanAxis}=await thermo;
    const rows=[0,10].map((step,index)=>({step,index,n:2,time:step,timeUnit:'fs',frame:index+1}));
    const linked=matchThermo(rows,runs[1]);
    assert.deepEqual([...linked.columns.find(c=>c.id==='log-temperature').values],[340,555]);
    assert.equal(scanAxis(rows,linked).basis,'file');
    assert.throws(()=>matchThermo(rows,{...runs[1],steps:[10,10]}),/重复/);
    rows[1].time=5;
    assert.throws(()=>matchThermo(rows,result),/时间/);
});
test('same-step log matching stays local when the clock origin shifts and rejects reduced vs physical time',async()=>{
    const {matchThermo,scanAxis}=await thermo;
    const steps=[0,10,20];
    for(const [engine,timeUnit,unit,factor] of [['CP2K','fs','fs',1],['LAMMPS','ps','fs',1e3],
        ['LAMMPS','nano','fs',1e6],['LAMMPS','τ','τ',1]]){
        for(const base of [0,1e12,-1e12]){
            const rows=steps.map((step,i)=>({step,index:i,n:2,time:base+i/10,timeUnit:unit}));
            const table={engine,timeUnit,steps,gaps:[0,0,0],columns:[{id:'temperature',values:[1,2,3]}],
                times:rows.map(r=>Number(String(r.time)+'e-'+Math.log10(factor)))};
            const linked=matchThermo(rows,table);
            assert.deepEqual([...linked.times],rows.map(r=>r.time));
            for(const shift of [1,10000,-10000]){
                const shifted=table.times.map(t=>t+shift/factor);
                assert.throws(()=>matchThermo(rows,{...table,times:shifted}),/时间不一致/);
            }
            assert.throws(()=>matchThermo(rows.map(row=>({...row,timeUnit:unit==='τ'?'fs':'τ'})),table),/时间/);
            const noClock=rows.map(({time,...row})=>row);
            assert.equal(scanAxis(noClock,matchThermo(noClock,table)).basis,'log');
            if(unit==='fs')assert.equal(matchThermo(rows,{...table,engine:'VASP',times:[0,.1,.2]}).matches,3);
        }
    }
});
test('network links respect printed LAMMPS precision without matching adjacent frames',async()=>{
    const {matchThermo}=await thermo;
    const [table]=await readLog('LAMMPS','units metal\nthermo_style custom step time temp\nrun 2\nStep Time Temp\n0 123.45678 300\n1 123.45778 310\n2 123.45878 320\nLoop time of 1 on 1 procs for 2 steps with 2 atoms\n');
    const rows=[0,1,2].map(step=>({step,index:step,time:123456.784+step,n:2,timeUnit:'fs'}));
    assert.equal(matchThermo(rows,table).matches,3);
    assert.throws(()=>matchThermo(rows.map(row=>({...row,time:row.time+.002})),table),/时间不一致/);
    const fine=rows.map(r=>({...r,time:r.step*1e-5}));
    assert.throws(()=>matchThermo(fine,{...table,timeUnit:'fs',times:[1e-5,2e-5,3e-5]}),/时间不一致/);
});
test('calibration keeps exact step offsets even when an intermediate product exceeds the safe range',async()=>{
    const {matchThermo,scanAxis}=await thermo;
    const first=-Number.MAX_SAFE_INTEGER,stride=3002399751580331;
    const rows=[{index:0},{index:3}],table={engine:'CP2K',steps:[first,2],times:[],gaps:[0,0],
        columns:[{id:'temperature',values:[300,310]}]};
    const linked=matchThermo(rows,table,{first,stride});
    assert.deepEqual([...linked.keys],[first,2]);
    assert.equal(linked.matches,2);
    assert.throws(()=>scanAxis(rows,linked,{mode:'manual',dt:.5}),/步号|步长/);
    assert.throws(()=>matchThermo(rows,table,{first:1,stride}),/步号/);
});
test('LAMMPS metal time is normalized to fs, gapped data stay empty and unnumbered frames require calibration',async()=>{
    const [table]=await readLog('LAMMPS','units metal\nthermo_style custom step time temp press pe etotal\nrun 50\nStep Time Temp Press PotEng TotEng\n0 0 300 2 -3 5\n20 0.02 400 4 -2 6\n40 0.04 500 5 -1 8\nLoop time of 1 on 1 procs for 50 steps with 2 atoms\n');
    const {matchThermo,scanAxis}=await thermo;
    const rows=[5,7,9].map(index=>({index,n:2,frame:index+1}));
    assert.throws(()=>matchThermo(rows,table),/手动/);
    assert.throws(()=>matchThermo(rows,table,{first:2,stride:1}),/相同/);
    const m=matchThermo(rows,table,{first:0,stride:10});
    assert.deepEqual([...m.times],[0,20,40]);
    assert.deepEqual([...m.columns.find(c=>c.id==='log-pressure').values],[2,4,5]);
    assert.deepEqual([...scanAxis(rows,m).x],[0,20,40]);
    assert.deepEqual([...scanAxis(rows,m,{mode:'manual',dt:.5}).x],[0,10,20]);
    assert.deepEqual([...scanAxis(rows,null,{mode:'manual',dt:.5}).x],[0,1,2]);
});

test('site, formula, contact and series tables distinguish censored intervals, IDs, manual time and zero populations',async()=>{
    const {networkDat,contactDat,populationsDat,evolutionChannels,rateInfo,evolutionDat,seriesFor}=await import('../web/structure/evolution-data.mjs');
    const frames=[3,1,1,1,3,3,1,1].map(pairFrame);
    const result=await scan(frames);
    const {channels,axis}=evolutionChannels(result,null,{mode:'manual',dt:.5},(_,en)=>en);
    const finite=channels.find(c=>c.id==='species_N2');
    assert.deepEqual([...seriesFor(result,finite).y],[0,1,1,1,0,0,1,1]);
    assert.equal(rateInfo(result,axis,'N–N').mean,15);
    assert.match(contactDat(result,axis,null,'N–N',true,'broken'),/broken\t1\t2\tN–N\t5\t40\t20\t6/);
    assert.match(contactDat(result,axis,null,'',false),/7\t8\tNaN\t2\t0\t1\tNaN/);
    assert.match(evolutionDat(result,axis,null,[finite]),/species_N2\n1\t0\t0\tNaN\tNaN\t0\n/);
    assert.match(populationsDat(result,axis,null),/N2\t1/);
    const a={...frames[1],units:'Å'};
    assert.match(networkDat((await series).snapshot(a,{uniform:1.2},1),a,'sites'),/distance_unit=Å/);
});
test('overlay paths unwrap periodic rings on a nearby image and honor hidden atoms',async()=>{
    const {networkPaint}=await import('../web/structure/network-visual.mjs');
    const f=frame([[4.5,0],[.5,0],[.5,1],[4.5,1]],5);
    const s=(await series).snapshot(f,{uniform:1.1},0);
    const map=networkPaint(s,f,{mode:'rings',ringSize:4,example:s.rings.examples[4][0]});
    const lines=map.drawing(f,()=>true).lines;
    assert.equal(lines.length,4);
    assert.ok(lines.every(e=>Math.hypot(...e.from.map((a,k)=>a-e.to[k]))===1));
    assert.equal(map.drawing(f,i=>i!==1).lines.length,2);
    const b=networkPaint(s,f,{mode:'events',events:[{i:0,j:1,formed:false}]});
    assert.ok(b.drawing(f,()=>true).lines[0].dash);
    assert.equal(b.hits.size,2);
});
test('standalone LAMMPS snapshots accept a named custom property and reject a step reset',async()=>{
    const {studyModel}=await import('../web/structure/log-study.mjs');
    const run={columns:[{key:'step'},{key:'temp',unit:'K'},{key:'c_7',name:'c_7',unit:'eV'}]};
    const rows=[2,4,6,8].map(step=>({step,values:[step,300+step,step*10]}));
    const series=()=>studyModel({engine:'LAMMPS',rows,run,column:2},(_,en)=>en);
    const m=series();
    assert.equal(m.initial,'column');assert.deepEqual([...m.read('column').y],[20,40,60,80]);
    rows[3].step=0;
    assert.throws(series,/increasing step/);
});
test('regular sparse records report missing data without a plateau and dense charts keep spikes and gaps',async()=>{
    const {atPosition,strokeSeries}=await import('../web/structure/evolution-chart.mjs');
    const x=Array.from({length:80},(_,i)=>i),y=x.map(i=>i%2===0?Math.sin(i):NaN);
    const s=(await stats).mdStatistics({x,y});
    assert.equal(s.reason,'gap');assert.equal(s.candidate,undefined);assert.equal(s.acf,undefined);
    assert.equal(atPosition([1,3,9,10],7),2);
    const drawing=[];
    const ctx={save(){},restore(){},setLineDash(){},beginPath(){},stroke(){},moveTo(x,v){drawing.push([0,v]);},
        lineTo(x,v){drawing.push([1,v]);},fillRect(){}};
    strokeSeries(ctx,[1,2,3,4,5,6,7],[1,5,-4,2,NaN,9,11],null,()=>2,x=>x,'blue');
    assert.deepEqual(drawing,[[0,1],[1,5],[1,-4],[1,2],[0,9],[1,11]]);
});

test('MD checks follow the plotted measurement and clock without treating a target as a sample',async()=>{
    const {studyModel}=await import('../web/structure/log-study.mjs');
    const {statisticsDat}=await import('../web/structure/md-study.mjs');
    const {mdStatistics}=await stats;
    const en=(_,en)=>en,values=[300,302,304,306,308];
    const rows=values.map((temperature,i)=>({step:i+11,data:{temperature:i===2?undefined:temperature,
        etotal:-100+i,pressure:i*2},supplement:{temperature:999},companion:{line:i+21,disagrees:[]}}));
    rows[2].supplement.temperature=304;
    const run={kind:'md',settings:{TEBEG:600,TEEND:600}};
    const vasp={engine:'VASP',run,rows,fields:['temperatureTarget','temperature'],axisKey:'fs',manualDt:.5};
    const cp={engine:'CP2K',run:{meta:{type:'MD'}},fields:['temperature'],axisKey:'fs',
        rows:values.map((temperature,i)=>({step:i+11,time:i*.5,temperature,temperatureAverage:800,conserved:50+i}))};
    const lmp={engine:'LAMMPS',run:{columns:[{key:'step'},{key:'time',unit:'fs'},{key:'temp',unit:'K'}]},
        column:2,axisKey:'time',rows:values.map((v,i)=>({step:i+11,values:[i+11,i*.5,v]}))};
    for(const input of [vasp,cp,lmp]){
        const m=studyModel(input,en);
        assert.equal(m.initial,'temperature');assert.equal(m.axis.unit,'fs');
        const s=m.read(m.initial),r=mdStatistics({x:m.axis.x,...s});
        assert.deepEqual([...s.y],values);assert.equal(r.n,5);assert.equal(r.trend.slope,4);
        const step=studyModel({...input,axisKey:'step'},en);
        assert.equal(step.axis.unit,'step');assert.deepEqual([...step.axis.x],[11,12,13,14,15]);
        assert.ok(step.describe(1).includes('Step 12'));
        if(input===lmp)continue;
        const ps=studyModel({...input,axisKey:'ps'},en);
        assert.equal(ps.axis.unit,'ps');assert.equal(ps.axis.x[4],.002);
        const ref=studyModel({...input,fields:[input===cp?'temperatureAverage':'temperatureRescale']},en);
        assert.equal(ref.initial,'temperature');assert.deepEqual([...ref.read(ref.initial).y],values);
        assert.match(ref.notes[0],/measured/);
    }
    const {axis,read}=studyModel(vasp,en),series=read('temperature');
    const result=mdStatistics({x:axis.x,...series});
    assert.equal(axis.basis,'manualStep');assert.deepEqual([...series.oszicarLines],[0,0,23,0,0]);
    const dat=statisticsDat({axis,series,result,source:'VASP',view:'raw'});
    assert.match(dat,/step_fs=0.5 source=manual/);assert.match(dat,/OSZICAR_samples=1/);
    assert.deepEqual(dat.split('\n').find(line=>line.startsWith('3\t')).split('\t').slice(-2),['13','23']);
    const p=studyModel({...vasp,fields:['pressure'],pressureUnit:'GPa'},en);
    assert.equal(p.initial,'pressure');assert.equal(p.read(p.initial).unit,'GPa');
    assert.equal(p.read(p.initial).y[2],.4);assert.equal(rows[2].data.pressure,4);
    run.settings.POTIM=2;
    const measured=studyModel(vasp,en);
    assert.equal(measured.axis.basis,'relative');assert.equal(measured.axis.x[4],8);
    for(const companion of [undefined,{line:21,conflict:true},{line:21,disagrees:['temperature']},{line:0}]){
        rows[2].companion=companion;
        assert.ok(Number.isNaN(studyModel(vasp,en).read('temperature').y[2]));
    }
    assert.equal(read('temperature').y[2],304);assert.equal(axis.x[4],2,'the snapshot is detached');
    const absent=studyModel({...cp,rows:cp.rows.map(r=>({...r,temperature:undefined,time:r.step===13?undefined:r.time}))},en);
    assert.equal(absent.initial,'conserved');assert.equal(absent.axis.unit,'step');
    assert.equal(absent.notes.length,2);
});

test('MD blocks, rolling means and raw DAT restart at each missing record or explicit interruption',async()=>{
    const {mdStatistics}=await stats;
    const {statisticsDat}=await import('../web/structure/md-study.mjs');
    const x=Float64Array.from({length:9},(_,k)=>k*.5),axis={x,unit:'fs',basis:'file'};
    const series={label:'P',unit:'bar',y:[1,2,3,NaN,100,101,102,103,104],
        frames:x.map((_,k)=>10*k+7),steps:x.map((_,k)=>k*20+8),mappedSteps:x.map((_,k)=>k*2+5)};
    const stat=options=>mdStatistics({x,...series},{window:3,block:2,...options});
    const r=stat(),save=(result,view)=>statisticsDat({result,series,axis,view,source:'CP2K'}).trim().split('\n');
    assert.deepEqual(r.blocks.map(b=>[b.from,b.to,b.avg,b.breakBefore]),[[0,1,1.5,false],[4,5,100.5,true],[6,7,102.5,false]]);
    assert.equal(r.remainder,2);assert.equal(r.interruptions,1);
    assert.deepEqual([...r.rolling],[NaN,NaN,2,NaN,NaN,101,102,103]);
    const blocks=save(r,'blocks');
    assert.match(blocks.at(-4),/break_before\tfirst_source_frame\tlast_source_frame\tfirst_source_step\tlast_source_step\tfirst_mapped_step/);
    assert.equal(blocks.at(-2),'5\t6\t2\t2.5\t100.5\t1\t47\t57\t88\t108\t13\t15');
    const raw=save(r,'raw');
    assert.equal(raw.at(-6),'4\t1.5\tNaN\tNaN\tNaN\t0\t37\t68\t11');
    const clean=stat({start:4,stop:8});
    assert.deepEqual([...clean.rolling],[NaN,NaN,101,102,103]);assert.equal(clean.interruptions,0);
    series.y[3]=10;series.gaps=x.map((_,k)=>Number(k===3));
    const split=stat();
    assert.equal(split.reason,'gap');assert.equal(split.interruptions,1);
    assert.deepEqual(split.blocks.map(b=>b.from),[0,3,5,7]);
    assert.equal(split.blocks[1].breakBefore,true);
    assert.ok(Number.isNaN(split.rolling[3]) && Number.isNaN(split.rolling[4]));
    assert.equal(split.acf,undefined);
    assert.equal(stat({start:3}).interruptions,0);
    series.gaps=x.map(()=>1);
    const isolated=stat();
    assert.equal(isolated.blocks.length,0);assert.equal(isolated.sem,undefined);
    assert.equal(isolated.remainder,9);assert.ok(isolated.rolling.every(Number.isNaN));
    const single=stat({block:1,window:1});
    assert.deepEqual([...single.rolling],series.y);
    assert.equal(single.blocks.length,9);assert.ok(single.blocks.slice(1).every(b=>b.breakBefore));
});

test('visible ranges must be contiguous, retain original sample numbers, and exclude unselected OSZICAR values',async()=>{
    const {studyModel}=await import('../web/structure/log-study.mjs');
    const {statisticsDat}=await import('../web/structure/md-study.mjs');
    const {mdStatistics}=await stats;
    const rows=Array.from({length:10},(_,i)=>({step:10+i+(i>5?1:0),data:{temperature:i%2?i+300:undefined},
        supplement:{temperature:300+i},companion:{line:1+i,disagrees:[]}}));
    const build=selection=>studyModel({engine:'VASP',run:{kind:'md',settings:{POTIM:2}},
        rows,axisKey:'ps',fields:['temperature'],selection},(_,en)=>en);
    assert.throws(()=>build({count:0}),/No records/);
    for(const sel of [{start:0,stop:4,count:4},{start:9,stop:10,count:2},{start:-1,stop:1,count:3}])
        assert.throws(()=>build(sel),/Switch to steps/);
    const m=build({start:2,stop:5,count:4}),series=m.read(m.initial);
    const [start,stop]=m.initialRange;
    const result=mdStatistics({...series,x:m.axis.x},{start,stop});
    assert.equal(result.avg,303.5);assert.equal(result.n,4);assert.equal(result.interruptions,0);
    const dat=statisticsDat({axis:m.axis,result,series,view:'raw',source:'VASP'});
    assert.match(dat,/sample_range=3\.\.6 valid=4/);assert.match(dat,/OSZICAR_samples=2 /);
    const body=dat.trim().split('\n').filter(s=>!s.startsWith('#'));
    assert.equal(body.length,4);assert.match(body[0],/^3\t0\.004\t302\t.*\t12\t3$/);
    assert.match(body.at(-1),/^6\t0\.01\t305\t.*\t15\t0$/);
    assert.equal(mdStatistics({...series,x:m.axis.x}).interruptions,1);
    assert.equal(build().initialRange,undefined);
});
