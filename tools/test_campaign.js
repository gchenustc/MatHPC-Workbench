'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const load=Promise.all(['campaign','campaign-io','calculation-summary'].map(f=>import('../web/structure/'+f+'.mjs')));
const resources={scheduler:'slurm',nodes:2,ranks:5,threads:2,minutes:120,queue:'compute'};
const source={kind:'single',count:1,basis:'lattice',variant:()=>({frame:{
    units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],origin:[0,0,0],pbc:[true,true,true],atoms:[
        {id:1,element:'Si',position:[0,0,0],movable:[false,false,false]},
        {id:2,element:'Si',position:[1.25,1.25,1.25]}]},label:'Si'})};
const config={engine:'VASP',axis:'ENCUT',values:'450, 400, 500',name:'set',resources,
    incar:'EDIFF=1e-6 ; enCut = 200 ! test\nNSW = 0\nIBRION = -1',kpoints:'Example\n0\nGamma\n1 1 1\n0 0 0',command:'srun vasp_std > vasp.stdout'};
const cp={...config,engine:'CP2K',axis:'CUTOFF',command:'srun cp2k.psmp -i calc.inp -o cp2k.out'};
const signal=new AbortController().signal;
const matchCode=code=>e=>e.campaign===code;
test('safe scan parameters, scheduler headers, units, resource bounds and assignment replacement',async()=>{
    const [{sweepValues,setEncut,resourceBudget,taskScript,recognizeSubmission}]=await load;
    assert.deepEqual(sweepValues('500，300;400.125'),[300,400.125,500]);
    for(const v of ['CUTOFF','', '1,1.0','1e4','-1','400,','0.1',Array(35).fill(2).join(',')])
        assert.throws(()=>sweepValues(v));
    for(const bad of ['ENCUT=300; ENCUT=300','ENCUT=3 6',' INCAR ENCUT = 400','ENCUT = auto',''])
        assert.throws(()=>setEncut(bad,400));
    assert.equal(setEncut('ENCUT=240; LREAL=F # ENCUT = 500\n',350),'ENCUT=350; LREAL=F # ENCUT = 500\n');
    assert.deepEqual(resourceBudget(resources,3),{count:3,cores:20,allCores:60,coreHours:120});
    for(const bad of [{nodes:-1},{queue:'gpu\n#test'},{threads:0},{minutes:NaN},{ranks:1.5},{queue:['compute']}])
        assert.throws(()=>resourceBudget({...resources,...bad},1),matchCode('resources'));
    assert.match(taskScript('job-003',{...resources,scheduler:'pbs'},cp.command),/select=2:ncpus=10:mpiprocs=5:ompthreads=2/);
    assert.match(taskScript('job-003',resources,cp.command),/--time=02:00:00/);
    for(const bad of ['#SBATCH --test','x\n#PBS -o out','a\u202eb', 'a\0b'])assert.throws(()=>taskScript('job',resources,bad),matchCode('command'));
    assert.equal(recognizeSubmission('warning\nSubmitted batch job 480\n','slurm'),'480');
    assert.equal(recognizeSubmission('483.cluster\n','pbs'),'483.cluster');
    assert.equal(recognizeSubmission('Submitted batch job 1\nSubmitted batch job 2','slurm'),undefined);
});
test('build both engines, normalize only the active cutoff, preserve constraints, reject manifest traversal',async()=>{
    const [{buildCampaign,validateCampaign,groupDigest}]=await load;
    for(const settings of [config,cp,{...cp,axis:'REL_CUTOFF',values:'40 50 60'}]){
        const plan=await buildCampaign(source,settings);
        const {manifest:m,files}=plan;
        assert.equal(m.tasks.length,3);
        assert.equal(m.tasks[0].fixed,1);
        assert.equal(m.tasks[0].group,m.tasks[2].group);
        assert.ok(!files.some(f=>f.name.endsWith('POTCAR')));
        const vasp=settings.engine==='VASP';
        const file=files.find(f=>f.name.endsWith(vasp?'INCAR':'calc.inp'));
        const task=m.tasks[0];
        const normalize=raw=>groupDigest(m.axis,task.value,raw,task.files);
        assert.equal(await normalize(file.text),task.group);
        assert.notEqual(await normalize(file.text+'! different\n'),task.group);
        await assert.rejects(normalize(file.text.replace(vasp?'enCut = 400':m.axis+' [Ry] '+task.value,'other')),matchCode('changed'));
        for(const patch of [
            m=>m.tasks[0].files[0].name='../run.sh',m=>m.tasks[0].id='x/../../',m=>m.tasks[0].output='.ssh',
            m=>m.tasks[0].files[1].sha256=['0'.repeat(64)],m=>m.tasks[1].value=m.tasks[0].value,m=>m.tasks[1].atoms++,
            m=>m.tasks[0].files.push(m.tasks[0].files[0]),m=>m.name='aux',m=>m.tasks[0].species=['Si/Si']
        ]){
            const cloned=structuredClone(m);patch(cloned);assert.throws(()=>validateCampaign(cloned),matchCode('manifest'));
        }
    }
    await assert.rejects(buildCampaign({...source,count:100},config),matchCode('count'));
    await assert.rejects(buildCampaign(source,{...config,name:'../x'}),matchCode('name'));
    await assert.rejects(buildCampaign(source,config,{signal:AbortSignal.abort()}),{name:'AbortError'});
});
const energy=(engine,value)=>({engine,count:1,scf:'converged',ended:true,atoms:2,mode:engine==='VASP'?'static':'ENERGY',
    metrics:{energy:engine==='VASP'?{quantity:'TOTEN',unit:'eV',value}:{quantity:'Epot',unit:'Ha',value}}});
