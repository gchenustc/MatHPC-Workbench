const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const modules=Promise.all([import('../web/structure/cp2k-output.mjs'),import('../web/structure/cp2k-series.mjs')]);

test('chart brushing ignores axis labels and coalesces previews without delaying release', async()=>{
    const {bindCp2kBrush}=await import('../web/structure/cp2k-analysis-state.mjs');
    const scheduled=new Map(), previews=[], ranges=[], selected=[], captured=[];
    let id=0;
    const window={
        requestAnimationFrame:fn=>{scheduled.set(++id,fn);return id;},
        cancelAnimationFrame:ticket=>scheduled.delete(ticket)
    };
    const canvas=Object.assign(new EventTarget(),{
        ownerDocument:{defaultView:window},isConnected:true,
        getBoundingClientRect:()=>({left:20,top:30}),setPointerCapture:pointer=>captured.push(pointer)
    });
    bindCp2kBrush(canvas,()=>({left:10,top:10,w:100,h:80,xmin:0,xmax:100}),
        item=>selected.push(item),range=>ranges.push(range),range=>previews.push(range));
    function pointer(type,clientX,clientY=60,pointerId=1){
        canvas.dispatchEvent(Object.assign(new Event(type),{button:0,clientX,clientY,pointerId}));
    }
    pointer('pointerdown',45,135);pointer('pointerup',45,135);
    assert.deepEqual(captured,[]);
    assert.deepEqual(selected,[]);
    pointer('pointerdown',45);
    pointer('pointermove',70);
    pointer('pointermove',80);
    pointer('pointermove',95,60,2);
    assert.equal(scheduled.size,1);
    assert.deepEqual(previews,[]);
    const [ticket,callback]=scheduled.entries().next().value;
    scheduled.delete(ticket);callback();
    assert.deepEqual(previews,[[15,50]]);
    pointer('pointermove',100);
    pointer('pointerup',110);
    assert.equal(scheduled.size,0,'a queued overlay cannot repaint after release');
    assert.deepEqual(ranges,[[15,80]]);
    pointer('pointerdown',50);
    pointer('pointermove',60);
    pointer('lostpointercapture',60);
    assert.equal(scheduled.size,0);
    assert.equal(previews.at(-1),undefined);
});

function input(text) {
    const bytes=Buffer.from(text);
    return {size:bytes.length,read:async(at,n)=>bytes.subarray(at,at+n)};
}
const header=(type='MD')=>[
    ' **** PROGRAM STARTED AT 2026-01-01',
    ' CP2K| version string: CP2K version 9.1',
    ' GLOBAL| Project name check',
    ' GLOBAL| Run type '+type,
    ' GLOBAL| Global print level MEDIUM'
];
const md=(step,time,potential)=>[
    ' MD| Step number    '+step,' MD| Time [fs]    '+time,
    ' MD| Potential energy [hartree]    '+potential+'    -2.5',
    ' MD| Kinetic energy [hartree]      0.25    0.34',' MD| Temperature [K]    311.0    300.0',' MD| ********'
];
const ene='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n';
const energy=value=>' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]:   '+value;
const force=[' ATOMIC FORCES in [a.u.]',' # Atom Kind Element X Y Z',' 1 1 H 3D-1 0 -4D-1',' SUM OF ATOMIC FORCES 0.3 0 -0.4 0.5'];
const end=' **** PROGRAM ENDED AT 2026-01-01';
const pdbAtom='ATOM      1 H                    2.150   2.500   2.500  0.00  0.00           H';
const pdbFrame=(step,time,value,cell=5,lineEnd='\n')=>[
    'REMARK    Step '+step+', time = '+time+', E = '+value,
    'CRYST1'+[cell,5,5].map(number=>number.toFixed(3).padStart(9)).join('')+'  90.00  90.00  90.00',
    pdbAtom,'END',''
].join(lineEnd);

test('CP2K XYZ positions and forces retain the last observed clock across untimed samples',async()=>{
    const [{parseCp2k,createCp2kIndexer,readCp2kAtoms}]=await modules;
    const frame=([step,time])=>'1\r\ni = '+step+', '+(time==null?'':'time = '+time+', ')+'E = -1\r\nH '+step+' 2 3\r\n';
    const samples=[[5,2.5],[10],[15],[20,1],[25,2],[1],[2,.5],[3,.5],[4,0],[5],[6,0]];
    const text=samples.map(frame).join('');
    for(const format of ['trajectory','force-xyz']){
        const source=input(text);
        const full=await parseCp2k({...source,format});
        assert.deepEqual(full.runs.map(r=>r.rows.map(v=>v.step)),[[5,10,15],[20,25],[1,2,3],[4,5,6]]);
        const rows=full.runs.flatMap(r=>r.rows);
        assert.deepEqual(rows.map(v=>v.time),samples.map(s=>s[1]));
        const index=createCp2kIndexer({format});
        const boundary=text.indexOf('H 20');
        const partial=await index.scan(input(text.slice(0,boundary)));
        assert.deepEqual(partial.runs.map(r=>r.rows.length),[3]);
        assert.deepEqual(await index.scan(source),full);
        for(const [i,row] of rows.entries()){
            if(format==='trajectory')assert.equal(row.trajectoryIndex,i);
            const ref=row.trajectoryRef??row.refs.force;
            assert.deepEqual((await readCp2kAtoms(source.read,ref,1))[0].vector,[samples[i][0],2,3]);
        }
    }
});

