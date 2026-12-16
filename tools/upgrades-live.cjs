'use strict';

// Entry point: RDT_PHASE3_ONLY=1 RDT_UPGRADES_ONLY=1, via test_structure_live.js.
// Use only that launcher's temporary files, mock scheduler and disposable browser.
const {createHash} = require('node:crypto');

module.exports = async function upgrades({fs,path,assert,cdp,click,open,wait,demo,f,sid,refOutcar,outcarStep,nav}) {
    const call = (fn,...args) => cdp.eval('(' + fn + ')(...' + JSON.stringify(args) + ')');
    const seen = s => wait(s,'!!document.querySelector(' + JSON.stringify(s) + ')?.offsetWidth');
    const get = s => call(q => document.querySelector(q).textContent.trim(), s);
    const close = async scope => {
        await click(scope+' [data-rs=close]');
        await wait('closed '+scope,'!document.querySelector(' + JSON.stringify(scope) + ')');
    };
    const log = n => 'vasp.5.4.4.18Apr17\n NIONS = 2 IBRION = 0 NSW = 24\n POTIM = 2.5 NELM = 4 ISIF = 2 NBLOCK = 2\n' +
        Array.from({length:n},(_,i) => outcarStep(i+1,true,300+i)
            .replace('cpu time 1','cpu time 1: real time 12.0')).join('');

    // Missing calculation settings must not make two similar logs comparable.
    assert.match(path.basename(path.dirname(demo)),/^workbench-local-/);
    for (const dir of ['run-A','run-B']) {
        const folder = path.join(demo,'reference',dir);
        await fs.mkdir(folder);
        await fs.writeFile(path.join(folder,'OUTCAR'),log(5),{flag:'wx'});
    }
    const snapshot = async () => {
        const hash = createHash('sha256');
        for (const name of (await fs.readdir(demo,{recursive:true})).sort()) {
            const file = path.join(demo,name);
            hash.update(name);
            if ((await fs.stat(file)).isFile()) hash.update(await fs.readFile(file));
        }
        return hash.digest('hex');
    };
    const start = f.calls.length, before = await snapshot();

    // #5. Capture the blob in the fixture, not the OS Downloads directory.
    await click('#localStructureTools');await click('#localTrajectoryStitch');
    await seen('dialog.rs-stitch[open]');
    const dump = step => ['ITEM: UNITS','metal','ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',2,
        'ITEM: BOX BOUNDS pp pp pp','0 8','0 8','0 8','ITEM: ATOMS id type x y z',
        '1 1 '+(step/10)+' 0 0','2 1 2 2 2',''].join('\n');
    await call((a,b) => {
        const create = URL.createObjectURL;
        const blobs = new Map();
        URL.createObjectURL = blob => {
            const key = create.call(URL,blob);
            blobs.set(key,blob);
            return key;
        };
        const capture = e => {
            const link = e.target.closest('a[download]');
            if (!link) return;
            e.preventDefault();
            fixture.download = {name:link.download};
            document.removeEventListener('click',capture,true);
            URL.createObjectURL = create;
            blobs.get(link.href).text().then(text => fixture.download.text = text);
        };
        document.addEventListener('click',capture,true);
        const data = new DataTransfer();
        data.items.add(new File([a],'first.dump'));
        data.items.add(new File([b],'second.dump'));
        const input = document.querySelector('[data-rs=stitch-files]');
        input.files = data.files;
        input.dispatchEvent(new Event('change',{bubbles:true}));
    },dump(0)+dump(10),dump(10)+dump(20));
    await wait('two trajectory parts','document.querySelectorAll("[data-rs=stitch-remove]").length===2');
    assert.ok(await cdp.eval('document.querySelector("[data-rs=stitch-export]").disabled'));
    await click('[data-rs=stitch-preview]');
    await wait('verified join','document.querySelector("[data-rs=stitch-export]")?.disabled===false');
    await click('[data-rs=stitch-export]');
    await wait('trajectory download','!!fixture.download?.text');
    const output = await cdp.eval('fixture.download');
    assert.ok(output.name && !['first.dump','second.dump'].includes(output.name));
    assert.deepEqual([...output.text.matchAll(/^ITEM: TIMESTEP\r?\n(\d+)/gm)].map(m => Number(m[1])),[0,10,20]);
    await require('./stitch-conflict-live.cjs')({call,click,wait,assert,cdp,dump,get});
    await close('.rs-stitch');

    // #3. Log evidence alone cannot authorize a restart. No checkpoint is present.
    await click('.local-controls .rs-open-timeline');
    await seen('.rs-timeline .rs-event[data-source="OUTCAR"]');
    await click('.rs-timeline .rs-event[data-source="OUTCAR"]');
    await click('[data-rs=timeline-read]');
    await seen('.rs-timeline .rs-trace canvas');
    await click('[data-rs=timeline-evidence]');
    await seen('.rs-timeline .rs-restart-row');
    await click('[data-rs=timeline-restart-preview]');
    await seen('.rs-restart-preview [data-rs=restart-problems]');
    assert.match(await get('[data-rs=restart-problems]'),/检查点|checkpoint/i);
    assert.equal(await get('[data-rs=restart-observed]'),'4');
    for (const entry of ['verified','interval']) assert.equal(await get('[data-rs=restart-'+entry+']'),'—');
    assert.equal(await get('[data-rs=restart-script]'),'');
    assert.ok(await cdp.eval('document.querySelector("[data-rs=restart-confirm]").disabled'));
    await close('.rs-restart-preview');

    // #6. A visible log and settings are not consent to package raw files.
    await click('[data-rs=timeline-handoff]');
    await seen('.rs-handoff [data-rs=handoff-preview]');
    for (const entry of ['settings','tables']) {
        assert.equal(await call(key => document.querySelector('[data-rs=handoff-'+key+']').checked,entry),false);
    }
    const preview = await get('[data-rs=handoff-preview]');
    assert.ok(preview.length>0);
    const sensitive = /demo\.example\.invalid|workbench-local-|Simulation files|\/fixture\/|BEGIN [A-Z ]*PRIVATE KEY|^--- Iteration|\.tsv\b/im;
    assert.doesNotMatch(preview,sensitive);
    await click('[data-rs=handoff-save]');
    await wait('handoff archive','fixture.archives.length===1');
    const zip = await cdp.eval('fixture.archives[0]');
    assert.equal(zip.name,'mathpc-handoff.zip');
    assert.match(zip.text,/report\.txt/);
    assert.match(zip.text,/manifest\.json/);
    assert.match(zip.text,/SHA256SUMS/);
    assert.doesNotMatch(zip.text,sensitive);
    await close('.rs-handoff');
    await close('.rs-timeline');

    // #4. The safe default still shows both runs and allows a raw summary.
    await open('reference');
    await seen('.local-name[title="run-A"]');
    await click('.local-controls .case-summary-open');
    await seen('.rs-cases[open]');
    await click('.rs-cases [data-rs=scan]');
    await wait('both incompatible cases reviewed','document.querySelectorAll(".rs-cases [data-rs=comparison-state]").length===2 && !document.querySelector(".rs-cases [data-rs=scan]").disabled');
    assert.equal(await cdp.eval('document.querySelectorAll(".rs-cases [data-rs=comparison-state][data-state=limit]").length'),2);
    await click('.rs-cases [data-rs=plot]');
    assert.match(await get('.rs-cases [data-rs=notice]'),/可比性|comparability/i);
    assert.equal(await cdp.eval('!!document.querySelector(".rs-studio[open]")'),false);
    assert.equal(await cdp.eval('document.querySelector(".rs-cases [data-rs=export]").disabled'),false);
    assert.ok(await cdp.eval('!!document.querySelector(".rs-cases [data-rs=comparison-group]")'));
    await close('.rs-cases');
    assert.equal(await snapshot(),before,'local input files changed');
    assert.equal(f.calls.slice(start).some(c => c.args?.server || /^structure/.test(c.action)),false);

    // #2. Scheduler state is not a second progress observation.
    const jobs = f.calls.length;
    await nav('作业');
    await seen('#loadJobs');
    await click('#loadJobs');
    await seen('#jobsResult button');
    f.files.set(refOutcar,log(8));
    const detail = id => call((server,n) => jobDetail(server,'slurm',n,'silicon-md'),sid,id);
    const card = '#jobProgress [data-rs=job-diagnostics]';
    await detail('17013');
    await seen(card+'[data-phase=waiting][data-log=waiting]');
    assert.match(await get('#jobProgress [data-rs=job-scheduler]'),/PENDING/);
    assert.equal(f.calls.slice(jobs).some(c => c.action==='list' || /^structure/.test(c.action)),false);
    await click('#closeSheet');
    await detail('17012');
    const choice = '#jobProgress [data-rs=job-file] option[value="'+refOutcar+'"]';
    await wait('multiple candidates','!!document.querySelector(' + JSON.stringify(choice) + ')');
    await call(file => {
        const field = document.querySelector('#jobProgress [data-rs=job-file]');
        field.value = file;
        field.dispatchEvent(new Event('change',{bubbles:true}));
    },refOutcar);
    await click('#jobProgress [data-rs=read-job]');
    await seen(card+'[data-phase=running][data-log=observing]');
    assert.match(await get('#jobProgress [data-rs=job-scheduler]'),/RUNNING/);
    assert.ok((await get('#jobProgress [data-rs=job-source]')).includes(refOutcar));
    assert.equal(await get('#jobProgress [data-rs=job-last-step] strong'),'8');
    await click('#closeSheet');
    const allowed = new Set(['state','jobs','jobDetail','jobHistory','jobUsage','pollWatches','list',
        'structureStat','structureRead','structureDigest','structureChunk','structureClose','read','analysisRead']);
    assert.deepEqual(f.calls.slice(jobs).map(c => c.action).filter(action => !allowed.has(action)),[]);
    await wait('all workers released','fixture.activeWorkers===0');
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS upgrades 2-6: scheduler/log separation, restart safety, case exclusion, trajectory overlap, private handoff.');
};
