// Hand-computable thermo records, not solver output or a physical validation.
const log = '/fixture/log.lammps';
const dump='/fixture/dump.pressure';
const trajectory=[0,1,2,3,4].map(i=>[
    ...(i===0 ? ['ITEM: UNITS','metal'] : []),'ITEM: TIME',i*0.5,'ITEM: TIMESTEP',i,
    'ITEM: NUMBER OF ATOMS',2,'ITEM: BOX BOUNDS pp pp pp','0 8','0 8','0 8',
    'ITEM: ATOMS id type element x y z','1 1 Si '+(i+1)+' 1 1','2 2 O 4 4 4',''
].join('\n')).join('');
const rows = [
    'LAMMPS (2 Aug 2023)','units metal','run 4',
    'Step Time Press Pxx Pyy Pzz Pxy Pxz Pyz',
    '0 0 4 2 4 6 8 10 12','1 0.5 1 2 4 6 8 10 12','2 1 11 2 4 6 8 10 12',
    '3 1.5 4 nan 4 6 8 10 12','4 2 NaN 2 4 6 8 10 12',
    'Loop time of 0.1 on 1 procs for 4 steps with 2 atoms',
    'dimension 2','run 1','Step Pyy Press Pxx','0 4 4 2','1 4 3 2',
    'Loop time of 0.1 on 1 procs for 1 steps with 2 atoms',
    'clear','dimension 3','run 0','Step Press Pxx Pyy Pzz','0 4 2 4 6',
    'Loop time of 0.1 on 1 procs for 0 steps with 2 atoms',
    'units real','run 0','Step Press Pxx Pyy','0 4 2 4',
    'Loop time of 0.1 on 1 procs for 0 steps with 2 atoms',
    'run 0','Step Press Pxx Pxx Pyy Pzz','0 4 2 3 4 6',
    'Loop time of 0.1 on 1 procs for 0 steps with 2 atoms',
    'clear','units metal','run 4','Step Temp Press','0 298 0'
];