test('convergence is variant-local, requires every higher check, comparable energies and two finer settings',async()=>{
    const [{plannedIssues,assessCampaign,campaignTable,campaignCurves}]=await load;
    const row=(n,e,variant=1)=>({task:{id:'set-'+n,variant,value:n,atoms:2,label:'Si',group:'same-input',formula:'Si2'},
        output:{...energy('VASP',e),version:'5.4.4',phaseData:{target:0,targetSource:'PSTRESS'}},
        comparisonPlan:{engine:'VASP',axis:'ENCUT'},issues:[]});
    const points=[row(300,-5),row(400,-5.1001),row(450,-5.1008),row(500,-5.1002),row(500,-1.1,2)];
    const assess=rows=>assessCampaign(rows,1);
    const data=assess(points);
    assert.deepEqual(data.map(d=>d.status),['outside','within','few','reference','single']);
    assert.ok(data[1].recommended && Math.abs(data[1].worst-0.35)<1e-9);
    assert.match(campaignTable(config,data,1),/recommended/);
    assert.ok(campaignCurves(data).length===2);
    for(const setting of ['eV','Ry',undefined,'unknown']){
        const curves=campaignCurves(data,setting);
        assert.ok(curves.every(c=>c.xUnit===(setting==='unknown'?undefined:setting)&&c.unit==='meV/atom'));
        assert.deepEqual([...curves[0].x],[300,400,450,500]);
        assert.ok(Math.abs(curves[0].y[1]-.05)<1e-9);
    }
    const task=points[1].task;
    const stat={...points[1].output,cutoff:400};
    assert.deepEqual(plannedIssues(task,stat),[]);
    for(const [bad,key] of [[{scf:'unknown'},'scf'],[{mode:'md'},'nonstatic'],[{ended:false},'open'],[{atoms:3},'atoms'],
        [{partial:true},'partial'],[{cutoff:500},'cutoff'],[{count:2},'evaluations'],[{metrics:{}},'energy']])
        assert.ok(plannedIssues(task,{...stat,...bad}).includes(key),key);
    assert.deepEqual(plannedIssues(task,stat,{changed:true,stale:true,spliced:true}),['changed','stale','spliced']);
    assert.equal(assess([{task,output:energy('CP2K',2)}])[0].meV,27211.386245981);
    points[2].issues.push('failed');
    assert.equal(assess(points)[1].status,'blocked');
    assert.ok(Number.isNaN(campaignCurves(assess(points))[0].y[2]));
    points[3].external='other';
    assert.ok(assess(points)[1].issues.includes('mismatch'));
    assert.throws(()=>assessCampaign(points,0));
});

