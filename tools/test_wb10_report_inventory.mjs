import assert from 'node:assert/strict';
import {test} from 'node:test';
import {summarizeInputPackage} from '../web/structure/input-package-summary.mjs';
import {batchArchive} from '../web/structure/batch.mjs';
import {buildCp2kInput,defaultCp2kOptions} from '../web/structure/cp2k-builder.mjs';
import {cp2kPackagePlan,cp2kPackageFiles} from '../web/structure/cp2k-delivery.mjs';
import {buildVaspProject} from '../web/structure/vasp-project.mjs';
import {vaspOutputGuide} from '../web/structure/vasp-lessons.mjs';
import {buildLammpsProject} from '../web/structure/lammps-project.mjs';

const labels=group=>group.rows.map(row=>row.title);
const zipBytes=async files=>Buffer.from(await (await batchArchive(files)).arrayBuffer());
const frame={cell:[[8,0,0],[0,8,0],[0,0,8]],units:'angstrom',pbc:[true,true,true],pbcKnown:[true,true,true],
    atoms:[{element:'Si',id:1,mass:28.085,position:[1,1,1]},{element:'O',id:2,mass:15.999,position:[3,4,5]}]};

test('valid normalization consumes only metadata, not getters for input contents',()=>{
    const forbidden=()=>{throw Error('unexpected source/attachment access');};
    const generated=[
        {name:'INCAR',get text(){return forbidden();},get bytes(){return forbidden();}},
        {name:'POTCAR.spec',get sourceFile(){return forbidden();}}
    ];
    const model={mode:'zip',generated,
        required:[{name:'POTCAR',detail:{zh:'另备授权势文件。',en:'Supply licensed potentials separately.'}}],
        expected:[{name:'WAVECAR',detail:{zh:'仅开启时。',en:'Only when requested.'}}],
        get userFiles(){return forbidden();}
    };
    const normalized=summarizeInputPackage(model);
    assert.deepEqual(labels(normalized.generated),['INCAR','POTCAR.spec']);
    assert.deepEqual(labels(normalized.required),['POTCAR']);
    assert.deepEqual(labels(normalized.expected),['WAVECAR']);
    assert.equal(normalized.required.rows[0].detail.zh,'另备授权势文件。');
    generated[0].name='changed by host';
    assert.equal(normalized.generated.rows[0].title,'INCAR');
});

test('invalid or empty previews never supply stale or guessed rows',()=>{
    for(const model of [null,undefined,'text',{},{mode:'zip',generated:[]},
        {mode:'zip',generated:['../outside','/usr/COPY','C:/Windows','folder//file','file.','\0x',' file.txt','<path>.txt']},
        {mode:'wrong',generated:['a.txt']}])assert.equal(summarizeInputPackage(model),null);
    const n=summarizeInputPackage({mode:'input',generated:[{name:'case/input.inp'}]});
    assert.deepEqual(labels(n.generated),['case/input.inp']);
    assert.deepEqual(labels(n.required),[]);
    assert.deepEqual(labels(n.expected),[]);
});

test('translations and conditions remain distinct; equivalent rows are de-duplicated only within their group',()=>{
    const bilingual={label:{zh:'主日志',en:'Main log'},detail:{zh:'可包含电多极矩。',en:'May contain electric multipoles.'}};
    const input=summarizeInputPackage({mode:'zip',generated:['in.workbench','in.workbench'],required:['WAVECAR','WAVECAR'],
        expected:[bilingual,bilingual,{name:'WAVECAR',detail:{en:'Only if explicitly requested.'}}]});
    assert.deepEqual(labels(input.generated),['in.workbench']);
    assert.deepEqual(labels(input.required),['WAVECAR']);
    assert.deepEqual(labels(input.expected),[{zh:'主日志',en:'Main log'},'WAVECAR']);
    assert.equal(input.expected.rows[1].detail.en,'Only if explicitly requested.');
    const capped=summarizeInputPackage({mode:'zip',generated:['INCAR'],expected:Array.from({length:131},(_,i)=>'row-'+i)});
    assert.equal(capped.expected.rows.length,128);assert.equal(capped.expected.omitted,3);
});

test('CP2K: .inp agrees with the actual export plan; attached XYZ differs from an expected XYZ trajectory',async()=>{
    const project='wb10-cp2k';
    const result=buildCp2kInput(frame,{...defaultCp2kOptions(frame,project),run:'MD'});
    const partial=cp2kPackagePlan(result,project);
    const files=cp2kPackageFiles(partial);
    const trajectory=result.outputSchedule.find(row=>row.key==='TRAJECTORY');
    assert.ok(trajectory&&typeof trajectory.pattern==='string');
    const before=await zipBytes(files);
    const model=summarizeInputPackage({mode:'zip',generated:files,
        required:partial.dependencies.filter(x=>x.status!=='packed').map(x=>({name:x.path})),
        expected:[{name:trajectory.pattern,detail:{zh:'运行后位置轨迹。',en:'Position trajectory after running.'}}]});
    assert.deepEqual(labels(model.generated),files.map(f=>f.name));
    assert.ok(labels(model.generated).includes(project+'.inp'));
    assert.ok(!labels(model.generated).includes(trajectory.pattern));
    assert.deepEqual(labels(model.expected),[trajectory.pattern]);
    assert.deepEqual(await zipBytes(files),before);
    assert.deepEqual(labels(summarizeInputPackage({mode:'input',generated:[{name:project+'.inp'}]}).generated),[project+'.inp']);
});

test('VASP: POTCAR.spec is generated, licensed POTCAR and converged WAVECAR remain separate; ZIP bytes unchanged',async()=>{
    const project=buildVaspProject(frame,{partialCharge:true,parchgBands:'4 5',waveMatched:true,splitBands:true});
    const zh=vaspOutputGuide(project,(c,_e)=>c);
    const en=vaspOutputGuide(project,(_c,e)=>e);
    const before=await zipBytes(project.files);
    const model=summarizeInputPackage({mode:'zip',generated:project.files,
        required:en.needs.map((name,i)=>({label:{en:name,zh:zh.needs[i]}})),
        expected:en.outputs.map(([name,detail],i)=>({name,detail:{en:detail,zh:zh.outputs[i][1]}}))});
    assert.deepEqual(labels(model.generated),['INCAR','KPOINTS','POSCAR','POTCAR.spec','CHECKLIST.txt']);
    assert.match(model.required.rows[0].title.en,/^POTCAR/);
    assert.match(model.required.rows[1].title.en,/^WAVECAR/);
    assert.deepEqual(labels(model.expected),['PARCHG.<band>.ALLK']);
    assert.deepEqual(await zipBytes(project.files),before);
});

test('LAMMPS: only actual script/data/checklist are in the ZIP, the engine log remains an estimate',async()=>{
    const result=buildLammpsProject(frame,{job:'minimize'});
    const before=await zipBytes(result.files);
    const actual=summarizeInputPackage({mode:'zip',generated:result.files,required:result.external,expected:result.logFiles});
    assert.deepEqual(labels(actual.generated),['in.workbench','structure.data','CHECKLIST.txt']);
    assert.deepEqual(labels(actual.required),[]);
    assert.deepEqual(labels(actual.expected),['log.lammps']);
    assert.ok(!labels(actual.generated).includes('relaxed-cell.data'));
    assert.ok(!labels(actual.expected).includes('relaxed-cell.data'));
    assert.deepEqual(await zipBytes(result.files),before);
});
