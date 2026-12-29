'use strict';
// No account, filesystem or simulator access beyond test_structure_live's temporary fixture.
module.exports=async function workflows(ctx){
    const {fs,path,assert,cdp,click,open,wait,screenshot,button,clickText,demo,back,f,sid,refOutcar,outcarStep,testOutcar,cp2k,lammps,nav}=ctx;
    const exec=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const settle=()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const lang=async v=>{await exec(k=>window.rdtLocale.setLanguage(k),v);await settle();};
    const press=async(key,scope='')=>{
        const parent=['vg-magnetic','vg-model','vg-properties'].includes(key)?'vg-electronic':
            ['vg-workflows','vg-advanced','vg-lessons'].includes(key)?'vg-other':'';
        if(parent){
            const sel=scope+' [data-rs="'+key+'"]';
            if(!await exec(q=>!!document.querySelector(q)?.getClientRects().length,sel))await press(parent,scope);
            assert.ok(await exec(q=>!!document.querySelector(q)?.getClientRects().length,sel),'hidden submenu '+key);
        }
        return click(scope+' [data-rs="'+key+'"]');
    };
    const chooseTask=require('./input-job-driver.cjs')(cdp,wait);
    const field=(key,value,scope='')=>key==='vg-job'||key==='lg-job'?
        chooseTask(key==='vg-job'?'vasp':'lammps',value):exec((k,v,root)=>{
        const n=document.querySelector(root+' [data-rs="'+k+'"]');
        if(!n || n.disabled)throw Error('Not ready '+k);
        if(typeof v==='boolean')n.checked=v;else n.value=String(v);
        n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));
    },key,value,scope);
    const fit=async (scope,points=[[1360,850,1],[960,700,1.25],[720,540,1],[390,640,1.5]])=>{
        try{
            for(const [width,height,deviceScaleFactor] of points){
                await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
                await settle();
                const bad=await exec(s=>{
                    const view=document.querySelector(s),r=view.getBoundingClientRect();
                    if(r.left< -1 || r.right>innerWidth+1 || r.top< -1 || r.bottom>innerHeight+1)return [s,r];
                    return [view,...view.querySelectorAll('.rs-main,.rs-head,.rs-card,.rs-event-detail,.rs-timeline-grid')].filter(n=>n.offsetWidth && n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]);
                },scope);
                assert.deepEqual(bad,[],JSON.stringify({width,bad}));
            }
        }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');await settle();}
    };
    const seen=(sel)=>wait('visible '+sel,'!!document.querySelector('+JSON.stringify(sel)+')?.offsetWidth');
    const no=(sel)=>wait('closed '+sel,'!document.querySelector('+JSON.stringify(sel)+')');
    const test=process.env.RDT_FLOWS_ONLY;
    Object.assign(ctx,{exec,settle,lang,press,field,fit,seen,no});
    if(test==='campaign')return require('./campaign-live.cjs')(ctx);
    if(test==='density')return require('./density-live.cjs')(ctx);
    if(test==='environment')return require('./environment-live.cjs')(ctx);
    if(test==='evolution')return require('./evolution-live.cjs')(ctx);
    if(test==='phase')return require('./phase-live.cjs')(ctx);
    if(test==='vg')return require('./vasp-project-live.cjs')(ctx);
    if(test==='vg-guide')return require('./vasp-guide-live.cjs')(ctx);
    if(test==='potential-start')return require('./potential-start-live.cjs')(ctx);
    if(test==='potential-retry')return require('./potential-import-recovery-live.cjs')(ctx);
    if(test==='velocity-bridge')return require('./velocity-bridge-live.cjs')(ctx);
    if(test==='lg-flow')return require('./lammps-workflow-live.cjs')(ctx);
    if(test==='lg')return require('./lammps-project-live.cjs')(ctx);
    if(test==='ph')return require('./phonon-live.cjs')(ctx);
    if(test==='spectra'||test==='materials')return require('./spectra-live.cjs')(ctx);
    if(test==='em')return require('./edge-live.cjs')(ctx);
    if(test==='plot')return require('./plot-package-live.cjs')(ctx);
    if(test==='plot-units')return require('./plot-analysis-units-live.cjs')(ctx);
    if(test==='plot-style')return require('./plot-style-live.cjs')(ctx);
    if(test==='ink')return require('./illustration-live.cjs')(ctx);
    if(test==='movie')return require('./illustration-live.cjs')(ctx);
    if(test==='figure-preflight')return require('./figure-preflight-live.cjs')(ctx);
    if(test==='inset')return require('./inset-live.cjs')(ctx);
    if(test==='editor')return require('./editor-live.cjs')(ctx);
    if(test==='methods')return require('./potential-method-search-live.cjs')(ctx);
    if(test==='validation')return require('./potential-validation-live.cjs')(ctx);
    if(test==='audit-entry')return require('./analysis-check-entry-live.cjs')(ctx);
    if(test==='output-audit')return require('./output-audit-live.cjs')(ctx);
    if(test==='materials-study')return require('./potential-materials-live.cjs')(ctx);
    if(test==='policy')return require('./input-policy-live.cjs')(ctx);
    if(test==='kinetics')return require('./potential-kinetics-live.cjs')(ctx);
    if(test==='check-input')return require('./engine-preflight-live.cjs')(ctx);
    if(test==='array')return require('./slurm-array-live.cjs')(ctx);
    if(test==='chain')return require('./chain-live.cjs')(ctx);
    if(test==='sync')return require('./sync-live.cjs')(ctx);
    if(test==='logs')return require('./log-preview-live.cjs')(ctx);
    if(test!=='timeline')throw Error('Unknown workflow');
    const start=f.calls.length;
    const show=async()=>{
        await click('.local-controls .rs-open-timeline');
        try{await wait('timeline opened','!!document.querySelector(".rs-timeline .rs-event")?.offsetWidth',2600);}
        catch(e){console.error(await exec(()=>document.querySelector('.rs-timeline')?.innerText || document.body.innerText.slice(-650)));throw e;}
    };
    const entry=async name=>click('.rs-event[data-source="'+name+'"]');
    const scan=async()=>{
        await press('timeline-read');
        try{await wait('trace','!!document.querySelector(".rs-trace canvas")?.offsetWidth',5600);}
        catch(e){console.error(await exec(()=>document.querySelector('.rs-event-detail')?.innerText));throw e;}
    };
    await show();
    await entry('silicon.inp');await press('timeline-input');
    await seen('.rs-timeline .rs-meta dd');
    const outcar=path.join(demo,'OUTCAR'),snapshotTime=new Date('2026-01-04T03:02:00.000Z');
    await fs.utimes(outcar,snapshotTime,snapshotTime);
    await entry('OUTCAR');await scan();
    assert.match(await exec(()=>document.querySelector('.rs-trace canvas').getAttribute('aria-label')),/fs/);
    await press('timeline-change');await seen('[data-rs=timeline-file]');await press('timeline-change');
    const hit=await exec(()=>{
        const plot=document.querySelector('.rs-trace canvas'),b=plot.getBoundingClientRect();
        plot.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',clientX:b.right-19,clientY:b.top+28}));
        const tip=plot.nextElementSibling;
        const detail=[tip.hidden,tip.innerText];
        plot.dispatchEvent(new PointerEvent('pointerleave'));
        return [...detail,tip.hidden];
    });
    assert.deepEqual(hit,[false,'7.5 fs · -44 eV',true]);
    await field('trace-cursor',0);await press('trace-pin');
    await seen('[data-event=point]');
    await fit('.rs-timeline');
    await screenshot('timeline-zh','.rs-timeline',true);
    await click('.rs-event[data-event=point][data-source=OUTCAR]');await scan();
    assert.equal(await exec(()=>document.querySelector('[data-rs=trace-cursor]').value),'0');
    await field('timeline-measure','pressure');await press('timeline-curve');await seen('.rs-trace canvas');
    assert.equal(await exec(()=>document.querySelector('[data-rs=trace-cursor]').value),'0');
    await field('timeline-measure','energy');await press('timeline-curve');await seen('.rs-trace canvas');
    // Replace a different byte without changing the bookmarked row, mtime or size.
    const original=await fs.readFile(outcar,'utf8'),replacement=original.replace('NSW = 4','NSW = 5');
    assert.notEqual(replacement,original);assert.equal(Buffer.byteLength(original),Buffer.byteLength(replacement));
    await fs.writeFile(outcar,replacement);await fs.utimes(outcar,snapshotTime,snapshotTime);
    await click('.rs-event[data-event=point][data-source=OUTCAR]');await scan();await seen('.rs-trace-mismatch');
    assert.equal(await exec(()=>document.querySelector('[data-rs=trace-cursor]').value),'2');
    await fs.writeFile(outcar,original);await fs.utimes(outcar,snapshotTime,snapshotTime);
    await click('.rs-event[data-event=point][data-source=OUTCAR]');await scan();
    assert.equal(await exec(()=>document.querySelector('.rs-trace-mismatch').hidden),true);
    assert.equal(await exec(()=>document.querySelector('[data-rs=trace-cursor]').value),'0');
    await press('trace-raw');
    await seen('dialog[open] .vout-raw');
    await wait('true raw VASP evidence','document.querySelector("dialog[open] .vout-raw").textContent.length>8');
    await exec(()=>document.querySelector('dialog[open] .vout-raw').closest('dialog').close());
    await press('case-timeline','.rs-record-link');
    await seen('.rs-timeline .rs-event');
    await press('locate-frame');
    await seen('dialog[open].vout-geometry-dialog canvas');
    await exec(()=>document.querySelector('dialog[open]')?.close());
    await back();
    await show();
    await entry('run-01.out');await scan();
    await press('trace-raw');
    await seen('.cp2k-output .rs-raw-record[open]');
    await wait('CP2K log at exact cursor','/MD\\||ENERGY\\||Informations at step/.test(document.querySelector(".cp2k-output .rs-raw-record pre")?.innerText)');
    await press('case-pin','.rs-record-link');
    await back();
    await lang('en');await show();await entry('log.lammps');
    await press('timeline-evidence');await seen('.rs-restart-row');
    await scan();await fit('.rs-timeline');
    await screenshot('timeline-en','.rs-timeline',true);
    await press('trace-raw');
    await seen('.la-raw-details[open] .la-source');
    await wait('LAMMPS exact line','document.querySelector(".la-source")?.textContent.trim().length>2');
    await back();
    await lang('zh-CN');
    await show();
    await field('timeline-file','../OUTCAR');
    await press('timeline-read');
    await seen('.rs-timeline .rs-alert');
    await press('close','.rs-timeline');await no('.rs-timeline');
    assert.equal(f.calls.slice(start).some(c=>c.args?.server || /^structure/.test(c.action)),false);
    await exec(async()=>{
        const {mountJobProgress}=await import('/structure/job-progress.mjs');
        const box=document.createElement('div');box.id='fixture-job-age';document.body.append(box);
        window.olderLogReads=0;
        window.testOldJob=mountJobProgress(box,{server:'fixture',join:(p,f)=>p+'/'+f,
            initial:{state:'RUNNING',start:1700000200000,work:'/calc',out:'/calc/OUTCAR'},
            rpc:async action=>{
                if(action==='list')return {entries:[{name:'OUTCAR',modified:1700000000000,size:2301}]};
                window.olderLogReads++;throw Error('Unexpected stale read');
            }});
    });
    await wait('stale job output stays excluded','document.querySelector("#fixture-job-age").innerText.includes("早于作业")');
    assert.equal(await exec(()=>{testOldJob();document.querySelector('#fixture-job-age').remove();return olderLogReads;}),0);
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS local timeline, both languages, original VASP/CP2K/LAMMPS records, structure link and directory boundary');
};