async function memoryDirectory(configs=cp){
    const [{buildCampaign,digest},io,{summarizeCalculation}]=await load;
    const plan=await buildCampaign(source,configs),m=plan.manifest;
    const text=new Map(),dirs=new Set(['/test']),mem=new Map(),links=new Set(),times=new Map();
    const storage={get length(){return mem.size;},key:i=>[...mem.keys()][i],setItem:(k,v)=>mem.set(k,v),getItem:k=>mem.get(k),removeItem:k=>mem.delete(k)};
    const requests=[],attempts=[],join=(a,b)=>a+'/'+b;
    const list=path=>({path,entries:[...dirs,...text.keys()].filter(x=>x.slice(0,x.lastIndexOf('/'))===path)
        .map(x=>({name:x.slice(path.length+1),dir:dirs.has(x),link:links.has(x),size:Buffer.byteLength(text.get(x) || ''),modified:times.get(x) || 5000}))});
    let run=async()=>({text:'Submitted batch job '+(500+attempts.length)+'\n'});
    const rpc=async(action,{path,op,files,policy,offset,length,hash,directory})=>{
        requests.push([action,path]);const data=Buffer.from(text.get(path)||'');
        switch(action){
        case 'fileOperation':
            assert.equal(op,'mkdir');if(dirs.has(path))throw Error('exists');
            dirs.add(path);return {};
        case 'uploadData':{
            const [{data,name}]=files;
            assert.ok(dirs.has(path));assert.equal(policy,'skip');
            const dest=join(path,name);if(text.has(dest))return {done:0};
            text.set(dest,Buffer.from(data,'base64').toString());return {done:1};
        }
        case 'list':return list(path);
        case 'structureStat':return {size:data.length,mtime:(times.get(path) || 5000)/1000,source:path};
        case 'structureChunk':return {bytes:data.subarray(offset,offset+length)};
        case 'structureClose':return {};
        case 'structureDigest':return {hash:await digest(data)};
        case 'submitJob':
            assert.equal(join(directory,'run.sh'),path);
            assert.equal(Buffer.from(await digest(data),'hex').toString('base64').replace(/=+$/,''),hash);
            attempts.push(path);return run(path);
        default:throw Error('unexpected '+action);
        }
    };
    const structureWorker=({read})=>({stop(){},request:async(_,args)=>({runs:await summarizeCalculation(args.engine,{...args,read:async (i,n)=>new Uint8Array(await read(i,n))})})});
    const api={rpc,storage,server:'test',folder:'/test',active:()=>true,local:false,join,structureWorker};
    const folder=await io.publishCampaign(api,plan,{signal});
    assert.equal([...text.keys()].at(-1),folder+'/mathpc-batch.json','publish commit point is the manifest');
    return {api:{...api,folder},parent:api,io,folder,text,requests,attempts,dirs,links,times,m,plan,setRun:f=>run=f};
}
test('new folder only, verified script receipt, no silent submit, no repeat after an ambiguous response',async()=>{
    const {api,parent,folder,io,text,attempts,links,plan,m,setRun}=await memoryDirectory();
    const {publishCampaign,readCampaign,prepareDispatch,dispatchCampaign,dispatchRecord,forgetDispatch}=io;
    assert.deepEqual(await readCampaign(api,signal),m);
    await assert.rejects(publishCampaign(parent,plan,{signal}),/exists/);
    await assert.rejects(publishCampaign({...parent,local:true},plan,{signal}),matchCode('target'));
    const prepare=()=>prepareDispatch(api,m,m.tasks,signal);
    const [a,b,c]=m.tasks;
    const first=folder+'/'+a.id;
    const old=first+'/cp2k.out';text.set(old,'');
    await assert.rejects(prepare(),matchCode('existing'));text.delete(old);
    links.add(first);await assert.rejects(prepare(),matchCode('target'));links.clear();
    const snapshot=await prepare();
    assert.equal(attempts.length,0);
    const inp=first+'/calc.inp',original=text.get(inp);text.set(inp,original.replace('400','401'));
    await assert.rejects(dispatchCampaign(api,m,snapshot,{signal}),matchCode('changed'));
    assert.equal(attempts.length,0);text.set(inp,original);
    links.add(first);await assert.rejects(dispatchCampaign(api,m,snapshot,{signal}),matchCode('target'));links.clear();
    setRun(async()=>attempts.length===1 ? {text:'Submitted batch job 111'}:{text:'notice: lost response'});
    await assert.rejects(dispatchCampaign(api,m,snapshot,{signal}),matchCode('uncertain'));
    assert.equal(attempts.length,2);
    assert.equal(dispatchRecord(api,a).job,'111');assert.equal(dispatchRecord(api,b).uncertain,true);
    assert.equal(dispatchRecord(api,c),undefined);
    await assert.rejects(prepare(),matchCode('sent'));
    await assert.rejects(prepareDispatch(api,m,[b],signal),matchCode('sent'));
    assert.equal(await forgetDispatch(api,b,io.dispatchSnapshot(api,b),()=>true,signal),'cleared');
    setRun(async()=>{throw Error('disconnected');});
    await assert.rejects(dispatchCampaign(api,m,await prepareDispatch(api,m,[b],signal),{signal}),/disconnected/);
    assert.ok(dispatchRecord(api,b).uncertain);
    await assert.rejects(dispatchCampaign(api,m,snapshot,{signal}),matchCode('sent'));
    assert.equal(attempts.length,3);
});
test('reopened batch cannot clear an in-flight submission or a late positive receipt',async t=>{
    for(const noLocks of [false,true]){
        const {io,api,m,attempts,setRun}=await memoryDirectory();
        if(noLocks && globalThis.navigator?.locks){
            const prior=Object.getOwnPropertyDescriptor(globalThis,'navigator');
            Object.defineProperty(globalThis,'navigator',{value:{},configurable:true});
            t.after(()=>Object.defineProperty(globalThis,'navigator',prior));
        }
        const task=m.tasks[0],review=await io.prepareDispatch(api,m,[task],signal);
        let release,started;
        const sent=new Promise(resolve=>started=resolve);
        setRun(()=>new Promise(resolve=>{release=resolve;started();}));
        const running=io.dispatchCampaign(api,m,review,{signal});
        await sent;
        let seen,prompts=0;
        const clear=()=>io.forgetDispatch(api,task,seen,()=>{prompts++;return true;},signal);
        try{
            seen=io.dispatchSnapshot(api,task);
            assert.equal(await Promise.race([clear(),new Promise(resolve=>{
                const timer=setTimeout(()=>resolve('queued'),1000);timer.unref();
            })]),'busy');
            assert.deepEqual(io.dispatchSnapshot(api,task),seen);
        }finally{release({text:'Submitted batch job 306'});await running;}
        assert.equal(await clear(),'changed');
        assert.equal(await io.forgetDispatch(api,task,io.dispatchSnapshot(api,task),()=>true,signal),'changed');
        assert.equal(prompts,0);
        assert.equal(io.dispatchRecord(api,task).job,'306');
        await assert.rejects(io.prepareDispatch(api,m,[task],signal),matchCode('sent'));
        assert.equal(attempts.length,1);
    }
});
test('explicit release binds to one uncertain attempt before and after confirmation, including legacy receipts',async()=>{
    const {io,api,m,attempts,setRun}=await memoryDirectory();
    const [a,b]=m.tasks,review=await io.prepareDispatch(api,m,[a],signal);
    setRun(async()=>{throw Error('mock lost reply');});
    await assert.rejects(io.dispatchCampaign(api,m,review,{signal}),/mock lost reply/);
    const original=io.dispatchSnapshot(api,a);
    const clear=(snapshot,approve=()=>true,s=signal)=>io.forgetDispatch(api,a,snapshot,approve,s);
    assert.equal(await clear(original,()=>false),'cancelled');
    assert.deepEqual(io.dispatchSnapshot(api,a),original);
    assert.equal(await io.forgetDispatch(api,b,original,()=>true,signal),'changed');
    const newer={...original.record,attempt:'another-request-same-millisecond'};
    assert.equal(await clear(original,()=>{api.storage.setItem(original.key,JSON.stringify(newer));return true;}),'changed');
    assert.equal(await clear(original),'changed');
    assert.deepEqual(io.dispatchRecord(api,a),newer);
    const legacy={uncertain:true,at:123};
    api.storage.setItem(original.key,JSON.stringify(legacy));
    const snapshot=io.dispatchSnapshot(api,a);
    const closed=new AbortController();
    assert.equal(await clear(snapshot,()=>{closed.abort();return true;},closed.signal),'cancelled');
    assert.deepEqual(io.dispatchRecord(api,a),legacy);
    assert.equal(await clear(snapshot),'cleared');
    assert.equal(io.dispatchRecord(api,a),undefined);
    assert.equal(attempts.length,1);
});
test('remote collection parses real static outputs and rejects altered, older, spliced and mismatched inputs',async()=>{
    const [{assessCampaign,digest}]=await load;
    for(const settings of [cp,config]){
        const {api,folder,io,text,times,m}=await memoryDirectory(settings);
        const first=folder+'/'+m.tasks[0].id,vasp=m.engine==='VASP';
        const collect=()=>io.collectCampaign(api,m,{signal,automatic:true});
        const firstOutput=first+'/'+m.tasks[0].output;
        assert.deepEqual((await collect())[0].issues,[vasp?'potential':'missing']);
        for(const t of m.tasks){
            const d=folder+'/'+t.id;
            if(vasp)text.set(d+'/POTCAR','test only');
            const log=vasp?
                ['vasp.5.4.4',' NIONS = 2 IBRION = -1 NSW = 0',' ENCUT = '+t.value,'--- Iteration 1( 1) ---',
                    ' free energy TOTEN = -21 eV','--- aborting loop because EDIFF is reached ---',' FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
                    ' free energy TOTEN = -21 eV',' energy without entropy = -21 energy(sigma->0) = -21',
                    ' General timing and accounting informations for this job:']:
                ['CP2K| version string: CP2K version 9.1',' GLOBAL| Run type ENERGY_FORCE',' GLOBAL| Project name '+m.name,
                    ' QS| Density cutoff [a.u.]: '+(t.value/2).toFixed(1),' QS| Relative density cutoff [a.u.]: 25.0',
                    ' - Atoms: 2',' SCF run converged in 5 steps',
                    ' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -21.123',' PROGRAM ENDED AT 2026-12-01'];
            text.set(d+'/'+t.output,log.join('\r\n')+'\r\n');
        }
        const values=await collect();
        assert.deepEqual(values.map(t=>t.issues),[[],[],[]],values[0].error);
        assert.ok(assessCampaign(values,1)[0].recommended);
        times.set(firstOutput,4000);
        assert.deepEqual((await collect())[0].issues,['stale']);times.clear();
        text.set(firstOutput,text.get(firstOutput).repeat(2));
        assert.ok((await collect())[0].issues.includes('spliced'));
        const name=vasp?'INCAR':'calc.inp';
        const file=first+'/'+name;
        text.set(file,text.get(file)+'! different\n');
        assert.deepEqual((await collect())[0].issues,['changed']);
        const entry=m.tasks[0].files.find(f=>f.name===name);
        entry.sha256=await digest(text.get(file));entry.size=Buffer.byteLength(text.get(file));
        assert.deepEqual((await collect())[0].issues,['mismatch']);
    }
});

