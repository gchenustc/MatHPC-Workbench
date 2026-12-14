'use strict';

// RDT_STRUCTURE_ROUNDTRIP_ONLY=1. Real local listing, parser and exporter.
// Only the OS dialogs are simulated. Never write a name supplied by the page.
module.exports=async({fs,path,assert,cdp,click,open,wait,button,clickText,set,demo})=>{
    assert.match(path.basename(path.dirname(demo)),/^workbench-local-/);
    const input=await fs.readFile(path.join(demo,'XDATCAR'),'utf8');
    assert.ok(input.startsWith('Synthetic three-frame'));
    const poscar=await fs.readFile(path.join(demo,'reference','SrTiO3.vasp'),'utf8');
    await fs.writeFile(path.join(demo,'POSCAR'),poscar,{flag:'wx'});
    await click('#localFolder');
    let count=9;
    const listed=()=>wait('local fixture refreshed','!document.querySelector(".local-desk")?.inert && document.querySelectorAll(".local-row").length==='+count);
    const close=async()=>{await button('关闭工作台');await listed();};
    const read=async(name,atoms)=>{
        await open(name);
        await wait('read '+name,'!!document.querySelector(".swb-frame-label")||document.querySelector("#structureStatus")?.textContent.startsWith("无法打开")');
        const status=await cdp.eval('document.querySelector(".swb-frame-label,#structureStatus").textContent');
        assert.ok(status.includes(atoms+' 个原子'),name+': '+status);
    };
    await listed();
    await cdp.eval('('+(()=>{
        fixture.exportsQA=[];
        Object.assign(window.rdtNative,{
            saveStructure:async(name,text)=>{fixture.exportsQA.push({name,text});return {path:name};},
            beginStructureBatch:async()=>({directory:'C:/fixture/batch',directoryId:'a'.repeat(64),conflicts:[]}),
            writeStructureBatchFile:async file=>{fixture.exportsQA.push(file);return {count:1,path:'C:/fixture/batch'};},
            endStructureBatch:async()=>{}
        });
    })+')()');
    for(const [from,format,target,atoms] of [['XDATCAR','poscar','XDATCAR-derived.vasp',2],['POSCAR','xyz','POSCAR-derived.xyz',5]]){
        await read(from,atoms);
        await clickText('.swb [role=tab]','导出');await click('[data-work-tool=frame]');await set('格式',format);
        await button('导出');await wait('conversion review','!document.querySelector(".swb-export .swb-review").hidden');
        await button('接受警告并导出');await wait('export completed','fixture.exportsQA.length===1');
        if(from==='XDATCAR'){
            await click('[data-work-tool=batch]');await set('起始帧序号',1);await set('结束帧序号',1);
            await button('导出帧范围');await wait('batch review','!document.querySelector(".swb-batch-export .swb-review").hidden');
            await button('确认批量导出');
            await wait('one generated file','fixture.exportsQA.length===2 && !document.querySelector(".swb-batch-export button[type=submit]").disabled');
        }
        const outputs=await cdp.eval('fixture.exportsQA.splice(0)');
        const expected=from==='XDATCAR'?[target,'XDATCAR-1.vasp']:[target];
        assert.deepEqual(outputs.map(item=>item.name),expected);
        for(const [i,file] of expected.entries()){
            await fs.writeFile(path.join(demo,file),outputs[i].text,{flag:'wx'});count++;
        }
        await close();
        for(const file of expected){
            await read(file,atoms);
            await close();
            console.log('PASS default export and reopen: '+file+' ('+atoms+' atoms)');
        }
    }
    assert.equal(await fs.readFile(path.join(demo,'XDATCAR'),'utf8'),input);
    assert.equal(await fs.readFile(path.join(demo,'POSCAR'),'utf8'),poscar);
    const result=await cdp.eval('structureReplacementName("poscar","POSCAR-derived.xyz")');
    assert.equal(result,false);
    assert.deepEqual(cdp.errors,[]);
};
