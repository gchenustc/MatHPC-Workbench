'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const model=Promise.all(['case-ledger','case-evidence','calculation-summary','case-links','cp2k-output','job-progress']
    .map(name=>import('../web/structure/'+name+'.mjs')));
test('optional VASP restart candidates are separate from geometry, wave and charge evidence',async()=>{
    const [{classifyCaseItem},{engineFor,restartChecks}]=await model;
    const names=['vaspwave.h5','TAUCAR','TMPCAR'];
    for(const name of names){
        assert.equal(classifyCaseItem(name),'restart');
        assert.equal(engineFor(name,''),'VASP');
    }
    const files=names.map(name=>({name,size:42}));
    const check=values=>restartChecks('VASP',values).map(r=>r.kind);
    const core=['coordinates','wave','charge'];
    assert.deepEqual(check([]),core);
    assert.deepEqual(check(files.map(e=>({...e,link:true}))),core);
    assert.deepEqual(check(files),[...core,'hdf5','tau','prediction']);
    assert.equal(restartChecks('VASP',files)[0].latest,undefined);
});
function mockStorage(){
    const map=new Map();
    return {map,get length(){return map.size;},key:i=>[...map.keys()][i],
        setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k),removeItem:k=>map.delete(k)};
}
test('case events are isolated by server and folder, deduplicated and contain no raw inputs or OS paths',async()=>{
    const [{caseHistory,recordCase,clearCaseHistory,inputSummary,changedParameters,caseName},,,{createCaseLink}]=await model;
    const storage=mockStorage(), folder='/Si',server='s1';
    const meta=inputSummary('# skip\nENCUT = 500 ; EDIFF = 1e-6 ! text\n &MGRID\n CUTOFF [Ry] 400\n @include params\n CUTOFF [Ry] 500\nPASSWORD=foo\nTIMESTEP $dt\n');
    assert.deepEqual(meta.params,{ENCUT:'500',EDIFF:'1e-6',CUTOFF:'[Ry] 500'});
    assert.ok(meta.includes && meta.unfinished && meta.repeated[0]==='CUTOFF');
    assert.deepEqual(changedParameters(meta.params,{...meta.params,ENCUT:'600'}),[{key:'ENCUT',before:'500',after:'600'}]);
    assert.ok(inputSummary('&EXT_RESTART\n').continuation);
    assert.ok(inputSummary('read_restart from.restart').continuation);
    assert.ok(inputSummary('ISTART=1').continuation);
    const put=row=>recordCase(storage,server,folder,row);
    assert.ok(put({type:'input',params:meta.params,full:'secret',name:'INCAR'}));
    put({type:'input',params:{...meta.params,PASSWORD:'foo'},name:'INCAR'});
    for(const item of ['..','./file','x\\y','x\nmore','../new',''])assert.equal(caseName(item),false);
    assert.equal(caseHistory(storage,server,folder).length,1);
    const link=createCaseLink({session:{server,path:'/Si/OUTCAR'},storage,engine:'VASP'});
    link.save('figure',{path:'C:\\demo\\plot.svg'});
    link.save('figure',{path:'bad.png',cancelled:true});link.save('data',{error:'stop',path:'bad.dat'});
    for(const extra of [{downloadRequested:true},{ok:false},{saved:false},{canceled:true}]){
        const reply={path:'bad.csv',...extra};
        assert.equal(link.save('data',reply),reply);
        assert.equal(caseHistory(storage,server,folder).length,2,JSON.stringify(extra));
    }
    assert.equal(caseHistory(storage,server,folder).length,2);
    assert.doesNotMatch([...storage.map.values()].join(''),/secret|PASSWORD|foo|demo|bad\./);
    recordCase(storage,'s2',folder,{type:'input',name:'INCAR'});
    recordCase(storage,server,'/Si2',{type:'input',name:'INCAR'});
    for(let i=0;i<115;i++)put({type:'output',name:'OUTCAR',run:i+1});
    assert.equal(caseHistory(storage,server,folder).length,100);
    clearCaseHistory(storage,server,folder);
    assert.equal(storage.length,2);
    assert.equal(recordCase({get length(){throw Error('blocked');}},server,folder,{type:'input',name:'a'}),false);
});
test('scheduler and log times, diagnostics, and candidate files are distinct evidence',async()=>{
    const [{runWarnings,timelineRows},{diagnoseText,jobEpoch,logAge,restartChecks},,,,{jobPhase}]=await model;
    assert.equal(jobPhase('PENDING'),'waiting');
    assert.equal(jobEpoch('2026-01-02T10:00:00'),undefined);
    assert.equal(jobEpoch('2026-01-02T10:00:00+08:00'),Date.parse('2026-01-02T02:00:00Z'));
    assert.equal(logAge({start:3000},{modified:1000}),'older');
    assert.equal(logAge({start:3000},{modified:2100}),'possible');
    assert.equal(logAge({},{modified:4000}),'unknown');
    const entries=[{name:'run.restart',modified:2000,size:345},{name:'run.restart.bak-1',modified:3200,size:0},
        {name:'f.wfn',link:true,size:33},{name:'result.xyz',dir:true},{name:'run.inp',modified:4000}];
    const chk=restartChecks('CP2K',entries,{modified:3100});
    assert.equal(chk[0].latest.name,'run.restart');
    assert.deepEqual(chk.map(v=>v.status),['older','missing','missing']);
    assert.equal(timelineRows(entries,[]).length,3);
    assert.deepEqual(diagnoseText('memory is available\nERROR: Lost atoms: 3\nSCF run NOT converged\nNo space left on device\n[ABORT]\n')
        .map(v=>v.kind),['atoms','scf','disk','fatal']);
    assert.equal(diagnoseText('time limit exceeded',{tail:true})[0].line,undefined);
    const w=runWarnings({name:'l',firstStep:0,count:2,failed:true},{name:'l',step:250});
    assert.ok(w.includes('overlap') && w.includes('failed') && w.includes('open'));
});
test('a plot resolves its exact CP2K raw step even with repeated numbers and CRLF',async()=>{
    const [{curvePoint,matchesPoint,rowPoint},,{summarizeCalculation},{readLogExcerpt},{parseCp2k}]=await model;
    const run=value=>['CP2K| version string: CP2K version 9.1','GLOBAL| Run type MD',' MD| Step number 3',
        ' MD| Time [fs]            12.00',' MD| Potential energy [hartree]                  '+value,' MD| *********',' PROGRAM ENDED AT 12:00'];
    const data=Buffer.from([...run('-5'),...run('-9'),''].join('\r\n'));
    const src={size:data.length,read:async(at,n)=>data.subarray(at,at+n)};
    const rows=await summarizeCalculation('CP2K',{...src,trace:{segment:'all',locate:true}});
    assert.equal(rows.length,2);
    const point=curvePoint(rows[1],0),a=curvePoint(rows[0],0);
    assert.equal(point.step,3);assert.equal(point.value,-9);
    assert.equal(matchesPoint(point,a),false);
    assert.equal(matchesPoint(point,{...point,value:-5}),false);
    assert.equal(matchesPoint({...point,mtime:30},{...point,mtime:31}),false);
    const output=await parseCp2k(src);
    const actual=output.runs[1].rows[0];
    assert.equal(matchesPoint(point,rowPoint('CP2K',2,0,actual)),true);
    const raw=await readLogExcerpt({readRecord:src.read,version:src},actual.logRef);
    assert.match(raw,/Step number 3/);assert.match(raw,/-9/);assert.doesNotMatch(raw,/-5/);
});
test('case evidence reads bounded snapshots, rejects traversal and closes file sessions on error',async()=>{
    const [,{readEvidence}]=await model;
    const bytes=Buffer.from('ignore this whole line\nERROR: Disk quota exceeded\n');
    const ctx={folder:'/',server:'test',join:(a,b)=>a+b};
    const calls=[];
    ctx.rpc=async(key,args)=>{
        calls.push(key);
        if(key==='structureStat')return {size:bytes.length,source:'t',mtime:12};
        if(key==='structureChunk')return {bytes:bytes.subarray(args.offset,args.offset+args.length)};
    };
    const s=new AbortController().signal;
    await assert.rejects(readEvidence(ctx,'../run',s));
    assert.equal(calls.length,0);
    const tail=await readEvidence(ctx,'log',s,{tail:true,max:36});
    assert.equal(tail.text,'ERROR: Disk quota exceeded\n');
    await assert.rejects(readEvidence(ctx,'log',s,{max:10,full:true}),e=>e.large);
    assert.equal(calls.filter(k=>k==='structureClose').length,2);
});

