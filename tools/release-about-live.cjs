'use strict';

// RDT_RELEASE_ABOUT_ONLY=1 node tools/test_structure_live.js <Edge>
// The test launcher creates a fresh loopback origin and a disposable profile.
// Mock every release bridge operation before startup: never use GitHub, an
// installer, an external browser, the real shell or the user’s Downloads folder.
function mockRelease() {
    const state = window.fixture.release = {calls:[],attempts:0,tag:'v91.2.4',total:4*1024*1024};
    state.mode = new URL(location.href).searchParams.get('mode') || 'portable';
    state.notes='## Science QA\n1. <em>Slab</em> & 1 < 2\n2. [Guide](guide.txt)\n### Workbench QA\n3. Preserve lines.';
    Object.assign(window.rdtNative,{
        onReleaseProgress: listener => { state.progress=listener; },
        async checkRelease() {
            state.calls.push('check');
            const result=state.response?{...state.response}:{status:'available',tag:state.tag,total:state.total,mode:state.mode};
            if (!state.response&&'notes' in state) result.notes=state.notes;
            if (!state.response&&'notesStatus' in state) result.notesStatus=state.notesStatus;
            if (!state.hold) return result;
            state.hold=false;
            return new Promise(resolve=>{
                state.reply=()=>{ delete state.reply; resolve(result); };
            });
        },
        async openRelease(...args) { state.calls.push(['open',...args]); return true; },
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
    const text = id => cdp.eval('document.getElementById('+JSON.stringify(id)+').innerText.trim()');
    const review = async (tag,english=false) => {
        assert.equal(await shown('releaseReview'),true);
        assert.equal(await text('releaseNotesTitle'),(english?'Release notes':'更新内容')+' · '+tag);
        assert.ok((await status()).includes(tag));
        assert.equal(await shown('releaseOpen'),true);
        if(await shown('releaseApply')) {
            assert.equal(await text('releaseApply'),english?'Download and verify automatically':'下载并自动核验');
            assert.ok(await cdp.eval('document.getElementById("releaseNotes").getBoundingClientRect().bottom<='+
                'document.getElementById("releaseApply").getBoundingClientRect().top+1'),'notes precede the action');
        }
    };
    const literalNotes = async () => {
        const content=await text('releaseNotes');
        assert.match(content,/1\. <em>Slab<\/em> & 1 < 2\n2\. \[Guide\]\(guide\.txt\)/);
        assert.match(content,/3\. Preserve lines\./);
        assert.equal(await cdp.eval('document.querySelectorAll("#releaseNotes :is(em,a,button)").length'),0,
            'plain release text must not create elements or links');
        assert.deepEqual(await cdp.eval('[...document.querySelectorAll("#releaseNotes h5,#releaseNotes h6")].map(n=>n.innerText)'),
            ['Science QA','Workbench QA']);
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
    for (const id of ['releaseReview','releaseApply','releaseCancel','releaseProgress']) assert.equal(await shown(id),false);
    await noManualUpgrade();
    assert.equal(await text('releaseOpen'),'查看官方发布列表');
    assert.deepEqual(await calls(),[],'visiting About does not initiate a request');
    await press('releaseCheck');
    await available();
    assert.match(await status(),/v91\.2\.4.*绿色版.*4\.00 MiB/);
    await review('v91.2.4');
    await literalNotes();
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
    await literalNotes();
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
    await review('v91.2.4');
    await literalNotes();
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
    await review('v91.2.4');
    await literalNotes();

    // Neither an empty release body nor an older bridge lacking notes can
    // borrow text from a previously displayed release.
    await cdp.eval('Object.assign(fixture.release,{total:4194304,tag:"v91.2.5",notes:"",notesStatus:"empty"})');
    await press('releaseCheck');
    await available();
    await review('v91.2.5');
    assert.equal(await text('releaseNotes'),'该版本未提供更新说明正文。可查看发布页。');
    assert.doesNotMatch(await text('releaseNotes'),/Science QA/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English release notes','document.getElementById("releaseNotesTitle").innerText.includes("Release notes")');
    await review('v91.2.5',true);
    assert.equal(await text('releaseNotes'),'This release has no notes. You can still view its release page.');
    await cdp.eval('delete fixture.release.notes; delete fixture.release.notesStatus; fixture.release.tag="v91.2.6"');
    await press('releaseCheck');
    await available();
    await review('v91.2.6',true);
    assert.equal(await text('releaseNotes'),'Workbench could not retrieve the release notes. You can read them on the release page.');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('Chinese review restored','document.getElementById("releaseNotesTitle").innerText.includes("更新内容")');
    assert.deepEqual(await calls(),['check','check','check'],'reading a release never requests an update or opens a URL');

    // Cancel only the wait for metadata A. It can still arrive after B; it
    // must not restore A's notes, stale action or previously reviewed tag.
    await cdp.eval('Object.assign(fixture.release,{hold:true,tag:"v91.2.7",notes:"obsolete-A"})');
    await press('releaseCheck');
    await wait('metadata A held','!!fixture.release.reply');
    for (const id of ['releaseReview','releaseApply','releaseLocal']) assert.equal(await shown(id),false,id);
    assert.equal(await text('releaseOpen'),'查看官方发布列表','pending metadata cannot expose an earlier tag');
    await press('releaseCancel');
    await wait('cancelled check can be retried','!document.getElementById("releaseCheck").disabled');
    assert.equal(await shown('releaseApply'),false);
    assert.equal(await cdp.eval('fixture.release.attempts'),0);
    assert.deepEqual(await calls(),['check','check','check','check'],'a cancelled check makes no native update request');

    const longNotes='## Release B\n'+('An example line.\n'.repeat(75))+'x'.repeat(320)+'\nLast line B.';
    await cdp.eval('Object.assign(fixture.release,{tag:"v91.2.8",notes:'+JSON.stringify(longNotes)+'})');
    await press('releaseCheck');
    await available();
    await review('v91.2.8');
    await cdp.eval('fixture.release.reply(); new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await review('v91.2.8');
    const current=await text('releaseNotes');
    assert.match(current,/Release B/);
    assert.match(current,/Last line B\./);
    assert.doesNotMatch(current,/obsolete-A/);
    assert.ok(await cdp.eval('(()=>{const n=document.getElementById("releaseNotes"); n.scrollTop=n.scrollHeight;'+
        'return n.scrollTop>0 && n.scrollWidth<=n.clientWidth+1;})()'),'long notes scroll vertically and wrap unbroken text');
    assert.equal(await cdp.eval('fixture.release.attempts'),0);
    await press('releaseApply');
    await wait('reviewed release B requested','!!fixture.release.finish');
    assert.deepEqual(await calls(),['check','check','check','check','check',['apply','v91.2.8']]);
    await press('releaseCancel');
    await wait('new release download cancelled','document.getElementById("releaseStatus").textContent.includes("已取消")');
    assert.equal(await cdp.eval('fixture.release.attempts'),1);
    assert.equal(await cdp.eval('document.body.inert'),false);
    // Exercise a tag-only fallback and recovery in the actual narrow About view.
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:false});
    await restart(4);
    await nav('设置');
    const putResponse=async response=>cdp.eval('fixture.release.response='+JSON.stringify(response));
    const restored={status:'available',tag:'v91.2.9',total:4194304,mode:'portable',packageStatus:'ready',
        notesStatus:'available',notes:'## Verified notes arrive after REST recovers'};
    await putResponse({...restored,source:'github-latest',packageStatus:'unknown',notesStatus:'unknown'});
    await press('releaseCheck');
    await wait('tag-only update','document.getElementById("releaseStatus").innerText.includes("v91.2.9")');
    assert.equal(await text('releaseOpen'),'查看发布页');
    assert.equal(await text('releaseNotes'),'本次未取得更新说明。可到发布页阅读。');
    assert.match(await text('releaseManualHint'),/Setup EXE.*ZIP.*\.sha256/);
    for (const id of ['releaseApply','releaseLocal','releaseActionHint']) assert.equal(await shown(id),false,id);
    await cdp.eval('document.getElementById("releaseOpen").click()');
    assert.deepEqual(await calls(),['check'],'scripted open cannot launch a release page');
    await press('releaseOpen');
    assert.deepEqual(await calls(),['check',['open','v91.2.9']]);
    await putResponse(restored);
    await press('releaseCheck');
    await available();
    assert.match(await text('releaseNotes'),/Verified notes arrive after REST recovers/);
    assert.match(await text('releaseActionHint'),/核验通过后才会继续更新/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('390px English update action','document.getElementById("releaseApply").innerText.trim()==="Download and verify automatically"');
    assert.equal(await text('releaseOpen'),'View release');
    await putResponse({...restored,packageStatus:'unavailable',total:0});
    await press('releaseCheck');
    await wait('package metadata unavailable','document.getElementById("releaseStatus").innerText.includes("No verifiable package")');
    assert.equal(await shown('releaseApply'),false);
    assert.match(await text('releaseNotes'),/Verified notes arrive after REST recovers/);
    await putResponse({status:'forbidden'});
    await press('releaseCheck');
    await wait('ordinary 403 display','document.getElementById("releaseStatus").innerText==="GitHub denied this update check."');
    assert.equal(await text('releaseOpen'),'View official releases');
    assert.equal(await shown('releaseReview'),false);
    await press('releaseOpen');
    assert.deepEqual(await calls(),['check',['open','v91.2.9'],'check','check','check',['open']]);

    // A zero-valued semantic-version component remains intact in the About
    // review and is the exact tag sent to the update bridge.
    await putResponse({...restored,tag:'v0.1.0',notes:'## Zero version notes'});
    await press('releaseCheck');
    await available();
    await review('v0.1.0',true);
    assert.match(await status(),/Version numbering restarts at v0\.1\.0/);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await wait('renumbering in Chinese','document.getElementById("releaseStatus").textContent.includes("新版从 v0.1.0 重新编号")');
    await review('v0.1.0');
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('renumbering in English','document.getElementById("releaseStatus").textContent.includes("Version numbering restarts")');
    assert.equal(await text('releaseNotes'),'Zero version notes');
    await press('releaseApply');
    await wait('v0.1.0 update requested','!!fixture.release.finish');
    assert.deepEqual(await calls(),['check',['open','v91.2.9'],'check','check','check',['open'],'check',['apply','v0.1.0']]);
    await press('releaseCancel');
    await wait('v0.1.0 update cancelled','document.getElementById("releaseStatus").textContent.includes("cancelled")');

    // A later current response clears the previous tag, notes and update
    // actions instead of leaving a stale release review visible.
    await putResponse({status:'current'});
    await press('releaseCheck');
    await wait('current release replaces prior offer','document.getElementById("releaseStatus").textContent==="You have the latest stable version."');
    assert.equal(await shown('releaseReview'),false);
    assert.equal(await text('releaseNotesTitle'),'');
    assert.equal(await text('releaseNotes'),'');
    for (const id of ['releaseApply','releaseLocal','releaseActionHint']) assert.equal(await shown(id),false,id);
    assert.equal(await text('releaseOpen'),'View official releases');
    assert.deepEqual(await calls(),['check',['open','v91.2.9'],'check','check','check',['open'],'check',['apply','v0.1.0'],'cancel','check']);
    await putResponse({...restored,tag:'v0.1.1',mode:'installed'});
    await press('releaseCheck');
    await available();
    await review('v0.1.1',true);
    assert.doesNotMatch(await status(),/numbering restarts/i);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await review('v0.1.1');
    assert.doesNotMatch(await status(),/重新编号/);
    assert.ok(await cdp.eval('document.getElementById("releaseStatus").scrollWidth <= document.getElementById("releaseStatus").clientWidth+1'));
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    assert.deepEqual(cdp.errors,[]);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS About: release notes, missing text fallback, cancelled and stale checks, trusted one-click portable/installed updates, busy guards, opt-in frequency, cancellation, verification, retry, staging and restart feedback (mock IPC only).');
};
