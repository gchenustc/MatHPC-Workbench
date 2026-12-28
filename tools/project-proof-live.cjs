'use strict';

// RDT_PROJECT_PROOF_ONLY=1. Exercise file-list controls and the actual worker,
// storage and workflow review. Only the remote RPC surface is replaced.
const {createHash}=require('node:crypto');
const hash=text=>createHash('sha256').update(text).digest('hex');
const folder='/fixture',other='another-fixture',logName='OUTCAR.pick';
const log=(energy,pressure)=>[
    'vasp.6.4.2','VRHFIN =Si: s2p2','TITEL = PAW_PBE Si 05Jan2001','GGA = PE',
    'ions per type = 2','NIONS = 2 NSW = 0 NELM = 80 ISIF = 3 ISPIN = 1 ENCUT = 400 PSTRESS = 0',
    'volume of cell : 125','--- Iteration 1( 1) ---','aborting loop because EDIFF is reached',
    'external pressure = '+pressure+' kB Pullay stress = 0.00 kB','direct lattice vectors reciprocal lattice vectors',
    '5 0 0 0.2 0 0','0 5 0 0 0.2 0','0 0 5 0 0 0.2','POSITION   TOTAL-FORCE (eV/Angst)','------',
    '0 0 0  0 0 0','1.25 1.25 1.25  0 0 0','------','FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)',
    'free energy TOTEN = '+energy+' eV','energy without entropy= -9.99 energy(sigma->0) = -9.98',
    'LOOP+: cpu time 1','General timing and accounting informations for this job:',''
].join('\n');
const first=log('-10.25','-1.75'),second=log('-11.50','2.75'),changed=log('-10.50','-1.75');
const inputs={
    INCAR:'SYSTEM = Si\nENCUT = 400\nISMEAR = 0\nSIGMA = 0.05\nNSW = 0\n',
    POSCAR:'Si\n1\n5 0 0\n0 5 0\n0 0 5\nSi\n2\nDirect\n0 0 0\n0.25 0.25 0.25\n',
    KPOINTS:'mesh\n0\nGamma\n4 4 4\n0 0 0\n',
    POTCAR:'synthetic test only\nTITEL = PAW_PBE Si\nEnd of Dataset\n'
};
const nodes=['relax','static','bands','dos','phonon','step1','step2'];
function directories(text){
    const dirs={[folder]:{[logName]:text,'OUTCAR.pick-b':log('-50.25','8.00'),'OUTCAR.skip':log('-60.25','9.00')}};
    for(const id of nodes){
        const files=dirs[folder+'/'+id]={...inputs,'run.sh':'#!/bin/bash\n#SBATCH --job-name='+id+'\n# fixture, no execution\n'};
        if(id==='bands')files.POSCAR=files.POSCAR.replace('0.25','0.26');
        if(id==='dos')delete files.KPOINTS;
        if(id==='phonon')files.WAVECAR='synthetic extra dependency';
        if(id==='step1')files.INCAR=files.INCAR.replace('400','500');
        if(id==='step2')files.INCAR+='ISTART = 1\n';
    }
    dirs['/history/Si']={...inputs};
    return dirs;
}
function mock(sid,other,servers){
    const state=fixture.proof={servers,calls:[],violations:[],handles:new Map()};
    db.servers.push({...db.servers[0],name:'Alternate fixture',id:other,host:'second.example.invalid'});
    const original=rpc,encoder=new TextEncoder();
    async function digest(bytes){
        const out=await crypto.subtle.digest('SHA-256',bytes);
        return Array.from(new Uint8Array(out),v=>v.toString(16).padStart(2,'0')).join('');
    }
    const deny=message=>{state.violations.push(message);throw Error(message);};
    rpc=async(action,data={},...rest)=>{
        if(/submit|watchJob|upload|save|write|export|fileOperation|cancelJob|ptyInput/i.test(action))deny(action);
        if(action==='structureClose'&&state.handles.delete(data.source))return {closed:true};
        const {server,path:file}=data;
        if(server!==sid&&server!==other)return original(action,data,...rest);
        state.calls.push({action,server,path:file});
        if(action==='fileSystemCapacity')return {used:1,total:10};
        const dirs=servers[server],dir=action==='list'?file:file?.slice(0,file.lastIndexOf('/'));
        const files=dirs[dir],mtime=dir?.endsWith('/static')?1700000400:1700000000;
        if(!files)deny(action+' outside fixture: '+file);
        if(action==='list'){
            const entries=Object.entries(files).map(([name,text])=>({name,size:encoder.encode(text).length,dir:false,modified:mtime*1000}));
            for(const path of Object.keys(dirs))if(path.slice(0,path.lastIndexOf('/'))===dir)entries.push({name:path.split('/').at(-1),dir:true});
            return {path:dir,entries};
        }
        const text=files[file.split('/').at(-1)];
        if(text==null)throw Error('Missing synthetic file: '+file);
        const bytes=encoder.encode(text),size=bytes.length;
        if(action==='editorRead')return {text,hash:await digest(bytes)};
        if(action==='structureStat'){
            const source=String(state.calls.length).padStart(64,'0');
            state.handles.set(source,[server,file]);
            return {size,mtime,source};
        }
        const [owner,name]=state.handles.get(data.source)??[];
        if(owner!==server||name!==file||data.size!==size||data.mtime!==mtime)deny('Invalid read scope: '+file);
        const {offset=0,length}=data;
        if(!(offset>=0&&length>0&&offset+length<=size))deny('Invalid range: '+file);
        if(action==='structureChunk')return {bytes:bytes.slice(offset,offset+length)};
        if(action==='structureDigest')return {hash:await digest(bytes.slice(0,length))};
        deny('Unexpected call: '+action);
    };
}