test('CP2K PDB matches sparse real step, time and energy without treating model number as an MD step',async()=>{
    const [{parseCp2k,readCp2kGeometry},{cp2kView}]=await modules;
    const pdb=input(pdbFrame(1,'.500',-3)+pdbFrame(3,'1.500',-2,7));
    const log={key:'log',data:await parseCp2k(input([...header(),...md(1,.5,-3),...md(2,1,-2),...md(3,1.5,-2),end,''].join('\n')))};
    const data=await parseCp2k(pdb);
    assert.equal(data.trajectoryFormat,'pdb');
    const side={key:'pdb',run:0,name:'positions.pdb',data};
    const {rows}=cp2kView(log,[side],0);
    assert.deepEqual(rows.map(row=>[row.step,row.trajectoryIndex]),[[1,0],[2,undefined],[3,1]]);
    const frame=await readCp2kGeometry(pdb.read,rows[2].trajectoryRef);
    assert.equal(frame.step,3);assert.equal(frame.cell[0][0],7);
    assert.deepEqual(frame.atoms[0].position,[2.15,2.5,2.5]);
    const wrongEnergy={...side,data:await parseCp2k(input(pdbFrame(1,'.500',-3.5)),{format:'trajectory'})};
    assert.equal(cp2kView(log,[wrongEnergy],0).rows[0].trajectoryRef,undefined);
    const plain=input('MODEL        1\n'+pdbAtom+'\nENDMDL\nMODEL        3\n'+pdbAtom+'\nENDMDL\n');
    const unlabeled={...side,data:await parseCp2k(plain)};
    assert.ok(cp2kView(log,[unlabeled],0).rows.every(row=>!row.trajectoryRef));
    const independent=cp2kView(unlabeled,[],0).rows;
    assert.deepEqual(independent.map(row=>[row.step,row.trajectoryIndex]),[[undefined,0],[undefined,1]]);
    assert.equal((await readCp2kGeometry(plain.read,independent[1].trajectoryRef)).step,undefined);
});

test('CP2K XYZ gets the original oriented cell, keeps actual measured cells, and uses variable cells as references only',async()=>{
    const [{parseCp2k},{cp2kView}]=await modules;
    const {useCp2kXyzCell}=await import('../web/structure/cp2k-input.mjs');
    const vectors=[[4,1,0],[0,4,0],[0,0,5]],measured=[[5,0,0],[0,5,0],[0,0,5]];
    const firstCell=['CELL| Volume [angstrom^3]: 80','CELL| Vector a [angstrom]: 4 1 0 |a| = 4.1231',
        'CELL| Vector b [angstrom]: 0 4 0 |b| = 4','CELL| Vector c [angstrom]: 0 0 5 |c| = 5'];
    const trajectory={key:'side',run:0,data:await parseCp2k({...input('1\ni = 1, time = .5, E = -3\nH 0 0 0\n'),format:'trajectory'})};
    const log=ensemble=>parseCp2k(input([...header(),'MD_PAR| Ensemble type '+ensemble,...firstCell,...md(1,.5,-3),end,''].join('\n')));
    const fixed=cp2kView({key:'log',data:await log('NVT')},[trajectory],0).rows[0];
    const variable=cp2kView({key:'log',data:await log('NPT_I')},[trajectory],0).rows[0];
    assert.deepEqual(fixed.initialCell,{vectors,referenceOnly:false});
    assert.equal(variable.initialCell.referenceOnly,true);
    assert.deepEqual(useCp2kXyzCell({cell:null},fixed).cell,vectors);
    const fallback=useCp2kXyzCell({cell:null},variable);
    assert.equal(fallback.cell,null);
    assert.deepEqual(fallback.referenceCell,vectors);
    assert.deepEqual(useCp2kXyzCell({cell:null},{...variable,matchedCell:measured}).cell,measured);
    assert.deepEqual(useCp2kXyzCell({cell:measured},fixed).cell,measured);
    const quiet={key:'quiet',data:await parseCp2k(input([...header(),'MD_PAR| Ensemble type NVT',...firstCell,end,''].join('\n')))};
    const thermo={key:'thermo',run:0,data:await parseCp2k(input(ene+'1 .5 .25 300 -3 -2.75 .5\n'))};
    const supplemented=cp2kView(quiet,[thermo,trajectory],0).rows[0];
    assert.equal(supplemented.trajectoryIndex,0);
    assert.deepEqual(supplemented.initialCell,fixed.initialCell);
});

