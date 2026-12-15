// Offline runtime evidence, separate from the optional online release check.
// Bind only on Settings → About; neither loading the page nor switching locale
// triggers a disk, shortcut, backend or clipboard operation.
(()=>{
    'use strict';
    const tr=(zh,en)=>window.rdtLocale?.language==='en'?en:zh;
    const states=new WeakMap();
    const ver=value=>typeof value==='string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value)?value:'';
    const hash=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)?value:'';
    const commit=value=>typeof value==='string' && /^[a-f0-9]{40}$/.test(value)?value:'';
    const shortcut=value=>['same','different','missing'].includes(value)?value:'unknown';
    const labels={
        aligned:['已核对的运行项一致','Checked runtime components match'],
        mismatch:['运行项或快捷方式不一致','Runtime or shortcut mismatch'],
        partial:['部分运行项未核实','Some components could not be verified'],
        web:['网页版，无法核对桌面程序','Browser only: desktop unavailable'],
        unavailable:['无法读取桌面运行信息','Desktop evidence unavailable']
    };
    function markup() {
        return `<section id="runtimeEvidence">
            <div class="rdt-setting-choice">
              <h3>${tr('当前运行版本','Running version')}</h3>
              <div class="toolbar">
                <button type="button" id="runtimeCheck">${tr('核对本机运行版本','Check local runtime')}</button>
                <button type="button" id="runtimeCopy" hidden>${tr('复制核对摘要','Copy summary')}</button>
              </div>
            </div>
            <p class="muted">${tr('只核对本机，不联网检查更新、重启或切换程序。复制摘要不含文件路径和账户信息。','Local only. Does not check online, restart or switch applications. The summary excludes paths and account details.')}</p>
            <div id="runtimeReport" role="status" style="overflow-wrap:anywhere"></div>
            <p class="muted" id="runtimeCopyStatus" role="status" hidden></p>
            <textarea id="runtimeCopyText" aria-label="${tr('可复制的核对摘要','Summary to copy')}" rows="5" readonly hidden></textarea>
        </section>`;
    }
    // Return only typed, non-identifying fields. Never interpolate a raw IPC
    // response, error message or DOM text into either the card or clipboard.
    function sanitize(raw,appVersion,index) {
        const item=raw??{};
        const versions=[ver(item.nativeVersion),ver(item.packageVersion),ver(item.runtimeVersion),
            ver(appVersion),ver(item.backendVersion)];
        const hashes=[
            [hash(item.startupMainSha256),hash(item.mainSha256)],
            [hash(index),hash(item.indexSha256)],
            [hash(item.backendServerSha256),hash(item.serverSha256)],
            [hash(item.backendBridgeSha256),hash(item.bridgeSha256)]
        ];
        const links=[shortcut(item.shortcut),shortcut(item.installedShortcut)];
        const mismatch=links.includes('different') || new Set(versions.filter(Boolean)).size>1 ||
            hashes.some(([a,b])=>a && b && a!==b);
        const missing=versions.some(v=>!v) || hashes.some(([a,b])=>!a || !b);
        const supported=versions[0] || versions[1] || versions[2] || versions[4] || hashes.some(([,b])=>b);
        const status=!window.rdtNative?'web':!supported?'unavailable':mismatch?'mismatch':missing?'partial':'aligned';
        return {status,versions,hashes,links,local:commit(item.localCommit),release:commit(item.releaseCommit)};
    }
    function describe({status,versions,hashes,links,local,release}) {
        const rows=[],detail=[],unknown=tr('未核实','Unverified');
        const versionNames=['Electron · '+tr('运行中','running'),'package.json','runtime/VERSION',
            tr('页面启动时的后端版本','Backend at page load'),tr('当前后端启动版本','Current backend at startup')];
        const mismatch=new Set(versions.filter(Boolean)).size>1;
        if (mismatch) rows.push(tr('版本号不一致。','Version numbers differ.'));
        if (status==='web' || status==='unavailable') {
            rows.push(versionNames[3]+': '+(versions[3]||unknown));
            if (hashes[1][0]) detail.push('index.html · SHA-256: '+hashes[1][0]);
            rows.push(tr('请在支持本机核对的桌面主窗口打开设置。','Open Settings in a desktop main window that supports this check.'));
            return {rows,detail};
        }
        versions.forEach((value,i)=>rows.push(versionNames[i]+': '+(value||unknown)));
        const names=['Electron main.js',tr('网页入口 index.html','Web entry index.html'),'Java Server.class','Java Bridge.class'];
        hashes.forEach(([loaded,disk],i)=>{
            const state=!loaded || !disk ? unknown : loaded===disk ? tr('一致','Match') : tr('不一致','Mismatch');
            rows.push(names[i]+': '+state);
            detail.push(names[i]+' · '+tr('启动或加载时','At startup or load')+': '+(loaded||unknown));
            detail.push(names[i]+' · '+tr('磁盘','Disk')+': '+(disk||unknown));
        });
        const linkNames=[tr('桌面快捷方式','Desktop shortcut'),tr('桌面快捷方式 (Installed)','Desktop shortcut (Installed)')];
        const meanings={same:tr('目标与当前程序路径相同','Same target as this executable'),
            different:tr('指向其他程序路径','Different executable path'),
            missing:tr('未找到此标准名称','Standard name not found'),unknown};
        links.forEach((value,i)=>rows.push(linkNames[i]+': '+meanings[value]));
        rows.push(tr('本机源码标记','Local source marker')+': '+(local||unknown));
        rows.push(tr('发行包标记','Release package marker')+': '+(release||unknown));
        if (local && release && local!==release)
            rows.push(tr('两个提交标记不同，发行包标记可能属于旧版。','Commit markers differ; the release marker may be older.'));
        rows.push(tr('标记来自本机文件，不证明已正式发布。仅核对上述入口和类，不是整包验签，也无法判定本次通过哪个快捷方式启动。',
            'Markers are local files, not proof of publication. Only the listed entry points and classes are compared, not the entire package or the shortcut used to launch it.'));
        if (status==='mismatch' || status==='partial') rows.push(tr('先保存工作，核对快捷方式；如刚替换程序，请完全退出托盘后从预期入口重开。',
            'Save your work and check the shortcut. After a replacement, exit from the tray and reopen the intended application.'));
        return {rows,detail};
    }
    function draw(card,state) {
        const get=id=>card.querySelector('#runtime'+id);
        const report=get('Report'),copy=get('Copy'),check=get('Check');
        if (!report || !card.isConnected) return;
        report.replaceChildren();
        check.disabled=state.busy;
        copy.hidden=state.busy || !state.receipt;
        // Redrawing (including a new check or a locale change) retires any
        // pending clipboard feedback, even when the summary text is identical.
        state.copyRequest=null;
        get('CopyStatus').hidden=get('CopyText').hidden=true;
        get('CopyText').value='';
        report.dataset.status=state.busy?'checking':state.receipt?.status??'idle';
        if (state.busy) {report.textContent=tr('正在核对本机…','Checking local runtime…');return;}
        if (!state.receipt) return;
        const title=tr(...labels[state.receipt.status]),{rows,detail}=describe(state.receipt);
        const node=(tag,text)=>{
            const n=document.createElement(tag);n.textContent=text;return n;
        };
        report.append(node('strong',title),node('div',state.time));
        for (const text of rows) report.append(node('div',text));
        if (detail.length) {
            const section=document.createElement('details');
            section.append(node('summary',tr('查看 SHA-256 证据','Inspect SHA-256 evidence')));
            for (const text of detail) section.append(node('div',text));
            report.append(section);
        }
        state.summary=['MatHPC Workbench',state.time,title,...rows,...detail].join('\n');
    }
    function bind() {
        const card=document.getElementById('rdtAbout');
        if (!card?.querySelector('#runtimeEvidence')) return;
        const state=states.get(card)??{busy:false};
        states.set(card,state);
        const get=id=>card.querySelector('#runtime'+id);
        get('Check').onclick=async()=>{
            if (state.busy) return;
            state.busy=true;
            draw(card,state);
            let raw;
            try {raw=await window.rdtNative?.runtimeEvidence?.();} catch {}
            state.receipt=sanitize(raw,card.dataset.version,document.querySelector('meta[name="mathpc-index-sha256"]')?.content);
            state.time=new Date().toISOString();
            state.busy=false;
            draw(card,state);
        };
        get('Copy').onclick=async()=>{
            if (state.busy || !state.receipt) return;
            const status=get('CopyStatus'),box=get('CopyText'),summary=state.summary;
            const request=state.copyRequest={};
            box.hidden=status.hidden=true;
            let copied=false;
            try {await navigator.clipboard.writeText(summary);copied=true;} catch {}
            if (state.copyRequest!==request || !card.isConnected) return;
            if (copied) {
                status.textContent=tr('核对摘要已复制。','Summary copied.');
            } else {
                box.value=summary;box.hidden=false;box.select();
                status.textContent=tr('不能自动复制，请手动复制下方摘要。','Automatic copy unavailable. Copy the summary below.');
            }
            status.hidden=false;
        };
        draw(card,state);
    }
    window.rdtRuntimeEvidence=Object.freeze({markup,bind});
})();