test('subset keeps original candidate numbers and POSCAR conversion never mutates the nonperiodic source',async()=>{
    const [{variantList,buildCampaign}]=await load;
    assert.deepEqual(variantList('4-5, 2 5',500),[2,4,5]);
    for(const bad of ['2-1','4..5','0','999'])assert.throws(()=>variantList(bad,5),matchCode('variants'));
    const frame=source.variant().frame;
    frame.origin=[.25,.25,.25];frame.pbc[2]=false;
    const original=structuredClone(frame);
    const variants={...source,kind:'slab',count:201,variant:i=>({frame,label:String(i+1)})};
    const settings={...config,variants:'1, 151',values:'450'};
    await assert.rejects(buildCampaign(variants,settings),matchCode('periodic'));
    const {manifest:m,files}=await buildCampaign(variants,{...settings,periodic:true});
    assert.deepEqual(m.tasks.map(t=>t.variant),[1,151]);
    assert.match(files.find(f=>f.name.endsWith('POSCAR')).text,/-0\.050000/);
    assert.deepEqual(frame,original);
});

test('reject partial and repeated KSPACING values, including malformed exponents and hidden comments',async()=>{
    const [{buildCampaign}]=await load;
    const plan=raw=>buildCampaign(source,{...config,kpoints:'',incar:'ENCUT = 900; '+raw});
    for(const bad of ['KSPACING=0','KSPACING=1foo','KSPACING=.','! KSPACING=1','KSPACING=1.2.3',
        'KSPACING=1e9999','KSPACING=1; kspacing=2','KSPACING=1\nKSPACING=2'])
        await assert.rejects(plan(bad),matchCode('kpoints'));
    for(const good of ['KSPACING=+.3d0 # original','kspacing = 1E-2;ISPIN=1'])assert.equal((await plan(good)).manifest.tasks.length,3);
});