test('CP2K PDB preview cannot read future frames or lose a then-unique step on restart',async()=>{
    const {openCp2kPdbStream}=await import('../web/structure/cp2k-pdb.mjs');
    const head=pdbFrame(4,'2.0',-3,5);
    const padded=head+'REMARK    '+' '.repeat(1024*1024-head.length-11)+'\n';
    assert.equal(Buffer.byteLength(padded),1024*1024);
    const file=input(padded+pdbFrame(6,'3.0',-2,6)+pdbFrame(4,'2.0',-3,8));
    const reads=[],previews=[];
    const final=await openCp2kPdbStream({...file,indexed:s=>previews.push(s),
        read:(at,n)=>{reads.push([at,n]);return file.read(at,n);}});
    const first=previews[0],before=reads.length;
    assert.equal(first.count,1);
    assert.equal(first.findStep(4),0);
    assert.equal(first.stepAt(1),undefined);
    assert.equal(first.findStep(6),-1);
    await assert.rejects(first.getFrame(1),RangeError);
    assert.equal(reads.length,before);
    assert.equal((await first.getFrame(0)).cell[0][0],5);
    assert.equal(final.count,3);
    assert.equal(final.findStep(4),-1);
    assert.equal(final.findStep(6),1);
    assert.equal((await final.getFrame(2)).cell[0][0],8);
});

test('CP2K PDB append indexing retains only complete frames and uses the same frame indices in the workbench',async()=>{
    const [{createCp2kIndexer}]=await modules;
    const {openCp2kPdbStream}=await import('../web/structure/cp2k-pdb.mjs');
    const text=pdbFrame(4,'2.0',-3,5,'\r\n')+pdbFrame(6,'3.0',-2,6,'\r\n');
    const indexer=createCp2kIndexer({format:'trajectory'});
    const partial=await indexer.scan(input(text.slice(0,-3)));
    assert.deepEqual(partial.runs[0].rows.map(row=>row.step),[4]);
    const complete=await indexer.scan(input(text+pdbFrame(4,'2.0',-3,8)));
    assert.deepEqual(complete.runs.map(segment=>segment.rows.map(row=>row.step)),[[4,6],[4]]);
    const physical=await openCp2kPdbStream(input(text+pdbFrame(4,'2.0',-3,8)));
    assert.equal(physical.count,3);
    assert.equal(physical.findStep(4),-1);
    assert.equal(physical.findStep(6),1);
    const second=await physical.getFrame(1);
    assert.equal(second.time,3);assert.equal(second.cell[0][0],6);
    const charged=text.replace('  0.00  0.00           H',' -0.70  0.00           H');
    const bohr=await openCp2kPdbStream({...input(charged),coordinateUnit:'bohr'});
    const converted=await bohr.getFrame(0);
    assert.ok(Math.abs(converted.cell[0][0]-2.645886054515)<1e-10);
    assert.equal(converted.atoms[0].pdb.chargeOccupancy,-.7);
});

test('real CP2K 9.1 FORMAT PDB aligns its MD and coordinate output',async t=>{
    const dir=process.env.RDT_CP2K_PDB_SAMPLES;
    if (!dir) return t.skip('set RDT_CP2K_PDB_SAMPLES to the native PDB case directory');
    const [{parseCp2k,readCp2kGeometry},{cp2kView}]=await modules;
    const [log,pdb]=await Promise.all(['md.log','custom_name-pos-1.pdb'].map(name=>fs.readFile(path.join(dir,name)).then(input)));
    const source={key:'log',data:await parseCp2k(log)};
    const companion={key:'pdb',run:0,name:'custom_name-pos-1.pdb',data:await parseCp2k(pdb)};
    assert.equal(source.data.runs[0].meta.files.coordinates,'custom_name-pos-1.xyz');
    assert.deepEqual(companion.data.runs[0].rows.map(row=>row.step),[0,1,2,3]);
    const {rows}=cp2kView(source,[companion],0);
    assert.deepEqual(rows.map(row=>[row.step,row.trajectoryIndex]),[[1,1],[2,2],[3,3]]);
    const last=await readCp2kGeometry(pdb.read,rows[2].trajectoryRef);
    assert.equal(last.atoms.length,2);assert.equal(last.time,1.5);assert.equal(last.cell[0][0],5);
    const {openCp2kPdbStream}=await import('../web/structure/cp2k-pdb.mjs');
    const inBohr=input(await fs.readFile(path.join(dir,'pdb-bohr','custom_name-pos-1.pdb')));
    const bohr=await openCp2kPdbStream({...inBohr,coordinateUnit:'bohr'});
    const first=await bohr.getFrame(0);
    assert.ok(Math.abs(first.cell[0][0]-5)<.001);
    assert.ok(Math.abs(first.atoms[0].position[0]-2.15)<.001);
});

