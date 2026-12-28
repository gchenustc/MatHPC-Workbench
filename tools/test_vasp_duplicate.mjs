import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {vaspIdentity,duplicateGroups} from '../web/structure/vasp-duplicate.mjs';
import {prepareFlow,submitFlow} from '../web/structure/flow-io.mjs';
import {nodeSpec} from '../web/structure/flow-plan.mjs';
import {buildCampaign} from '../web/structure/campaign.mjs';
import {prepareDispatch,dispatchCampaign,collectCampaign} from '../web/structure/campaign-io.mjs';

const signal=new AbortController().signal;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const core={INCAR:'ENCUT = 400\nNSW = 0\n',POSCAR:'Si\n1\n5 0 0\n0 5 0\n0 0 5\nSi\n1\nDirect\n0 0 0\n',
    POTCAR:Buffer.from([0,0xff,149,0,21]),KPOINTS:'grid\n0\nGamma\n2 4 1\n0 0 0\n'};
function mock(){
    const files=new Map(),db=new Map(),calls=[],opened=new Set(),sent=[];
    const storage={getItem:k=>db.get(k),setItem:(k,v)=>db.set(k,v),get length(){return db.size;},key:i=>[...db.keys()][i]};
    const join=(d,n)=>d+'/'+n;
    const put=(folder,entries=core)=>{for(const [name,bytes] of Object.entries(entries))files.set(join(folder,name),Buffer.from(bytes));};
    const time=path=>path.startsWith('/qa/b/')?10003:230;
    const api={server:'fixture',folder:'/qa',active:()=>true,join,storage,local:false,
        rpc:async(action,args)=>{
            const {path,source,length,offset}=args;
            const bytes=files.get(path);
            calls.push([action,path]);
            switch(action){
                case 'list':{
                    assert.equal(args.noRecent,true);assert.equal(args.nocache,true);
                    const entries=new Map();
                    for(const [p,b] of files)if(p.startsWith(path+'/')){
                        const [name,leaf]=p.slice(path.length+1).split('/');
                        entries.set(name,{name,dir:!!leaf,size:b.length,modified:time(p)*1000});
                    }
                    return {path,entries:[...entries.values()]};
                }
                case 'editorRead':return {text:bytes.toString('utf8'),hash:sha(bytes)};
                case 'structureStat':
                    assert.equal(args.noRecent,true);assert.ok(!opened.has(path));
                    opened.add(path);return {source:path,size:bytes.length,mtime:time(path)};
                case 'structureDigest':
                    assert.equal(args.allowGrowth,false);assert.equal(path,source);assert.equal(length,bytes.length);
                    return {hash:sha(bytes)};
                case 'structureChunk':
                    assert.equal(path,source);return {bytes:bytes.slice(offset,offset+length)};
                case 'structureClose':assert.ok(opened.delete(source));return {};
                case 'submitJob':sent.push(args.directory);return {text:'Submitted batch job '+(33+sent.length)};
                case 'watchJob':return {};
                default:throw Error('Unexpected operation: '+action);
            }
        }};
    const probe=(folder='/qa/a',opts)=>vaspIdentity({...api,folder},signal,opts);
    return {api,files,calls,opened,sent,db,put,probe};
}

test('SHA-256 over file names and every byte, not mtime, normalized parameters, scripts or display names',async()=>{
    const {probe,put,calls,opened,sent,db}=mock();
    put('/qa/a',{...core,'run.sh':'A'});put('/qa/b',{...core,'run.sh':'B',OUTCAR:'old'});put('/qa/not-selected');
    const a=await probe(),b=await probe('/qa/b');
    const oracle=Object.keys(core).sort().map(n=>[n,Buffer.byteLength(core[n]),sha(core[n])]);
    assert.equal(a.identity,sha(JSON.stringify([oracle,[]])));
    assert.equal(a.identity,b.identity);
    const server2={...b,server:'other'};
    const groups=duplicateGroups([a,b,a,server2]);
    assert.deepEqual(groups.duplicates,[[a,b]]);assert.deepEqual(groups.single,[server2]);
    for(const delta of [{INCAR:core.INCAR.replace('400','450')},{INCAR:core.INCAR.replace('0\n','0\r\n')},
        {POSCAR:core.POSCAR.replace('5','6')},{POTCAR:Buffer.from([0,0xfe,149,0,21])},{KPOINTS:core.KPOINTS.replace('2 4','4 2')}]){
        put('/qa/b',{...core,...delta});
        const changed=await probe('/qa/b');
        assert.ok(changed.identity);assert.notEqual(a.identity,changed.identity);
    }
    assert.ok(calls.every(([op,p])=>!p || /^\/qa\/[ab](\/(?:POSCAR|INCAR|KPOINTS|POTCAR))?$/.test(p)));
    assert.equal(opened.size+sent.length+db.size,0);
});

