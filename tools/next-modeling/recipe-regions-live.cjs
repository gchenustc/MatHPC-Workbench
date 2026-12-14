'use strict';

// RDT_PHASE3_ONLY=1 RDT_RECIPE_REGIONS_ONLY=1 node tools/test_structure_live.js <Edge>
// Isolated synthetic Cu(111) example. Check the saved files rather than trusting
// either the on-screen summary or the exported manifest's selection metadata.
const {bulk,slab,recipe,zipEntries}=require('./modeling-acceptance-fixtures.cjs');

module.exports=async function recipeRegions({fs,path,assert,cdp,click,open,wait,button,clickText,demo,f}) {
    const {parseStructure}=await import('../../web/structure/index.mjs');
    const panel='.swb-model-recipes', field=name=>panel+' [name=recipe'+name+']';
    const run=panel+' [data-action=run-recipe]', zip=panel+' [data-action=export-recipes]';
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const visible=s=>'!!document.querySelector('+JSON.stringify(s)+')?.offsetWidth';
    const seen=s=>wait(s,visible(s));
    const edit=(name,value)=>call((s,v)=>{
        const node=document.querySelector(s);
        if (!node?.offsetWidth || node.matches(':disabled')) throw Error('Unavailable field: '+s);
        node.value=String(v);
        if (node.value!==String(v)) throw Error('Invalid option: '+s+' '+v);
        for (const type of ['input','change']) node.dispatchEvent(new Event(type,{bubbles:true}));
    },field(name),value);
    const controls=()=>call(selectors=>selectors.map(s=>document.querySelector(s)?.value),
        ['Placement','Region','FixedMode','Fixed'].map(field));
    const preview='.swb-edit-review:not([hidden])';
    const replay=async()=>{
        assert.ok(!await cdp.eval(visible(preview)),'editing a recipe must clear its old preview');
        await click(run);
        await seen(preview);
        await seen(zip+':enabled');
    };
    async function checkArchive(bottom,held,format='extxyz') {
        if (format==='poscar') {
            await edit('Format',format);
            await seen(zip+':disabled');
            await click(field('ConfirmPeriodic'));
        }
        const n=await cdp.eval('fixture.archives.length');
        await click(zip);
        await wait('new in-memory model ZIP','fixture.archives.length==='+String(n+1));
        await seen(zip+':enabled');
        const files=zipEntries(await cdp.eval('fixture.regionZip'));
        const {models}=JSON.parse(files.get('manifest.json'));
        assert.equal(models.length,1);
        const frame=parseStructure(files.get(models[0].file),format).getFrame(0);
        assert.deepEqual(frame.pbc,[true,true,format==='poscar']);
        // c is parallel to [111], NOT Cartesian z. ExtXYZ can carry a nonzero
        // origin, whereas the POSCAR conversion translates the atoms to zero origin.
        const c=frame.cell[2], length=Math.hypot(...c);
        const heights=frame.atoms.map(a=>a.position.reduce((z,x,i)=>
            z+(x-(frame.origin?.[i]??0))*c[i]/length,0));
        const lo=Math.min(...heights), hi=Math.max(...heights);
        assert.ok(Math.abs(lo-(bottom?0:7.5))<1e-6,'lower vacuum '+lo);
        assert.ok(Math.abs(length-hi-(bottom?15:7.5))<1e-6,'upper vacuum '+(length-hi));
        const planes=Array.from({length:4},()=>[]);
        for (const [i,z] of heights.entries()) {
            const level=(z-lo)/(3.6/Math.sqrt(3));
            assert.ok(Math.abs(level-Math.round(level))<1e-6,'expected Cu(111) plane');
            planes[Math.round(level)].push(frame.atoms[i]);
        }
        assert.deepEqual(planes.map(p=>p.length),[4,4,4,4]);
        // The lower of the two middle planes wins a tie. Within each plane
        // exactly the first N in source order are held, including partial layers.
        for (const [i,plane] of planes.entries()) for (const [j,atom] of plane.entries())
            assert.deepEqual(atom.movable,Array(3).fill(j>=held[i]),'mask at plane '+i+', site '+j);
        return files.get('recipe.json');
    }

    const tip='.swb .swb-context-help[role=tooltip]:not([hidden])';
    const mouse=(x,y)=>cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    const key=async(key,code,modifiers=0)=>{
        for (const type of ['rawKeyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code,modifiers});
    };
    async function checkHeading(op,label) {
        const selector=panel+' label:has([name=recipeEnable_'+op+']) > span.swb-help-anchor';
        const box=await call(async s=>{
            const node=document.querySelector(s);
            if (!node) throw Error('Missing heading: '+s);
            node.scrollIntoView({block:'center',behavior:'instant'});
            await document.fonts.ready;
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const range=document.createRange();
            range.selectNodeContents(node);
            const r=range.getBoundingClientRect(), parent=node.closest('label').getBoundingClientRect();
            return {label:node.textContent.trim(),lines:range.getClientRects().length,
                fits:r.width>0 && r.left>=parent.left-1 && r.right<=parent.right+1,
                x:r.left+r.width/2,y:r.top+r.height/2};
        },selector);
        assert.equal(box.label,label);
        assert.ok(box.lines===1 && box.fits,'wrapped or clipped heading: '+JSON.stringify(box));
        await mouse(box.x,box.y);
        await seen(tip);
        assert.ok(await call((s,t)=>{
            const node=document.querySelector(s), help=document.querySelector(t);
            return node.getAttribute('aria-describedby')===help.id && help.innerText.trim().length>0;
        },selector,tip),'hover describes '+label);
        await mouse(2,2);
        await wait('hide help on pointer leave','!'+visible(tip));
    }

    assert.match(path.basename(path.dirname(demo)),/^workbench-local-/);
    const start=f.calls.length, file=path.join(demo,'reference','private-regions.vasp');
    await fs.writeFile(file,bulk,{flag:'wx'});
    const poseFile=path.join(demo,'reference','private-pose.vasp');
    await fs.writeFile(poseFile,slab,{flag:'wx'});
    const cellDepth=require('../cell-depth-live.cjs'), wireFile=path.join(demo,'reference','wire-depth.vasp');
    await fs.writeFile(wireFile,cellDepth.slab,{flag:'wx'});
    await open('reference');
    const source='.local-name[title="private-regions.vasp"]';
    await seen(source);
    await open('private-regions.vasp');
    await wait('synthetic copper','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
    await call(()=>{
        const original=window.rdtNative.saveCp2kArchive;
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            fixture.regionZip=Array.from(new Uint8Array(bytes));
            return original(name,bytes,kind);
        };
    });
    await clickText('.swb [role=tab]','编辑');
    const option='.swb-task-option[data-work-tool=recipes]';
    await seen(option);
    await click(option);
    await seen(run+':enabled');
    assert.deepEqual(await controls(),['center','bottom','layers','2']);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:960,height:700,deviceScaleFactor:1,mobile:false});
    try {
        await checkHeading('slab','切面与真空');
        await checkHeading('supercell','扩胞');
        await checkHeading('adsorb','放置吸附物');
        await checkHeading('fixBottom','固定底层');
        await call(s=>document.querySelector(s).focus(),field('Enable_fixBottom'));
        await key('Tab',9,8); // Shift+Tab: focus the preceding heading, without moving the pointer.
        await seen(tip);
        assert.ok(await call(s=>document.activeElement===document.querySelector(s).labels[0].firstElementChild,
            field('Enable_fixBottom')));
        await key('Escape',27);
        await wait('hide keyboard help','!'+visible(tip));
        await edit('Region','middle');
        await checkHeading('fixBottom','固定中间');
    } finally {await cdp.send('Emulation.clearDeviceMetricsOverride');}

    await click(field('Enable_adsorb')); // Leave only slab + fixed range.
    await replay();
    await checkArchive(false,[0,4,4,0]);
    await edit('Placement','bottom');
    await replay();
    await checkArchive(true,[0,4,4,0]);
    await edit('FixedMode','percent');
    await edit('Fixed',101);
    assert.ok(await cdp.eval(visible(run+':disabled')) && !await cdp.eval(visible(preview)));
    assert.ok(await call(s=>[...document.querySelectorAll(s+' [role=status]')].some(n=>n.offsetWidth && n.innerText.trim()),panel),
        'invalid percentages must have a visible warning');
    await edit('Fixed',26.5); // ceil(16*0.265) = 5, crossing the lower middle plane.
    await replay();
    await checkArchive(true,[0,4,1,0]);
    await edit('FixedMode','atoms');
    await edit('Fixed',3);
    await replay();
    const saved=await checkArchive(true,[0,3,0,0],'poscar');
    await edit('Region','bottom');
    await replay();
    await checkArchive(true,[3,0,0,0]);
    await edit('FixedMode','percent');
    await edit('Fixed',26.5);
    await replay();
    await checkArchive(true,[4,1,0,0]);

    // Actual v1 input without placement, mode, or region must override the
    // previous UI selections, not silently reuse them on import.
    await click(panel+' .swb-advanced-controls > summary');
    await edit('Json',JSON.stringify({version:1,steps:recipe.steps.slice(0,2)}));
    assert.deepEqual(await controls(),['center','bottom','layers','2']);
    await replay();
    await checkArchive(false,[4,4,0,0]);
    await edit('Json',saved);
    assert.deepEqual(await controls(),['bottom','middle','atoms','3']);
    await replay();
    await checkArchive(true,[0,3,0,0]);

    // Offset accepts fractional cuts, rejects 1, and is available as a batch parameter.
    await edit('Termination',1);
    assert.ok(await cdp.eval(visible(run+':disabled')));
    await edit('Termination',0.25);
    await replay();
    assert.equal(await call(s=>JSON.parse(document.querySelector(s).value).steps[0].termination,field('Json')),0.25);
    await edit('Sweep','termination');
    await edit('Values','0,0.25,0.75');
    await replay();
    const count=await cdp.eval('fixture.archives.length');
    await click(zip);
    await wait('offset-model ZIP','fixture.archives.length==='+String(count+1));
    const offsetFiles=zipEntries(await cdp.eval('fixture.regionZip'));
    const offsetRecipe=JSON.parse(offsetFiles.get('recipe.json'));
    const offsetManifest=JSON.parse(offsetFiles.get('manifest.json'));
    assert.deepEqual(offsetRecipe.sweep.values,[0,0.25,0.75]);
    assert.deepEqual(offsetManifest.models.map(m=>m.steps[0].details.termination),[0,0.25,0.75]);
    assert.deepEqual(offsetManifest.models.map(m=>m.steps[0].details.lowerGap),[0,0,0]);
    // Read real comparison cells, then exercise an isolated failure via
    // visible controls. Do not apply the preview or touch the source file.
    const compare=panel+' [data-role=recipe-comparison]';
    await seen(compare);
    assert.deepEqual(await call(s=>[...document.querySelectorAll(s+' [data-preview-recipe]')].map(n=>n.dataset.previewRecipe),compare),['1','2','3']);
    const offsets=await call(s=>[...document.querySelectorAll(s+' tr')].find(row=>row.cells[0].textContent==='切面偏移')?.innerText,compare);
    assert.match(offsets,/0\.25/);
    assert.match(offsets,/0\.75/);
    assert.equal(offsetManifest.cases.length,3);
    await click(compare+' [data-preview-recipe="3"]');
    assert.equal(await call(s=>document.querySelector(s).value,field('Variant')),'2');
    await edit('FixedMode','layers');
    await edit('Fixed',2);
    await edit('Sweep','layers');
    await edit('Values','4,1,5');
    await click(run);
    const retry=compare+' [data-retry-recipe="2"]', confirmPartial=field('ConfirmExclusions');
    await seen(retry+':enabled');
    await seen(zip+':disabled');
    await seen(confirmPartial);
    assert.equal(await call(s=>document.querySelector(s).options.length,field('Variant')),2);
    await click(confirmPartial);
    await seen(zip+':enabled');
    const archiveCount=await cdp.eval('fixture.archives.length');
    await click(zip);
    await wait('confirmed partial ZIP','fixture.archives.length==='+String(archiveCount+1));
    const partialFiles=zipEntries(await cdp.eval('fixture.regionZip'));
    assert.ok(partialFiles.has('001/structure.extxyz')&&!partialFiles.has('002/structure.extxyz')&&partialFiles.has('003/structure.extxyz'));
    assert.equal(JSON.parse(partialFiles.get('manifest.json')).cases[1].failure.step,2);
    await seen(retry+':enabled');
    await edit('Format','poscar');
    assert.equal(await call(s=>document.querySelector(s).checked,confirmPartial),false);
    await seen(zip+':disabled');
    await edit('Format','extxyz');
    await edit('Retry2',6);
    await click(retry);
    await seen(zip+':enabled');
    assert.equal(await call(s=>document.querySelector(s).options.length,field('Variant')),3);
    assert.equal(await call(s=>document.querySelector(s).value,field('Values')),'4,6,5');
    assert.equal(await call(s=>document.querySelector(s).value,field('Variant')),'1');
    assert.equal(await cdp.eval(visible(retry)),false);
    assert.equal(await cdp.eval(visible(confirmPartial)),false);
    await clickText('.swb-edit-review button','取消预览');
    await button('关闭工作台');
    await seen(source);
    await wait('structure workers released','fixture.activeWorkers===0');
    // Real user path: one selected CHO candidate (not the export checkboxes)
    // becomes a recipe without committing the adsorption preview.
    await seen('.local-name[title="private-pose.vasp"]');
    await open('private-pose.vasp');
    await wait('synthetic slab','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
    await clickText('.swb [role=tab]','编辑');
    const ads='.swb-adsorption', adsOption='.swb-task-option[data-work-tool=adsorption]';
    const transfer=ads+' [data-action=adsorption-to-recipe]';
    await click(adsOption);
    await seen(ads+' [type=submit]:enabled');
    const setting=(key,value)=>call((s,v)=>{
        const node=document.querySelector(s);
        if(!node || node.disabled) throw Error('Unavailable adsorption field: '+s);
        node.value=String(v);
        if(node.value!==String(v)) throw Error('Invalid adsorption value: '+v);
        for(const type of ['input','change']) node.dispatchEvent(new Event(type,{bubbles:true}));
    },ads+' [name='+key+']',value);
    await setting('site','top');
    await setting('height',.1);
    await click(ads+' [type=submit]');
    await seen(transfer+':disabled');
    assert.ok(!await cdp.eval(visible(preview)));
    for(const [name,value] of Object.entries({adsorbate:'CHO',height:2.15,tilts:'15,35',azimuths:60,counts:2,hostId:4}))
        await setting(name,value);
    await click(ads+' .swb-advanced-controls > summary');
    await setting('layer',.22);
    await setting('cutoff',3.1);
    await click(ads+' [type=submit]');
    await seen(transfer+':enabled');
    await setting('candidate',1);
    await click(ads+' [name=includeCandidate]'); // the other pose alone is marked for the old ZIP
    await seen(preview);
    await click(transfer);
    await seen(run+':enabled');
    const binding=panel+' [data-role=recipe-adsorption-binding]';
    const readPose=()=>call(s=>JSON.parse(document.querySelector(s).value),field('Json'));
    await seen(binding);
    assert.ok(!await cdp.eval(visible(preview)));
    const carried=await readPose();
    assert.equal(carried.steps.length,1,'do not cut a slab twice using the unused example');
    const pose=carried.steps[0];
    assert.deepEqual([pose.adsorbate,pose.site,pose.height,pose.binding.tilt,pose.binding.azimuth,pose.binding.count,
        pose.binding.layer,pose.binding.cutoff],['CHO','top',2.15,35,60,2,.22,3.1]);
    assert.deepEqual(pose.binding.sites.map(s=>s.support[0].id),[4,3]);
    assert.equal(await cdp.eval(visible(field('Candidate'))),false);
    assert.match(await call(s=>document.querySelector(s).innerText,binding),/35° \/ 60°/);
    await replay();
    const poseCount=await cdp.eval('fixture.archives.length');
    await click(zip);
    await wait('verified pose ZIP','fixture.archives.length==='+String(poseCount+1));
    const poseFiles=zipEntries(await cdp.eval('fixture.regionZip'));
    const manifest=JSON.parse(poseFiles.get('manifest.json'));
    assert.deepEqual(manifest.models[0].steps[0].details.verifiedSites,pose.binding.sites);
    const built=parseStructure(poseFiles.get('001/structure.extxyz'),'extxyz').getFrame(0);
    assert.deepEqual(built.atoms.slice(4).map(a=>a.element),['C','O','H','C','O','H']);
    assert.ok(Math.abs(built.atoms[4].position[0]-4)<1e-7 && Math.abs(built.atoms[7].position[0]-1)<1e-7);
    await seen(run+':enabled');
    await click(field('Enable_supercell'));
    await click(run);
    await wait('surface identity mismatch',`document.querySelector("${panel} [role=status]").textContent.includes("重新生成并带入")`);
    assert.ok(!await cdp.eval(visible(preview)));
    assert.ok(!await cdp.eval(visible(zip+':enabled')));
    // A later transfer must keep a user-edited recipe. Only an explicit
    // choice may remove its incompatible earlier step.
    await click(adsOption);
    await seen(transfer+':enabled');
    await setting('candidate',0);
    await click(transfer);
    await seen(binding);
    assert.deepEqual((await readPose()).steps.map(s=>s.op),['supercell','adsorb']);
    assert.equal((await readPose()).steps.at(-1).binding.tilt,15);
    await click(panel+' [data-action=undo-adsorption-transfer]');
    assert.equal((await readPose()).steps.at(-1).binding.tilt,35);
    await click(panel+' [data-action=only-recipe-adsorption]');
    await replay();
    assert.equal((await readPose()).steps.length,1);
    await click(panel+' .swb-advanced-controls > summary');
    const importRecipe=text=>call((s,value)=>{
        const file=document.querySelector(s), dt=new DataTransfer();
        dt.items.add(new File([value],'recipe.json',{type:'application/json'}));
        file.files=dt.files;
        file.dispatchEvent(new Event('change',{bubbles:true}));
    },field('File'),text);
    const malformed=JSON.parse(poseFiles.get('recipe.json'));
    malformed.steps.at(-1).candidate=1; // never mix a binding and a legacy fallback
    await importRecipe(JSON.stringify(malformed));
    await wait('binding import blocked',`document.querySelector("${panel} [role=status]").textContent.includes("未导入")`);
    await seen(run+':disabled');
    assert.ok(!await cdp.eval(visible(preview)));
    await importRecipe(poseFiles.get('recipe.json'));
    await seen(run+':enabled');
    await replay();
    assert.deepEqual((await readPose()).steps[0].binding,pose.binding);
    // Applying on the throwaway working copy creates a genuinely different
    // source. Neither detecting nor cancelling a mismatch can rebind it.
    const verify=panel+' [data-action=check-recipe-source]';
    const mismatch=panel+' [data-role=recipe-source-difference]';
    const keep=panel+' [data-action=keep-recipe-source]';
    const useSource=panel+' [data-action=adopt-recipe-source]';
    const original=await readPose();
    assert.equal(original.sourceProof.atomCount,4);
    await button('应用修改');
    await wait('hydration-free adsorption edit','document.querySelector(".swb-frame-label")?.textContent.includes("10 个原子")');
    await seen(run+':enabled');
    await click(run);
    await seen(useSource+':enabled');
    await seen(run+':disabled');
    const changedAspects=await call(s=>[...document.querySelectorAll(s+' [data-source-aspect]')].map(n=>n.dataset.sourceAspect),mismatch);
    for(const key of ['ids','species','positions','masks']) assert.ok(changedAspects.includes(key),key);
    assert.equal(await cdp.eval(visible(preview)),false);
    assert.equal((await readPose()).sourceId,original.sourceId);
    await click(keep);
    assert.equal(await cdp.eval(visible(mismatch)),false);
    assert.equal((await readPose()).sourceId,original.sourceId);
    const legacy={version:1,steps:original.steps,sourceId:original.sourceId};
    await importRecipe(JSON.stringify(legacy));
    await seen(verify+':enabled');
    await click(verify);
    await seen(useSource+':enabled');
    assert.match(await call(s=>document.querySelector(s).innerText,mismatch),/无法判断具体差异/);
    assert.equal(await call(s=>document.querySelectorAll(s+' [data-source-aspect]').length,mismatch),0);
    await click(keep);
    await importRecipe(poseFiles.get('recipe.json'));
    await seen(verify+':enabled');
    await edit('Height',2.2);
    assert.deepEqual((await readPose()).sourceProof,original.sourceProof);
    await click(verify);
    await seen(useSource+':enabled');
    await click(useSource);
    await seen(run+':enabled');
    const adopted=await readPose();
    assert.notEqual(adopted.sourceId,original.sourceId);
    assert.equal(adopted.sourceProof.atomCount,10);
    assert.deepEqual(adopted.steps[0].binding,original.steps[0].binding);
    assert.ok(!await cdp.eval(visible(preview)),'confirming a source must not apply or preview');
    await click(run);
    await wait('support check after rebind',`document.querySelector("${panel} [role=status]").textContent.includes("重新生成并带入")`);
    assert.ok(!await cdp.eval(visible(preview)));
    assert.ok(!await cdp.eval(visible(zip+':enabled')));
    await button('撤销');
    await wait('original slab restored','document.querySelector(".swb-frame-label")?.textContent.includes("4 个原子")');
    await click(verify);
    await seen(useSource+':enabled');
    await click(useSource);
    await seen(run+':enabled');
    assert.equal((await readPose()).sourceId,original.sourceId);
    await replay();
    await clickText('.swb-edit-review button','取消预览');
    await button('关闭工作台');
    await seen(source);
    await wait('pose workers released','fixture.activeWorkers===0');
    await cellDepth.verify({assert,open,button,wait,call,click,clickText});
    assert.equal(await fs.readFile(wireFile,'utf8'),cellDepth.slab);
    assert.equal(await fs.readFile(poseFile,'utf8'),slab);
    assert.equal(await fs.readFile(file,'utf8'),bulk);
    assert.deepEqual(f.calls.slice(start).filter(c=>c.args?.server || /^structure/.test(c.action)),[]);
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS: narrow recipe labels and tooltips, both vacuum gaps, six fixing modes, ExtXYZ/POSCAR masks, v1 replay, offset sweep, retry, partial ZIP, verified adsorption transfer and explicit source review.');
};