test('CP2K keeps independent MD segments and associates only complete matching force blocks',async()=>{
    const [{parseCp2k,readCp2kAtoms}]=await modules;
    const text=[...header(),' MD_PAR| Energies   2   no_extension',
        energy(-3),...force,...md(1,.5,-3),energy(-2),...force.slice(0,-1),...md(2,1,-2),end,
        ...header(),energy(-3),...md(1,.5,-3),end,''].join('\n');
    const source=input(text);
    const {runs}=await parseCp2k(source);
    assert.equal(runs.length,2);
    assert.equal(runs[0].meta.files.energies,'no_extension');
    assert.equal(runs[0].rows[0].mechanical,-2.75);
    assert.equal(runs[0].rows[0].potentialAverage,-2.5);
    assert.equal(runs[0].rows[0].refs.force.count,1);
    assert.deepEqual(await readCp2kAtoms(source.read,runs[0].rows[0].refs.force,1),[{id:1,element:'H',vector:[.3,0,-.4]}]);
    assert.equal(runs[0].rows[1].refs,undefined);
    assert.equal(runs[1].rows[0].step,1);
});

test('CP2K CG energy trials and unfinished blocks never turn into accepted optimization steps',async()=>{
    const [{parseCp2k}]=await modules;
    const rows=[...header('GEO_OPT'),energy(-3),energy(-4),
        ' --------  Informations at step =     1 ------------',
        ' Total Energy               =        -3.5',' Max. gradient              =         0.09',
        ' Conv. limit for gradients  =         0.00045',' ---------------------------------------------------',
        energy(-5),' --------  Informations at step =     2 ------------',' Total Energy = -5',''];
    const {runs:[run]}=await parseCp2k(input(rows.join('\n')));
    const mark=rows.findIndex(line=>line.includes('Informations at step'));
    const lineStart=i=>Buffer.byteLength(rows.slice(0,i).join('\n')+'\n');
    assert.deepEqual(run.rows,[{type:'optimization',step:1,potential:-3.5,maxGradient:.09,maxGradientLimit:.00045,
        logRef:{line:mark+1,start:lineStart(mark),end:lineStart(mark+4)}}]);
    assert.equal(run.evaluations.length,3);
});

test('CP2K ignores half-written MD summaries before a new evaluation, concatenated restart or end marker',async()=>{
    const [{parseCp2k}]=await modules;
    const partial=(step,time,potential)=>md(step,time,potential).slice(0,-1);
    const {runs}=await parseCp2k(input([...header(),energy(-3),...md(1,.5,-3),
        energy(-2),...partial(2,1,-2),energy(-1),...md(3,1.5,-1),...partial(4,2,-.9),
        ...header(),energy(-.8),...md(5,2.5,-.8),...partial(6,3,-.7),end,''].join('\n')));
    assert.deepEqual(runs.map(run=>run.rows.map(row=>row.step)),[[1,3],[5]]);
    assert.deepEqual(runs.map(run=>run.meta.incompleteSummaries),[2,1]);
    assert.deepEqual(runs.map(run=>run.evaluations.length),[3,1]);
});

test('CP2K live indexing publishes complete steps early and rereads only an unfinished line plus appended bytes',async()=>{
    const [{createCp2kIndexer,parseCp2k}]=await modules;
    const filler=(''.padEnd(96,' ')+'\n').repeat(12000);
    const first=Buffer.from([...header(),...md(1,.5,-3),filler,...md(2,1,-2).slice(0,-1),' MD| ***'].join('\n'));
    const indexer=createCp2kIndexer(), reports=[];
    const partial=await indexer.scan({...input(first),report:snapshot=>reports.push(structuredClone(snapshot))});
    assert.deepEqual(reports[0].runs[0].rows.map(row=>row.step),[1]);
    assert.deepEqual(partial.runs[0].rows.map(row=>row.step),[1]);
    assert.equal(partial.runs[0].meta.incompleteSummaries,1);
    const cutoff=indexer.offset, reads=[];
    const appended=Buffer.concat([first,Buffer.from('*****\r')]);
    const {read}=input(appended);
    const continued=await indexer.scan({size:appended.length,read:(at,n)=>{reads.push(at);return read(at,n);}});
    assert.ok(cutoff<first.length && cutoff>first.length-30);
    assert.deepEqual(reads,[cutoff]);
    assert.deepEqual(continued.runs[0].rows.map(row=>row.step),[1,2]);
    const final=Buffer.concat([appended,Buffer.from('\n'+end+'\n'+[...header(),...md(3,1.5,-1),end,''].join('\n'))]);
    assert.deepEqual(await indexer.scan(input(final)),await parseCp2k(input(final)));
    assert.deepEqual(partial.runs[0].rows.map(row=>row.step),[1]);
});