test('explicit inputs, known restart files, and prerequisite products retain their names and hashes',async()=>{
    const {probe,put,files}=mock();
    const d='/qa/a';
    put(d,{...core,a:'001',b:'001',WAVECAR:'waves'});
    const base=await probe(),a=await probe(d,{extras:['a']}),b=await probe(d,{extras:['b']});
    const dep=await probe(d,{products:[['CONTCAR',sha('old')]]});
    const changed=await probe(d,{products:[['CONTCAR',sha('new')]]});
    assert.equal(new Set([base,a,b,dep,changed].map(v=>v.identity)).size,5);
    assert.deepEqual((await probe(d,{extras:['b','a']})),await probe(d,{extras:['a','b']}));
    put(d,{KPOINTS_ELPH:'different grid'});assert.notEqual((await probe()).identity,base.identity);
    files.delete(d+'/KPOINTS_ELPH');
    put(d,{WAVECAR:'WAVES'});assert.notEqual((await probe()).identity,base.identity);
    files.delete(d+'/WAVECAR');
    for(const [setting,missing] of [['ISTART=1','WAVECAR'],['ISPIN=1; ISTART=2 ! note','WAVECAR'],
        ['ICHARG=11','CHGCAR'],['ICHARG = 1','CHGCAR'],['ISTART=3','TMPCAR']]){
        put(d,{INCAR:setting,...(missing==='TMPCAR'?{WAVECAR:'x'}:{})});
        const result=await probe();
        assert.equal(result.reason,'missing');assert.equal(result.file,missing);
        assert.equal(result.identity,undefined);
    }
    put(d,{INCAR:'ISTART=3; ICHARG = 11',TMPCAR:'t',CHGCAR:'c'});assert.ok((await probe()).identity);
    for(const text of ['ISTART=1; ISTART=0','ICHARG=abc','IMAGES=4','ICHARG=5']){
        put(d,{INCAR:text});assert.equal((await probe()).reason,'settings');
    }
});

