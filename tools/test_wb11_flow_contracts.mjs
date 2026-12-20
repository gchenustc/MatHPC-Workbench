import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeInputPackage} from '../web/structure/input-package-summary.mjs';
import {runReceipt,parseRunReceipt,logicalPath,identifyObservedOutput,assessRunReceipt} from '../web/structure/wb11-input-receipt.mjs';
import {previewInputRecipeMigration} from '../web/structure/input-parameter-recipe.mjs';
import {groupLocalCases,summarizeLocalCase} from '../web/structure/wb11-result-batch.mjs';
import {readSelectedRunOutputs} from '../web/structure/wb11-result-flow-view.mjs';
import {inputTaskGroups,inputTaskGroupFor,inputCapabilities} from '../web/interface/input-capabilities.mjs';
import {searchFeatures} from '../web/interface/feature-catalog.mjs';

const runId='0123456789abcdef'.repeat(2);
const item=name=>({name});
const sample=(engine,expected)=>runReceipt(engine,summarizeInputPackage({mode:'zip',
    generated:[item('input.inp'),item('case/INCAR')],required:[item('POTCAR'),item('BASIS_SET_FILE_NAME: C:\\Users\\example\\basis')],expected:expected.map(item)}),runId);
const vasp=' vasp.5.4.4 fixture\n  POSITION TOTAL-FORCE\n   Voluntary context switches: 0\n';
test('receipt contains relative paths and sanitized dependencies only',()=>{
    const receipt=sample('vasp',['case/OUTCAR','../etc/passwd','C:/Windows/not-a-result','PARCHG.<band>.ALLK']);
    assert.deepEqual(receipt.inputs,['input.inp','case/INCAR']);
    assert.deepEqual(receipt.requirements,['POTCAR','BASIS_SET_FILE_NAME']);
    assert.deepEqual(receipt.outputs,['case/OUTCAR','PARCHG.<band>.ALLK']);
    assert.deepEqual(parseRunReceipt(JSON.stringify(receipt)),receipt);
    for(const path of ['C:/file','/tmp/foo','a//b','a/../b','NUL.inp','foo .inp\r'])assert.equal(logicalPath(path,true),'');
    for(const other of [{...receipt,extra:'unexpected'},{...receipt,outputs:['../OUTCAR']},{...receipt,runId:'0'},{...receipt,requirements:['/tmp/POTCAR']}])
        assert.equal(parseRunReceipt(JSON.stringify(other)),null);
});
test('same name is not a match; report conflicting declarations, unfinished and incomplete selection separately',()=>{
    const receipt=sample('vasp',['case/OUTCAR','other/OUTCAR']);
    const run=content=>assessRunReceipt(receipt,[{name:'case/OUTCAR',head:content,tail:content}]);
    assert.equal(run('nothing from an engine')[0].status,'unrecognized');
    assert.deepEqual(run(vasp).map(r=>[r.status,r.origin]),[['recognized','unknown'],['missing',undefined]]);
    assert.equal(run(' vasp.5.4.4 fixture\n')[0].status,'incomplete');
    assert.equal(run(vasp+'# MATHPC-RUN-ID: '+'a'.repeat(32))[0].status,'conflict');
    assert.equal(run(vasp+'# MATHPC-RUN-ID: '+runId)[0].origin,'declared');
    assert.deepEqual(assessRunReceipt(receipt,[],{complete:false}).map(x=>x.status),['notInspected','notInspected']);
    assert.equal(assessRunReceipt(receipt,[{name:'case/OUTCAR',head:vasp},{name:'case/OUTCAR',head:vasp}])[0].status,'ambiguous');
});
test('grouped PDOS recognition is a format hint, not parsing or proof of completeness',()=>{
    const a='# Projected DOS for list 1 at iteration step i = 2, E(Fermi) = -0.2 a.u.\n1 -0.3 1.0 0.4\n';
    const b='# Projected DOS for list 2\n# E(HOCO) -0.2 a.u.\n# MO Energy [a.u.] Occupation Total s\n1 -0.3 1.0 1.0 0.4\n';
    assert.equal(identifyObservedOutput(a,a,{name:'x-list1.pdos'}).role,'ldos');
    assert.equal(identifyObservedOutput(b,b,{name:'x-list2.pdos'}).role,'ldos');
    assert.equal(identifyObservedOutput('# Projected DOS for list 1',undefined,{name:'x-list1.pdos'}),null);
    const receipt=sample('cp2k',['*-list*.pdos']);
    const rows=assessRunReceipt(receipt,[{name:'x-list1.pdos',head:a},{name:'x-list2.pdos',head:b}]);
    assert.deepEqual(rows.map(r=>r.status),['missing','recognized','recognized']);
});
test('read bounded chosen scope, reject stale resized snapshots, skip unrelated files and remote sources',async()=>{
    const receipt=sample('vasp',['pos/OUTCAR']);
    const calls=[];
    const rpc=async(action,args)=>{
        calls.push([action,args.path,args.position]);
        if(action==='list')return {entries:args.path==='/'?
            [{name:'pos',dir:true},{name:'unrelated.txt'},{name:'other',dir:true}]:[{name:'OUTCAR'}]};
        return {text:vasp,hasNext:args.position==='start',fileId:'test',mtime:1,size:args.position==='start'?100:101};
    };
    const args={receipt,room:{server:'local:fixture'},rpc,
        join:(a,b)=>(a==='/'?'':a)+'/'+b,signal:new AbortController().signal};
    const result=await readSelectedRunOutputs(args);
    assert.deepEqual(calls,[
        ['list','/',undefined],['list','/pos',undefined],['localPreview','/pos/OUTCAR','start'],['localPreview','/pos/OUTCAR','end']
    ]);
    assert.equal(result.files[0].unreadable,true);
    await assert.rejects(()=>readSelectedRunOutputs({...args,room:{server:'remote'}}),/Unexpected source/);
});
const recipe=(engine,target,values)=>JSON.stringify({format:'mathpc-input-recipe',schema:1,engine,target,values});
test('version preview separately reports supported / needs confirmation / unavailable, source and form remain unchanged',()=>{
    const current={engine:'vasp',target:'5.4.4',values:{ediff:'1e-6',nelm:100}};
    const a=previewInputRecipeMigration(recipe('vasp','6.4.3',{ediff:1e-7,nelm:100,encut:500}),current);
    assert.deepEqual(a.fields.map(f=>[f.key,f.state]),[['ediff','keep'],['nelm','keep'],['encut','unsupported']]);
    assert.deepEqual(a.choices.map(f=>f.key),['ediff']);
    assert.equal(a.blocked,false);
    assert.equal(current.values.ediff,'1e-6');
    const b=previewInputRecipeMigration(recipe('lammps','22Jul2025 Update 4',{thermoCell:true}),
        {engine:'lammps',target:'22Jul2025',values:{thermoCell:false}});
    assert.deepEqual(b.fields.map(f=>f.state),['confirm']);assert.deepEqual(b.choices,[]);
    const c=previewInputRecipeMigration(recipe('vasp','6.4.3',{ediff:1e-7,password:'NEVER DISPLAY'}),current);
    assert.equal(c.blocked,true);assert.doesNotMatch(JSON.stringify(c),/password|NEVER DISPLAY/);
});
test('cross-directory comparable groups use known evidence and printed units, not matching filenames',()=>{
    const base={engine:'CP2K',name:'same.out',version:'9.1',mode:'ENERGY_FORCE',atoms:2,count:1,segment:1,ended:true,
        cutoff:350,relativeCutoff:40,phaseData:{method:'GPW/PBE',species:[{element:'Si',count:2}],target:0},
        metrics:{energy:{value:-2,quantity:'Epot',unit:'Ha'},force:{value:0.03,quantity:'max |F|',unit:'Ha/bohr'}},wallSeconds:1};
    const rows=groupLocalCases([{...base,folderId:'1'},{...base,folderId:'2'},
        {...base,folderId:'3',relativeCutoff:50,wallSeconds:undefined},{...base,folderId:'4',metrics:{energy:{value:1,quantity:'Epot',unit:'eV'}}}]);
    assert.equal(rows[0].metrics.energy.state,'comparable');
    assert.equal(rows[0].metrics.force.state,'comparable');
    assert.equal(rows[0].metrics.wall.state,'comparable');
    assert.equal(rows[2].metrics.energy.state,'incompatible');
    assert.equal(rows[2].metrics.wall.state,'unreported');
    assert.equal(rows[3].metrics.energy.state,'incompatible');
    assert.equal(groupLocalCases([{...base,folderId:'1'},{...base,folderId:'1'}])[0].metrics.energy.state,'incompatible');
});
test('batch recognizer uses content, honors abort, and distinguishes file limit from unknown record',async()=>{
    const file=new File(['not a log'],'OUTCAR');
    const summary=await summarizeLocalCase(file,{folderId:'one'});
    assert.deepEqual(summary,[{name:'OUTCAR',folderId:'one',error:'format'}]);
    assert.equal((await summarizeLocalCase({name:'OUTCAR',size:123456789}))[0].error,'size');
    await assert.rejects(()=>summarizeLocalCase(file,{signal:AbortSignal.abort()}));
});
test('task hierarchy keeps all 85 IDs and independent titles remain discoverable in both languages',()=>{
    const numbers=inputTaskGroups.flatMap(g=>g.numbers).sort((a,b)=>a-b);
    assert.deepEqual(numbers,Array.from({length:85},(_,i)=>i+1));
    assert.ok(inputCapabilities.every(c=>inputTaskGroupFor(c.number)));
    for(const q of ['Check results against input','从输入核对结果','Check CP2K atom-group LDOS','跨目录批量对照结果'])
        assert.ok(searchFeatures(q).length,q);
});
