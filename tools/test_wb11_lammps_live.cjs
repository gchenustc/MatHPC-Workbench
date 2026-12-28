'use strict';
const log=[
    'LAMMPS (30 Sep 2026)','units metal','dimension 3','fix equi all nvt temp 300 300 0.1','run 2',
    'Step Time Temp TotEng Volume','0 0 300 -30 64','2 0.2 302 -25 64',
    'Loop time of 0.01 on 1 procs for 2 steps with 2 atoms','unfix equi','fix prod all nve','run 4',
    'Step Time Temp TotEng Volume','2 0.2 302 -10 64','4 0.4 303 -11 64','6 0.6 304 -9 64',
    'Loop time of 0.01 on 1 procs for 4 steps with 2 atoms',''
].join('\n');
const heat=['# Index LagSteps Ncount JxJx JyJy JzJz','6 3','1 0 5 2 1 0','2 2 4 2 1 0','3 4 3 2 1 0',''].join('\n');
const frame=time=>['ITEM: UNITS','metal','ITEM: TIME',time,'ITEM: TIMESTEP',2,'ITEM: NUMBER OF ATOMS',2,
    'ITEM: BOX BOUNDS pp pp pp','0 4','0 4','0 4','ITEM: ATOMS id type vx vy vz','1 1 1 0 0','2 1 0 1 0',''].join('\n');
