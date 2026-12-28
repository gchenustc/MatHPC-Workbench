'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const model=import('../web/structure/restart-preview.mjs');
const view=import('../web/structure/restart-preview-view.mjs');
const file=(name,size=120)=>({name,size,modified:16000});
const checkpoint='restart.388';
const log='log.lammps';
const base={folder:'/sample',name:log,engine:'LAMMPS',run:{mode:'md',segment:2,count:4,firstStep:100,step:400},
    entries:[file(log),file('in.demo'),file(checkpoint)],source:'in.demo',checkpoint,confirmed:true,
    step:'150',target:'500',destination:'resume-001'};
const en=(_,english)=>english;

test('only a verified checkpoint determines the inclusive replay interval; the requested run starts there',async()=>{
    const {restartPlan,restartDraft}=await model;
    const result=restartPlan({...base,run:{...base.run,pending:{step:401},partial:true}});
    assert.equal(result.observed,400);
    assert.equal(result.verified,150);
    assert.deepEqual(result.interval,{from:151,to:400,count:250});
    assert.equal(result.remaining,350);
    assert.equal(result.path,'/sample/resume-001');
    const {changes,script}=restartDraft(result,en);
    assert.ok(changes.includes('+ read_restart restart.388'));
    assert.ok(changes.includes('+ run 350'));
    assert.ok(script.length && script.every(line=>line.startsWith('# ')));
    assert.deepEqual(restartPlan({...base,step:'400'}).interval,{from:null,to:400,count:0});
    assert.deepEqual(restartPlan({...base,run:{step:1,firstStep:0},step:'0'}).interval,{from:1,to:1,count:1});
});

test('unsafe counters, segment mismatches, future checkpoints and unverified progress fail closed',async()=>{
    const {restartPlan,restartDraft}=await model;
    for(const override of [{step:''},{step:null},{step:-1},{step:'2.2'},{step:'2e2'},{step:NaN},{step:'9007199254740992'},
            {confirmed:false},{step:401},{step:95},{declared:12},{checkpoint:'missing'},
            ...[{evaluations:true},{count:0},{firstStep:401},{mode:'static'},{conflictingHeader:true},{age:'older'},
                {engine:'VASP'},{name:'wrong'},{folder:'/other'},{step:1.5},{step:null}].map(r=>({run:{...base.run,...r}}))]){
        const plan=restartPlan({...base,...override});
        assert.equal(plan.interval,null,JSON.stringify(override));
        assert.equal(plan.verified,undefined);
        assert.deepEqual(restartDraft(plan,en).script,[]);
    }
    for(const target of ['','399',-1,'1e3','500.2',Infinity]) {
        const plan=restartPlan({...base,target});
        assert.equal(plan.remaining,undefined);
        assert.deepEqual(restartDraft(plan,en).script,[]);
    }
});

test('new destination must be a single fresh child, even for links, truncated or mixed-case listings',async()=>{
    const {restartPlan,restartDestination,restartDraft}=await model;
    const entries=[...base.entries,{name:'RESUME-001',link:true},{name:'resume-002',dir:true},file('resume-003')];
    assert.equal(restartDestination(entries),'resume-004');
    for(const destination of ['resume-001','resume-002','resume-003','..','a/b','a\\b','./x','x\ny',' ','a;true','NUL','A'.repeat(65)]){
        const plan=restartPlan({...base,destination,entries});
        assert.ok(plan.problems.some(k=>['exists','name'].includes(k)),destination);
        assert.deepEqual(restartDraft(plan,en).script,[]);
    }
    assert.ok(restartPlan({...base,truncated:true}).problems.includes('truncated'));
    assert.equal(restartPlan({...base,folder:'/'}).path,'/resume-001');
});

test('a dump, symlink, blank, compressed or ambiguous alternate file is not a checkpoint',async()=>{
    const {restartFiles,restartPlan}=await model;
    const entries=[file('snap.dump'),file('restart.xyz'),file('restart.foo.gz'),file('../restart.bad'),file('restart.0',0),
        {...file('restart.1'),dir:true},{...file('restart.2'),link:true},file('run.rst'),file('in.test'),file('log.lammps')];
    assert.deepEqual(restartFiles('LAMMPS',entries,log).checkpoints.map(e=>e.name),['run.rst']);
    assert.deepEqual(restartFiles('LAMMPS',entries,'run.rst').checkpoints,[]);
    assert.deepEqual(restartFiles('',entries,log).checkpoints,[]);
    assert.ok(restartPlan({...base,source:'unknown'}).missing.length);
    assert.deepEqual(restartFiles('VASP',[file('WAVECAR'),file('CHGCAR')]).checkpoints,[]);
});