test('with a silent log a standalone energy source supplies times without inventing aligned force tables',async()=>{
    const [{parseCp2k},{cp2kView,foundCurves,cp2kDat}]=await modules;
    const main={key:'a',data:await parseCp2k(input([...header(),...force,end,''].join('\n')))};
    const side={key:'b',run:0,name:'energy-data',data:await parseCp2k(input(ene+'0 0 .25 300 -3 -2.8 .5\n2 1 .5 320 -3.2 -2.7 .5\n'))};
    const {rows}=cp2kView(main,[side],0);
    assert.deepEqual(rows.map(row=>[row.step,row.time,row.mechanical,row.conserved]),[[0,0,-2.75,-2.8],[2,1,-2.7,-2.7]]);
    assert.ok(rows.every(row=>!row.refs));
    assert.equal(cp2kView(main,[],0,'unmatched').rows[0].refs.force.source,'a');
    assert.match(cp2kDat(rows,foundCurves(rows,'unknown')[0].curves,{segment:1,mode:'主序列'}),
        /run_segment\tmode\tstep\ttime_fs/);
});

test('CP2K time and energy conflicts leave companion records unmerged',async()=>{
    const [{parseCp2k},{cp2kView}]=await modules;
    const log={key:'a',data:await parseCp2k(input([...header(),...md(1,.5,-3),...md(2,1,-2),end,''].join('\n')))};
    const side={key:'b',run:0,name:'data',data:await parseCp2k(input(ene+'1 .1 .25 300 -3 -9 2\n2 1 .25 300 -2 -1.65 3\n'))};
    const {rows,detached,notes,matches,columnSource}=cp2kView({...log,path:'/case/output'},[side],0);
    assert.equal(rows[0].conserved,undefined);
    assert.equal(rows[1].conserved,-1.65);
    assert.equal(detached.length,1);assert.match(notes[0],/1 条已对齐/);
    assert.equal(matches.get(side.key).issues.time,1);
    assert.equal(columnSource(rows[1],'potential'),'/case/output');
    assert.equal(columnSource(rows[1],'conserved'),side.name);
});

test('duplicated steps only merge when paired observations are unique in both sources',async()=>{
    const [,{cp2kSameObservation,cp2kView}]=await modules;
    const source=(key,kind,rows)=>({key,name:key,run:0,data:{kind,runs:[{rows}]}});
    const repeated=source('log','log',[{step:2,time:1,potential:-3},{step:2,time:4,potential:-3}]);
    const paired=source('data','ener',[{step:2,time:4,potential:-3,conserved:-2.6},{step:2,time:1,potential:-3,conserved:-2.7}]);
    assert.deepEqual(cp2kView(repeated,[paired],0).rows.map(row=>row.conserved),[-2.7,-2.6]);

    const ambiguous=source('ambiguous','ener',[
        {step:2,time:1,potential:-3,conserved:-2.7},{step:2,time:1.0003,potential:-3,conserved:-2.9}
    ]);
    const view=cp2kView(repeated,[ambiguous],0);
    assert.deepEqual(view.rows.map(row=>row.conserved),[undefined,undefined]);
    assert.deepEqual(view.detached,[ambiguous]);
    assert.equal(cp2kSameObservation({step:2,time:1,atomCount:4},{step:2,time:1,atomCount:5}),false);
});

test('a separate force source cannot overwrite the matched force curve unit',async()=>{
    const [,{cp2kView}]=await modules;
    const table=(key,unit,time)=>({key,name:key,run:0,data:{kind:'force-xyz',forceUnit:unit,runs:[{
        rows:[{step:2,time,maxForce:7,refs:{force:{unit}}}]
    }]}});
    const log={key:'log',data:{kind:'log',runs:[{rows:[{step:2,time:1}]}]}};
    const primary=table('primary','Ha/bohr',1);
    const other=table('other','eV/Å',1);
    const mismatched=table('mismatched','eV/Å',3);
    const view=cp2kView(log,[mismatched,primary,other],0);
    assert.equal(view.forceUnit,'Ha/bohr');
    assert.equal(view.rows[0].refs.fileForce.source,'primary');
    assert.equal(view.rows[0].maxFileForce,7);
    assert.deepEqual(view.detached,[mismatched,other]);
    assert.equal(cp2kView(primary,[other],0).forceUnit,'Ha/bohr');
});