test('restart and charge augmentation follows INCAR declarations; valid KSPACING can replace only absent KPOINTS',async()=>{
    const {probe,put,files}=mock();
    const d='/qa/a';

    // LH5 is the selected restart source when ISTART=1. WAVECAR may exist,
    // but it must not stand in for the HDF5 restart file.
    put(d,{...core,INCAR:'ISTART=1; LH5=T\n',WAVECAR:'waves'});
    assert.deepEqual([(await probe()).reason,(await probe()).file],['missing','vaspwave.h5']);
    files.delete(d+'/WAVECAR');
    put(d,{'vaspwave.h5':'hdf5 bytes'});
    const h5=await probe();
    assert.ok(h5.identity);
    assert.ok(h5.names.includes('vaspwave.h5'));
    assert.ok(!h5.names.includes('WAVECAR'));
    put(d,{'vaspwave.h5':'HDF5 bytes'});
    assert.notEqual((await probe()).identity,h5.identity,'restart identity includes every original byte');

    // ISTART=3 still requires both restart products.
    put(d,{...core,INCAR:'ISTART=3\n',WAVECAR:'waves'});
    assert.deepEqual([(await probe()).reason,(await probe()).file],['missing','TMPCAR']);

    // R2SCAN and explicit SCAN_X/SCAN_C request the kinetic-energy density
    // file only for ICHARG=11. ICHARG=1 and SCANL remain ordinary CHGCAR cases.
    for(const incar of ['ICHARG=11; METAGGA=R2SCAN\n','ICHARG=11; XC=SCAN_X SCAN_C\n']){
        files.delete(d+'/TAUCAR');
        put(d,{...core,INCAR:incar,CHGCAR:'charge'});
        assert.deepEqual([(await probe()).reason,(await probe()).file],['missing','TAUCAR']);
        put(d,{TAUCAR:'tau'});
        const result=await probe();
        assert.ok(result.identity);assert.ok(result.names.includes('TAUCAR'));
    }
    files.delete(d+'/TAUCAR');
    put(d,{...core,INCAR:'ICHARG=1; METAGGA=R2SCAN\n',CHGCAR:'charge'});
    assert.ok((await probe()).identity);
    assert.ok(!(await probe()).names.includes('TAUCAR'));
    files.delete(d+'/TAUCAR');
    put(d,{...core,INCAR:'ICHARG=11; METAGGA=SCANL\n',CHGCAR:'charge'});
    assert.ok((await probe()).identity);
    assert.ok(!(await probe()).names.includes('TAUCAR'));

    // A missing KPOINTS file may be replaced by a positive finite decimal
    // KSPACING. Existing KPOINTS is still part of the identity and cannot be
    // silently ignored when it is empty.
    const withoutGrid={...core};delete withoutGrid.KPOINTS;
    files.delete(d+'/KPOINTS');
    put(d,{...withoutGrid,INCAR:'KSPACING=3D-1\n'});
    const spacing=await probe();assert.ok(spacing.identity);assert.ok(!spacing.names.includes('KPOINTS'));
    put(d,{...withoutGrid,INCAR:'ENCUT=400\n'});
    assert.deepEqual([(await probe()).reason,(await probe()).file],['missing','KPOINTS']);
    put(d,{...withoutGrid,INCAR:'KSPACING=0\n'});
    assert.deepEqual([(await probe()).reason,(await probe()).file],['missing','KPOINTS']);
    put(d,{...core,INCAR:'KSPACING=3D-1\n',KPOINTS:''});
    assert.deepEqual([(await probe()).reason,(await probe()).file],['file','KPOINTS']);

    // Boolean tags must have one valid value. Contradictory duplicates are
    // unverified settings rather than a choice of whichever value came last.
    for(const incar of ['ISTART=1; LH5=T; LH5=F\n','ISTART=1; LH5=YES\n','ICHARG=11; METAGGA=R2SCAN; LH5=F; LH5=T\n']){
        put(d,{...core,INCAR:incar});
        assert.equal((await probe()).reason,'settings');
    }
});

test('missing, unsafe, ambiguous, stale or failed evidence stays unverified; partial results never match',async()=>{
    const {api,files,probe,put,calls,opened}=mock();
    for(const path of ['/x/../y','/x/*','relative','//x','/qa/a\n','/qa/./a','/qa/?'])assert.equal((await probe(path)).reason,'folder');
    assert.equal(calls.length,0);
    const d='/qa/a';put(d);
    assert.equal((await probe(d,{extras:['../outside']})).reason,'names');assert.equal(calls.length,0);
    for(const key of Object.keys(core)){
        files.delete(d+'/'+key);
        const unavailable=await probe();assert.equal(unavailable.reason,'missing');assert.equal(unavailable.file,key);put(d);
    }
    const base=await probe(),raw=api.rpc;
    for(const mutate of [
        r=>({...r,truncated:true}),r=>({...r,path:'/qa/wrong'}),r=>({...r,entries:r.entries.concat(r.entries[0])}),
        ...[{link:true},{dir:true},{size:0},{size:99},{modified:400}].map(change=>r=>{
            Object.assign(r.entries.find(f=>f.name==='POTCAR'),change);return r;
        })
    ]){
        api.rpc=async(op,p)=>op==='list'?mutate(await raw(op,p)):raw(op,p);
        const partial=await probe();
        assert.ok(partial.reason);assert.equal(partial.identity,undefined);
        assert.deepEqual(duplicateGroups([partial,{...base,folder:'/qa/b'}]).unverified,[partial]);
    }
    api.rpc=async(op,p)=>op==='structureDigest'?{hash:'incomplete'}:raw(op,p);
    assert.equal((await probe()).identity,base.identity,'bounded byte fallback for SFTP-only servers');
    api.rpc=async(op,p)=>op==='structureDigest'?{}:op==='structureChunk'?{bytes:Buffer.alloc(0)}:raw(op,p);
    assert.equal((await probe()).reason,'file');assert.equal(opened.size,0);
    const ctl=new AbortController();
    api.rpc=async(op,p)=>{if(op==='structureChunk')ctl.abort();return raw(op,p);};
    await assert.rejects(vaspIdentity({...api,folder:d},ctl.signal),{name:'AbortError'});
    assert.equal(opened.size,0);
});