module.exports=async({cdp,f,wait,nav,assert,click,sid})=>{
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const rs=(key,scope='')=>scope+' [data-rs="'+key+'"]';
    const tap=(key,scope)=>click(rs(key,scope));
    const seen=sel=>wait('visible '+sel,'!!document.querySelector('+JSON.stringify(sel)+')?.offsetWidth',5500);
    const close=async sel=>{
        await tap('close',sel);
        await wait('closed '+sel,'!document.querySelector('+JSON.stringify(sel)+')');
    };
    const field=(key,value)=>exec((sel,value)=>{
        const node=document.querySelector(sel);
        if(!node?.offsetWidth||node.matches(':disabled'))throw Error('Unavailable field: '+sel);
        node.value=value;
        if(node.value!==value)throw Error('Invalid field value: '+sel);
        for(const type of ['input','change'])node.dispatchEvent(new Event(type,{bubbles:true}));
    },rs(key),value);
    const calls=()=>exec(()=>fixture.proof.calls);
    const choose=async(server,number)=>{
        await seen('#serverChoices button:nth-child('+number+')');
        await click('#serverChoices button:nth-child('+number+')');
        await wait('open '+server,'document.querySelector("#fileList")?.fileScope?.server==='+JSON.stringify(server));
    };
    await wait('overview','!!document.querySelector("#downloadsHome")');
    await exec(mock,sid,other,{[sid]:directories(first),[other]:directories(second)});
    await nav('文件');await choose(sid,1);
    try{
        await duplicates();
        await projects();
        await customLog();
        assert.deepEqual(await exec(()=>fixture.proof.violations),[]);
        assert.equal(await exec(()=>fixture.proof.handles.size),0);
        assert.deepEqual(f.calls.filter(c=>/submitJob|upload|editorSave|structureExport|fileOperation/i.test(c.action)),[]);
        assert.deepEqual(cdp.errors,[]);
    }catch(e){
        console.error(await exec(()=>({view:[...document.querySelectorAll('dialog[open]')].at(-1)?.innerText.slice(-1300),
            violations:fixture.proof.violations,reads:fixture.proof.calls.slice(-6)})));
        throw e;
    }

    async function duplicates(){
        const review='.sc-flow-review',box=rs('vasp-duplicate-review',review);
        const status=s=>exec((box,s)=>[...document.querySelector(box).querySelectorAll('[data-duplicate-status="'+s+'"]')].map(n=>n.innerText),box,s);
        const blocked=()=>exec(()=>document.querySelector('[data-rs=flow-submit]').disabled);
        const groups=async(withHistory=false)=>{
            const duplicate=await status('duplicate'),different=await status('different'),unknown=await status('unverified');
            assert.equal(duplicate.length,1);
            for(const id of nodes.slice(0,2))assert.ok(duplicate[0].includes(folder+'/'+id));
            for(const id of nodes.slice(2))assert.ok(!duplicate[0].includes(folder+'/'+id));
            assert.equal(duplicate[0].includes('/history/Si'),withHistory);
            assert.equal(unknown.length,2);
            assert.ok(unknown.some(t=>t.includes('/fixture/dos')&&t.includes('KPOINTS')));
            assert.ok(unknown.some(t=>t.includes('/fixture/step2')&&t.includes('WAVECAR')));
            for(const id of ['bands','phonon','step1'])assert.ok(different.join(' ').includes(folder+'/'+id));
        };
        assert.equal(await cdp.eval('!!document.querySelector(".rs-open-flow")'),false);
        await cdp.eval('openWorkflow(serverId,path).then(()=>true)');await seen('.sc-flow');
        // Make independent ready nodes with actual controls, not saved receipts.
        for(const [id,dep] of [['static','relax'],['bands','static'],['dos','static'],['phonon','relax']]){
            await tap('flow-step-'+id);await tap('flow-need-'+dep);
        }
        for(const parent of ['phonon','step1']){
            await tap('flow-add');await tap('flow-need-'+parent);
        }
        // A sweep group deliberately ignores ENCUT. It must not imply a duplicate.
        const {groupDigest}=await import('../web/structure/campaign.mjs');
        const files=['POSCAR','KPOINTS'].map(name=>({name,sha256:hash(inputs[name])}));
        const variant=directories(first)[folder+'/step1'].INCAR;
        assert.notEqual(hash(inputs.INCAR),hash(variant));
        assert.equal(await groupDigest('ENCUT',400,inputs.INCAR,files),await groupDigest('ENCUT',500,variant,files));
        for(const id of nodes)await tap('flow-tick-'+id);
        await tap('flow-preview');await seen(review);await seen(box);
        assert.equal(await exec(()=>document.querySelectorAll('.fw-review').length),nodes.length);
        assert.equal(await blocked(),true);
        await groups();
        assert.match((await status('duplicate'))[0],/可能重复计算/);
        assert.ok((await status('unverified')).every(t=>t.includes('未核验')));
        const reads=await calls();
        assert.equal(reads.some(c=>c.path?.startsWith('/history')),false);
        for(const id of ['relax','static','bands','phonon']){
            for(const name of Object.keys(inputs))assert.ok(reads.some(c=>['structureChunk','structureDigest'].includes(c.action)&&
                c.path===folder+'/'+id+'/'+name),id+' missing byte proof for '+name);
        }
        assert.ok(reads.some(c=>c.path===folder+'/phonon/WAVECAR'&&['structureDigest','structureChunk'].includes(c.action)));
        assert.doesNotMatch(await exec(sel=>document.querySelector(sel).innerText,box),/synthetic test only/);
        // Check that approval cannot survive a comparison change. Never click Submit.
        await tap('flow-consent');
        assert.equal(await blocked(),false);
        const before=(await calls()).length;
        await field('vasp-compare-directory','/history/Si');
        assert.equal((await calls()).length,before);
        assert.equal(await blocked(),true);
        await tap('vasp-compare-add');
        await wait('explicit history comparison','document.querySelector("[data-duplicate-status=duplicate]")?.innerText.includes("/history/Si")');
        assert.equal(await blocked(),true);
        assert.equal(await exec(()=>document.querySelector('[data-rs=flow-consent]').checked),false);
        await groups(true);
        assert.equal(await exec(()=>document.querySelectorAll('.fw-review').length),nodes.length);
        const historical=(await calls()).slice(before);
        assert.ok(historical.every(c=>c.server===sid&&(c.path==='/history/Si'||c.path.startsWith('/history/Si/'))));
        assert.deepEqual(historical.filter(c=>c.action==='structureStat').map(c=>c.path).sort(),
            Object.keys(inputs).map(name=>'/history/Si/'+name).sort());
        await tap('flow-consent');await tap('vasp-compare-clear');assert.equal(await blocked(),true);
        await groups();
        // Reject traversal and malformed auxiliary names before even listing a directory.
        const prior=(await calls()).length;
        for(const [path,extra] of [['/history/../Si',''],['/history/Si','../outside']]){
            await field('vasp-compare-directory',path);await field('vasp-compare-files',extra);
            await tap('vasp-compare-add');
            await wait('invalid prior rejected','!document.querySelector("[data-rs=vasp-compare-add]").disabled');
            assert.equal((await calls()).length,prior);
            assert.equal(await blocked(),true);await tap('vasp-compare-clear');
        }
        await close(review);
        await exec(()=>window.rdtLocale.setLanguage('en'));
        await tap('flow-preview');await seen(box);
        const english=await exec(sel=>document.querySelector(sel).innerText,box);
        assert.match(english,/Possible duplicate/);assert.match(english,/Unverified/);
        assert.doesNotMatch(english,/[\u4e00-\u9fff]/);
        assert.equal(await blocked(),true);await groups();
        await close(review);await close('.sc-flow');
        await exec(()=>window.rdtLocale.setLanguage('zh-CN'));
        const plan=await exec((s,p)=>JSON.parse(localStorage.getItem('mathpc.flow.1:'+JSON.stringify([s,p]))),sid,folder);
        assert.deepEqual(plan.receipts,{});
        console.log('PASS workflow: 7 nodes, ENCUT grouping vs exact bytes, same-size POSCAR edit, missing KPOINTS/WAVECAR, explicit prior, zh/en, no submit');
    }

    async function customLog(){
        // A scheduler may print a preamble larger than the guesser's 64 KiB
        // window. The user explicitly selected the VASP parser at scan time.
        const name='slurm-93251.out',prefix='# analysis environment ready.\n'.repeat(2250);
        assert.ok(Buffer.byteLength(prefix)>65536);
        assert.equal(Buffer.byteLength(first),Buffer.byteLength(changed));
        await exec(()=>window.rdtLocale.setLanguage('zh-CN'));
        await nav('文件');await seen('.case-summary-open');
        const server=await exec(()=>document.querySelector('#fileList').fileScope.server);
        assert.ok([sid,other].includes(server));
        const setFile=text=>exec((s,p,n,v)=>{fixture.proof.servers[s][p][n]=v;},server,folder,name,text);
        await setFile(prefix+first);
        await click('.case-summary-open');await seen('.rs-cases');
        await tap('no-folders');await tap('folder');
        await field('engine','VASP');await field('exact-name',name);await tap('scan');
        await wait('explicit parser','document.querySelectorAll(".rs-cases .rs-file").length===1&&!document.querySelector("[data-rs=scan]").disabled');
        await field('quantity','energy');await tap('case-projects','.rs-cases');await seen('.rs-case-projects');
        await field('project-note','manual VASP');await tap('project-reviewed');await tap('project-freeze');
        await wait('custom source frozen','document.querySelector("[data-rs=project-snapshot]")?.innerText.includes("manual VASP")');
        const stored=()=>exec(()=>localStorage.getItem('rdt.case.projects.v1')),original=await stored();
        const [r]=JSON.parse(original).projects[0].snapshots[0].results;
        assert.deepEqual([r.server,r.path,r.name,r.engine,r.segment,r.signature,r.value,r.unit],
            [server,folder,name,'VASP',1,hash(prefix+first),-10.25,'eV']);
        const verify=async(expected,pattern)=>{
            const before=(await calls()).length;
            await tap('project-reread');
            await wait('custom log compared','document.querySelector("[data-rs=project-difference] p")&&!document.querySelector("[data-rs=project-reread]").disabled');
            const reads=(await calls()).slice(before);
            assert.equal(reads.filter(c=>c.action==='structureStat').length,1);
            assert.ok(reads.every(c=>c.server===server&&c.path===folder+'/'+name&&c.action!=='list'));
            const result=await exec(()=>document.querySelector('[data-rs=project-difference] p').innerText);
            assert.equal(await exec(()=>document.querySelector('[data-rs=project-difference] p').dataset.changes),expected);
            assert.match(result,pattern);assert.equal(await stored(),original);
        };
        await verify('',/未发现变化/);
        await setFile(prefix+changed);await verify('signature value',/-10\.5 eV/);
        await setFile('LAMMPS (29 Aug 2024)\nunits metal\nStep Temp PotEng\n0 300 -10.25\n');
        await verify('offline',/无法读取/);
        await close('.rs-case-projects');await close('.rs-cases');
        console.log('PASS frozen manual VASP parser after 64 KiB: same bytes, equal-size drift, replacement with another engine');
    }

    async function projects(){
        const panel='.rs-case-projects',summary='.rs-cases',store='rdt.case.projects.v1';
        const get=()=>exec(key=>JSON.parse(localStorage.getItem(key))?.projects[0],store);
        const scan=async metric=>{
            await click('.case-summary-open');await seen(summary);
            await tap('no-folders');await tap('folder');await tap('scan');
            await wait('3 parsed VASP outputs','document.querySelectorAll(".rs-cases .rs-file").length===3&&!document.querySelector("[data-rs=scan]").disabled');
            await field('quantity',metric);
            await field('filter','OUTCAR.pick');
            await click('[data-rs=case][aria-label*="OUTCAR.pick-b"]');
            assert.match(await exec(()=>document.querySelector('.rs-cases .rs-count').innerText),/1 \/ 2/);
            await tap('case-projects',summary);await seen(panel);
        };
        const isDisabled=key=>exec(sel=>document.querySelector(sel).disabled,rs(key));
        const freeze=async note=>{
            await field('project-note',note);
            assert.equal(await isDisabled('project-freeze'),true);
            await tap('project-reviewed');await tap('project-freeze');
            await wait('saved '+note,'document.querySelector("[data-rs=project-snapshot]")?.innerText.includes('+JSON.stringify(note)+')');
            await close(panel);await close(summary);
        };
        const expectRecord=(snapshot,server,metric,quantity,value,unit,raw)=>{
            assert.equal(snapshot.results.length,1,'neither filtered nor unchecked rows can enter the snapshot');
            const [r]=snapshot.results;
            assert.deepEqual([r.server,r.path,r.name,r.engine,r.segment,r.step,r.metric,r.quantity,r.value,r.unit,r.signature],
                [server,folder,logName,'VASP',1,1,metric,quantity,value,unit,hash(raw)]);
            assert.equal(r.size,Buffer.byteLength(raw));assert.equal(r.mtime,1700000000);
        };
        await scan('energy');
        await field('project-name','Si comparison');await field('project-tags','Si,check');
        await tap('project-create');
        const initial=await get();
        assert.equal(initial.name,'Si comparison');assert.deepEqual(initial.tags,['Si','check']);
        assert.deepEqual(initial.refs,[]);assert.deepEqual(initial.snapshots,[]);
        const beforeAdd=(await calls()).length;
        await tap('project-add');
        assert.deepEqual((await get()).refs,[{server:sid,path:folder}]);
        await tap('project-remove');
        assert.deepEqual((await get()).refs,[]);
        assert.equal((await calls()).length,beforeAdd);
        await freeze('A-reference');
        const [frozenA]=(await get()).snapshots;
        expectRecord(frozenA,sid,'energy','TOTEN',-10.25,'eV',first);

        await click('#switchServer');await choose(other,2);
        await scan('pressure');
        assert.deepEqual((await get()).refs,[{server:sid,path:folder}],'same path on server B is not added automatically');
        await freeze('B-pressure');
        const project=await get();
        assert.equal(project.id,initial.id);
        assert.deepEqual(project.refs,[{server:sid,path:folder},{server:other,path:folder}]);
        assert.equal(project.snapshots.length,2);assert.deepEqual(project.snapshots[1],frozenA);
        expectRecord(project.snapshots[0],other,'pressure','Pext',2.75,'kbar',second);
        const stored=()=>exec(key=>localStorage.getItem(key),store);
        const untouched=await stored();
        assert.doesNotMatch(untouched,/VRHFIN|demo\.example|second\.example|synthetic test only|OUTCAR\.skip|OUTCAR\.pick-b/);

        // Same size and timestamp as the frozen file. The directory remains
        // identical on B, which is still the active server during both reads.
        assert.equal(Buffer.byteLength(first),Buffer.byteLength(changed));
        await exec((s,p,name,text)=>{fixture.proof.servers[s][p][name]=text;},sid,folder,logName,changed);
        await nav('概览');await seen('#homeCaseProjects');
        const start=(await calls()).length;
        await click('#homeCaseProjects');await seen(panel);
        const cards=await exec(()=>Array.from(document.querySelectorAll('[data-rs=project-snapshot]'),n=>n.innerText));
        assert.equal(cards.length,2);
        for(const [index,labels] of [
            [0,['B-pressure','/fixture',logName,'VASP','Pext','2.75','kbar','Alternate fixture']],
            [1,['A-reference','/fixture',logName,'VASP','TOTEN','-10.25','eV','Structure fixture']]
        ])for(const label of labels)assert.ok(cards[index].includes(label),'missing frozen source label: '+label);
        assert.equal((await calls()).length,start,'opening local projects must not rescan');
        await field('project-search','Alternate');
        const matches=()=>exec(()=>Array.from(document.querySelectorAll('[data-rs=project-members] [data-case-key]'),n=>JSON.parse(n.dataset.caseKey)));
        assert.deepEqual(await matches(),[[other,folder]]);
        await field('project-search','Si');
        assert.deepEqual(await matches(),[[sid,folder],[other,folder]]);
        const reread=async(index,server,expected)=>{
            const before=(await calls()).length;
            await exec(i=>document.querySelectorAll('[data-rs=project-snapshot]')[i].querySelector('[data-rs=project-reread]').click(),index);
            const card='document.querySelectorAll("[data-rs=project-snapshot]")['+index+']';
            const diff=card+'.querySelector("[data-rs=project-difference]")?.innerText';
            await wait('read '+server,'!!'+diff+'&&!'+card+'.querySelector("[data-rs=project-reread]").disabled');
            const reads=(await calls()).slice(before);
            assert.deepEqual(reads.filter(c=>c.action==='structureStat'),[{server,path:folder+'/'+logName,action:'structureStat'}]);
            assert.ok(reads.every(c=>c.server===server&&c.path===folder+'/'+logName&&c.action!=='list'));
            assert.equal(await stored(),untouched,'reread must not rewrite any prior result');
            assert.equal(await cdp.eval(card+'.querySelector("[data-rs=project-difference] p").dataset.changes'),expected);
            return cdp.eval(diff);
        };
        const drift=await reread(1,sid,'signature value');
        assert.match(drift,/指纹|签名|摘要/);assert.match(drift,/数值|值变化/);assert.match(drift,/-10\.5/);assert.match(drift,/eV/);
        const same=await reread(0,other,'');
        assert.match(same,/一致|未变化|未发现变化/);
        await close(panel);
        await exec(()=>window.rdtLocale.setLanguage('en'));
        await click('#homeCaseProjects');await seen(panel);
        // Body changes with the same selected value must still be reported.
        await exec((s,p,name)=>{const d=fixture.proof.servers[s][p];d[name]=d[name].replace('05Jan2001','05Jan2002');},other,folder,logName);
        const signature=await reread(0,other,'signature');
        assert.match(signature,/Source signature changed/);assert.doesNotMatch(signature,/Value changed/);
        // No fallback to another OUTCAR.* or another server if the original file goes missing.
        await exec((s,p,name)=>{delete fixture.proof.servers[s][p][name];},other,folder,logName);
        const unavailable=await reread(0,other,'offline');
        assert.match(unavailable,/Unavailable/);assert.doesNotMatch(unavailable,/No changes detected/);
        await close(panel);
        console.log('PASS projects: two mock servers, filtered scan, manual freeze, TOTEN/eV vs Pext/kbar, signature/value drift, offline, immutable storage');
    }
};