test('CP2K counters must be explicitly scoped, literal, complete and unambiguous',async()=>{
    const {cp2kRestartStep,restartPlan,restartDraft,restartParameters}=await model;
    const md='&MOTION\n &MD\n STEP_START_VAL 200 ! observed counter\n &END MD\n&END MOTION\n';
    assert.equal(cp2kRestartStep(md),200);
    for(const text of [md+md,md+'@include flags',md.replace('200','-7'),md.replace('200','200\nSTEP_START_VAL 300'),
        md.replace('&END MOTION',''),md.replaceAll('MD','GEO_OPT'),'STEP_START_VAL 5\n','\0'+md])assert.equal(cp2kRestartStep(text),undefined);
    const cp={...base,engine:'CP2K',checkpoint:'case-1.restart',source:'case.inp',entries:[file('case-1.restart'),file('case.inp')],
        params:restartParameters('&MD\n STEPS 700\n&END\n'),declared:200,step:200};
    const plan=restartPlan(cp);
    const draft=restartDraft(plan,en);
    assert.ok(draft.changes.includes('- STEPS 700'));
    assert.ok(draft.changes.includes('+ STEPS 300'));
    assert.ok(draft.script.some(line=>line.includes('cp2k')));
    assert.deepEqual(restartParameters('run 2\nrun 4'),{});
    assert.deepEqual(restartParameters('@include more\nSTEPS 2'),{});
    assert.equal(restartParameters('STEPS 5\nTOKEN secret').TOKEN,undefined);
});

test('VASP maps geometry into a new POSCAR but flags missing required inputs and conditional artifacts',async()=>{
    const {restartPlan,restartDraft}=await model;
    const vasp={...base,engine:'VASP',source:'INCAR',checkpoint:'CONTCAR',entries:[file('CONTCAR'),file('INCAR')],
        params:{ISTART:'1',ICHARG:'11'}};
    const plan=restartPlan(vasp);
    assert.deepEqual(plan.missing,['POTCAR','KPOINTS / KSPACING','WAVECAR','CHGCAR']);
    assert.deepEqual(restartDraft(plan,en).script,[]);
    const resolved=restartPlan({...vasp,entries:[...vasp.entries,file('POTCAR')],params:{KSPACING:'0.3'}});
    assert.deepEqual(resolved.missing,[]);
    assert.ok(restartDraft(resolved,en).changes.includes('+ CONTCAR → POSCAR'));
    assert.ok(restartDraft(resolved,en).changes.includes('+ NSW 350'));
});