test('real CP2K 9.1 outputs from the print matrix and common calculation modes',async t=>{
    const directory=process.env.RDT_CP2K_SAMPLES;
    if (!directory) return t.skip('set RDT_CP2K_SAMPLES to the directory of compiled 9.1 samples');
    const [{parseCp2k,readCp2kAtoms},{cp2kView}]=await modules;
    const read=async(file,config)=>parseCp2k({...input(await fs.readFile(path.join(directory,file))),...config});
    const md=await read('md/simulation-report');
    assert.deepEqual(md.runs[0].rows.map(row=>[row.step,row.time]),[[1,.5],[2,1],[3,1.5]]);
    assert.equal(md.runs[0].rows[0].refs.force.count,2);
    const side={key:'e',run:0,name:'custom_name-1.ener',data:await read('md/custom_name-1.ener')};
    const merged=cp2kView({key:'m',data:md},[side],0);
    assert.deepEqual(merged.rows.map(row=>row.step),[0,1,2,3]);
    assert.equal(merged.rows[0].temperature,300);
    const {runs:[cell]}=await read('cell/simulation-report');
    assert.equal(cell.optimization,'limit');
    assert.ok(cell.rows[2].volume<cell.rows[0].volume);
    assert.equal(cell.rows[2].targetPressure,100);
    const {runs:[spin]}=await read('spin/simulation-report');
    assert.equal(spin.rows[0].mullikenMax,1);
    assert.equal(spin.rows[0].hirshfeldMax,.912);
    const spinSource=input(await fs.readFile(path.join(directory,'spin/simulation-report')));
    assert.deepEqual(await readCp2kAtoms(spinSource.read,spin.rows[0].refs.hirshfeld,1),[{id:1,element:'H',value:.912}]);
    const {runs:[limited]}=await read('scffail/simulation-report');
    assert.equal(limited.ended,true);assert.equal(limited.rows[0].scfOK,false);
    const {runs:[silent]}=await read('print-checks/silent/job-result');
    assert.equal(silent.rows.length,0);assert.equal(silent.unmatched.length,8);
    const {runs:[cg]}=await read('optimizer-print-checks/geo-cg/job-result');
    assert.equal(cg.rows.length,3);assert.equal(cg.evaluations.length,18);
    const {runs:[partial]}=await read('print-checks/redirect/dynamics_values');
    assert.deepEqual(partial.rows.map(row=>row.step),[0,2]);
    const {runs:[restart]}=await read('resumed/simulation-report');
    assert.deepEqual(restart.rows.map(row=>[row.step,row.time]),[[4,2],[5,2.5]]);
    const {runs:[npt]}=await read('npt/barostat-1.ener');
    assert.notEqual(npt.rows[0].mechanical,npt.rows[0].conserved);
});

