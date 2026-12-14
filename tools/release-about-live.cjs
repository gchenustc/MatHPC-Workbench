'use strict';

// RDT_RELEASE_ABOUT_ONLY=1 node tools/test_structure_live.js <Edge>
// The test launcher creates a fresh loopback origin and a disposable profile.
// Mock every release bridge operation before startup: never use GitHub, an
// installer, an external browser, the real shell or the user’s Downloads folder.
function mockRelease() {
    const state = window.fixture.release = {calls:[],attempts:0,tag:'v91.2.4',total:4*1024*1024};
    state.mode = new URL(location.href).searchParams.get('mode') || 'portable';
    Object.assign(window.rdtNative,{
        onReleaseProgress: listener => { state.progress=listener; },
        async checkRelease() {
            state.calls.push('check');
            return {status:'available',tag:state.tag,total:state.total,mode:state.mode};
        },
        async openRelease(tag) { state.calls.push('open:'+tag); return true; },
        async applyRelease(...args) {
            // Edition, source and target directory must not be supplied by the renderer.
            state.attempts++;
            if(!await window.rdtUpdateReady(false))return {status:'blocked'};
            state.calls.push(['apply',...args]);
            return new Promise(resolve => {
                state.finish=async status=>{
                    delete state.finish;
                    if(status==='applying') {
                        // The real main process takes the lock again just before handing off.
                        if(!await window.rdtUpdateReady(true))status='blocked';
                        else state.progress({status,received:state.total,total:state.total});
                    }
                    resolve({status});
                };
            });
        },
        async cancelRelease() { state.calls.push('cancel'); state.finish('cancelled'); return true; },
        async downloadRelease() { state.calls.push('legacy-download'); return {status:'failed'}; },
        async revealRelease() { state.calls.push('reveal'); return true; }
    });
}