test('flow preview flags duplicates, fresh proof rejects drift but never skips approved steps or submits a compare-only folder',async()=>{
    const {api,files,probe,put,sent,db}=mock();
    const plan={v:1,root:'/qa',scheduler:'slurm',receipts:{},nodes:['a','b'].map(id=>nodeSpec(id,{inputs:'INCAR, extra.dat'}))};
    for(const name of ['a','b','old'])put('/qa/'+name,{...core,'run.sh':'#!/bin/sh\n# '+name+'\ntrue\n','extra.dat':'common'});
    const review=await prepareFlow(api,plan,['a','b'],signal);
    const reference=await probe('/qa/old',{extras:['extra.dat']});
    assert.equal(duplicateGroups([...review.tasks.map(t=>t.vasp),reference]).duplicates[0].length,3);
    assert.equal(sent.length+db.size,0);
    put('/qa/a',{WAVECAR:'new'});
    await assert.rejects(submitFlow(api,plan,review,signal),/changed/);
    assert.equal(sent.length,0);files.delete('/qa/a/WAVECAR');
    await submitFlow(api,plan,review,signal);
    assert.deepEqual(sent,['/qa/a','/qa/b']);
    assert.ok([...db.values()].every(s=>!s.includes('/qa/old')&&!s.includes(reference.identity)));
});

test('only checked VASP flow nodes are compared; optional missing evidence does not bypass or replace normal review',async()=>{
    const {api,put,sent,calls}=mock();
    const plan={v:1,root:'/qa',scheduler:'slurm',receipts:{},nodes:[nodeSpec('a'),nodeSpec('b'),nodeSpec('c',{engine:'CP2K'})]};
    for(const d of ['a','b','c'])put('/qa/'+d,{'run.sh':'#!/bin/sh\ntrue\n',INCAR:core.INCAR});
    const review=await prepareFlow(api,plan,['a','c'],signal);
    assert.equal(review.tasks[0].vasp.reason,'missing');assert.equal(review.tasks[1].vasp,undefined);
    assert.equal(sent.length,0);
    await submitFlow(api,plan,review,signal);
    assert.deepEqual(sent,['/qa/a','/qa/c']);
    assert.ok(calls.every(([op,path])=>!path || !path.startsWith('/qa/b')&&!path.startsWith('/qa/c/INCAR')));
});

test('workflow: late KPOINTS on the second node invalidates the whole reviewed selection before dispatch',async()=>{
    const {api,put,files,sent,db}=mock();
    for(const d of ['a','b'])put('/qa/'+d,{...core,'run.sh':'#!/bin/sh\ntrue\n'});
    files.delete('/qa/b/KPOINTS');
    const plan={v:1,root:'/qa',scheduler:'slurm',receipts:{},nodes:['a','b'].map(id=>nodeSpec(id,{inputs:'INCAR, POTCAR'}))};
    const preview=()=>prepareFlow(api,plan,['a','b'],signal);
    const review=await preview();
    assert.equal(review.tasks[1].vasp.file,'KPOINTS');
    assert.equal(duplicateGroups(review.tasks.map(t=>t.vasp)).duplicates.length,0);
    const one=await prepareFlow(api,plan,['b'],signal);
    put('/qa/b',{KPOINTS:core.KPOINTS});
    for(const stale of [review,one])await assert.rejects(submitFlow(api,plan,stale,signal),/changed/);
    assert.equal(sent.length+db.size,0);assert.deepEqual(plan.receipts,{});
    const fresh=await preview();
    assert.equal(duplicateGroups(fresh.tasks.map(t=>t.vasp)).duplicates.length,1);
    await submitFlow(api,plan,fresh,signal);
    assert.deepEqual(sent,['/qa/a','/qa/b']);
});