test('VASP performs a literal dependency check before suggesting a standard restart',async()=>{
    const {restartInputEvidence,restartPlan,restartDraft}=await model;
    const inputs=['CONTCAR','INCAR','POTCAR','KPOINTS'].map(n=>file(n));
    const preview=(settings,extras=[],overrides={})=>restartPlan({...base,engine:'VASP',name:'OUTCAR',
        run:{mode:'relaxation',step:400},source:'INCAR',checkpoint:'CONTCAR',remote:true,
        entries:[...inputs,...extras.map(n=>typeof n==='string'?file(n):n)],
        ...restartInputEvidence('IBRION=2\nNSW=500\n'+settings,'VASP'),...overrides});
    for(const [text,extra,missing,code] of [
        ['ISTART=1\nLH5=.TRUE.',['WAVECAR'],['vaspwave.h5'],'hdf5'],
        ['ISTART=1\nLH5=T',['vaspwave.h5'],[],'hdf5'],
        ['ISTART=3',['WAVECAR'],['TMPCAR'],'prediction'],
        ['ISTART=3',['TMPCAR','WAVECAR'],[],'prediction'],
        ['ICHARG=11\nMETAGGA=R2SCAN',['CHGCAR'],['TAUCAR'],'fixed'],
        ['ICHARG=11\nXC=SCAN_X SCAN_C',['CHGCAR','TAUCAR'],[],'fixed'],
        ['ICHARG=11\nMETAGGA=SCANL',['CHGCAR'],[],'fixed'],
        ['ICHARG=12',[],[],'fixed'],['METAGGA=MBJ',[],[],'potential'],
        ['LSORBIT=T',[],[],'spinor'],['LNONCOLLINEAR=.T.',[],[],'spinor'],['LPARD=true',[],[],'partial'],
        ['LKPOINTS_OPT=T',[],['KPOINTS_OPT'],'grid'],['',['KPOINTS_OPT'],[],'grid'],
        ['LKPOINTS_OPT=F',['KPOINTS_ELPH'],[],'grid'],['ISTART=0; ICHARG=2',[],[],'literal'],
        ['ISTART=01',['WAVECAR'],[],'literal'],['ENCUT=400\r\n',[],[],'literal']
    ]){
        const result=preview(text,extra);
        assert.deepEqual(result.missing,missing,text);
        assert.ok(result.manual.includes(code),text);
        assert.deepEqual(restartDraft(result,en).script,[]);
    }
    for(const text of ['ICHARG=NaN','ISTART=1\nISTART=1','LH5=Y','NSW=10','@INCLUDE another','ICHARG=5']){
        assert.ok(preview(text).problems.includes('incar'),text);
    }
    const seed=preview('ICHARG=1\nMETAGGA=R2SCAN\nLKPOINTS_OPT=.false.',['CHGCAR','KPOINTS_OPT']);
    assert.deepEqual(seed.notes,['tauSeed']);
    assert.ok(restartDraft(seed,en).script.includes('# vasp_std'));
    const unrelated=preview('',['WAVECAR',file('OUTCAR',1e9)]);
    assert.deepEqual(unrelated.notes,['implicitWave']);
    assert.deepEqual(unrelated.oversized,[]);
    for(const size of [16777216,16777217]){
        const large=preview('ISTART=2',[file('WAVECAR',size)]);
        assert.deepEqual(large.oversized,size===16777216?[]:['WAVECAR']);
        assert.equal(large.manual.includes('size'),size>16777216);
    }
    const noGrid=inputs.filter(e=>e.name!=='KPOINTS');
    assert.deepEqual(preview('KSPACING=3D-1',[],{entries:noGrid}).missing,[]);
    for(const invalid of ['0','-1','0x10','Infinity','1E9999','1D-9999']){
        assert.deepEqual(preview('KSPACING='+invalid,[],{entries:noGrid}).missing,['KPOINTS / KSPACING']);
    }
    for(const bad of [{dir:true},{link:true},{size:0}]){
        assert.deepEqual(preview('KSPACING=0.3',[],{entries:[...noGrid,{...file('KPOINTS'),...bad}]}).missing,['KPOINTS / KSPACING']);
    }
});

test('uses the actual LAMMPS complete record, not a partial final line or checkpoint filename',async()=>{
    const [{restartPlan},{summarizeCalculation}]=await Promise.all([model,import('../web/structure/calculation-summary.mjs')]);
    const bytes=Buffer.from('LAMMPS (29 Sep 2021)\nunits metal\nrun 1000\nSetting up Verlet run ...\nStep Temp PotEng Press Volume Fmax CPU CPULeft Timeremain\n'+
        '100 300 -103 2 30 4 0 0 60\n400 306 -104 3 29 5 10 96 50\n450 302');
    const [run]=await summarizeCalculation('LAMMPS',{size:bytes.length,read:async(offset,length)=>bytes.subarray(offset,offset+length)});
    assert.equal(run.partial,true);
    assert.equal(restartPlan({...base,run}).interval.count,250);
    assert.equal(restartPlan({...base,run,confirmed:false}).interval,null);
});

// Minimal DOM harness exercises the real view and in-memory RPC boundary.
function documentFixture(language='en'){
    const elements=[];
    function createElement(tagName){
        const e={tagName,className:'',classList:{contains(name){return String(e.className||'').split(/\s+/).includes(name);}},dataset:{},children:[],value:'',checked:false,
            setAttribute(){},append(...nodes){this.children.push(...nodes);},
            addEventListener(event,fn){this['on'+event]=fn;},showModal(){this.open=true;},remove(){this.open=false;}};
        elements.push(e);
        return e;
    }
    return {createElement,defaultView:{rdtLocale:{language},Option:class {constructor(label,value){Object.assign(this,{label,value});}}},
        body:createElement('body'),get:key=>elements.find(e=>e.dataset.rs==='restart-'+key)};
}

