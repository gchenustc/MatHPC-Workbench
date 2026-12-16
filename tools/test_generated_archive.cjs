'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {saveGeneratedArchive}=require('../electron/generated-archive.js');

const archive=import('../web/structure/batch.mjs');
async function fixture(en=false) {
    const {batchArchive}=await archive;
    const bytes=await batchArchive([{name:'sample.inp',text:'! 合成测试\n'}]).arrayBuffer();
    const owner={},seen=[];
    const written={path:'chosen-by-native-dialog.zip'};
    const context={
        owner,
        validExportName:name=>typeof name==='string' && /^[^/:\\\x00-\x1f]+$/.test(name),
        text:(zh,english)=>en?english:zh,
        saveGeneratedFile:async (...args)=>{seen.push(args);return written;}
    };
    return {bytes,owner,context,seen,written,save:payload=>saveGeneratedArchive({...context,payload})};
}

test('LAMMPS, VASP and CP2K use bilingual save titles and preserve explicit archive names',async()=>{
    for(const en of [false,true]){
        const {save,bytes,seen,written,owner}=await fixture(en);
        const engineRows=[
            ['lammps','Cu-lammps-npt.zip','lammps-input.zip','保存 LAMMPS 输入 ZIP','Save LAMMPS input ZIP'],
            ['vasp','Si-vasp-static.zip','vasp-input.zip','保存 VASP 输入 ZIP','Save VASP input ZIP'],
            ['cp2k','water-edited.zip','cp2k-project.zip','保存 CP2K 项目 ZIP','Save CP2K project ZIP']
        ];
        for(const [kind,chosen,fallback,zh,english] of engineRows) {
            for(const name of [chosen,undefined]){
                assert.equal(await save({name,bytes,kind}),written);
                const args=seen.pop();
                assert.equal(args[0],owner);
                assert.deepEqual(args.slice(1),[name??fallback,Buffer.from(bytes),en?english:zh,
                    [{name:'ZIP',extensions:['zip']}]]);
            }
        }
    }
});

test('legacy project, NEB and analysis archives retain their explicit names and ZIP dialog',async()=>{
    const {save,bytes,seen,written}=await fixture(true);
    const cases=[
        [undefined,'water-project.zip','Save CP2K project ZIP'],
        ['cp2k','water-neb.zip','Save CP2K project ZIP'],
        ['neb','vasp-neb.zip','Save initial NEB path ZIP'],
        ['recipe','model-recipe.zip','Save modeling recipe ZIP'],
        ['defect','defects.zip','Save defect structures ZIP'],
        ['adsorption','adsorption.zip','Save adsorption structures ZIP'],
        ['handoff','mathpc-handoff.zip','Save research handoff ZIP'],
        ['doping','doping.zip','Save doping variants ZIP'],
        ['materials','materials.zip','Save materials analysis ZIP'],
        ['campaign','campaign.zip','Save batch ZIP'],
        ['figure','plot.mathpc.zip','Save plot package ZIP'],
        ['other','other.zip','Save ZIP'],
        ['__proto__','legacy.zip','Save ZIP']
    ];
    for(const [kind,name,title] of cases){
        assert.equal(await save({kind,name,bytes}),written);
        assert.deepEqual(seen.pop().slice(1),[name,Buffer.from(bytes),title,[{name:'ZIP',extensions:['zip']}]]);
    }
});

test('archive writer gets bytes and a suggestion only, not renderer paths, replacement, or read authority',async()=>{
    const {save,bytes,context,seen,owner}=await fixture();
    const payload={kind:'vasp',name:'Si.zip',bytes,mode:'remote',server:'fixture-remote',allowReplace:true,
        target:'/synthetic/potential-file',path:'/synthetic/potential-file',filePath:'/synthetic/potential-file'};
    const cancelled={cancelled:true};
    assert.deepEqual(await saveGeneratedArchive({...context,owner:null,payload}),cancelled);
    assert.deepEqual(seen,[]);
    const result=await saveGeneratedArchive({...context,payload,saveGeneratedFile:async(...args)=>{
        seen.push(args);return cancelled;
    }});
    assert.equal(result,cancelled);
    assert.deepEqual(seen.pop(),[owner,'Si.zip',Buffer.from(bytes),'保存 VASP 输入 ZIP',[{name:'ZIP',extensions:['zip']}]]);
    for(const bad of [{name:'../outside.zip'},{name:'C:\\outside.zip'},{name:'notzip.inp'},{name:''},{name:null},
        {name:42},{bytes:'anything'},{bytes:new Uint8Array(bytes)},{bytes:new ArrayBuffer(21)},
        {bytes:new ArrayBuffer(64*1024*1024+1)}]) assert.ok((await save({...payload,...bad})).error);
    assert.deepEqual(seen,[]);
});