test('resolve printed precision without accepting absent or ambiguous CP2K or VASP grid evidence',async()=>{
    const [{plannedIssues,assessCampaign}]=await load;
    const spec={expected:{project:'set',mode:'ENERGY_FORCE',cutoff:321.1234,relativeCutoff:42.5},axis:'CUTOFF',peers:[300,321.1234,350]};
    const task={value:321.1234,atoms:2};
    const result={...energy('CP2K',-7),project:'set',mode:'ENERGY_FORCE',cutoff:321.2,cutoffRadius:.1,relativeCutoff:42.4,relativeCutoffRadius:.1};
    assert.deepEqual(plannedIssues(task,result,spec),[]);
    const cases=[[{atoms:undefined},'atoms'],[{atoms:3},'atoms'],[{project:'other'},'project'],[{mode:'ENERGY'},'mode'],
        [{cutoff:321.4},'cutoff'],[{cutoff:undefined},'cutoff'],[{relativeCutoff:43},'relativeCutoff'],[{conflictingHeader:true},'conflict']];
    for(const [change,key] of cases)assert.deepEqual(plannedIssues(task,{...result,...change},spec),[key]);
    assert.deepEqual(plannedIssues(task,result,{...spec,peers:[321.1234,321.23]}),['rounded']);
    assert.deepEqual(plannedIssues(task,result,{...spec,axis:'REL_CUTOFF',peers:[42.5,42.4]}),['rounded']);
    const vasp={...energy('VASP',-10),cutoff:321.1,cutoffRadius:.05};
    assert.deepEqual(plannedIssues(task,vasp),[]);
    assert.deepEqual(plannedIssues(task,vasp,{peers:[321.1234,321.11]}),['rounded']);
    const rows=['9.1','2026.2','9.1'].map((version,i)=>({task:{...task,group:'same-input',value:350+10*i},
        comparisonPlan:{engine:'CP2K',axis:'CUTOFF',fixedCell:true},output:{...result,version}}));
    assert.ok(assessCampaign(rows,1).every(r=>r.issues.includes('mismatch') && !r.recommended));
});

