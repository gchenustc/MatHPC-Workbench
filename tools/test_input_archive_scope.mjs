// Public shell capability regression using actual renderer functions and
// project writers, with in-memory browser/IPC doubles. No server or OS writes.
// Keep the separate Chromium tests for UI layouts and real action routing.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {posix as path} from 'node:path';
import {batchArchive,streamBatch} from '../web/structure/batch.mjs';
import {hasSavedPath,saveReceipt} from '../web/structure/save-receipt.mjs';
import {trackStructureJob,listStructureJobs} from '../web/structure/task-ledger.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';
import {buildVaspProject,potcarInfo} from '../web/structure/vasp-project.mjs';
import {readScienceFile} from '../web/structure/science-file.mjs';
import {saveGeneratedArchive} from '../electron/generated-archive.js';

const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8').replace(/\r\n/g,'\n');
function block(start,end){
    const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
    assert.ok(a>=0&&b>a,start);
    return html.slice(a,b);
}
const source=[
    block('function hasUnsavedGeneratedStructure(){','function leaveStructure('),
    block('async function saveStructureZip(','async function saveStructureBatch('),
    block('function workspaceCaseApi(','async function openWorkflow('),
    block('function openVaspNebBuilder(','function openVaspThermalView('),
    block('async function openGeneratedStructure(','function openNewStructureDialog('),
].join('\n').replace(/\bimport\(/g,'load(');
const structure={cell:[[8,0,0],[0,8,0],[0,0,8]],units:'angstrom',pbc:[true,true,true],
    atoms:[{id:1,element:'Fe',mass:55.845,position:[1,1,1]},{id:2,element:'Fe',mass:55.845,position:[3,3,3]}]};
const potential=['TITEL = PAW_PBE Fe_pv 01Jan2000','ENMAX = 400.0; ENMIN = 1;',
    'SYNTHETIC_DO_NOT_COPY', 'End of Dataset',''].join('\n');
const bytes=new TextEncoder().encode(potential);
function unzip(data){
    const zip=Buffer.from(data),files=new Map();
    let i=0;
    while(zip.readUInt32LE(i)===0x04034b50){
        const nameEnd=i+30+zip.readUInt16LE(i+26),name=zip.toString('utf8',i+30,nameEnd);
        const start=nameEnd+zip.readUInt16LE(i+28),next=start+zip.readUInt32LE(i+18);
        files.set(name,zip.toString('utf8',start,next));i=next;
    }
    assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
    assert.equal(zip.readUInt16LE(zip.length-12),files.size);
    return files;
}
function deferred(){
    let release;
    const promise=new Promise(resolve=>{release=resolve;});
    return {promise,release};
}

test('batch requests keep packed names separate from disk receipts and task completion',async()=>{
    const native={},outcomes=[],session={server:'local:demo',path:'scan.xyz'};
    const context={structureSession:session,window:{rdtNative:native},TextEncoder,
        load:async url=>{
            if(url==='/structure/batch.mjs')return {batchArchive,streamBatch};
            if(url==='/structure/save-receipt.mjs')return {saveReceipt};
            throw Error(url);
        },
        downloadStructureBlob:(path,blob)=>{assert.ok(blob.size>0);return {path,downloadRequested:true};}};
    const run=runInNewContext(block('async function saveStructureBatch(','function trackStructureTask(')
        .replace(/\bimport\(/g,'load(')+'\nsaveStructureBatch',context);
    const entries=[{name:'one.xyz'},{name:'two.xyz'}],names=entries.map(e=>e.name);
    const batch=()=>run(session,{entries,destination:'local',stem:'scan',read:async()=> '1\n\nHe 0 0 0\n',
        signal:new AbortController().signal,onOutcome:item=>outcomes.push(item)});
    const rows=new Map(),win={crypto,setInterval,clearInterval,dispatchEvent(){},localStorage:{
        get length(){return rows.size;},key:i=>[...rows.keys()][i],getItem:k=>rows.get(k),setItem:(k,v)=>rows.set(k,v)}};
    const request=await trackStructureJob(win,session,'batch',batch);
    assert.equal(request.downloadRequested,true);
    assert.deepEqual(Array.from(request.written),[]);
    assert.deepEqual(Array.from(request.packed),names);
    assert.equal(listStructureJobs(win)[0].status,'download');
    assert.deepEqual(outcomes,[]);
    native.saveStructureBatch=async()=>null;
    await assert.rejects(batch(),/未确认写入/);
    native.saveStructureBatch=async()=>({canceled:true,path:'obsolete'});
    assert.equal((await batch()).cancelled,true);
    native.saveStructureBatch=async()=>({path:'folder',count:1});
    await assert.rejects(batch(),/未确认写入/);
    assert.deepEqual(outcomes,[]);
    native.saveStructureBatch=async()=>({path:'folder',count:2});
    assert.deepEqual(Array.from((await batch()).written),names);
    assert.deepEqual(outcomes.map(item=>item.status),['written','written']);
    outcomes.length=0;
    native.beginStructureBatch=async()=>({directory:'folder',conflicts:[]});
    native.writeStructureBatchFile=async({name})=>name===names[0]?null:{path:'folder',count:1};
    native.endStructureBatch=async()=>{};
    const written=await batch();
    assert.deepEqual(written.written,[names[1]]);
    assert.deepEqual(written.failed.map(item=>item.name),[names[0]]);
    assert.deepEqual(outcomes.map(item=>item.status),['failed','written']);
});

function fixture(){
    const rpcCalls=[],saves=[],structureSaves=[],nebEditors=[];
    const app={replaceChildren(...nodes){this.nodes=nodes;}};
    const hooks={confirm:()=>false, beforeZipImport:async()=>{}, beforeArrayBuffer:async()=>{}, reply:null};
    const workspace='local:synthetic';
    let mounted,currentFrame;
    const context={
        AbortController,DOMException,Blob,File,rdtLocale:{text:s=>s},task:run=>run(),$:sel=>{assert.equal(sel,'#app');return app;},
        page:'local',nav(){},leaveStructure(){throw Error('Unexpected leave');},
        document:{createElement:tag=>({tag})},
        load:async url=>{
            if(url==='/structure/batch.mjs'){
                await hooks.beforeZipImport();
                return {batchArchive(files){
                    const blob=batchArchive(files);
                    const base=blob.arrayBuffer.bind(blob);
                    blob.arrayBuffer=async()=>{await hooks.beforeArrayBuffer();return base();};
                    return blob;
                }};
            }
            if(url==='/structure/workbench.mjs')return {mountWorkbench:mockMount};
            if(url==='/structure/save-receipt.mjs')return {hasSavedPath};
            if(url==='/structure/vasp-neb-builder-view.mjs')return {showVaspNeb:(_,options)=>nebEditors.push(options)};
            throw Error('Unexpected module: '+url);
        },
        disposeStructurePage(){context.structureSession?.abort.abort();context.structureSession=null;},
        structureRecoveryAction:()=>undefined,structureInspectionAction:()=>undefined,
        saveStructureFile:async (session,data)=>{
            assert.equal(session,context.structureSession);
            structureSaves.push(data);return {path:'C:/synthetic/POSCAR'};
        },
        downloadStructureBlob:async (name,blob)=>{
            const data=await blob.arrayBuffer();
            saves.push({name,data,kind:'browser'});return {path:name};
        },
        window:{confirm:()=>hooks.confirm(),localStorage:{},rdtNative:{saveCp2kArchive:async (...args)=>{
            assert.equal(args.length,3,'renderer passes no destination, overwrite, or source authority');
            const [name,data,kind]=args;
            return saveGeneratedArchive({owner:app,payload:{name,bytes:data,kind},
                validExportName:n=>typeof n==='string'&&path.basename(n)===n,
                text:(_,en)=>en,
                saveGeneratedFile:async (owner,filename,data,title,...options)=>{
                    assert.equal(owner,app);assert.equal(filename,name);
                    assert.deepEqual(options,[[{name:'ZIP',extensions:['zip']}]]);
                    saves.push({name,data,kind,title});
                    return hooks.reply??{path:'C:/synthetic/'+name};
                }});
        }}},
        isLocalWorkspace:server=>server.startsWith('local:'),
        structureWorker(){throw Error('Unexpected worker');},
        detachedStructure:false,localState:{room:{server:workspace,label:'Synthetic directory'}},
        basename:path.basename,join:path.join,size:n=>String(n),sname:server=>server,
        saveLocalDat(){throw Error('Unexpected save');},
        rpc:async (method,payload)=>{
            rpcCalls.push({method,payload});
            switch(method){
                case 'structureStat':return {size:bytes.length,mtime:1,source:'range-token'};
                case 'structureChunk':return {bytes:bytes.slice(payload.offset,payload.offset+payload.length)};
                case 'structureClose':return {};
                default:throw Error('Unexpected RPC: '+method);
            }
        }
    };
    function mockMount(_,options){
        mounted=options;
        currentFrame=structuredClone(structure);
        return {currentFrame:()=>currentFrame};
    }
    const renderer=runInNewContext(source+'\n({openGeneratedStructure,workspaceCaseApi,hasUnsavedGeneratedStructure,confirmGeneratedStructureExit})',context);
    return {renderer,context,hooks,rpcCalls,saves,structureSaves,nebEditors,get mounted(){return mounted;},workspace,
        open:()=>renderer.openGeneratedStructure({frame:structure,source:{}})};
}

test('a new structure only accepts an explicitly picked file as a comparison source',async()=>{
    const f=fixture();await f.open();
    const {source}=f.mounted;
    assert.equal(source.openComparison,undefined);
    await assert.rejects(source.openComparisonFile('/unselected/file.inp'),/本机文件/);
    await assert.rejects(source.openComparisonFile({name:'input.inp'}),/本机文件/);
    f.context.structureSession.abort.abort();
    await assert.rejects(source.openComparisonFile(new File([''], 'test.xyz')),{name:'AbortError'});
    assert.deepEqual(f.rpcCalls,[]);
});

test('generated structures keep the unsaved warning until the current frame has a confirmed file',async()=>{
    const f=fixture();assert.equal(await f.open(),true);
    const session=f.context.structureSession,frame=session.unmount.currentFrame();
    const save=geometry=>f.mounted.onExport({destination:'local',text:'frame',extension:'.vasp'},geometry);
    const path='fixture.vasp';
    for(const reply of [{path,downloadRequested:true},{path,ok:false},{path,canceled:true},{path,cancelled:true},
        {path,saved:false},{path,error:'denied'},{path:' '},null,false,{ok:true}]){
        f.context.saveStructureFile=async()=>reply;
        assert.equal(await save(frame),reply);
        assert.equal(f.renderer.hasUnsavedGeneratedStructure(),true,JSON.stringify(reply));
        assert.equal(f.renderer.confirmGeneratedStructureExit(),false);
    }
    f.context.saveStructureFile=async()=>({path});
    await save(structuredClone(frame));
    assert.equal(f.renderer.hasUnsavedGeneratedStructure(),true,'a different revision does not count');
    await save(frame);
    assert.equal(f.renderer.hasUnsavedGeneratedStructure(),false);
    assert.equal(f.renderer.confirmGeneratedStructureExit(),true);
});

test('new editor exposes only guarded project ZIP writers; saving ZIP leaves the same unsaved draft',async()=>{
    const f=fixture();assert.equal(await f.open(),true);
    const m=f.mounted,session=f.context.structureSession,frame=session.unmount.currentFrame();
    assert.equal(m.offline,true);assert.equal(m.initialDraft,true);
    assert.deepEqual(Object.keys(m.source.researchApi),['archive']);
    assert.deepEqual(Object.keys(m.cp2k),['saveArchive']);
    for(const key of ['onCampaign','onCaseTimeline','multiwfn'])assert.equal(m[key],undefined);
    assert.equal(typeof m.onNebBuilder,'function','keep the existing local VASP NEB launcher');
    const lm=buildLammpsProject(frame,{job:'run0'});
    const vasp=buildVaspProject(frame,{},'lattice');
    const archive=m.source.researchApi.archive;
    await m.cp2k.saveArchive('cp2k.zip',[{name:'test.inp',text:'synthetic'}]);
    await archive('lammps.zip',lm.files,'lammps');
    await archive('vasp.zip',vasp.files,'vasp');
    assert.deepEqual(f.saves.map(s=>s.kind),['cp2k','lammps','vasp']);
    assert.deepEqual(f.saves.map(s=>s.title),['Save CP2K project ZIP','Save LAMMPS input ZIP','Save VASP input ZIP']);
    assert.equal(unzip(f.saves[0].data).get('test.inp'),'synthetic');
    assert.deepEqual([...unzip(f.saves[1].data).keys()],['in.workbench','structure.data','CHECKLIST.txt']);
    assert.deepEqual([...unzip(f.saves[2].data).keys()],['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
    assert.equal((await archive('neb.zip',[],'neb')).cancelled,true);
    assert.equal((await archive('campaign.zip',[],'campaign')).cancelled,true);
    assert.deepEqual(f.rpcCalls,[]);assert.deepEqual(f.structureSaves,[]);
    assert.equal(f.saves.length,3);assert.equal(f.context.structureSession,session);
    assert.equal(session.unmount.currentFrame(),frame);assert.equal(session.savedFrame,undefined);
    assert.equal(f.renderer.hasUnsavedGeneratedStructure(),true);
    let warnings=0;f.hooks.confirm=()=>{warnings++;return false;};
    assert.equal(f.renderer.confirmGeneratedStructureExit(),false);assert.equal(warnings,1);
    await m.onExport({destination:'local',text:'synthetic-frame',extension:'.vasp'},frame);
    assert.equal(session.savedFrame,frame);assert.equal(f.renderer.hasUnsavedGeneratedStructure(),false);
});

test('stale transient archive cannot cross sessions, even while the lazily loaded ZIP writer resolves',async()=>{
    const f=fixture();await f.open();
    const archive=f.mounted.source.researchApi.archive;
    const gate=deferred();f.hooks.beforeZipImport=()=>gate.promise;
    const pending=archive('late.zip',[{name:'POSCAR',text:'synthetic'}],'vasp');
    f.context.disposeStructurePage();gate.release();
    assert.equal((await pending).cancelled,true);
    assert.equal((await archive('old.zip',[],'vasp')).cancelled,true);
    await f.open();
    assert.equal((await archive('not-new.zip',[],'vasp')).cancelled,true);
    assert.deepEqual(f.saves,[]);assert.deepEqual(f.rpcCalls,[]);
});

test('leaving during ZIP byte serialization also cancels before opening the native save dialog',async()=>{
    const f=fixture();await f.open();
    const archive=f.mounted.source.researchApi.archive;
    const gate=deferred(),entered=deferred();
    f.hooks.beforeArrayBuffer=()=>{entered.release();return gate.promise;};
    const pending=archive('late.zip',[{name:'POSCAR',text:'synthetic'}],'vasp');
    try{
        // If the bridge stops consulting the real byte conversion this wait
        // fails rather than hiding a missing test.
        await Promise.race([entered.promise,pending.then(()=>assert.fail('Archive skipped byte serialization'))]);
        f.context.disposeStructurePage();
    }finally{gate.release();}
    assert.equal((await pending).cancelled,true);
    assert.deepEqual(f.saves,[]);
});

test('the original standalone VASP NEB launcher still uses its dedicated local ZIP saver',async()=>{
    const f=fixture();await f.open();
    const launch=f.mounted.onNebBuilder;
    await launch();
    assert.equal(f.nebEditors.length,1);
    await f.nebEditors[0].save('neb.zip',batchArchive([{name:'00/POSCAR',text:'synthetic-image'}]));
    assert.equal(f.saves[0].kind,'neb');
    assert.equal(f.saves[0].title,'Save initial NEB path ZIP');
    assert.equal(unzip(f.saves[0].data).get('00/POSCAR'),'synthetic-image');
    assert.equal(f.renderer.hasUnsavedGeneratedStructure(),true);
    f.context.disposeStructurePage();
    await launch();
    assert.equal(f.nebEditors.length,1);
});

test('browser fallback saves the ZIP; native cancellation never marks the generated structure saved',async()=>{
    const f=fixture();await f.open();
    const archive=f.mounted.source.researchApi.archive;
    f.hooks.reply={cancelled:true};
    assert.equal((await archive('cancel.zip',[],'vasp')).cancelled,true);
    assert.equal(f.renderer.hasUnsavedGeneratedStructure(),true);
    delete f.context.window.rdtNative.saveCp2kArchive;
    await archive('fallback.zip',[{name:'in.workbench',text:'run 0\n'}],'lammps');
    assert.equal(f.saves[1].kind,'browser');
    assert.equal(unzip(f.saves[1].data).get('in.workbench'),'run 0\n');
    assert.equal(f.renderer.hasUnsavedGeneratedStructure(),true);
});

test('existing directory retains explicit POTCAR read and releases its token; no path or payload reaches ZIP',async()=>{
    for(const server of ['synthetic-ssh', 'local:synthetic']){
        const f=fixture(),folder='/synthetic-parent/working-copy';
        const api=f.renderer.workspaceCaseApi(server,folder);
        assert.equal(api.active(),true);assert.equal(api.local,server.startsWith('local:'));
        assert.equal(f.rpcCalls.length,0);
        const signal=new AbortController().signal;
        for(const name of ['../POTCAR','/outside/POTCAR'])await assert.rejects(readScienceFile(api,api.folder,name,signal));
        assert.equal(f.rpcCalls.length,0);
        const checked=potcarInfo(await readScienceFile(api,api.folder,'POTCAR',signal));
        assert.equal(checked[0].potential,'Fe_pv');
        assert.deepEqual(f.rpcCalls.map(c=>c.method),['structureStat','structureChunk','structureClose']);
        assert.deepEqual({...f.rpcCalls[0].payload},{server,path:folder+'/POTCAR',noRecent:true});
        assert.deepEqual({...f.rpcCalls[2].payload},{source:'range-token'});
        const p=buildVaspProject(structure,{},'lattice',checked);
        await api.archive('portable.zip',p.files,'vasp');
        const files=unzip(f.saves[0].data);
        assert.equal(files.get('POTCAR.spec'),'Fe_pv\n');
        assert.equal(files.has('POTCAR'),false);
        assert.doesNotMatch([...files.values()].join('\n'),/range-token|synthetic-parent|SYNTHETIC_DO_NOT_COPY/);
        assert.equal(f.rpcCalls.length,3);
    }
});