test('batch: newly available restart on the second task requires a new review, unchanged missing evidence stays advisory',async()=>{
    const source={kind:'builder',count:2,basis:'lattice',variant:()=>({frame:{units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],
        origin:[0,0,0],pbc:[true,true,true],atoms:[{id:1,element:'Si',position:[0,0,0]}]}})};
    const cfg={engine:'VASP',axis:'ENCUT',values:'400',name:'repeat',incar:core.INCAR+'ISTART = 1\n',kpoints:core.KPOINTS,
        command:'srun vasp_std',resources:{scheduler:'slurm',nodes:1,ranks:1,threads:1,minutes:5}};
    const {manifest,files}=await buildCampaign(source,cfg);
    const {api,put,sent,db}=mock();
    for(const file of files)put('/qa',{[file.name]:file.text});
    for(const t of manifest.tasks)put('/qa/'+t.id,{POTCAR:core.POTCAR});
    put('/qa/repeat-001',{WAVECAR:'same bytes'});
    const preview=()=>prepareDispatch(api,manifest,manifest.tasks,signal);
    const review=await preview();
    assert.equal(review.records[1].vasp.file,'WAVECAR');
    const one=await prepareDispatch(api,manifest,[manifest.tasks[1]],signal);
    put('/qa/repeat-002',{WAVECAR:'same bytes'});
    for(const stale of [review,one])await assert.rejects(dispatchCampaign(api,manifest,stale,{signal}),/changed/);
    assert.equal(sent.length+db.size,0);
    const fresh=await preview();
    assert.equal(duplicateGroups(fresh.records.map(t=>t.vasp)).duplicates.length,1);
    await dispatchCampaign(api,manifest,fresh,{signal});
    assert.deepEqual(sent,['/qa/repeat-001','/qa/repeat-002']);

    const unchanged=mock();
    for(const file of files)unchanged.put('/qa',{[file.name]:file.text});
    for(const t of manifest.tasks)unchanged.put('/qa/'+t.id,{POTCAR:core.POTCAR});
    const pending=await prepareDispatch(unchanged.api,manifest,manifest.tasks,signal);
    await dispatchCampaign(unchanged.api,manifest,pending,{signal});
    assert.deepEqual(unchanged.sent,sent);
});

test('batch preflight separates equal sweep groups at different ENCUT, checks restart drift and leaves auto-collection untouched',async()=>{
    const {api,put,sent,calls,files}=mock();
    const source={kind:'builder',count:2,basis:'lattice',variant:()=>({frame:{units:'angstrom',cell:[[5,0,0],[0,5,0],[0,0,5]],
        origin:[0,0,0],pbc:[true,true,true],atoms:[{id:1,element:'Si',position:[0,0,0]}]}})};
    const cfg={engine:'VASP',axis:'ENCUT',values:'400,500',name:'test',incar:core.INCAR,kpoints:core.KPOINTS,command:'srun vasp_std',
        resources:{scheduler:'slurm',nodes:1,ranks:1,threads:1,minutes:5}};
    const {manifest,files:planned}=await buildCampaign(source,cfg);
    for(const file of planned)put('/qa',{[file.name]:file.text});
    for(const t of manifest.tasks)put('/qa/'+t.id,{POTCAR:core.POTCAR,WAVECAR:'abc'});
    assert.equal(new Set(manifest.tasks.map(t=>t.group)).size,1);
    await collectCampaign(api,manifest,{signal,automatic:true});
    assert.ok(!calls.some(([op,p])=>p?.endsWith('/WAVECAR')));
    const review=await prepareDispatch(api,manifest,manifest.tasks.slice(0,3),signal);
    const result=duplicateGroups(review.records.map(t=>t.vasp));
    assert.deepEqual(result.duplicates.map(g=>g.map(t=>t.folder)),[['/qa/test-001','/qa/test-003']]);
    assert.equal(result.single[0].folder,'/qa/test-002');
    assert.equal(sent.length,0);
    put('/qa/test-001',{WAVECAR:'ABC'});
    await assert.rejects(dispatchCampaign(api,manifest,review,{signal}),/changed/);
    assert.equal(sent.length,0);files.set('/qa/test-001/WAVECAR',Buffer.from('abc'));
    await dispatchCampaign(api,manifest,review,{signal});
    assert.deepEqual(sent,['/qa/test-001','/qa/test-002','/qa/test-003']);
});