module.exports=async ({assert,cdp,click,clickText,listing,nav,saves,wait,screenshot})=>{
    const q=JSON.stringify,la=id=>'[data-la='+id+']';
    const text=sel=>cdp.eval('document.querySelector('+q(sel)+').innerText');
    await wait('isolated homepage','!!document.querySelector("#downloadsHome")');
    await nav('文件');await wait('loopback fixture server','!!document.querySelector("#serverChoices button")');
    await click('#serverChoices button');await listing();await clickText('#fileList .open .fileName','log.lammps');
    await wait('LAMMPS analysis','!!document.querySelector('+q(la('stage-audit'))+')');
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:false});
    await click(la('stage-audit')+' summary');
    assert.match(await text(la('stage-audit')),/2 → 2/);
    assert.match(await text(la('stage-audit')),/0\.25 eV/);
    const el=id=>'document.querySelector('+q(la(id))+')';
    const change=(id,value)=>cdp.eval('(()=>{const node='+el(id)+';node.value='+q(String(value))+
        ';node.dispatchEvent(new Event("change",{bubbles:true}));})()');
    const pair=async time=>{
        for(const end of ['before','after']){
            await cdp.eval('(()=>{const file=new File(['+q(frame(time))+'],"single.dump");const node='+el('stage-velocity-'+end)+
                ';const dt=new DataTransfer();dt.items.add(file);node.files=dt.files;node.dispatchEvent(new Event("change"));})()');
        }
        await click(la('stage-compare-velocity'));
        const target=la('stage-frames')+' [role=status]';
        await wait('velocity result','!!document.querySelector('+q(target)+').textContent');
        return text(target);
    };
    assert.equal(await cdp.eval(el('stage-transition')+'.options.length'),4);
    assert.match(await text(la('stage-verdict')),/步号与时间一致/);
    assert.match(await text(la('stage-clock')),/0\.2 ps → 0\.2 ps/);
    await click(la('stage-frames')+' summary');
    assert.match(await pair(.31),/帧或日志时间不一致/);
    assert.match(await pair(.2),/最大速度矢量差 0/);
    await change('stage-transition',1);
    assert.match(await text(la('stage-verdict')),/时间不一致/);
    assert.match(await text(la('stage-clock')),/0\.2 ps → 0\.35 ps/);
    assert.match(await text(la('stage-temperature')),/不可比较/);
    assert.doesNotMatch(await text(la('stage-audit')),/118 K|端点相同|最大速度矢量差/);
    assert.match(await text(la('stage-energy')),/1 eV/);
    assert.equal(await cdp.eval(el('stage-velocity-before')+'.files.length'),0);
    await screenshot('59-switch-zh',la('stage-audit'));
    await change('stage-transition',2);
    assert.match(await text(la('stage-verdict')),/时间列存疑/);
    assert.match(await text(la('stage-temperature')),/不可比较/);
    await change('stage-transition',3);
    assert.match(await text(la('stage-verdict')),/仅按步号/);
    assert.match(await text(la('stage-temperature')),/0 K/);
    await change('stage-transition',0);
    await click(la('stage-frames')+' summary');
    await click(la('heat-audit')+' summary');
    await cdp.eval(`(()=>{const input=document.querySelector('[data-la=heat-correlation]');
        const dt=new DataTransfer();dt.items.add(new File([${q(heat)}],'heat.dat'));input.files=dt.files;
        input.dispatchEvent(new Event('change'));})()`);
    await click(la('heat-check'));
    await wait('heat table','document.querySelector("[data-la=heat-audit] tbody")?.rows.length===3');
    assert.match(await text(la('heat-audit')),/不报告热导率/);
    assert.equal(await cdp.eval('document.documentElement.scrollWidth>document.documentElement.clientWidth+1'),false);
    await click(la('export'));await wait('DAT saved','fixture.saves.length===1');
    const first=(await saves())[0];
    assert.match(first.name,/\.dat$/);assert.doesNotMatch(first.text,/Analysis Provenance/);
    await cdp.eval(`(()=>{fixture.provenanceAttempt=0;fixture.cancelProvenance=true;
        const save=window.rdtNative.saveStructure;
        window.rdtNative.saveStructure=async(name,text)=>{
            if(name.endsWith('-provenance.json')){
                fixture.provenanceAttempt++;
                if(fixture.cancelProvenance)return {cancelled:true};
            }
            return save(name,text);
        };
    })()`);
    await click(la('export-provenance'));await wait('DAT provenance cancellation','fixture.provenanceAttempt===1');
    assert.equal((await saves()).length,1);
    await cdp.eval('fixture.cancelProvenance=false');await click(la('export-provenance'));await wait('DAT provenance saved','fixture.saves.length===2');
    const side=(await saves())[1];assert.match(side.name,/-provenance\.json$/);
    const data=JSON.parse(side.text);assert.deepEqual(data.selection.stepRange,{min:0,max:2});
    assert.equal(data.engine,'lammps');assert.doesNotMatch(side.text,/fixture|log\.lammps|[a-z]:\\\\/i);
    await click(la('export'));await wait('DAT saved again','fixture.saves.length===3');
    assert.deepEqual((await saves())[2],first);
    await cdp.eval('document.documentElement.dataset.theme="dark";window.rdtLocale.setLanguage("en")');
    await wait('English switch card',el('stage-audit')+'.textContent.includes("NVT → NVE checks")');
    if(!await cdp.eval(el('stage-audit')+'.open'))await click(la('stage-audit')+' summary');
    await change('stage-transition',1);
    assert.match(await text(la('stage-verdict')),/Time mismatch/);
    assert.doesNotMatch(await text(la('stage-audit')),/[\u4e00-\u9fff]|118 K/);
    for(const [width,height] of [[390,720],[960,700],[1360,900]]){
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
        assert.equal(await cdp.eval(el('stage-audit')+'.scrollWidth>'+el('stage-audit')+'.clientWidth+1'),false);
        if(width===1360)await screenshot('59-switch-en',la('stage-audit'));
    }
    await cdp.eval('document.documentElement.dataset.theme="light"');
    await click('.lammps-analysis .rs-studio-open');
    await wait('plot studio','!!document.querySelector(".rs-studio[open]")');
    assert.equal(await text('[data-rs=save-provenance]'),'Export provenance separately');
    if(process.env.RDT_WB11_E5_NATIVE_FIGURE==='1'){
        await cdp.eval('fixture.cancelProvenance=true');await click('[data-rs=save-provenance]');
        await wait('figure provenance cancellation','fixture.provenanceAttempt===3');
        assert.equal((await saves()).length,3);
        await cdp.eval('fixture.cancelProvenance=false');await click('[data-rs=save-provenance]');
        await wait('figure provenance saved','fixture.saves.length===4');
        const graphic=(await saves())[3];
        assert.match(graphic.name,/-analysis-provenance\.json$/);
        const record=JSON.parse(graphic.text);
        assert.equal(record.kind,'svg');assert.equal(record.engine,'lammps');assert.equal(record.filters.visibleSeries,1);
    }
    console.log('WB11 E5 Edge UI: staged log, heat output, narrow lens and DAT provenance cancel/save; native figure JSON bridge '+(process.env.RDT_WB11_E5_NATIVE_FIGURE==='1'?'mocked and exercised':'pending E1 integration'));
};
module.exports.files={'/fixture/log.lammps':log+log.replace('2 0.2 302 -10','2 0.35 420 -10')+
    log.replaceAll('Volume','Time')+log.replaceAll('Step Time','Step v_unreported')};
if(require.main===module&&!process.env.NODE_TEST_CONTEXT){
    // Reuse the existing loopback CDP harness without changing its fixtures or shared on-disk runner.
    const assert=require('node:assert/strict');
    const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
    process.env.RDT_OUTPUT_CHECK_ONLY='lammps';
    const program=path.join(__dirname,'test_structure_live.js');
    const text=fs.readFileSync(program,'utf8');
    const former="['lammps', './lammps-pressure-live.cjs']";
    assert.ok(text.includes(former));
    const runner=new Module(program,module);
    runner.filename=program;runner.paths=module.paths;
    runner._compile(text.replace(former,"['lammps', './test_wb11_lammps_live.cjs']"),program);
}