module.exports = async ({cdp,f,wait,nav,assert,click,clickText,listing,saves,files,screenshot}) => {
    const q = JSON.stringify;
    const selector = name => '[data-la="'+name+'"]';
    const el = name => 'document.querySelector('+q(selector(name))+')';
    const text = name => cdp.eval(el(name)+'.textContent');
    const change = (name,value)=>cdp.eval('(()=>{const n='+el(name)+';n.value='+q(String(value))+
        ';n.dispatchEvent(new Event("change",{bubbles:true}));})()');
    const pressEnter = async name=>{
        await cdp.eval(el(name)+'.focus()');
        assert.ok(await cdp.eval('document.activeElement==='+el(name)));
        for (const type of ['keyDown','keyUp']) {
            await cdp.send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':''});
        }
    };
    const checkPoint = async (press,mean,diff)=>{
        assert.deepEqual(await Promise.all(['press','mean','diff'].map(k=>text('pressure-'+k))),[press,mean,diff]);
    };
    const escapeTo = async name=>{
        for (const type of ['keyDown','keyUp']) {
            await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        }
        await wait('Esc returns to '+name,'document.activeElement==='+el(name)+' && !document.querySelector(".la-raw-details").open');
    };
    const readReport = async (kind='pressure') => {
        const n=(await saves()).length;
        await click(selector(kind+'-export'));
        await wait('separate '+kind+' save','window.fixture.saves.length==='+String(n+1));
        const file=(await saves()).at(-1);
        assert.match(file.name,kind==='principal' ? /^log\.lammps-segment-\d+-principal-pressure\.dat$/ :
            /^log\.lammps-segment-\d+-pressure\.dat$/);
        assert.ok(!file.text.includes('/fixture/'));
        const lines=file.text.trimEnd().split('\n');
        const cols=lines.find(line=>line.startsWith('# columns: ')).slice(11).split('\t');
        const records=lines.filter(line=>!line.startsWith('#')).map(line=>{
            const fields=line.split('\t');
            assert.equal(fields.length,cols.length);
            return Object.fromEntries(cols.map((c,i)=>[c,fields[i]]));
        });
        return {records,text:file.text};
    };
    // Reopen the exact writer payload, retaining the current LAMMPS selection.
    const reopenPressure=async(expected,choose=false)=>{
        const actual=await cdp.eval('(async()=>{'+
            'const {showNumericTable}=await import("/structure/figure-studio.mjs");'+
            'const {text,name}=window.fixture.saves.at(-1);'+
            'try{showNumericTable(document,name,{text},()=>{});return "ok";}catch(e){return e.message;}})()');
        if(expected===null){
            assert.match(actual,/没有可绘制的压力值.*reason/);
            return;
        }
        assert.equal(actual,'ok');
        await checkStudio(expected,choose);
        await click('.rs-studio [data-rs=close]');
        await wait('return to LAMMPS','!document.querySelector(".rs-studio")');
    };
    const checkStudio=async(expected,choose)=>{
        await wait('pressure table figure ready','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
        const fields=()=>cdp.eval('[...document.querySelectorAll(".rs-studio [data-rs=series-name]")].map(n=>n.value)');
        const actualNames=await fields();
        assert.deepEqual(actualNames.slice(0,expected.length),expected);
        assert(!actualNames.some(name=>/reason|source_line|source_end_line/.test(name)));
        assert.equal(await cdp.eval('document.querySelector(".rs-studio [data-rs=table-axis]").value'),'3');
        if(choose){
            await click('.rs-studio [data-rs=table-columns] summary');
            await click('.rs-studio [data-rs=table-choose]');
            await wait('pressure channel picker','!!document.querySelector(".rs-plot-select[open]")');
            const labels=await cdp.eval('[...document.querySelectorAll(".rs-pick-item")].map(n=>n.title)');
            assert.deepEqual(labels.slice(0,3),['Press','mean','delta']);
            assert(!labels.some(s=>s==='reason'||s.startsWith('source_')));
            await click('.rs-pick-item[title="delta"]');
            await click('.rs-plot-select [data-rs=pick-apply]');
            await wait('pressure change applied','!document.querySelector(".rs-plot-select")');
            assert.deepEqual(await fields(),['Press (bar)','delta (bar)']);
        }
    };
    const directPressure=async(kind,expected,save=false)=>{
        const target=kind+'-plot';
        const snapshot=()=>cdp.eval('['+el('segment')+'.value,'+el('record')+'.value,'+el(kind+'-feedback')+'.textContent]');
        const before=await snapshot(),n=(await saves()).length;
        assert.equal(await cdp.eval(el(target)+'.disabled'),false);
        await pressEnter(target);
        await checkStudio(expected,kind==='pressure');
        assert.equal((await saves()).length,n,'direct plot must not save an intermediate file');
        if(save){
            await cdp.eval('(()=>{const select=document.querySelector(".rs-studio [data-rs=format]");'+
                'select.value="svg";select.dispatchEvent(new Event("change",{bubbles:true}));})()');
            await wait('direct SVG ready','!document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
            await click('.rs-studio [data-rs=save-figure]');
            await wait('direct SVG saved','window.fixture.saves.length==='+String(n+1));
            const svg=(await saves()).at(-1);
            assert.match(svg.name,/\.svg$/);
            assert.match(svg.text,/Press \(bar\)/);
            assert.match(svg.text,/delta \(bar\)/);
            assert.doesNotMatch(svg.text,/source_line|non-finite|\/fixture\//);
        }
        for(const type of ['keyDown','keyUp'])
            await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await wait('return to pressure plot button','!document.querySelector(".rs-studio") && document.activeElement==='+el(target));
        assert.deepEqual(await snapshot(),before);
    };
    const exportState=async()=>{
        const names=['export','export-provenance','pressure-export','principal-export','equilibration'];
        return cdp.eval('['+names.map(name=>el(name)+'?.disabled ?? true').join(',')+
            ',document.querySelector(".lammps-analysis .rs-studio-open")?.disabled ?? true]');
    };
    const checkProvenance=async(count,line)=>{
        const n=(await saves()).length;
        await click(selector('export-provenance'));
        await wait('standalone provenance saved','window.fixture.saves.length==='+String(n+1));
        const file=(await saves()).at(-1);
        assert.match(file.name,/-provenance\.json$/);
        assert.ok(!file.text.includes('/fixture/'));
        const data=JSON.parse(file.text);
        assert.equal(data.source.sizeBytes,Buffer.byteLength(files.get(log)));
        assert.equal(data.selection.rowCount,count);
        assert.equal(data.selection.firstLine,line);
    };
    await wait('isolated homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');
    await wait('fixture chosen','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');
    await listing();
    await clickText('#fileList .open .fileName','log.lammps');
    await wait('all six segments',el('segment')+'?.options.length===6');
    const originalAxis=await cdp.eval(el('x-axis')+'.value');
    await change('x-axis','time');
    await click('.lammps-analysis .rs-studio-open');
    await wait('metal time plot','!!document.querySelector(".rs-studio [data-rs=units]")');
    await cdp.eval('(()=>{'+
        'const source=document.querySelector(".rs-studio [data-rs=import-file]"),dt=new DataTransfer();'+
        'document.querySelector(".rs-studio [data-rs=units]").click();'+
        'dt.items.add(new File(["# units: fs,bar\\nTime,Reference\\n0,4\\n500,1"],"reference.csv"));'+
        'source.files=dt.files;source.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await wait('metal source in ps with fs overlay','!!document.querySelector(".rs-studio [data-rs=x-unit-review]")');
    assert.match(await cdp.eval('document.querySelector(".rs-studio [data-rs=x-unit-review]").textContent'),/ps \/ fs/);
    await click('.rs-studio [data-rs=close]');
    await wait('original pressure segment intact','!document.querySelector(".rs-studio")');
    await change('x-axis',originalAxis);
    console.log('PASS direct LAMMPS metal time plot retains ps when comparing an fs overlay');
    await checkPoint('4','—','—');
    assert.equal(await cdp.eval(el('pressure-dimension')+'.value'),'');
    assert.equal(await cdp.eval(el('pressure-max')+'.disabled'),true);
    const unknown=await readReport();
    assert.equal(unknown.records[0].reason,'dimension-required');
    assert.equal(unknown.records[0].delta,'NaN');
    assert.ok(await cdp.eval('Boolean('+el('principal-counts')+')'),'principal pressure summary is present');
    assert.match(await text('principal-counts'),/0\/5/);
    assert.match(await text('principal-reason'),/请选择此段的维数/);
    const noDim=await readReport('principal');
    assert.equal(noDim.records[0].reason,'dimension-required');
    assert.equal(noDim.records[0].span,'NaN');
    await reopenPressure(null);
    assert.equal(await cdp.eval(el('principal-plot')+'.disabled'),true);
    assert.equal(await cdp.eval(el('pressure-plot')+'.disabled'),false);
    await change('pressure-dimension',2);
    assert.match(await text('principal-counts'),/4\/5.*bar/);
    assert.ok(Math.abs(Number(await text('principal-span'))-2*Math.sqrt(65))<1e-7);
    assert.ok(!await cdp.eval('Boolean('+el('principal-p3')+')'));
    const plane=await readReport('principal');
    assert.match(plane.text,/dimension = 2D \(manual\).*unit style = metal/);
    assert.ok(!('P3' in plane.records[0]));
    assert.ok(Math.abs(Number(plane.records[0].P1)-(3-Math.sqrt(65)))<1e-12);
    await reopenPressure(['P1 (bar)','P2 (bar)','span (bar)']);
    await directPressure('principal',['P1 (bar)','P2 (bar)','span (bar)']);
    await checkPoint('4','3','-1');
    // Change dimension before the lazy plot module settles. Never display
    // the 2D data as a graph for the now selected 3D calculation.
    const switchDuringPlot=async(name,value)=>cdp.eval('(async()=>{const target='+el('principal-plot')+';'+
        'const opening=target.onclick(), busy=target.getAttribute("aria-busy");'+
        'const field='+el(name)+';field.value='+q(String(value))+';field.dispatchEvent(new Event("change",{bubbles:true}));'+
        'await opening;return [busy,!!document.querySelector(".rs-studio"),target.hasAttribute("aria-busy")];})()');
    assert.deepEqual(await switchDuringPlot('pressure-dimension',3),['true',false,false]);
    await checkPoint('4','4','0');
    assert.match(await text('pressure-counts'),/4\/5.*3\/5/);
    assert.match(await text('pressure-coverage-pxx'),/Pxx 4\/5/);
    assert.match(await text('pressure-coverage-pyz'),/Pyz 5\/5/);
    await change('record',4);
    await checkPoint('4','—','—');
    assert.equal(await text('principal-span'),'—');
    assert.match(await text('principal-reason'),/非有限/);
    await change('record',5);
    assert.notEqual(await text('principal-span'),'—','Press is optional');
    assert.equal(await text('principal-reason'),'');
    const axes=await readReport('principal');
    assert.match(axes.text,/# source = log\.lammps.*segment = 1/);
    assert.match(axes.text,/# units: .*bar\tbar\tbar\tbar/);
    assert.deepEqual(axes.records.map(r=>[r.record_index,r.source_line,r.source_end_line,r.Step,r.Time,r.reason]),[
        ['1','5','5','0','0','ok'],['2','6','6','1','0.5','ok'],['3','7','7','2','1','ok'],
        ['4','8','8','3','1.5','non-finite'],['5','9','9','4','2','ok']
    ]);
    assert.equal(axes.records[3].P3,'NaN');
    assert.equal(axes.records[4].span,axes.records[0].span);
    await reopenPressure(['P1 (bar)','P2 (bar)','P3 (bar)','span (bar)']);
    await checkPoint('—','4','—');
    await change('record',2);
    await checkPoint('1','4','+3');
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await pressEnter('pressure-details');
    await wait('pressure method expanded',el('pressure-details')+'.parentElement.open');
    await escapeTo('pressure-details');
    assert.equal(await cdp.eval(el('pressure-details')+'.parentElement.open'),false);
    await pressEnter('principal-line');
    await wait('current tensor source',el('source-lines')+'.textContent.includes("6  1 0.5 1 2 4 6")');
    await escapeTo('principal-line');
    await pressEnter('principal-max');
    await wait('first maximum span',el('source-lines')+'.textContent.includes("5  0 0 4 2 4 6")');
    await escapeTo('principal-max');
    await pressEnter('pressure-max');
    await wait('maximum absolute delta focuses original line',el('source-lines')+
        '?.textContent.includes("7  2 1 11 2 4 6") && document.activeElement.matches(".la-raw-details > summary")');
    await checkPoint('11','4','-7');
    const report=await readReport();
    assert.match(report.text,/dimension = 3D \(manual\).*unit style = metal/);
    assert.deepEqual(report.records.map(r=>[r.source_line,r.mean,r.delta,r.reason]),[
        ['5','4','0','compared'],['6','4','3','compared'],['7','4','-7','compared'],
        ['8','NaN','NaN','non-finite'],['9','4','NaN','non-finite']
    ]);
    assert.equal(report.records[0].Pyz,'12');
    assert.equal(report.records[3].Pxx,'NaN');
    assert.equal(report.records[4].Press,'NaN');
    await reopenPressure(['Press (bar)'],true);
    await directPressure('pressure',['Press (bar)'],true);
    await click(selector('export'));
    await wait('original export retained','window.fixture.saves.at(-1)?.name==="log.lammps-segment-1.dat"');
    assert.doesNotMatch((await saves()).at(-1).text,/pressure check|delta/);

    const settle = ()=>cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    // The functional pass keeps the current window, with all data and language checks.
    const fixed=process.env.RDT_CURRENT_WINDOW_ONLY==='1';
    for (const [width,height] of fixed ? [[]] : [[390,640],[960,700],[1360,900]]) {
        if (!fixed) await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
        for (const lang of ['zh-CN','en']) for (const theme of ['light','dark']) {
            await cdp.eval('document.documentElement.dataset.theme='+q(theme)+';window.rdtLocale.setLanguage('+q(lang)+')');
            await settle();
            await checkPoint('11','4','-7');
            const panel=await text('pressure');
            assert.match(await text('notice'),lang==='en'?/Selected segment exported/:/已导出所选运行段/);
            assert.match(panel,lang==='en'?/Pressure check.*pass\/fail/:/压力核对.*仅供核对/);
            assert.match(panel,lang==='en'?/Principal pressures.*4\/5.*Max span/:/主压力.*4\/5.*最大极差/);
            if (lang==='en') assert.doesNotMatch(panel,/[\u4e00-\u9fff]/u);
            if(lang==='en'&&theme==='light'){
                assert.equal(await text('principal-plot'),'Plot');
                await directPressure('principal',['P1 (bar)','P2 (bar)','P3 (bar)','span (bar)']);
            }
            if (fixed) continue;
            const overflow=await cdp.eval('(()=>{const p='+el('pressure')+';p.scrollIntoView({block:"center"});'+
                'const r=p.getBoundingClientRect();return [r.left< -1,r.right>innerWidth+1,r.width===0,'+
                '[p,p.closest(".lammps-analysis"),...p.querySelectorAll("button:not([hidden]),select,.output-check-grid,.output-check-metrics")].find(n=>n.scrollWidth>n.clientWidth+1)?.outerHTML?.slice(0,160)||""];})()');
            await screenshot('pressure-'+width+'-'+lang+'-'+theme,selector('pressure'));
            assert.deepEqual(overflow,[false,false,false,''],[width,lang,theme,JSON.stringify(overflow)].join(' '));
        }
    }
    await cdp.eval('document.documentElement.dataset.theme="light";window.rdtLocale.setLanguage("zh-CN")');
    await settle();
    assert.deepEqual(await switchDuringPlot('segment',1),['true',false,false]);
    await checkPoint('4','3','-1');
    assert.ok(!await cdp.eval('Boolean('+el('pressure-dimension')+')'));
    assert.match(await text('pressure-coverage-pzz'),/0\/2.*缺列/);
    assert.match(await text('principal-counts'),/0\/2/);
    assert.match(await text('principal-reason'),/缺列.*Pxy/);
    assert.equal(await cdp.eval(el('principal-plot')+'.disabled'),true);
    assert.equal(await cdp.eval(el('pressure-plot')+'.disabled'),false);
    assert.equal(await cdp.eval(el('principal-max')+'.disabled'),true);
    assert.equal(await text('principal-span'),'—');
    const noShear=await readReport('principal');
    assert.equal(noShear.records[0].reason,'missing-column');
    await reopenPressure(null);
    assert.match(noShear.text,/# Pxy: column unresolved; finite = 0\/2; missing-column/);
    const two=await readReport();
    assert.match(two.text,/dimension = 2D \(log\)/);
    assert.deepEqual(two.records.map(r=>[r.source_line,r.mean,r.delta]),[['14','3','-1'],['15','3','0']]);
    await change('segment',2);
    await checkPoint('4','—','—');
    assert.match(await text('pressure-reason'),/单位未知/);
    await click(selector('pressure-units'));
    assert.ok(await cdp.eval('document.activeElement==='+el('map-units')));
    await change('map-units','metal');
    await click(selector('apply-metadata'));
    await checkPoint('4','4','0');
    assert.match((await readReport()).text,/unit style = metal \(manual\)/);
    await change('segment',3);
    await checkPoint('4','—','—');
    assert.equal((await readReport()).records[0].reason,'missing-column');
    await change('segment',4);
    await checkPoint('4','—','—');
    assert.equal((await readReport()).records[0].reason,'duplicate-column');
    await change('segment',5);
    await click('.la-pressure-empty > summary');
    await wait('ordinary log diagnostics',el('pressure-coverage-pxx')+'?.textContent.includes("0/1")');
    assert.equal(await cdp.eval(el('pressure-dimension')+'.value'),'');
    await change('segment',0);
    await checkPoint('11','4','-7');
    assert.equal(await cdp.eval(el('pressure-dimension')+'.value'),'3');

    await checkProvenance(5,5);
    await screenshot('40-lammps',selector('pressure'),true);
    assert.notEqual(Buffer.byteLength(files.get(log)),Buffer.byteLength(files.get(dump)));
    await click(selector('choose-structure'));
    await wait('choose companion dump','!!document.querySelector("#lamFileName")');
    await cdp.eval('(()=>{const n=document.querySelector("#lamFileName");n.value="dump.pressure";n.dispatchEvent(new Event("input"));})()');
    await click('#lamFileOk');
    await wait('one trajectory segment',el('structure-segment')+'?.options.length===2');
    await change('structure-segment',0);
    await wait('selected pressure row has a matched frame',el('open-frame')+'?.disabled===false');
    await checkProvenance(5,5);
    const blocked=Array(6).fill(true);
    assert.deepEqual(await exportState(),blocked.map(()=>false));
    const cancelRead=async()=>{
        f.deferRead(log);
        try {
            await click(selector('reread-log'));
            await wait('full read can be canceled',el('cancel-read')+' && '+el('refresh-log')+'.disabled');
            await click(selector('cancel-read'));
        } finally {f.releaseRead();}
        await wait('cancellation releases read',el('notice')+'.textContent.includes("已取消读取") && !'+el('refresh-log')+'.disabled');
    };
    await cancelRead();
    assert.deepEqual(await exportState(),blocked.map(()=>false),'cancel keeps a good snapshot usable');
    await checkPoint('11','4','-7');
    files.set(log,rows.join('\n')+'\n1 299 3\n');
    f.deferRead(log);
    try {
        await click(selector('refresh-log'));
        await wait('log refresh pending',el('cancel-read')+' && '+el('refresh-log')+'.disabled');
        assert.deepEqual(await exportState(),blocked,'old log exports are still live during refresh');
    } finally {f.releaseRead();}
    await wait('new tail parsed',el('segment')+'?.options[5].textContent.includes("2 条记录") && !'+el('refresh-log')+'.disabled');
    await checkPoint('11','4','-7');
    await checkProvenance(5,5);
    assert.equal(await cdp.eval(el('structure-segment')+'?.value'),'0');
    files.set(log,rows.slice(0,6).join('\n')+'\n');
    await click(selector('refresh-log'));
    await wait('rewritten log formerly had same header',el('segment')+'?.options.length===1 && !'+el('refresh-log')+'.disabled');
    await checkPoint('4','—','—');
    assert.equal(await cdp.eval(el('pressure-dimension')+'.value'),'');
    await change('pressure-dimension',3);
    assert.match(await text('principal-counts'),/2\/2/);
    assert.equal((await readReport()).records.length,2);
    await checkProvenance(2,5);
    assert.equal(await cdp.eval('!!'+el('structure-segment')),false,'rewritten log releases old trajectory');

    // Canceled or failed native saves must not create a report or lock the legacy export.
    const before=(await saves()).length;
    await cdp.eval('window.fixture.saveOriginal=window.rdtNative.saveStructure;'+
        'window.rdtNative.saveStructure=async()=>({cancelled:true});true');
    try {
        await click(selector('pressure-export'));
        await wait('cancel acknowledged',el('pressure-feedback')+'.textContent.includes("取消")');
        await click(selector('principal-export'));
        await wait('principal cancel acknowledged',el('principal-feedback')+'.textContent.includes("取消")');
        await cdp.eval('window.rdtNative.saveStructure=async()=>({error:"fixture save failed"});true');
        await click(selector('pressure-export'));
        await wait('save error shown',el('pressure-feedback')+'.textContent.includes("fixture save failed")');
        await click(selector('principal-export'));
        await wait('principal save error',el('principal-feedback')+'.textContent.includes("fixture save failed")');
        assert.equal(await cdp.eval(el('principal-export')+'.disabled'),false);
        assert.equal((await saves()).length,before);
        assert.ok(await cdp.eval('!'+el('pressure-export')+'.disabled && !'+el('export')+'.disabled'));
        const receipts=[['export','notice'],['export-provenance','notice'],
            ['pressure-export','pressure-feedback'],['principal-export','principal-feedback']];
        const reply=async result=>cdp.eval('window.rdtNative.saveStructure=async()=>('+q(result)+');true');
        for (const [action,note] of receipts) {
            for (const [result,expected] of [
                [{downloadRequested:true,path:'suggested.dat'},/已请求下载/],
                [{},/未确认写入/],
                [{saved:false,path:'suggested.dat'},/保存失败/],
                [{canceled:true,path:'suggested.dat'},/取消/],
                [{path:'C:\\private\\renamed.dat'},/renamed\.dat/],
                [false,/取消/]
            ]) {
                await reply(result);
                await click(selector(action));
                await wait('ready after '+action,'!'+el(action)+'.disabled');
                const feedback=await text(note);
                assert.match(feedback,expected,action+' '+feedback);
                assert.doesNotMatch(feedback,/suggested|private/);
            }
        }
        const delayed=async action=>{
            await cdp.eval('window.rdtNative.saveStructure=()=>new Promise(r=>{window.fixture.resolveLogSave=r;});true');
            await click(selector(action));
            await wait('single export in flight',receipts.map(([n])=>el(n)+'.disabled').join('&&')+' && !!window.fixture.resolveLogSave');
        };
        const finish=async()=>{
            await cdp.eval('window.fixture.resolveLogSave({path:"/private/delayed.dat"});delete window.fixture.resolveLogSave;true');
            await wait('single export released','!'+el('export')+'.disabled');
        };
        await delayed('principal-export');
        await cdp.eval('window.rdtLocale.setLanguage("en")');
        await wait('pending save translated',el('principal-feedback')+'.textContent.includes("Exporting")');
        await finish();
        assert.match(await text('principal-feedback'),/Principal pressures.*delayed\.dat/);
        await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
        await wait('receipt translated',el('principal-feedback')+'.textContent.includes("主压力")');
        assert.doesNotMatch(await text('principal-feedback'),/private/);
        await delayed('export');
        await change('export-mode','all');
        await finish();
        assert.match(await text('notice'),/delayed\.dat.*未包含后续修改/);
        await change('export-mode','curve');
        assert.doesNotMatch(await text('notice'),/delayed\.dat/);
        await delayed('pressure-export');
        await change('pressure-dimension',2);
        await change('pressure-dimension',3);
        await finish();
        assert.equal(await text('pressure-feedback'),'','returning to 3D cannot revive a retired export');
        await delayed('export-provenance');
        files.set(log,rows.join('\n')+'\n');
        await click(selector('refresh-log'));
        await wait('six fresh segments after new log',el('segment')+'?.options.length===6 && !'+el('refresh-log')+'.disabled');
        await change('segment',1);
        await change('segment',0);
        await finish();
        assert.doesNotMatch(await text('notice'),/delayed\.dat|正在导出|已导出独立来源记录/);
        assert.equal((await saves()).length,before);
    } finally {
        await cdp.eval('window.rdtNative.saveStructure=window.fixture.saveOriginal;delete window.fixture.saveOriginal;');
    }
    // Max |Δ| is on the first row past the compact page; it is not a curve-envelope index.
    const paged=['LAMMPS (2 Aug 2023)','units real','dimension 3','run 4104','Step Press Pxx Pyy Pzz Pxy Pxz Pyz'];
    for (let i=0;i<4105;i++) paged.push(i+' '+(i===4096 ? '14 2 4 6 1' : '4 2 4 6 0')+' 0 0');
    const large=paged.join('\n')+'\n'+(' '.repeat(1023)+'\n').repeat(1200);
    files.set(log,large);
    await click(selector('refresh-log'));
    await wait('paged record count',el('record')+'?.max==="4105" && !'+el('refresh-log')+'.disabled');
    const chunks=()=>f.calls.filter(c=>c.action==='structureChunk' && c.args.path===log).length;
    const initial=chunks();
    await change('record',50);
    await change('record',1);
    assert.equal(chunks(),initial,'switching rows does not reread the log');
    await pressEnter('principal-max');
    await wait('paged principal source row',el('source-lines')+'.textContent.includes("4102  4096 14 2 4 6 1 0 0")');
    assert.equal(chunks()-initial,1,'source jump only fetches the requested page');
    await escapeTo('principal-max');
    const principal=await readReport('principal');
    assert.match(principal.text,/# units: .*atm\tatm\tatm\tatm/);
    assert.equal(principal.records.length,4105);
    await reopenPressure(['P1 (atm)','P2 (atm)','P3 (atm)','span (atm)']);
    const reads=chunks();
    await directPressure('principal',['P1 (atm)','P2 (atm)','P3 (atm)','span (atm)']);
    assert.equal(chunks(),reads,'plot the current run without rereading source pages');
    const peak=principal.records[4096];
    assert.equal(peak.source_line,'4102');
    for (const [key,x] of Object.entries({P1:3-Math.SQRT2,P2:3+Math.SQRT2,P3:6,span:3+Math.SQRT2})) {
        assert.ok(Math.abs(Number(peak[key])-x)<1e-12,key);
        assert.ok(Math.abs(Number(await text('principal-'+key.toLowerCase()))-x)<1e-7,key);
    }
    await click(selector('pressure-max'));
    await wait('paged source row',el('source-lines')+'.textContent.includes("4102  4096 14 2 4 6")');
    await checkPoint('14','4','-10');
    const pagedReport=await readReport();
    assert.equal(pagedReport.records.length,4105);
    assert.equal(pagedReport.records[4096].source_line,'4102');
    assert.equal(pagedReport.records[4096].delta,'-10');
    assert.match(pagedReport.text,/unit style = real/);
    await checkProvenance(4105,6);
    files.set(log,'binary\0\n');
    await click(selector('refresh-log'));
    await wait('invalidated results after read error',el('pressure-stale')+' && !'+el('refresh-log')+'.disabled');
    assert.ok(!await cdp.eval('Boolean('+el('principal-plot')+' || '+el('pressure-plot')+')'));
    assert.ok(!await cdp.eval('Boolean('+el('principal-export')+' || '+el('principal-span')+' || '+el('pressure-export')+')'));
    assert.deepEqual(await exportState(),blocked,'an invalid log must not leave old export routes live');
    await click('.la-raw-details > summary');
    await wait('no obsolete source page',el('source-lines')+'?.textContent.includes("重新读取")');
    await cancelRead();
    assert.deepEqual(await exportState(),blocked,'canceling a retry must not revive stale results');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('stale warning remains visible after language change',el('pressure-stale')+'?.textContent.includes("last snapshot")');
    assert.deepEqual(await exportState(),blocked);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    files.set(log,rows.slice(0,6).join('\n')+'\n');
    await click(selector('refresh-log'));
    await wait('available after retry',el('principal-counts')+'?.textContent.includes("0/2") && !'+el('refresh-log')+'.disabled');
    await change('pressure-dimension',3);
    assert.match(await text('principal-counts'),/2\/2/);
    files.set(log,rows.slice(0,9).join('\n')+'\n');
    await click(selector('refresh-log'));
    await wait('principal valid count after append',el('principal-counts')+'?.textContent.includes("4/5") && !'+el('refresh-log')+'.disabled');
    assert.deepEqual(await exportState(),blocked.map(()=>false));
    await checkProvenance(5,5);
    console.log('PASS saved LAMMPS pressure reports in plot studio, 2D/3D, unit labels, invalid tensors and pressure selection');
    console.log('LAMMPS principal pressures: signed 2D/3D, missing shear, DAT, Esc, >1 MiB page reads, read error/retry and append passed.');
    console.log('PASS pressure chart shortcuts, measured steps, direct SVG, missing shear, keyboard focus and paged data');
    console.log('LAMMPS pressure: hand fixtures, 6 runs, '+(fixed?'current window only':'12 layouts')+', keyboard source, DAT round-trip, append, replacement, save recovery and paged rows passed.');
};
module.exports.files = {[log]:rows.join('\n')+'\n',[dump]:trajectory};
