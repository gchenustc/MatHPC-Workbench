'use strict';

// RDT_PHASE3_ONLY=1 RDT_NEXT_MODELING_ONLY=1 node tools/test_structure_live.js <Edge>
// The caller serves only loopback fixtures with a disposable local folder and profile.
const {bulk,slab,contact,recipe,water,checkCopper,checkWater,zipEntries,privateData} =
    require('./modeling-acceptance-fixtures.cjs');

module.exports = async function acceptance({fs,path,assert,cdp,click,open,wait,button,clickText,set,screenshot,demo,f}) {
    const {parseStructure}=await import('../../web/structure/index.mjs');
    const read=(text,format='poscar')=>parseStructure(text,format).getFrame(0);
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const seen=selector=>wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')?.offsetWidth');
    const disabled=selector=>call(s=>document.querySelector(s).matches(':disabled'),selector);
    const count=n=>wait(n+' atoms','document.querySelector(".swb-frame-label")?.textContent.match(/(\\d+) 个原子/)?.[1]==="'+n+'"');
    const pending=()=>cdp.eval('!document.querySelector(".swb-edit-review").hidden');
    const preview=()=>seen('.swb-edit-review:not([hidden])');
    const edit=(selector,value)=>call((s,v)=>{
        const input=document.querySelector(s);
        if (!input?.offsetWidth || input.matches(':disabled')) throw Error('Unavailable field: '+s);
        input.value=String(v);
        if (input.value!==String(v)) throw Error('Invalid option: '+s);
        for (const type of ['input','change']) input.dispatchEvent(new Event(type,{bubbles:true}));
    },selector,value);
    const task=async(tab,key)=>{
        await clickText('.swb [role=tab]',tab);
        const option='.swb-task-option[data-work-tool='+key+']';
        await seen(option);
        await click(option);
        await seen('[data-work-panel='+key+'].is-current-task[open]');
    };
    const close=async()=>{
        await button('关闭工作台');
        await seen('.local-name[title="private-bulk.vasp"]');
        await wait('all structure workers released','fixture.activeWorkers===0');
    };
    const save=async action=>{
        const before=await cdp.eval('fixture.saves.length');
        await action();
        await wait('local save','fixture.saves.length==='+String(before+1));
        const saved=await cdp.eval('fixture.saves.at(-1)');
        assert.doesNotMatch(saved.text,privateData);
        return saved;
    };
    const exportFrame=async(format='poscar')=>{
        await task('导出','frame');
        await set('格式',format,'.swb-export');
        const file=await save(async()=>{
            await clickText('.swb-export button','导出');
            if (await cdp.eval('!document.querySelector(".swb-export > .swb-review").hidden'))
                await button('接受警告并导出');
        });
        return file.text;
    };
    const archive=async selector=>{
        const before=await cdp.eval('fixture.archives.length');
        await click(selector);
        await wait('new local ZIP','fixture.archives.length==='+String(before+1));
        return zipEntries(await cdp.eval('fixture.acceptanceZip'));
    };
    assert.match(path.basename(path.dirname(demo)),/^workbench-local-/);
    const reference=path.join(demo,'reference'), start=f.calls.length;
    const sources={'private-bulk.vasp':bulk,'private-water.vasp':slab,'private-contact.vasp':contact};
    for (const [name,text] of Object.entries(sources))
        await fs.writeFile(path.join(reference,name),text,{flag:'wx'});
    const before=(await fs.readdir(reference)).sort();
    await open('reference');
    await seen('.local-name[title="private-bulk.vasp"]');
    await call(()=>{
        const previous=window.rdtNative.saveCp2kArchive;
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.acceptanceZip=Array.from(new Uint8Array(bytes));
            return previous(name,bytes,kind);
        };
    });

    // Use the visible parameter controls, then load the recipe saved by the
    // renderer. The selected intermediate step, not the final state, must apply.
    await open('private-bulk.vasp');
    await count(4);
    const base=await exportFrame('extxyz');
    await task('编辑','recipes');
    const rec=name=>'.swb-model-recipes [name=recipe'+name+']';
    const run='.swb-model-recipes [data-action=run-recipe]';
    const zip='.swb-model-recipes [data-action=export-recipes]';
    await edit(rec('Sweep'),'layers');
    await edit(rec('Values'),recipe.sweep.values.join(','));
    await click(run);
    await seen(zip+':enabled');
    await preview();
    await count(4);
    await edit(rec('Format'),'poscar');
    assert.ok(await disabled(zip),'3D conversion requires explicit confirmation');
    await edit(rec('Format'),'extxyz');
    const checkSave=require('../modeling-save-receipts.cjs');
    await checkSave(cdp,'.swb-model-recipes','[data-action=save-recipe]');
    await checkSave(cdp,'.swb-model-recipes','[data-action=export-recipes]');
    const files=await archive(zip);
    const definition=JSON.parse(files.get('recipe.json'));
    const listing=JSON.parse(files.get('manifest.json'));
    assert.match(definition.sourceId,/^[a-f0-9]{64}$/);
    assert.equal(definition.sourceId,listing.sourceId);
    assert.equal(listing.models.length,2);
    for (const [i,model] of listing.models.entries()) {
        const frame=read(files.get(model.file),'extxyz');
        assert.deepEqual(frame.pbc,[true,true,false]);
        checkCopper(frame,4+i);
    }
    await edit(rec('Values'),'4,4');
    assert.ok(await disabled(run) && await disabled(zip) && !await pending(),'invalid sweep clears previews');
    await click('.swb-model-recipes .swb-advanced-controls > summary');
    await edit(rec('Json'),files.get('recipe.json'));
    await click(run);
    await seen(zip+':enabled');
    await edit(rec('Variant'),1);
    await edit(rec('Step'),1);
    await preview();
    await screenshot('modeling-recipe',rec('Step'),true);
    await button('应用修改');
    await count(20);
    assert.ok(await disabled(zip),'stale variants cannot be saved after applying');
    const intermediate=read(await exportFrame('extxyz'),'extxyz');
    assert.ok(intermediate.atoms.every(a=>a.element==='Cu'),'CO has not been applied yet');
    assert.equal(intermediate.atoms.filter(a=>a.movable?.every(v=>!v)).length,8);
    await button('撤销');
    await count(4);
    assert.equal(await exportFrame('extxyz'),base);
    await close();

    // The working copy stays dry until Apply. Changing the seed invalidates
    // both the preview and report; regenerating seed 42 must give identical bytes.
    await open('private-water.vasp');
    await count(4);
    const dry=await exportFrame();
    await task('编辑','water-layer');
    const waterAtom=name=>'.swb-water-layer [name='+name+']';
    const build='.swb-water-layer [data-action=preview-water-layer]';
    const report='.swb-water-layer [data-action=export-water-layer]';
    for (const [name,value] of Object.entries(water)) if (name!=='confirmSlab') await edit(waterAtom(name),value);
    assert.ok(await disabled(build),'requires a confirmed neutral slab');
    await click(waterAtom('confirmSlab'));
    await seen(build+':enabled');
    await click(build);
    await preview();
    await count(4);
    await seen(report+':enabled');
    await checkSave(cdp,'.swb-water-layer','[data-action=export-water-layer]','saveStructure');
    const first=await save(()=>click(report));
    const settings=JSON.parse(first.text);
    assert.equal(settings.seed,42);
    assert.equal(settings.counts.Na,1);
    assert.equal(settings.counts.Cl,1);
    assert.equal(settings.counts.water,6);
    await edit(waterAtom('seed'),43);
    assert.ok(!(await pending()) && await disabled(report),'seed invalidates report and preview');
    await edit(waterAtom('seed'),42);
    await click(build);
    await preview();
    assert.equal((await save(()=>click(report))).text,first.text);
    await screenshot('modeling-explicit-water',report,true);
    await button('应用修改');
    await count(24);
    assert.ok(await disabled(build),'cannot hydrate a wet model twice');
    checkWater(read(await exportFrame()));
    await button('撤销');
    await count(4);
    assert.ok(await disabled(report),'stale report removed after undo');
    assert.equal(await exportFrame(),dry,'undo recovers the original positions and masks');
    await require('../water-layer-targets-live.cjs')({assert,call,click,edit,seen,disabled,pending,preview,save,count,waterAtom,build,report});
    await close();

    // Contact exists only through an image. Jumping must select the correct
    // source row without moving it. A stale report cannot survive a new spec.
    await open('private-contact.vasp');
    await count(2);
    const original=await exportFrame();
    await task('导出','preflight');
    const scan=name=>'[data-rs=preflight-'+name+']';
    const issue=code=>'[data-preflight-code='+code+']';
    const examine=async()=>{
        await click(scan('run'));
        await seen(scan('save')+':enabled');
        return (await save(()=>click(scan('save')))).text;
    };
    await edit(scan('axis'),2);
    await edit(scan('minimum'),25);
    const missing=await examine();
    assert.match(missing,/warning\tspec-missing/);
    assert.match(missing,/warning\tvacuum-small/);
    assert.match(missing,/projected_gap_A=24/);
    assert.match(missing,/warning\tcontact\t1,2/);
    const pair=missing.split(/\r?\n/).find(line=>line.startsWith('pair\t')).split('\t').slice(1).map(Number);
    assert.deepEqual(pair.slice(0,2),[1,2]);
    assert.ok(Math.abs(pair[2]-0.3)<1e-7);
    assert.deepEqual(pair.slice(3),[-1,0,0]);
    await edit(scan('spec'),'O Cu_pv');
    assert.ok(await disabled(scan('save')));
    assert.match(await examine(),/error\tspec-order/);
    await edit(scan('spec'),'Cu_pv O');
    assert.match(await examine(),/info\tspec-order/);
    await screenshot('modeling-preflight',issue('contact'),true);
    await click(issue('contact')+' [data-preflight-atom="1"]');
    assert.equal(await call(()=>[...document.querySelectorAll('.swb label')].find(n=>
        n.firstElementChild?.textContent==='原子序号（从 1 开始）')?.control.value),'2');
    assert.ok(!await pending());
    await count(2);
    await task('导出','preflight');
    await click(issue('vacuum-small')+' '+scan('cell'));
    await seen('[data-work-panel=edit-cell].is-current-task[open]');
    assert.equal(await exportFrame(),original,'preflight and jumps preserve the active frame');
    await close();

    // Exploring the catalog must not launch a tool until explicitly requested.
    const menu=await cdp.eval('[...document.querySelectorAll("#sidebar [data-nav]")].map(b=>b.dataset.nav)');
    const slot=menu.indexOf('features');
    assert.deepEqual(menu.slice(slot-1,slot+2),['transfers','features','settings']);
    await click('#sidebar [data-nav=features]');
    const local='.rdt-features details[data-feature=local]';
    await seen(local+' > summary');
    assert.equal(await cdp.eval('document.querySelector(".rdt-features h1").textContent.trim()'),'功能');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('translated catalog','document.querySelector(".rdt-features h1")?.textContent.trim()==="Features"');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('Chinese catalog','document.querySelector(".rdt-features h1")?.textContent.trim()==="功能"');
    const initial=await cdp.eval('document.querySelectorAll(".rdt-features details[data-feature]").length');
    for (const key of ['recipes','water','preflight']) await seen('.rdt-features details[data-feature='+key+'] > summary');
    await edit('#featureSearch','NaCl');
    await seen('.rdt-features details[data-feature=water] > summary');
    assert.ok(!await call(s=>Boolean(document.querySelector(s)?.offsetWidth),local));
    await edit('#featureSearch','NoSuchFeatureXYZ');
    assert.equal(await cdp.eval('[...document.querySelectorAll(".rdt-features details[data-feature]")].filter(d=>d.offsetWidth).length'),0);
    await edit('#featureSearch','');
    assert.equal(await cdp.eval('document.querySelectorAll(".rdt-features details[data-feature]").length'),initial);
    await click(local+' > summary');
    await seen(local+'[open] button[data-target=local]');
    assert.ok(!await cdp.eval('!!document.querySelector("#localFolder")'));
    await click(local+' button[data-target=local]');
    await seen('#localFolder');

    assert.deepEqual((await fs.readdir(reference)).sort(),before);
    for (const [name,original] of Object.entries(sources))
        assert.equal(await fs.readFile(path.join(reference,name),'utf8'),original);
    const calls=f.calls.slice(start);
    assert.doesNotMatch(JSON.stringify(calls),privateData);
    assert.deepEqual(calls.filter(c=>c.args?.server || /^structure/.test(c.action)),[]);
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS: batch replay, water / salt, export preflight, unchanged source files, feature navigation.');
};
