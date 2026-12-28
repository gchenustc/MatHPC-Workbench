'use strict';
// RDT_SITE_OCCUPANCY_ONLY=1; synthetic CIF and PDB models, in-memory exports only.
module.exports=async ({cdp,wait,nav,assert,button,clickText,set,until})=>{
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const partial="CRYST1    8.000    8.000    8.000  90.00  90.00  90.00 P 1           1\nHETATM    1  C   MOL     1       1.000   2.000   1.000  0.25  0.00           C  \nHETATM    2  O   MOL     1       4.000   3.000   4.000  1.00  0.00           O  \nEND\n";
    const full=partial.replace('  0.25','  1.00');
    const mount=async(text,events=false,format='pdb',mixed=false)=>{
        await call(async(text,events,format,mixed)=>{
            const {mountWorkbench}=await import('/structure/workbench.mjs');
            const {parseStructure}=await import('/structure/index.mjs');
            const host=document.createElement('div');
            document.querySelector('#app').replaceChildren(host);
            const source=parseStructure(text,format);
            if(mixed){
                // Hand fixture: the quarter site, unspecified length units and one unconfirmed axis.
                const original=source.getFrame(0);
                source.getFrame=()=>({...original,units:'unknown',pbcKnown:[true,false,true]});
            }
            source.researchApi={archive:async()=>{throw Error('Unexpected VASP export');}};
            const state=fixture.occ={saves:[],batch:[],source,parseStructure};
            if(format==='cif'){
                state.worker=structureWorker();
                source.identifySymmetry=(frame,tolerance)=>state.worker.request('symmetry',{frame,tolerance});
            }
            state.close=mountWorkbench(host,{path:'occupancy.'+format,source,
                initialFocus:events?{kind:'catalog',featureId:'events'}:undefined,onClose(){},onExportAnalysis:()=>true,
                onExport:x=>{state.saves.push(x);return true;},
                onExportBatch:async({entries,read})=>{
                    for(const entry of entries)state.batch.push(await read(entry));
                    return {written:entries.map(e=>e.name),skipped:[],failed:[]};
                }});
        },text,events,format,mixed);
        await wait('two structure sites','document.querySelector(".swb-frame-label")?.textContent.includes("2 个原子")');
        if(!events)await clickText('.swb [role=tab]','导出');
    };
    const close=()=>cdp.eval('fixture.occ.close();fixture.occ.worker?.stop();delete fixture.occ;true');
    const exportFrame=async format=>{await set('格式',format);await button('导出');};
    const writes=()=>call(()=>fixture.occ.saves.map(x=>x.format));
    const warning=()=>call(()=>document.querySelector('.swb-export .swb-review').innerText);
    const weights=()=>call(()=>fixture.occ.close.currentFrame().atoms.map(a=>a.occupancy));
    const cif=['data_test','_cell_length_a 6','_cell_length_b 6','_cell_length_c 22',
        '_cell_angle_alpha 90','_cell_angle_beta 90','_cell_angle_gamma 90',"_space_group_name_H-M_alt 'P 1'",
        'loop_','_atom_site_type_symbol','_atom_site_fract_x','_atom_site_fract_y','_atom_site_fract_z',
        '_atom_site_occupancy','Si 0 0 .25 ?','O .5 .5 .25 1'].join('\n');
    for(const marker of ['?','1']){
        await mount(cif.replace('?',marker),false,'cif');
        try{
            await clickText('.swb [role=tab]','分析');
            await clickText('.swb summary','空间群与标准晶胞');
            if(marker==='?')await wait('standard cell preflight before submit',
                'document.querySelector(".swb-symmetry [data-check=errors] [data-issue=occupancy]")?.offsetWidth>0');
            await button('识别空间群');
            if(marker==='?'){
                const status='document.querySelector(".swb-symmetry [role=status]").textContent';
                await wait('unknown site blocks standard cells',status+'.includes("占有率未知")');
                assert.equal(await call(()=>!!document.querySelector('.swb-standard-dialog[open]')),false);
                await cdp.eval('window.rdtLocale.setLanguage("en")');
                await wait('localized occupancy explanation',status+'.includes("partial or unknown")');
                await wait('localized preflight','document.querySelector(".swb-symmetry .swb-operation-check").innerText.includes("Must fix")');
                await cdp.eval('window.rdtLocale.setLanguage("zh")');
            }else{
                await wait('full occupancy restores symmetry preview','!!document.querySelector(".swb-standard-dialog[open]")');
                await cdp.eval('document.querySelector(".swb-standard-dialog[open]").close()');
            }
            assert.deepEqual(await writes(),[]);
        }finally{await close();}
    }
    await mount(partial,false,'pdb',true);
    try{
        await set('格式','poscar');
        await wait('all three issues before writing',
            'document.querySelectorAll(".swb-export [data-check=errors] [data-issue]").length===3');
        assert.deepEqual(await call(()=>[...document.querySelectorAll('.swb-export [data-check=errors] [data-issue]')].map(n=>n.dataset.issue)),
            ['occupancy','units','axes']);
        await set('格式','xyz');
        await wait('unit blocker plus geometry advisories',
            'document.querySelector(".swb-export [data-check=errors] [data-issue=units]")?.offsetWidth>0&&document.querySelector(".swb-export [data-check=warnings] [data-issue=occupancy]")?.offsetWidth>0');
        assert.deepEqual(await writes(),[]);
    }finally{await close();}
    await mount(partial);
    try{
        assert.deepEqual(await weights(),[.25,1]);
        const check=(severity,scope='.swb-export')=>wait('preflight '+severity+' '+scope,
            'document.querySelector('+JSON.stringify(scope+' [data-check='+severity+'] [data-issue=occupancy]')+')?.offsetWidth>0');
        await check('warnings');
        for(const type of ['VASP','CP2K']){
            await button('生成 '+type+' 输入');
            await check('errors','dialog[open]');
            await cdp.eval('document.querySelector("dialog[open]").close()');
        }
        await clickText('.swb [role=tab]','编辑');
        await clickText('.swb summary','不等价点缺陷');
        await check('errors','.swb-defects');
        await clickText('.swb [role=tab]','导出');
        for(const format of ['extxyz','xyz']){
            await exportFrame(format);
            assert.match(await warning(),/丢失占有率.*完整原子/);
            assert.deepEqual(await writes(),[]);
            await button('取消导出');
        }
        await set('格式','cp2k');await check('errors');
        await button('导出');
        assert.deepEqual(await writes(),[]);
        assert.match(await call(()=>document.querySelector('.swb-status').textContent),/CP2K 输入需要完整占位/);
        assert.equal(await call(()=>document.querySelector('.swb-export .swb-review').hidden),true);
        await exportFrame('pdb');await button('接受警告并导出');
        const saved=await call(()=>fixture.occ.parseStructure(fixture.occ.saves[0].text,'pdb').getFrame(0).atoms.map(a=>a.occupancy));
        assert.deepEqual(saved,[.25,1]);
        await exportFrame('extxyz');await button('接受警告并导出');
        assert.deepEqual(await writes(),['pdb','extxyz']);
        assert.deepEqual(await weights(),[.25,1]);
        await exportFrame('xyz');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        assert.match(await warning(),/omit occupancy/);
        await cdp.eval('window.rdtLocale.setLanguage("zh")');
    }finally{await close();}
    await mount(full);
    try{
        await exportFrame('extxyz');
        assert.deepEqual(await writes(),['extxyz']);
        await exportFrame('cp2k');await button('接受警告并导出');
        assert.match(await call(()=>fixture.occ.saves.at(-1).files[0].text),/&COORD/);
        assert.deepEqual(await writes(),['extxyz','cp2k']);
    }finally{await close();}
    // A partial site occurs only in the middle model of a bond-breaking event.
    const frames=full.split('\n')[0]+'\n'+[1.8,3,3.5].map((x,i)=>{
        const [c,o]=(i===1?partial:full).split('\n').slice(1,3);
        return 'MODEL     '+String(i+1).padStart(4)+'\n'+c+'\n'+o.slice(0,30)+
            [x,2,1].map(n=>n.toFixed(3).padStart(8)).join('')+o.slice(54)+'\nENDMDL\n';
    }).join('')+'END\n';
    await mount(frames,true);
    try{
        await set('原子 ID（按顺序）','1 2');await set('最短持续量',0);await button('分析轨迹');
        await wait('single segment','document.querySelector("[data-rs=event-segment]")?.options.length===1');
        for(const accept of [false,true]){
            const previous=cdp.dialogs.length;
            const clicked=button('导出事件前后结构');
            await until('event occupancy prompt',()=>cdp.dialogs.length>previous);
            const question=cdp.dialogs.at(-1).message;
            await cdp.send('Page.handleJavaScriptDialog',{accept});
            await clicked;
            assert.match(question,/丢失占有率/);
            await wait('idle after event export','[...document.querySelectorAll(".swb button")].some(b=>b.textContent==="导出事件前后结构"&&!b.disabled)');
            assert.equal((await writes()).length,Number(accept));
        }
        assert.equal(await call(()=>fixture.occ.parseStructure(fixture.occ.saves[0].text,'xyz').count),3);
        await clickText('.swb [role=tab]','导出');
        await set('格式','extxyz');await clickText('.swb summary','批量导出帧范围');
        await set('起始帧序号',1);await set('结束帧序号',3);
        await button('导出帧范围');
        await wait('batch preview','!document.querySelector(".swb-batch-export .swb-review").hidden');
        const previous=cdp.dialogs.length;
        const clicked=button('确认批量导出');
        await until('new warning at second frame',()=>cdp.dialogs.length>previous);
        const question=cdp.dialogs.at(-1).message;
        await cdp.send('Page.handleJavaScriptDialog',{accept:false});
        await clicked;
        assert.match(question,/第 2 帧[\s\S]*丢失占有率/);
        await wait('stopped','!document.querySelector(".swb-batch-export button[type=submit]").disabled');
        assert.equal(await call(()=>fixture.occ.batch.length),1,'No loss accepted for frame 2; only the complete first frame may pass.');
    }finally{await close();}
    console.log('PASS: grouped metadata checks in defects, export and VASP/CP2K dialogs, bilingual CIF standard-cell guard, CP2K occupancy guard, partial XYZ reviews and cancellation, PDB retained, full controls, and a multi-model event prompt.');
};