test('recheck both cutoffs for a relative sweep and keep excluded outputs inspectable',async()=>{
    const [{assessCampaign,campaignTable}]=await load;
    const {api,folder,io,text,m}=await memoryDirectory({...cp,axis:'REL_CUTOFF',values:'40 50 60',cutoff:430});
    const read=()=>io.collectCampaign(api,m,{signal,automatic:false});
    const path=t=>folder+'/'+t.id+'/'+t.output;
    for(const t of m.tasks) text.set(path(t),['CP2K| version string: CP2K version 2026.2','GLOBAL| Run type ENERGY_FORCE',
        'GLOBAL| Project name set','QS| Density cutoff [a.u.]: 215.0','QS| Multi grid cutoff [a.u.]: 1) grid level 550.0',
        'QS| Relative density cutoff [a.u.]: '+(t.value/2).toFixed(1),'- Atoms: 2','SCF run converged in 5 steps',
        'ENERGY| Total FORCE_EVAL ( QS ) energy [hartree]    -1.0123','PROGRAM ENDED AT 2026-12-01',''].join('\r\n'));
    assert.ok(assessCampaign(await read(),1)[0].recommended);
    const log=path(m.tasks[2]),correct=text.get(log);
    for(const [from,to,key] of [['215.0','200.0','cutoff'],['30.0','20.0','relativeCutoff'],['name set','name other','project'],
        ['- Atoms: 2','- Atoms: 9','atoms'],['215.0','215.0\nQS| Density cutoff [a.u.]: 230.0','conflict']]){
        text.set(log,correct.replace(from,to));
        const rows=assessCampaign(await read(),1);
        assert.ok(rows[2].issues.includes(key),key);
        assert.equal(rows[2].output.metrics.energy.value,-1.0123);
        assert.equal(rows[0].status,'blocked');
        assert.match(campaignTable(m,rows,1),new RegExp(key));
    }
    text.set(log,correct);
    const replaced={...api,rpc:async(action,params,sig)=>{
        const out=await api.rpc(action,params,sig);
        return action==='structureStat' && params.path===log ? {...out,mtime:6}:out;
    }};
    assert.deepEqual((await io.collectCampaign(replaced,m,{signal}))[2].issues,['replaced']);
});
