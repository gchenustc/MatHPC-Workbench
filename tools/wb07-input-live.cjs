'use strict';

// Public routes, a synthetic unsaved FCC crystal and the real renderer. No engine
// or generator API calls. Launch via RDT_WB07_INPUT_ONLY=1 in test_structure_live.js.
module.exports=async function wb07({cdp,f,wait,nav,assert,click,clickText}){
    const q=JSON.stringify;
    const exec=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+q(args)+')');
    const node=s=>'document.querySelector('+q(s)+')';
    const visible=s=>wait(s,'!!'+node(s)+'?.getClientRects().length');
    const activate=async s=>{await visible(s);await click(s);};
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const lang=async value=>{await exec(v=>window.rdtLocale.setLanguage(v),value);await settle();};
    const field=async(s,value)=>{
        await visible(s);
        await exec((s,value)=>{
            const target=document.querySelector(s);
            if(target.matches(':disabled'))throw Error('Disabled: '+s);
            target.value=value;
            target.dispatchEvent(new Event('input',{bubbles:true}));
            target.dispatchEvent(new Event('change',{bubbles:true}));
        },s,String(value));
    };
    const key=async(key,code,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key,modifiers,windowsVirtualKeyCode:code});
    };
    const routes=[
        ['Cp2k','预条件器','ENERGY_GAP','SCF'],
        ['Vasp','偶极修正','LDIPOL','DFT+U'],
        ['Lammps','邻居表','neigh_modify','PPPM']
    ];
    await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
    await exec(()=>{
        fixture.wbPicks=[];fixture.wbSaves=[];
        window.rdtNative.pickLocal=async kind=>{fixture.wbPicks.push(kind);return {cancelled:true};};
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.wbSaves.push([name,kind]);return {cancelled:true};
        };
    });
    for(const language of ['zh-CN','en']){
        const en=language==='en',snap=en?/snapshot/i:/快照/;
        await lang(language);
        await click('#sidebar [data-nav=home]');
        await visible('#homeCalculationInputs');await settle();
        assert.match(await cdp.eval(node('#homeCalculationInputs')+'.title'),snap);
        await activate('#homeCalculationInputs');
        await visible('dialog.input-start[open] [data-start-input=cp2k][aria-pressed=true]');
        await key('Escape',27);await wait('generator closed','!document.querySelector(".input-start[open]")');
        await click('#sidebar [data-nav=local]');await activate('#localInputsTools');
        await visible('#localInputsHub[open]');await settle();
        assert.match(await cdp.eval(node('#localInputsTools')+'.title'),snap);
        for(const [engine,,,hint] of routes){
            const selector='#localGenerate'+engine;
            await visible(selector);
            const [title,detail]=await exec(s=>{
                const b=document.querySelector(s);return [b.title,b.querySelector('small').textContent];
            },selector);
            assert.equal(title,detail);
            assert.ok(title.includes(hint),title);
            assert.match(title,en?/export.*add a structure/i:/导出.*添加结构/);
        }
        await key('Escape',27);await wait('hub closed','!document.querySelector("#localInputsHub[open]")');
        for(const [engine,zh,english,hint] of routes){
            const term=en?english:zh;
            await click('#sidebar [data-nav=features]');
            await field('#featureSearch',term);
            const row='[data-feature='+engine.toLowerCase()+'-input]';
            await activate(row+' summary');
            assert.ok((await cdp.eval(node(row+' summary')+'.title')).includes(hint),engine);
            assert.match(await cdp.eval(node(row+' p')+'.textContent'),snap);
            await cdp.eval('document.activeElement.blur()');
            await key('k',75,2);
            await visible('.rdt-quick[open] input');
            await cdp.send('Input.insertText',{text:engine.toUpperCase()+' '+term});
            const current='#quickOptions .rdt-quick-item[aria-selected=true]';
            await visible(current);
            const [label,description]=await exec(s=>{
                const item=document.querySelector(s);
                return [item.querySelector('strong').textContent,item.querySelector('small').textContent];
            },current);
            assert.ok(label.includes(engine.toUpperCase()),label);
            assert.ok(description.includes(hint),description);
            assert.match(description,en?/optional structure/i:/结构稍后添加/);
            await key('Escape',27);
            await wait('palette closed','!document.querySelector(".rdt-quick[open]")');
        }
    }
    assert.deepEqual(await cdp.eval('fixture.wbPicks'),[],'search and expansion must not open a picker');
    console.log('Overview, Local, Features and Ctrl+K: three actual generator destinations, bilingual terms and hints passed.');
    if(process.env.RDT_WB07_ROUTES_ONLY==='1')return;

    await lang('zh-CN');await nav('本地');
    await activate('#localStructureTools');await activate('#localStructureHub[open] #localNewStructure');
    await field('.swb-new-structure [name=template]','fcc');
    await activate('.swb-new-structure [data-action=open]:enabled:not([hidden])');
    await wait('unsaved four-atom FCC draft','!!document.querySelector(".swb-canvas") && document.querySelector(".swb-frame-label")?.textContent.includes("4")');
    const since=f.calls.length;
    const saves=await cdp.eval('fixture.saves.length');
    await clickText('.swb-inspector-shell [role=tab]','导出');
    await activate('[data-work-tool=calculation]');
    const rs=name=>'[data-rs='+name+']';
    const scenarios=[
        {
            engine:'cp2k',dialog:'dialog.cp2k-builder[open]',field:'[data-cp2k-field=ngrids]',
            preview:'.cp2k-builder-preview',save:'.cp2k-builder-footer-actions button.primary',
            file:/\.inp$/i,initial:4,invalid:0,repaired:6,before:/NGRIDS\s+4\b/,after:/NGRIDS\s+6\b/,
            async prepare(){
                const pane=await exec(s=>document.querySelector(s).closest('.cp2k-builder-pane').id,this.field);
                await activate(this.dialog+' [role=tab][aria-controls="'+pane+'"]');
            }
        },
        {
            engine:'vasp',dialog:'dialog.sc-vasp[open]',field:rs('vg-optBands'),
            preview:rs('vg-preview'),save:rs('vg-save'),
            file:/^INCAR$/,initial:64,invalid:0,repaired:128,before:/NBANDS\s*=\s*64\b/,after:/NBANDS\s*=\s*128\b/,
            async prepare(){
                assert.equal(await cdp.eval(node(rs('vg-version'))+'.value'),'5.4.4');
                await activate(rs('vg-electronic'));await activate(rs('vg-properties'));await activate(rs('vg-optics'));
            }
        },
        {
            engine:'lammps',dialog:'dialog.sc-lammps[open]',field:rs('lg-neighborSkin'),
            preview:rs('lg-preview'),save:rs('lg-save'),
            file:/^in\.workbench$/,initial:1.5,invalid:-1,repaired:2.25,
            before:/neighbor\s+1\.5\s+bin/,after:/neighbor\s+2\.25\s+bin/,
            async prepare(){
                if(await cdp.eval(node(this.save)+'.disabled'))await activate(rs('lg-use-masses'));
                await activate(rs('lg-tab-force'));await activate(rs('lg-neighborEnabled'));
            }
        }
    ];
    const checkLayout=async selectors=>{
        await settle();
        const overflow=await exec(list=>list.flatMap(s=>{
            const view=document.querySelector(s),box=view.getBoundingClientRect();
            return !view.clientWidth||box.left< -1||box.right>innerWidth+1||view.scrollWidth>view.clientWidth+2 ?
                [{selector:s,left:box.left,right:box.right,client:view.clientWidth,scroll:view.scrollWidth}] : [];
        }),selectors);
        assert.deepEqual(overflow,[],JSON.stringify(overflow));
    };
    const hover=async(selector,engine,english)=>{
        const tip='.swb-context-help[role=tooltip]:not([hidden])';
        await visible(selector);
        await exec(s=>document.querySelector(s).scrollIntoView({block:'center',behavior:'instant'}),selector);
        await settle();
        const {x,y}=await exec(s=>{
            const box=document.querySelector(s).getBoundingClientRect();
            return {x:box.left+box.width/2,y:box.top+box.height/2};
        },selector);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
        await visible(tip);await settle();
        const text=await cdp.eval(node(tip)+'.textContent');
        assert.match(text,{cp2k:/9\.1.*OT/,vasp:/5\.4\.4.*POTCAR/,lammps:/22Jul2025.*KSPACE/}[engine]);
        assert.equal(/[一-龥]/u.test(text),!english,text);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
        await wait('hide tip on pointer leave','!'+node(tip));
    };
    const expectedSaves=[];
    for(const language of ['zh-CN','en']){
        await lang(language);
        for(const scenario of scenarios){
            const {engine,dialog,field:target,preview,save,file,initial,invalid,repaired,before,after}=scenario;
            const pin=rs('ig-pin'),compare=rs('ig-compare'),clear=rs('ig-clear'),files=rs('ig-diff-file');
            const snapshot=rs('ig-snapshot')+'[data-engine='+engine+']';
            const state=name=>visible(snapshot+'[data-state='+name+']');
            const launcher='[data-work-panel=calculation] button[data-engine='+engine+']';
            await hover(launcher,engine,language==='en');
            await activate(launcher);
            await visible(dialog);
            if(language==='en'){
                await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1.5,mobile:false});
                await settle();
            }
            try{
                await scenario.prepare();
                await field(target,initial);await state('ready');
                assert.equal(await cdp.eval(node(pin)+'.textContent'),language==='en'?'Pin snapshot':'固定快照');
                assert.match(await cdp.eval(node(preview)+'.value'),before);
                await activate(pin);await state('pinned');
                await activate(compare);await state('same');
                await field(target,invalid);
                await visible(target+'[aria-invalid=true]');await state('stale');
                const disabled=await exec((save,preview,pin,compare,clear,diff)=>{
                    const el=s=>document.querySelector(s);
                    const blocked=[save,pin,compare].every(s=>el(s).disabled);
                    el(save).click();
                    return blocked&&!el(preview).value&&!el(clear).disabled&&!el(diff).childElementCount;
                },save,preview,pin,compare,clear,rs('ig-diff'));
                assert.ok(disabled,engine+' must reject stale exports, comparisons and previews');
                await field(target,repaired);await state('pinned');
                await visible(save+':enabled');
                const text=await cdp.eval(node(preview)+'.value');
                assert.match(text,after);
                if(engine==='vasp'){
                    assert.match(text,/LOPTICS\s*=\s*\.TRUE\./);
                    assert.match(text,/NEDOS\s*=\s*2000\b/);assert.match(text,/CSHIFT\s*=\s*0\.1\b/);
                }
                if(engine==='lammps')assert.match(text,/neigh_modify every 1 delay 0 check yes/);
                await activate(compare);await state('changed');
                const names=await exec(s=>[...document.querySelector(s).options].map(o=>o.value),files);
                const name=names.find(x=>file.test(x));
                assert.ok(name,engine+': '+names);assert.ok(!names.includes('POTCAR'));
                await field(files,name);
                const lines=change=>exec(s=>[...document.querySelectorAll(s)].map(n=>n.textContent).join('\n'),
                    rs('ig-diff')+' [data-change='+change+'] code');
                assert.match(await lines('remove'),before);assert.match(await lines('add'),after);
                await checkLayout([dialog,snapshot]);
                assert.equal(await cdp.eval('fixture.wbSaves.length'),expectedSaves.length,'invalid edit cannot trigger a save');
                if(engine==='cp2k'){
                    await clickText(dialog+' [role=tab]',language==='en'?'Other':'其他');
                    await clickText(dialog+' [role=tab]',language==='en'?'Project export':'项目导出');
                    await clickText(dialog+' button',language==='en'?'Export complete project ZIP':'导出完整项目 ZIP');
                }else await activate(save);
                expectedSaves.push(engine);
                await wait('cancel a local ZIP','fixture.wbSaves.length==='+expectedSaves.length);
                await visible(save+':enabled');
                assert.equal(await cdp.eval(node(preview)+'.value'),text,'cancelling a save preserves the draft');
                await activate(clear);await state('ready');
                assert.equal(await cdp.eval(node(rs('ig-diff'))+'.childElementCount'),0);
                // Leave a pin in this editor. Reopening in the next locale must
                // start without a baseline or details from this instance.
                await activate(pin);await state('pinned');
                await key('Escape',27);await wait(engine+' closed','!'+node(dialog));
                await wait(engine+' snapshot disposed','!'+node(snapshot));
            }finally{
                if(language==='en')await cdp.send('Emulation.clearDeviceMetricsOverride');
            }
            console.log(engine,language,'verified hover, preview, invalid edit, repair, comparison, cancelled ZIP',language==='en'?'390px':'desktop');
        }
    }
    assert.deepEqual(await cdp.eval('fixture.wbPicks'),[]);
    assert.deepEqual(await cdp.eval('fixture.wbSaves.map(([name,engine])=>name.endsWith(".zip")&&engine)'),expectedSaves);
    assert.equal(await cdp.eval('fixture.saves.length'),saves);
    assert.deepEqual(f.calls.slice(since).filter(c=>/list|read|stat|pick|download|write|export|upload|check|submit/i.test(c.action)||
        /potcar/i.test(JSON.stringify(c.args))),[],'an unsaved structure must not touch a project or a potential file');
};