module.exports = async function about({cdp,f,wait,nav,assert}) {
    await wait('isolated fixture started','!!document.querySelector("#downloadsHome")');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+mockRelease+')()'});
    const origin = 'http://127.0.0.1:'+f.server.address().port;
    const restart = async (n,mode='portable') => {
        const url = origin+'/?mockRelease='+n+'&mode='+mode;
        await cdp.send('Page.navigate',{url});
        await wait('mock release bridge on startup '+n,'location.href==='+JSON.stringify(url)+
            ' && !!window.fixture?.release?.progress && !!document.querySelector("#downloadsHome")');
    };
    const calls = () => cdp.eval('fixture.release.calls');
    const status = () => cdp.eval('document.querySelector("#releaseStatus").textContent');
    const shown = id => cdp.eval('!!document.getElementById('+JSON.stringify(id)+')?.offsetWidth');
    const emit = (status,received=4194304) => cdp.eval('fixture.release.progress('+JSON.stringify({status,received,total:4194304})+')');
    const finish = status => cdp.eval('fixture.release.finish('+JSON.stringify(status)+')');
    const ready = () => cdp.eval('window.rdtUpdateReady(false)');
    const noManualUpgrade = async () => {
        assert.equal(await cdp.eval('document.querySelectorAll("#releaseDownload,#releasePortable,#releaseReveal").length'),0);
        assert.doesNotMatch(await cdp.eval('document.querySelector("#releaseSettings").innerText'),
            /解压到新文件夹|从托盘完全退出|请下载 Windows|请使用原安装目录|尚未安装|extract .*new folder|quit from the tray|show in folder|run(?:ning)? setup/i);
    };
    const available = async () => {
        await wait('one update action','document.querySelectorAll("#releaseApply").length===1 && !!document.getElementById("releaseApply").offsetWidth && !document.getElementById("releaseApply").disabled');
        await noManualUpgrade();
    };
    const press = async id => {
        // Click through the rendered surface. A scripted element.click() is not
        // trusted and must never trigger an update.
        const point = await cdp.eval('(async id=>{'+
            'const el=document.getElementById(id); el.scrollIntoView({block:"center",behavior:"instant"});'+
            'await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));'+
            'const b=el.getBoundingClientRect(), x=b.left+b.width/2, y=b.top+b.height/2;'+
            'if(!b.width||el.disabled||!el.contains(document.elementFromPoint(x,y)))throw Error("Not clickable: "+id);'+
            'return {x,y};})('+JSON.stringify(id)+')');
        for (const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    };
    await restart(1);
    assert.deepEqual(await calls(),[],'a fresh profile never checks by default');
    await nav('设置');
    await wait('About section','!!document.querySelector("#rdtAbout #releaseSettings")?.offsetWidth');
    const about = await cdp.eval('document.getElementById("rdtAbout").innerText');
    assert.ok(about.includes('MatHPC Workbench '+f.state.appVersion));
    assert.match(about,/主作者\s*·\s*Guo Chen/);
    for (const label of ['关于','开源仓库','意见反馈','赞助支持']) assert.ok(about.includes(label),label);
    const project = 'https://github.com/gchenustc/MatHPC-Workbench';
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll("#rdtAbout a")].map(a=>a.href)'),[project,project+'/issues']);
    assert.ok(await cdp.eval('[...document.querySelectorAll("#rdtAbout a")].every(a=>a.relList.contains("noopener")&&a.relList.contains("noreferrer"))'));
    assert.equal(await cdp.eval('document.getElementById("releaseAuto").checked'),false);
    for (const id of ['releaseApply','releaseCancel','releaseProgress']) assert.equal(await shown(id),false);
    await noManualUpgrade();
    assert.deepEqual(await calls(),[],'visiting About does not initiate a request');
    await press('releaseCheck');
    await available();
    assert.match(await status(),/v91\.2\.4.*绿色版.*4\.00 MiB/);
    await cdp.eval('document.querySelector("#releaseApply").click()');
    assert.equal(await cdp.eval('fixture.release.attempts'),0,'scripted clicks cannot reach native IPC');
    assert.deepEqual(await calls(),['check'],'only a trusted click can request the update');

    // Exercise the production readiness predicate, not a fixture approximation.
    // IPC must decline both a live event and a newly queued backend transfer.
    const upload={id:'update-test',method:'regular',direction:'upload',name:'synthetic.txt',
        server:'structure-fixture',status:'running',done:1,total:4};
    const transfer = status => cdp.eval('onNative("transferProgress",'+JSON.stringify({...upload,status})+')');
    assert.equal(await ready(),true);
    await cdp.eval('editorSheet("structure-fixture","/fixture/INCAR",{text:"ENCUT = 400",hash:"fixture"});'+
        'document.getElementById("editArea").value="ENCUT = 450";'+
        'document.getElementById("editArea").dispatchEvent(new Event("input",{bubbles:true}))');
    assert.equal(await ready(),false,'an unsaved editor prevents restart');
    assert.equal(await cdp.eval('document.getElementById("editArea").value'),'ENCUT = 450');
    await cdp.eval('closeSheet()');
    const queued={live:[{...upload,status:'queued'}]};
    f.transfer.snapshotQueue=[queued];
    assert.equal(await ready(),false,'a fresh backend snapshot takes precedence over an idle UI');
    f.transfer.snapshotQueue=[{live:[]},queued];
    assert.equal(await cdp.eval('window.rdtUpdateReady(true)'),false,'a transfer raced with the final exit check');
    assert.deepEqual(f.transfer.snapshotQueue,[],'recheck the backend after locking the UI');
    delete f.transfer.snapshotQueue;
    assert.equal(await cdp.eval('document.body.inert'),false,'a blocked exit must unlock the UI');
    assert.equal(await cdp.eval('window.rdtUpdateReady(true)'),true);
    assert.equal(await cdp.eval('document.body.inert'),true);
    assert.equal(await cdp.eval('window.rdtUpdateReady("unlock")'),true);
    assert.equal(await cdp.eval('document.body.inert'),false);
    await transfer('running');
    assert.equal(await ready(),false,'do not apply while a transfer is running');
    await press('releaseApply');
    await wait('busy feedback','/传输|编辑|保存/.test(document.getElementById("releaseStatus").textContent)');
    assert.deepEqual(await calls(),['check'],'a blocked request cannot start downloading or replacing files');
    await transfer('cancelled');
    await wait('transfer leaves live queue','!liveTransfers.has("update-test")');
    assert.equal(await ready(),true);
    await available();
    await press('releaseApply');
    await wait('one update requested','!!fixture.release.finish');
    await cdp.eval('document.querySelector("#releaseCancel").click()');
    const apply=['apply','v91.2.4'];
    assert.deepEqual(await calls(),['check',apply],'a scripted click cannot cancel a real update');
    await press('releaseCancel');
    await wait('download cancelled','document.getElementById("releaseStatus").textContent.includes("已取消")');
    await emit('verifying');
    assert.match(await status(),/已取消/,'ignore a stale progress event after cancellation');
    await available();
    await press('releaseApply');
    await wait('retry started','!!fixture.release.finish');
    await emit('preparing',0);
    await emit('downloading',1048576);
    assert.match(await status(),/25%.*1\.00 MiB.*4\.00 MiB/);
    assert.equal(await shown('releaseProgress'),true);
    assert.equal(await cdp.eval('document.getElementById("releaseProgress").position'),.25);
    assert.equal(await cdp.eval('document.getElementById("releaseCheck").disabled'),true);
    await emit('verifying');
    assert.match(await status(),/校验.*SHA-256/);
    assert.equal(await shown('releaseApply'),false);
    await emit('staging');
    assert.match(await status(),/准备|应用|解压/);
    assert.equal(await shown('releaseApply'),false);
    await noManualUpgrade();
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English About','document.getElementById("rdtAbout").innerText.includes("Lead author")');
    assert.match(await status(),/prepar|stag|apply|extract/i);
    assert.equal(await cdp.eval('document.getElementById("releaseCheck").disabled'),true);
    await noManualUpgrade();
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await press('releaseAuto');
    await finish('applying');
    assert.match(await status(),/应用更新|重启|重新启动/);
    assert.equal(await cdp.eval('document.body.inert'),true,'a successful handoff locks the UI until quit');
    assert.equal(await shown('releaseCancel'),false);
    assert.equal(await cdp.eval('document.getElementById("releaseApply").matches(":disabled,[hidden]")'),true);
    assert.deepEqual(await calls(),['check',apply,'cancel',apply],'portable update does not open a browser, file or folder');

    await restart(2,'installed');
    assert.deepEqual(await calls(),['check'],'opt-in checks metadata only');
    await nav('设置');
    await available();
    assert.match(await status(),/v91\.2\.4.*安装版.*4\.00 MiB/);
    await press('releaseApply');
    await wait('installer update started','!!fixture.release.finish');
    await emit('verifying');
    await finish('failed');
    await available();
    assert.match(await status(),/失败|未能|未通过/);
    assert.equal(await shown('releaseProgress'),false);
    await press('releaseApply');
    await wait('installer retry started','!!fixture.release.finish');
    await emit('staging');
    await transfer('running');
    await finish('applying');
    await available();
    assert.match(await status(),/传输|编辑|保存/,'a late arriving transfer cancels handoff with useful feedback');
    assert.equal(await cdp.eval('document.body.inert'),false);
    await transfer('cancelled');
    await wait('late transfer leaves the queue','!liveTransfers.has("update-test")');
    await press('releaseApply');
    await wait('retry after late transfer','!!fixture.release.finish');
    await emit('staging');
    await finish('applying');
    assert.match(await status(),/应用更新|重启|重新启动/);
    assert.equal(await cdp.eval('document.body.inert'),true);
    assert.deepEqual(await calls(),['check',apply,apply,apply],'same single action applies the installed edition');
    await restart(3);
    assert.deepEqual(await calls(),[],'another launch on the same day does not poll');
    await nav('设置');
    await cdp.eval('fixture.release.total=0');
    await press('releaseCheck');
    await wait('missing verified package','document.getElementById("releaseStatus").innerText.includes("v91.2.4")');
    assert.equal(await shown('releaseApply'),false,'no update action without a verifiable asset');
    assert.deepEqual(await calls(),['check']);
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS About: trusted one-click portable/installed updates, busy guards, opt-in frequency, cancellation, verification, retry, staging and restart feedback (mock IPC only).');
};