test('real dialog requires manual confirmation, resets on changed evidence and never writes',async()=>{
    const {showRestartPreview}=await view;
    const doc=documentFixture(),get=doc.get;
    const text='&MOTION\n &MD\n STEP_START_VAL 200\n &END MD\n&END MOTION\n';
    const calls=[];
    const rpc=async(action,data)=>{
        calls.push(action);
        if(action==='structureStat')return {source:'test',size:text.length,mtime:16};
        if(action==='structureChunk')return {bytes:Buffer.from(text)};
        if(action==='structureClose')return;
        throw Error('Unexpected RPC: '+action);
    };
    const panel=showRestartPreview(doc,{...base,engine:'CP2K',entries:[file('case.restart',text.length)],rpc,join:(a,b)=>a+'/'+b});
    assert.ok(panel.open);
    assert.deepEqual(calls,[]);
    assert.equal(get('verified').textContent,'—');
    await get('evidence').onclick();
    assert.equal(get('step').value,'200');
    assert.equal(get('interval').textContent,'—');
    get('confirm').checked=true;get('confirm').onchange();
    assert.match(get('interval').textContent,/201–400/);
    get('target').value='500';get('target').oninput();
    assert.ok(!get('script').hidden);
    get('destination').value='../outside';get('destination').oninput();
    assert.equal(get('script').hidden,true);
    get('step').value='300';get('step').oninput();
    assert.equal(get('confirm').checked,false);
    assert.equal(get('verified').textContent,'—');
    assert.match(get('problems').textContent,/STEP_START_VAL/);
    assert.deepEqual(calls,['structureStat','structureChunk','structureClose']);
    panel.onclose();
    assert.equal(panel.open,false);
});

test('missing checkpoint: Chinese dialog shows no inferred step or script, even with a parsed log',async()=>{
    const {showRestartPreview}=await view;
    const doc=documentFixture('zh-CN');
    showRestartPreview(doc,{...base,entries:[file(log)]});
    assert.match(doc.get('problems').textContent,/检查点/);
    assert.equal(doc.get('verified').textContent,'—');
    assert.equal(doc.get('interval').textContent,'—');
    assert.equal(doc.get('script').hidden,true);
});

test('job preview rejects stale and queued output or links before requesting any log bytes',async()=>{
    const {showRestartPreview}=await view;
    for(const [over,expected] of [[{start:20000},/predates/],[{state:'PD'},/queued/],
            [{entries:[{...file(log),link:true}]},/regular log/],[{run:{...base.run,mtime:1},start:14000},/predates/]]){
        const doc=documentFixture(),calls=[];
        showRestartPreview(doc,{...base,...over,rpc:async action=>{calls.push(action);}});
        assert.match(doc.get('status').textContent,expected);
        assert.deepEqual(calls,[]);
    }
});

test('changed CP2K restart snapshot invalidates manual entry until the folder is refreshed',async()=>{
    const {showRestartPreview}=await view;
    const doc=documentFixture();
    const text='&MOTION\n &MD\n STEP_START_VAL 200\n &END MD\n&END MOTION\n';
    const rpc=async(action,data)=>{
        if(action==='structureStat')return {source:'test',size:text.length,mtime:600};
        if(action==='structureChunk')return {bytes:Buffer.from(text)};
        if(action==='structureClose')return;
        throw Error('Unexpected RPC: '+action);
    };
    showRestartPreview(doc,{...base,engine:'CP2K',entries:[file('case.restart',text.length)],rpc,join:(a,b)=>a+'/'+b});
    await doc.get('evidence').onclick();
    assert.match(doc.get('evidence-note').textContent,/File changed/);
    assert.equal(doc.get('step').disabled,true);
    assert.equal(doc.get('confirm').disabled,true);
    assert.equal(doc.get('interval').textContent,'—');
});

test('draft uses only the validated relative destination, never a checkpoint name in shell text',async()=>{
    const {restartPlan,restartDraft}=await model;
    const unsafe='restart.$(touch nope)';
    const plan=restartPlan({...base,entries:[...base.entries,file(unsafe)],checkpoint:unsafe});
    const {script,changes}=restartDraft(plan,en);
    assert.equal(script[0],'# cd -- ./resume-001');
    assert.doesNotMatch(script.join('\n'),/touch|sbatch|qsub/);
    assert.ok(changes.includes('+ read_restart <checkpoint filename>'));
    const minimize=restartDraft(restartPlan({...base,run:{...base.run,mode:'minimize'}}),en);
    assert.ok(!minimize.changes.some(l=>l.includes('+ run ')));
});