test('preserve a marked row across quantities only for the same source, recording VASP time without closing a step gap',async()=>{
    const [{curvePoint,pointOnCurve,pointQuantity},,{summarizeCalculation}]=await model;
    const {caseSignature,collectAnchorHashes}=await import('../web/structure/range-index-cache.mjs');
    const sample=['vasp.5.4.4','NIONS = 2 IBRION = 0 POTIM = 2.5 NSW = 8',...[2,3,6].flatMap(n=>[
        '--- Iteration '+n+'( 1) ---','free energy TOTEN = -2 eV','FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
        'free energy TOTEN = -'+n+' eV','energy without entropy = -'+n+' energy(sigma->0) = -'+n,
        'ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM (eV)','kin. lattice EKIN_LAT=0.0 (temperature 303 K)',
        'total energy ETOTAL = -2 eV','LOOP+: cpu time 1']),''].join('\n');
    const data=Buffer.from(sample),read=async(at,n)=>data.subarray(at,at+n);
    const signature=await caseSignature(await collectAnchorHashes(read,data.length));
    const [run]=await summarizeCalculation('VASP',{size:data.length,read,trace:{segment:'all',locate:true}});
    run.caseSignature=signature;
    assert.deepEqual([...run.curve.gaps],[0,0,1]);
    assert.equal(run.curve.timeUnit,'fs');
    assert.deepEqual([...run.curve.locator.times],[0,2.5,10]);
    const point=curvePoint(run,1);
    assert.equal(pointQuantity(point),'energy');
    assert.equal(pointOnCurve(run,point),1);
    assert.equal(pointOnCurve(run,{...point,value:-40}),undefined);
    assert.equal(pointOnCurve(run,{...point,metric:'temperature',value:300}),1);
    assert.equal(pointOnCurve(run,{...point,metric:'temperature',signature:undefined}),undefined);
    const edited=Buffer.from(sample.replace('NSW = 8','NSW = 9'));
    const replacement=await caseSignature(await collectAnchorHashes(async(i,n)=>edited.subarray(i,i+n),edited.length));
    assert.notEqual(signature,replacement);
    assert.equal(pointOnCurve({...run,caseSignature:replacement},point),undefined);
});
test('multi-block case signatures use a bounded key and preserve block order',async()=>{
    const {caseSignature,collectAnchorHashes}=await import('../web/structure/range-index-cache.mjs');
    const bytes=Buffer.alloc(1024*1024+25,17);
    const read=async(i,n)=>bytes.subarray(i,i+n);
    const pieces=await collectAnchorHashes(read,bytes.length),stamp=await caseSignature(pieces);
    assert.equal(pieces.length,2);assert.match(stamp,/^[0-9a-f]{64}$/);
    assert.notEqual(stamp,await caseSignature([...pieces].reverse()));
    assert.equal(await caseSignature([pieces[0]]),pieces[0].hash);
    assert.equal(await caseSignature([]),undefined);
});
