'use strict';
// Disposable Edge fixture. Nothing below opens the real clipboard, desktop,
// shortcuts, release checker or update UI. The native reply is synthetic.
module.exports=async ({cdp,wait,nav,assert})=>{
    await wait('synthetic home','!!document.querySelector("#downloadsHome")');
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    await call(()=>{
        const q=window.fixture.runtime={calls:[],updates:0,copy:'',overrides:{}};
        let tag=document.querySelector('meta[name=mathpc-index-sha256]');
        if (!tag) {
            tag=document.createElement('meta');tag.name='mathpc-index-sha256';
            document.head.append(tag);
        }
        tag.content='1'.repeat(64);
        const version=db.appVersion;
        q.evidence={nativeVersion:version,packageVersion:version,runtimeVersion:version,backendVersion:version,
            indexSha256:tag.content,mainSha256:'2'.repeat(64),startupMainSha256:'2'.repeat(64),
            serverSha256:'3'.repeat(64),backendServerSha256:'3'.repeat(64),
            bridgeSha256:'4'.repeat(64),backendBridgeSha256:'4'.repeat(64),
            localCommit:'a'.repeat(40),releaseCommit:'b'.repeat(40),shortcut:'same',installedShortcut:'missing',
            path:'C:\\fixture-private\\hidden-name',host:'test-host.invalid',user:'private-user'};
        q.read=async (...args)=>{
            q.calls.push(args);
            if (q.offline)throw Error('test-host.invalid private-user');
            return {...q.evidence,...q.overrides};
        };
        Object.assign(window.rdtNative,{available:true,runtimeEvidence:q.read,
            checkRelease:async()=>{q.updates++;throw Error('No release check allowed');}});
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
            writeText:async text=>{q.copy=text;}
        }});
    });
    await nav('设置');
    await wait('about includes runtime checks','!!document.querySelector("#rdtAbout #runtimeCheck")?.offsetWidth');
    assert.deepEqual(await cdp.eval('fixture.runtime.calls'),[],'evidence is opt-in');
    // A real renderer click, scoped to the disposable page.
    async function press(id) {
        const xy=await call(async id=>{
            const el=document.getElementById(id);
            if (!el||el.disabled)throw Error('Missing or disabled: '+id);
            el.scrollIntoView({block:'center',behavior:'instant'});
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
            if (!b.width||!el.contains(document.elementFromPoint(x,y)))throw Error('Not clickable: '+id);
            return {x,y};
        },id);
        for(const type of ['mousePressed','mouseReleased'])
            await cdp.send('Input.dispatchMouseEvent',{type,...xy,button:'left',clickCount:1});
    }
    const safe=text=>assert.doesNotMatch(text,/fixture-private|hidden-name|test-host\.invalid|private-user|demo\.example\.invalid|[a-z]:[\\\/]/i);
    async function check(expected,overrides={},offline=false){
        const count=await call((delta,offline)=>{
            const q=window.fixture.runtime;q.overrides=delta;q.offline=offline;
            return q.calls.length+1;
        },overrides,offline);
        await press('runtimeCheck');
        await wait('runtime evidence '+expected,
            'fixture.runtime.calls.length==='+count+'&&!document.getElementById("runtimeCheck").disabled&&document.getElementById("runtimeReport").dataset.status==='+JSON.stringify(expected));
        const report=await cdp.eval('document.querySelector("#runtimeReport").textContent');
        safe(report);return report;
    }
    const aligned=await check('aligned');
    assert.match(aligned,/已核对的运行项一致/);
    await press('runtimeCopy');
    await wait('synthetic clipboard','!!fixture.runtime.copy');
    const copied=await cdp.eval('fixture.runtime.copy');
    safe(copied);
    assert.ok(copied.includes(await cdp.eval('db.appVersion')));
    assert.match(copied,/3{64}/);
    assert.match(copied,/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/);
    await call(()=>{navigator.clipboard.writeText=async()=>{throw Error('test-host.invalid private-user');};});
    await press('runtimeCopy');
    await wait('manual copy on denial','!document.getElementById("runtimeCopyText").hidden');
    assert.equal(await cdp.eval('document.getElementById("runtimeCopyText").value'),copied);
    // A pending clipboard prompt may complete after a second local check.
    // Neither a late denial nor a late success belongs to the fresh report.
    for(const reject of [true,false]){
        await call(()=>{
            navigator.clipboard.writeText=()=>new Promise((resolve,reject)=>{
                fixture.runtime.completeCopy=fail=>fail?reject(Error('synthetic denial')):resolve();
            });
        });
        await press('runtimeCopy');
        await wait('clipboard pending','!!fixture.runtime.completeCopy');
        await check('mismatch',{nativeVersion:'72.0.0'});
        const stale=await call(async fail=>{
            const q=fixture.runtime;
            q.completeCopy(fail);delete q.completeCopy;
            await new Promise(r=>requestAnimationFrame(()=>r()));
            const box=document.getElementById('runtimeCopyText');
            return [box.hidden,document.getElementById('runtimeCopyStatus').hidden,box===document.activeElement];
        },reject);
        assert.deepEqual(stale,[true,true,false],'old copy must not alter a new receipt');
        await check('aligned');
    }
    // On the same receipt, only the newest copy may report its outcome.
    await call(()=>{
        navigator.clipboard.writeText=()=>new Promise((_,reject)=>{
            fixture.runtime.failCopy=()=>reject(Error('old request'));
        });
    });
    await press('runtimeCopy');
    await wait('first copy pending','!!fixture.runtime.failCopy');
    await call(()=>{navigator.clipboard.writeText=async()=>{};});
    await press('runtimeCopy');
    await wait('second copy succeeded','!document.getElementById("runtimeCopyStatus").hidden');
    assert.equal(await call(async()=>{
        fixture.runtime.failCopy();delete fixture.runtime.failCopy;
        await new Promise(r=>requestAnimationFrame(()=>r()));
        return document.getElementById('runtimeCopyText').hidden;
    }),true,'old denial must not replace a newer successful copy');
    for(const delta of [
        {nativeVersion:'72.0.0'}, {packageVersion:'73.0.0'},
        {backendVersion:'70.8.1'}, {runtimeVersion:'71.0.1'}, {mainSha256:'9'.repeat(64)},
        {indexSha256:'8'.repeat(64)}, {backendServerSha256:'7'.repeat(64)},
        {backendBridgeSha256:'6'.repeat(64)}, {shortcut:'different'}, {installedShortcut:'different'}
    ])assert.match(await check('mismatch',delta),/运行项或快捷方式不一致/);
    assert.equal(await cdp.eval('document.getElementById("runtimeCopyText").hidden'),true);
    assert.match(await check('partial',{backendBridgeSha256:null}),/部分运行项未核实/);
    assert.match(await check('partial',{nativeVersion:'private-user',backendServerSha256:'test-host.invalid'}),/部分运行项未核实/);
    assert.match(await check('aligned',{shortcut:'unknown',installedShortcut:'missing',releaseCommit:'private-user'}),/已核对的运行项一致/);
    assert.match(await check('mismatch',{backendBridgeSha256:null,shortcut:'different'}),/运行项或快捷方式不一致/);
    assert.match(await check('unavailable',{},true),/无法读取桌面运行信息/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('English runtime card','!!document.querySelector("#runtimeCheck")?.offsetWidth');
    assert.match(await check('aligned'),/Checked runtime components match/);
    assert.match(await check('mismatch',{shortcut:'different'}),/Runtime or shortcut mismatch/);
    assert.ok(await cdp.eval('fixture.runtime.calls.every(a=>a.length===0)'),'no renderer-provided path arguments');
    assert.equal(await cdp.eval('fixture.runtime.updates'),0);
    await call(()=>{window.rdtNative=undefined;});
    await press('runtimeCheck');
    await wait('browser only','document.getElementById("runtimeReport").dataset.status==="web"');
    const web=await cdp.eval('document.getElementById("runtimeReport").textContent');
    safe(web);assert.match(web,/Browser only: desktop unavailable/);
    assert.doesNotMatch(web,/3{64}|4{64}/,'browser report does not reuse desktop results');
    console.log('PASS about evidence: versions, main, loaded page, backend classes, shortcuts, unavailable, browser only, manual copy, redaction and bilingual states.');
};
