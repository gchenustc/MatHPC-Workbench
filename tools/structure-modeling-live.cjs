'use strict';

// RDT_PHASE3_ONLY=1 RDT_MODELING_ONLY=1 node tools/test_structure_live.js <Edge>
// The launcher's temporary workspace, disposable profile and in-memory native
// saves are the only inputs and outputs. No SSH, installed app or user files.
const {crc32} = require('node:zlib');

function slab(element, side) {
    const rows = [];
    for (const z of [5,7]) for (const x of [0,side/2]) for (const y of [0,side/2])
        rows.push([x,y,z].join(' '));
    return ['Synthetic slab','1',side+' 0 0','0 '+side+' 0','0 0 18',element,'8','Cartesian',...rows,''].join('\n');
}

function silicon(x) {
    return ['Synthetic sites','1','10 0 0','0 10 0','0 0 10','Si',String(x.length),'Cartesian',
        ...x.map(v => v+' 2 2'),''].join('\n');
}

// Inspect the actual ZIP bytes independently of the renderer.
function storedArchive(assert, bytes) {
    const zip = Buffer.from(bytes), files = new Map();
    let p = 0;
    while (zip.readUInt32LE(p) === 0x04034b50) {
        assert.equal(zip.readUInt16LE(p+8),0);
        const end = p+30+zip.readUInt16LE(p+26), name = zip.toString('utf8',p+30,end);
        const data = end+zip.readUInt16LE(p+28), next = data+zip.readUInt32LE(p+18);
        assert.equal(crc32(zip.subarray(data,next)),zip.readUInt32LE(p+14),name);
        assert.ok(!files.has(name),'duplicate ZIP entry: '+name);
        files.set(name,zip.toString('utf8',data,next));
        p = next;
    }
    assert.equal(zip.readUInt32LE(p),0x02014b50);
    assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
    assert.equal(zip.readUInt16LE(zip.length-12),files.size);
    return files;
}

function checkAdsorption(assert, files) {
    const manifest = JSON.parse(files.get('manifest.json'));
    assert.equal(manifest.adsorbate,'CO');
    assert.equal(manifest.surfaceAtoms,4);
    assert.deepEqual(new Set(manifest.models.map(m => m.sites[0].kind)),new Set(['top','bridge','hollow']));
    assert.equal(new Set(manifest.models.map(m => m.file)).size,manifest.models.length);
    for (const model of manifest.models) {
        assert.match(model.file,/^\d+-(top|bridge|hollow)\/POSCAR$/);
        const lines = files.get(model.file).trimEnd().split(/\r?\n/);
        assert.equal(Number(lines[1]),1);
        assert.match(lines[5].trim(),/^Cu\s+C\s+O$/);
        assert.match(lines[6].trim(),/^8\s+1\s+1$/);
        const mode = /^s/i.test(lines[7].trim()) ? 8 : 7;
        assert.match(lines[mode].trim(),/^(Cartesian|Direct)$/i);
        const rows = lines.slice(mode+1).map(line => line.trim().split(/\s+/).slice(0,3).map(Number));
        assert.equal(rows.length,10);
        const z = rows.map(r => r[2] * (/^d/i.test(lines[mode].trim()) ? 18 : 1));
        assert.ok(Math.abs(z[8]-7-1.85)<1e-5 && z[9]>z[8]+1 && z[9]<z[8]+1.3,model.file);
    }
}