test('CP2K can report hartree without colon and omit element names from FORCES columns',async()=>{
    const [{parseCp2k,readCp2kAtoms}]=await modules;
    const lines=['CP2K| version string: CP2K version 2026.2','GLOBAL| Project name H2','GLOBAL| Run type ENERGY_FORCE',
        'GLOBAL| Global print level HIGH','QS| Density cutoff [a.u.]: 160.6','QS| Multi grid cutoff [a.u.]: 1) grid level 613.9',
        'QS| Relative density cutoff [a.u.]: 21.2','- Atoms: 2','MODULE QUICKSTEP: ATOMIC COORDINATES IN ANGSTROM',
        '  Atom Kind Element      X    Y    Z    Z(eff)  Mass','  1 1 H 1 2.50 2.50 2.50 1.0 1.0079','  2 1 H 1 2.50 2.50 3.24 1.0 1.0079',
        ' *** SCF run converged in 8 steps ***',' ENERGY| Total FORCE_EVAL ( QS ) energy [hartree]    -1.164296826125747',
        ' FORCES| Atomic forces [hartree/bohr]',' FORCES|   Atom    x     y      z      |f|',
        ' FORCES|      1 -3.61E-12 -3.61E-12  1.39E-02 1.39E-02',
        ' FORCES|      2 -3.07E-12 -3.07E-12 -1.40E-02 1.40E-02',
        ' FORCES| Sum   -6.68E-12 -6.68E-12 -1.0E-4',' FORCES| Total atomic force 1.0E-4',' PROGRAM ENDED AT 2026-12-13',''];
    const run=async input=>{
        const bytes=Buffer.from(input.join('\r\n')),read=async (a,n)=>bytes.subarray(a,a+n);
        const {runs:[{meta,evaluations,rows}]}=await parseCp2k({size:bytes.length,read});
        return {meta,evaluations,record:rows[0],read};
    };
    const {meta,record,read}=await run(lines);
    assert.equal(meta.atoms,2);
    assert.equal(meta.cutoff,321.2);
    assert.equal(meta.cutoffRadius,.1);
    assert.equal(meta.relativeCutoff,42.4);
    assert.equal(record.potential,-1.164296826125747);
    assert.equal(record.scfOK,true);
    assert.equal(record.maxForce,.014);
    assert.equal(record.evalRef.line,14);
    const atom=(await readCp2kAtoms(read,record.refs.force,2))[0];
    assert.deepEqual(atom,{element:'H',id:2,vector:[-3.07e-12,-3.07e-12,-.014]});
    for(const bad of [lines.filter(s=>!s.includes('2 -3.07E')),lines.map(s=>s.replace('1.40E-02','*****'))])
        assert.equal((await run(bad)).record.refs?.force,undefined);
    assert.equal((await run(lines.map(s=>s.replace('[hartree]','[eV]')))).evaluations.length,0);
    const unlabelled=await run(lines.filter(s=>!s.includes('Atom Kind Element')));
    assert.equal((await readCp2kAtoms(unlabelled.read,unlabelled.record.refs.force,2))[0].element,'?');
});

test('a fresh CP2K launch resets grid and atom evidence even if the next print level omits them',async()=>{
    const [{parseCp2k}]=await modules;
    const header='CP2K| version string: CP2K version 9.1\nGLOBAL| Run type ENERGY\n';
    const result='SCF run converged in 4 steps\nENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -3D0\nPROGRAM ENDED AT 12\n';
    const data=Buffer.from(header+'QS| Density cutoff [a.u.]: 1.600D+02\n- Atoms: 20\n'+result+header+result);
    const {runs}=await parseCp2k({size:data.length,read:async (a,n)=>data.subarray(a,a+n)});
    assert.equal(runs.length,2);
    assert.equal(runs[0].meta.cutoff,320);
    assert.equal(runs[0].meta.cutoffRadius,.1);
    assert.equal(runs[1].meta.atoms,undefined);
    assert.equal(runs[1].meta.cutoff,undefined);
    assert.equal(runs[1].rows[0].potential,-3);
});

test('OPT pipe records use accepted steps, stress units and independent box evidence for time-free optimization',async()=>{
    const [{parseCp2k},{cp2kView}]=await modules;
    const lines=[...header('CELL_OPT'),'- Atoms: 2','CELL| Volume [angstrom^3]: 100.000000',
        'CELL| Vector a [angstrom]: 4.000 0 0 |a| = 4.000000','CELL| Vector b [angstrom]: 0 5.000 0 |b| = 5.000000',
        'CELL| Vector c [angstrom]: 0 0 5.000 |c| = 5.000000','SCF run converged in 5 steps',
        'ENERGY| Total FORCE_EVAL ( QS ) energy [hartree]    -21.214','STRESS| Analytical stress tensor [bar]',
        'STRESS|   x   y   z','STRESS| x  10000 0 0','STRESS| y 0 2000 0','STRESS| z 0 0 1500',
        'OPT| Step number   1','OPT| Total energy [hartree]  -21.214','OPT| Internal pressure [bar]   4500',
        'OPT| Effective energy change [hartree]  -.21','OPT| Predicted energy change [hartree]  -.38',
        'OPT| Maximum gradient  .001','OPT| Convergence limit for maximum gradient   .00045',
        'OPT| RMS gradient   .00061','OPT| RMS step size   .0003','OPT| Pressure deviation [bar]   4499',
        'OPT| Used time [s]  2.1','OPT| **************',
        'OPT| Step number    2','OPT| Total energy [hartree]   -99',end,''];
    const main={key:'main',data:await parseCp2k(input(lines.join('\n')))};
    const r=main.data.runs[0];
    assert.equal(r.meta.incompleteSummaries,1);
    assert.equal(r.rows.length,1);
    const row=r.rows[0];
    assert.equal(row.maxGradient,.001);
    assert.equal(row.maxGradientLimit,.00045);
    assert.equal(row.energyChange,-.21);
    assert.equal(row.rmsDisplacement,.0003);
    assert.equal(row.targetPressure,1);
    assert.equal(row.sxx,1);
    assert.equal(row.syy,.2);
    assert.equal(row.szz,.15);
    assert.equal(row.cpu,2.1);
    assert.equal(row.logRef.line,lines.indexOf('OPT| Step number   1')+1);
    const external=(kind,fields)=>({name:kind,key:kind,run:0,data:{kind,runs:[{rows:[{step:1,time:0,...fields}]}]}});
    const box={a:4,b:5,c:5,volume:100,cellVectors:[[4,0,0],[0,5,0],[0,0,5]]};
    const tensor={sxx:1,sxy:0,sxz:0,syx:0,syy:.2,syz:0,szx:0,szy:0,szz:.15};
    const result=cp2kView(main,[external('cell',box),external('stress',tensor)],0);
    assert.deepEqual(result.rows[0].cellVectors,box.cellVectors);
    assert.equal(result.rows[0].time,undefined);
    assert.equal(result.matches.get('stress').matched,1);
    for(const bad of [{...box,volume:110},{...box,cellVectors:[[0,4,0],[-5,0,0],[0,0,5]]}])
        assert.equal(cp2kView(main,[external('cell',bad)],0).matches.get('cell').matched,0);
    assert.equal(cp2kView(main,[external('stress',{...tensor,sxy:.2})],0).matches.get('stress').matched,0);
    const wrongAtoms=external('trajectory',{trajectoryIndex:0,atomCount:3,trajectoryEnergy:-21.214,time:undefined});
    assert.equal(cp2kView(main,[wrongAtoms],0).matches.get('trajectory').issues.atoms,1);
});

