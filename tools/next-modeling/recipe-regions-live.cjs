'use strict';

// RDT_PHASE3_ONLY=1 RDT_RECIPE_REGIONS_ONLY=1 node tools/test_structure_live.js <Edge>
// Isolated synthetic Cu(111) example. Check the saved files rather than trusting
// either the on-screen summary or the exported manifest's selection metadata.
const {bulk,recipe,zipEntries}=require('./modeling-acceptance-fixtures.cjs');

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
    await clickText('.swb-edit-review button','取消预览');
    await button('关闭工作台');
    await seen(source);
    await wait('structure workers released','fixture.activeWorkers===0');
    assert.equal(await fs.readFile(file,'utf8'),bulk);
    assert.deepEqual(f.calls.slice(start).filter(c=>c.args?.server || /^structure/.test(c.action)),[]);
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS: narrow recipe labels and tooltips, both vacuum gaps, six fixing modes, ExtXYZ/POSCAR masks, v1 replay and offset sweep.');
};