module.exports = async function modeling({fs,path,assert,cdp,click,open,wait,button,clickText,set,screenshot,demo,f}) {
    const call = (fn,...args) => cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const seen = selector => wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')?.offsetWidth');
    const disabled = selector => call(s => document.querySelector(s).matches(':disabled'),selector);
    const count = n => wait(n+' atoms in working copy','document.querySelector(".swb-frame-label")?.textContent.match(/(\\d+) 个原子/)?.[1]==="'+n+'"');
    const setField = (selector,value) => call((s,v) => {
        const field = document.querySelector(s);
        if (!field?.offsetWidth || field.matches(':disabled')) throw Error('Unavailable field: '+s);
        field.value = String(v);
        for (const type of ['input','change']) field.dispatchEvent(new Event(type,{bubbles:true}));
    },selector,value);
    const change = (scope,name,value) => setField(scope+' [name='+name+']',value);
    const noPendingEdit = () => cdp.eval('document.querySelector(".swb-edit-review").hidden');
    const upload = (selector,name,text) => call((s,file,data) => {
        const input = document.querySelector(s);
        if (input.matches(':disabled')) throw Error('Disabled local input: '+s);
        const dt = new DataTransfer();
        dt.items.add(new File([data],file));
        input.files = dt.files;
        for (const type of ['input','change']) input.dispatchEvent(new Event(type,{bubbles:true}));
    },selector,name,text);
    const task = async (tab,key) => {
        await clickText('.swb [role=tab]',tab);
        if (key==='compare') await click('.swb-section-choice[data-section=compare]');
        const option = '.swb-task-option[data-work-tool='+key+']';
        await seen(option);
        await click(option);
        await seen('[data-work-panel='+key+'].is-current-task[open]');
    };
    const exit = async () => {
        await button('关闭工作台');
        await seen('.local-name[title="Cu.vasp"]');
        await wait('all workers released','fixture.activeWorkers===0');
    };
    const extxyz = async () => {
        const before = await cdp.eval('fixture.saves.length');
        await task('导出','frame');
        await set('格式','extxyz','.swb-export');
        await clickText('.swb-export button','导出');
        if (await cdp.eval('!document.querySelector(".swb-export .swb-review").hidden')) await button('接受警告并导出');
        await wait('workbench saved a new file','fixture.saves.length==='+String(before+1));
        return cdp.eval('fixture.saves.at(-1).text');
    };
    assert.match(path.basename(path.dirname(demo)),/^workbench-local-/);
    const start = f.calls.length, reference = path.join(demo,'reference');
    const sources = {'Cu.vasp':slab('Cu',5),'Si.vasp':silicon([9.9,4])};
    for (const [name,text] of Object.entries(sources)) await fs.writeFile(path.join(reference,name),text,{flag:'wx'});
    sources['SrTiO3.vasp'] = await fs.readFile(path.join(reference,'SrTiO3.vasp'),'utf8');
    const before = (await fs.readdir(reference)).sort();
    const privateData = /workbench-local-|Simulation files|private-partner|private-sites|demo\.example\.invalid|\/fixture\//i;
    await open('reference');
    await seen('.local-name[title="Cu.vasp"]');
    await open('Cu.vasp');
    await count(8);

    // Capture the binary delivered by the real save path before the fixture's
    // default UTF-8 decoding, which cannot preserve a ZIP's CRC or byte offsets.
    await call(() => {
        const save = window.rdtNative.saveCp2kArchive;
        window.rdtNative.saveCp2kArchive = async (name,bytes,kind) => {
            fixture.modelZip = {kind,bytes:Array.from(new Uint8Array(bytes))};
            return save(name,bytes,kind);
        };
    });
    const saveZip = async (selector,expectedKind) => {
        const count = await cdp.eval('fixture.archives.length');
        await click(selector);
        await wait(expectedKind+' ZIP','fixture.archives.length==='+String(count+1));
        const {kind,bytes} = await cdp.eval('fixture.modelZip');
        assert.equal(kind,expectedKind);
        assert.doesNotMatch(await cdp.eval('fixture.archives.at(-1).text'),privateData);
        return storedArchive(assert,bytes);
    };
    const ads = '.swb-adsorption';
    await task('编辑','adsorption');
    await seen(ads+' [type=submit]:enabled');
    await change(ads,'site','top');
    await change(ads,'height',0.1);
    await click(ads+' [type=submit]');
    await seen(ads+' [name=candidate]');
    assert.ok(await disabled(ads+' [data-action=preview-adsorption]'));
    assert.ok(await disabled(ads+' [data-action=export-adsorption]'));
    assert.ok(await noPendingEdit(),'a short contact cannot be applied');
    await change(ads,'height',1.85);
    await change(ads,'site','all');
    await click(ads+' [type=submit]');
    await seen(ads+' [data-action=export-adsorption]:enabled');
    await seen('.swb-edit-review:not([hidden])');
    await count(8);
    assert.equal(await cdp.eval('fixture.archives.length'),0);
    await screenshot('modeling-adsorption',ads+' [name=candidate]',true);
    const checkSave=require('./modeling-save-receipts.cjs');
    await checkSave(cdp,ads,'[data-action=export-adsorption]');
    checkAdsorption(assert,await saveZip(ads+' [data-action=export-adsorption]','adsorption'));
    assert.equal(await cdp.eval('fixture.archives.at(-1).name'),'CO-adsorption.zip');
    await button('应用修改');
    await count(10);
    assert.ok(await disabled(ads+' [data-action=export-adsorption]'),'cannot archive stale candidates after applying a model');
    await button('撤销');
    await count(8);
    const original = await extxyz();
    assert.equal(original.split('\n')[0],'8');
    assert.equal((original.match(/^Cu\s/gm) || []).length,8);

    // A periodic POSCAR does not imply that the user has verified two slabs.
    // Require explicit confirmation, then check the exported Cu/Ni geometry.
    const iface = '.swb-interface-match', search = iface+' [data-action=search]';
    await task('编辑','interface-match');
    await upload(iface+' input[type=file]','private-partner.vasp',slab('Ni',5.05));
    await seen(iface+' [name=confirmSlabs]:enabled');
    assert.ok(await disabled(search),'search blocked until slab confirmation');
    await click(iface+' [name=confirmSlabs]');
    await seen(search+':enabled');
    const assemble = iface+' [data-action=assemble]';
    await change(iface,'maxAtoms',15);
    await click(search);
    assert.ok(await disabled(assemble),'no bilayer fits a 15-atom budget');
    await change(iface,'maxAtoms',2000);
    await click(search);
    await seen(assemble+':enabled');
    await click(assemble);
    await seen('.swb-edit-review:not([hidden])');
    await change(iface,'gap',0);
    assert.ok(await noPendingEdit(),'a geometry change invalidates the previous assembly');
    await click(assemble);
    assert.ok(await noPendingEdit(),'overlapping layers cannot be applied');
    assert.match(await cdp.eval('document.querySelector(".swb-interface-match [data-role=interface-status]").textContent'),/0\.5/);
    await change(iface,'gap',2.5);
    await click(assemble);
    await seen('.swb-edit-review:not([hidden])');
    await count(8);
    await screenshot('modeling-interface',iface+' [name=candidate]',true);
    await button('应用修改');
    await count(16);
    const combined = await extxyz();
    assert.doesNotMatch(combined,privateData);
    const [n,header,...atoms] = combined.trimEnd().split(/\r?\n/);
    assert.equal(Number(n),16);
    assert.match(header,/pbc="T T F"/);
    const lattice = header.match(/Lattice="([^"]+)"/)[1].split(/\s+/).map(Number);
    assert.deepEqual([0,3,6].map(i => Math.hypot(...lattice.slice(i,i+3))),[5,5,21.5]);
    const positions = atoms.map(row => row.trim().split(/\s+/));
    const z = element => positions.filter(row => row[0]===element).map(row => Number(row[3]));
    assert.equal(z('Cu').length,8);
    assert.equal(z('Ni').length,8);
    assert.ok(Math.abs(Math.min(...z('Ni'))-Math.max(...z('Cu'))-2.5)<1e-5);
    assert.equal(new Set(positions.map(row => row[4])).size,16,'atom IDs stay unique');
    await button('撤销');
    await count(8);
    assert.equal(await extxyz(),original,'undo restores the complete Cu slab');
    await exit();

    // Unrelated files with reordered atoms, including a cross-boundary pair.
    await open('Si.vasp');
    await count(2);
    await task('分析','compare');
    await button('打开结构对比');
    const dialog = '.swb-compare-dialog[open]';
    await seen(dialog);
    await set('B 来源','local',dialog);
    const second = x => upload(dialog+' input[type=file]','private-sites.vasp',silicon(x));
    await second([4.2,0.1]);
    await click(dialog+' [data-match=enabled]');
    await button('载入对比');
    await seen(dialog+' [data-match=summary][data-matched="2"]');
    await screenshot('modeling-correspondence',dialog,true);
    const exportDat = async () => {
        const saves = await cdp.eval('fixture.saves.length');
        await button('导出位移表 DAT');
        await wait('correspondence DAT','fixture.saves.length==='+String(saves+1));
        const dat = await cdp.eval('fixture.saves.at(-1).text');
        assert.doesNotMatch(dat,privateData);
        return dat;
    };
    const dat = await exportDat();
    const pairs = dat.split(/\r?\n/).filter(line => /^\d+\t/.test(line)).map(line => line.split('\t'));
    assert.deepEqual(pairs.map(row => [+row[0],+row[2]]).sort(),[[1,2],[2,1]]);
    for (const row of pairs) {
        assert.equal(row[4],'Si');
        assert.deepEqual(row.slice(9,12).map(Number),[row[0]==='1' ? 1 : 0,0,0]);
        assert.ok(Math.abs(+row[5]-0.2)<1e-6 && Math.abs(+row[8]-0.2)<1e-6,'minimum image displacement');
    }

    // Same file name, new bytes. No cached pairing and no arbitrary tie-break
    // when two candidates are the same distance from the first source atom.
    await second([0.2,9.6]);
    assert.ok(await cdp.eval('[...document.querySelectorAll(".swb-compare-data button")].find(b=>b.textContent==="导出位移表 DAT").disabled'),'changing the partner immediately invalidates DAT');
    await button('载入对比');
    await seen(dialog+' [data-match=summary][data-matched="0"][data-ambiguous-a="1"][data-ambiguous-b="2"][data-unmatched-a="1"]');
    await click(dialog+' [data-match=issues] > summary');
    await seen(dialog+' [data-match=issues][open] p');
    const excluded = await exportDat();
    assert.doesNotMatch(excluded,/^\d+\t/m,'ambiguous pairs never become displacements');
    assert.match(excluded,/#\tA\t1\tSi\tambiguous\ttie/);
    assert.match(excluded,/#\tA\t2\tSi\tunmatched\toutside/);
    assert.equal(await cdp.eval('document.querySelectorAll(".swb-compare-table tbody tr").length'),0);
    await button('关闭结构对比');
    await exit();

    // The three O sites of the launcher's cubic SrTiO3 fixture are one orbit.
    // A single vacancy removes one representative, not the entire orbit.
    const defects = '.swb-defects';
    await open('SrTiO3.vasp');
    await count(5);
    const pristine = await extxyz();
    await task('编辑','defects');
    await change(defects,'host','O');
    await click(defects+' [type=submit]');
    await seen(defects+' [data-action=export-defects]:enabled');
    await seen('.swb-edit-review:not([hidden])');
    assert.equal(await cdp.eval('document.querySelector(".swb-defects [name=candidate]").length'),1);
    await change(defects,'format','poscar');
    await screenshot('modeling-defects',defects+' [name=candidate]',true);
    await checkSave(cdp,defects,'[data-action=export-defects]');
    const vacancy = await saveZip(defects+' [data-action=export-defects]','defect');
    const manifest = JSON.parse(vacancy.get('manifest.json'));
    assert.equal(manifest.symmetry.number,221);
    assert.equal(manifest.kind,'vacancy');
    assert.equal(manifest.host,'O');
    assert.equal(manifest.models.length,1);
    const [model] = manifest.models;
    assert.equal(model.multiplicity,3);
    assert.deepEqual(model.equivalentIds,[3,4,5]);
    assert.deepEqual(model.outputAtomIds,[1,2,4,5]);
    assert.match(vacancy.get(model.file),/^Sr\s+Ti\s+O\s*\n\s*1\s+1\s+2\s*$/m);
    await button('应用修改');
    await count(4);
    await button('撤销');
    await count(5);
    assert.equal(await extxyz(),pristine,'vacancy undo restores the original atoms');
    await task('编辑','defects');
    await change(defects,'kind','substitution');
    await change(defects,'host','Ti');
    await change(defects,'dopant','Zr');
    await click(defects+' [type=submit]');
    await seen('.swb-edit-review:not([hidden])');
    await button('应用修改');
    assert.equal(await extxyz(),pristine.replace(/^Ti\s/m,'Zr '),'substitution only changes the selected element');
    await button('撤销');
    await exit();

    // NEB: naive row order puts both Si atoms at the same periodic position
    // in image 03. Auto-pairing reverses B and takes a short boundary crossing.
    await click('#localStructureTools');await click('#localVaspNeb');
    const neb = key => '.rs-neb-builder[open] [data-rs=neb-'+key+']';
    await seen(neb('initial'));
    await upload(neb('initial'),'private-sites-A.vasp',sources['Si.vasp']);
    await upload(neb('final'),'private-sites-B.vasp',silicon([4.2,0.1]));
    await click(neb('preview'));
    await seen(neb('status')+'.rs-problem');
    assert.ok(await disabled(neb('confirm')) && await disabled(neb('export')));
    await setField(neb('method'),'auto');
    await click(neb('preview'));
    await seen(neb('confirm')+':enabled');
    assert.ok(await disabled(neb('export')),'path requires confirmation');
    await setField(neb('image'),3);
    assert.match(await call(s => document.querySelector(s).textContent,neb('image-note')),/03\s*\/\s*6/);
    await screenshot('modeling-neb','.rs-neb-builder',true);
    await click(neb('confirm'));
    const pathFiles = await saveZip(neb('export'),'neb');
    assert.deepEqual([...pathFiles.keys()].sort(),[...Array.from({length:7},(_,i) => '0'+i+'/POSCAR'),'PATH.json','README.txt']);
    const plan = JSON.parse(pathFiles.get('PATH.json'));
    assert.equal(plan.images,5);
    assert.deepEqual(plan.atoms.map(row => row.final),[2,1]);
    assert.deepEqual(plan.atoms[0].shift,[1,0,0]);
    const middle = pathFiles.get('03/POSCAR').trim().split(/\r?\n/);
    assert.equal(middle[7],'Direct');
    assert.deepEqual(middle.slice(8).map(line => parseFloat(line)),[1,0.41]);
    await setField(neb('count'),4);
    assert.ok(await disabled(neb('export')),'changed image count cannot use the confirmed path');
    await click('.rs-neb-builder [data-rs=close]');

    // A signed mode must never be converted to a real frequency silently.
    await click('#localResultsTools');await click('#localVaspThermal');
    const thermal = key => '.rs-thermal[open] [data-rs=thermal-'+key+']';
    await seen(thermal('source'));
    const frequencies = async text => {
        await setField(thermal('source'),text);
        await click(thermal('parse'));
        await click(thermal('calc'));
    };
    await frequencies('300 450 -40');
    await seen(thermal('status')+'.rs-problem');
    assert.ok(await disabled(thermal('save')));
    await frequencies('300 450 900');
    await seen(thermal('output'));
    await screenshot('modeling-thermal','.rs-thermal',true);
    await click(thermal('save'));
    await wait('local thermal DAT','fixture.saves.at(-1).name==="vasp-thermal.dat"');
    const report = await cdp.eval('fixture.saves.at(-1).text');
    assert.doesNotMatch(report,privateData);
    assert.match(report,/Modes used=3\/3/);
    const quantity = name => Number(report.match(new RegExp('# '+name+'_eV = (\\S+)'))[1]);
    assert.ok(Math.abs(quantity('ZPE') - 0.5*1650*1.239841984e-4)<1e-9);
    assert.ok(Math.abs(quantity('G_corr') - (quantity('H_corr')-quantity('TS')))<1e-9);
    await setField(thermal('temperature'),320);
    assert.ok(await disabled(thermal('save')),'changed settings invalidate thermal report');
    await click('.rs-thermal [data-rs=close]');

    assert.deepEqual((await fs.readdir(reference)).sort(),before);
    for (const [name,text] of Object.entries(sources)) assert.equal(await fs.readFile(path.join(reference,name),'utf8'),text);
    const calls = f.calls.slice(start);
    assert.doesNotMatch(JSON.stringify(calls),privateData);
    assert.deepEqual(calls.filter(c => c.args?.server || /^structure/.test(c.action)),[]);
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS modeling: CO site ZIP, Cu/Ni interface, reversible edits, private periodic correspondence, ambiguous pairs, vacancies and substitutions, NEB path ZIP and thermal DAT.');
};