test('different byte offsets do not stop equal scalar MD records from joining at a restart',async()=>{
    const [{parseCp2k}]=await modules;
    const {cp2kTimeline}=await import('../web/structure/cp2k-timeline.mjs');
    const get=async (name,offset,n)=>({name,key:name,data:await parseCp2k(input([...header(),' '.repeat(offset),
        energy(n),...md(1,.5,n),end,''].join('\n')))});
    const segments=await Promise.all([-2,-2,-2.1].map(async (n,index)=>({caseName:'check',files:[await get('m'+index,index+3,n)]})));
    const result=cp2kTimeline(segments);
    assert.equal(result.rows.length,2);
    assert.equal(result.duplicates,1);
    assert.equal(result.overlaps,1);
    assert.equal(result.rows[0].alsoIn[0].source,'m1');
});

test('MD keeps the FORCE_EVAL stress separate from MOTION even when only one file reports step zero',async()=>{
    const [{parseCp2k},{cp2kView,foundCurves,cp2kDat}]=await modules;
    const main={name:'log',key:'log',data:await parseCp2k(input([...header(),energy(-3),
        'STRESS| Analytical stress tensor [GPa]','STRESS|   x   y   z','STRESS| x  -1 0 0','STRESS| y 0 -1 0','STRESS| z 0 0 -1',
        ...md(1,.5,-3),energy(-2),...md(2,1,-2),end,''].join('\n')))};
    const stress={name:'series.stress',key:'file',run:0,data:await parseCp2k(input([
        '# Step Time [fs] xx [bar] xy [bar] xz [bar] yx [bar] yy [bar] yz [bar] zx [bar] zy [bar] zz [bar]',
        '0 0 11000 0 0 0 11000 0 0 0 11000','1 .5 12000 0 0 0 12000 0 0 0 12000','2 1 14000 0 0 0 14000 0 0 0 14000',''].join('\n')))};
    const view=cp2kView(main,[stress],0),rows=view.rows;
    assert.deepEqual(rows.map(row=>row.sxx),[-1,undefined]);
    assert.deepEqual(rows.map(row=>row.fileSxx),[1.2,1.4]);
    assert.equal(view.columnSource(rows[0],'sxx'),'log');
    assert.equal(view.columnSource(rows[0],'fileSxx'),'series.stress');
    const selection=foundCurves(rows).filter(group=>group.key==='stress'||group.key==='fileStress').map(g=>g.curves[0]);
    const dat=cp2kDat(rows,selection,{segment:1,mode:'steps'});
    assert.match(dat,/sxx \[GPa\]\tfileSxx \[GPa\]/);
    assert.match(dat,/\t-1\t1\.2\n/);
    assert.match(dat,/\t\t1\.4\n/);
    const malformed={data:await parseCp2k(input([...header(),energy(-3),
        'STRESS| Analytical stress tensor [GPa]','STRESS| x 1 2 3','STRESS| Eigenvectors and eigenvalues [GPa]',
        'STRESS| y 4 5 6','STRESS| z 7 8 9',...md(1,.5,-3),end,''].join('\n')))};
    assert.equal(malformed.data.runs[0].rows[0].sxx,undefined);
});
