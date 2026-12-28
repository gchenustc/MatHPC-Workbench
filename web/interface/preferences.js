// Static interface templates. Login, backup, validation and RPCs stay with
// the desktop controllers. Always escape values originating in a profile.
(() => {
    'use strict';
    const {glyph}=window.rdtSymbols;
    function panel(icon,label,body,classes=''){
        return `<section class="card rdt-preference ${classes}"><h2>${glyph(icon)}<span>${label}</span></h2>${body}</section>`;
    }
    const project='https://github.com/gchenustc/MatHPC-Workbench';
    const autoKey='rdt-release-auto-v1',stampKey='rdt-release-auto-time-v1';
    const lang=(zh,en)=>window.rdtLocale?.language==='en'?en:zh;
    let release={status:'idle'},started=false,notify=()=>{};
    const notesViews=new WeakMap();
    const phases=['preparing','copying','downloading','verifying','staging','shutting-down','applying'];
    const running=()=>release.status==='checking'||phases.includes(release.status);
    function autoEnabled(){
        try{return localStorage.getItem(autoKey)==='1';}catch{return false;}
    }
    function about(version){
        if(!/^\d+\.\d+\.\d+$/.test(version))version='';
        const link=(url,label)=>`<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:var(--green);overflow-wrap:anywhere">${label}</a>`;
        const update=window.rdtNative?.checkRelease?`
            <section id="releaseSettings">
              <div class="rdt-setting-choice"><h3>${lang('软件更新','Software updates')}</h3>
                <div class="toolbar">
                  <button id="releaseCheck" data-glyph="refresh">${lang('检查更新','Check for updates')}</button>
                  <button hidden id="releaseCancel">${lang('取消更新','Cancel update')}</button>
                  <button hidden id="releaseOpen" aria-describedby="releaseManualHint">${lang('查看官方发布列表','View official releases')}</button>
                </div>
              </div>
              <p class="muted" id="releaseStatus" role="status"></p>
              <p hidden class="muted" id="releaseManualHint">${lang('在官方发布页中，安装版选 Windows x64 Setup EXE，便携版选 Windows x64 ZIP；同时下载对应的同名 .sha256 文件。','On the official release page, choose the Windows x64 Setup EXE for an installed copy or the Windows x64 ZIP for a portable copy. Download the matching .sha256 file too.')}</p>
              <progress id="releaseProgress" hidden style="width:100%;accent-color:var(--green)" aria-label="${lang('更新进度','Update progress')}"></progress>
              <div id="releaseReview" hidden>
                <h4 id="releaseNotesTitle"></h4>
                <div id="releaseNotes" role="region" aria-labelledby="releaseNotesTitle" tabindex="0" data-rdt-verbatim></div>
                <div class="toolbar">
                  <button hidden id="releaseLocal" aria-describedby="releaseActionHint">${lang('选择本地包并核验…','Select and verify a local package…')}</button>
                  <button hidden id="releaseApply" data-glyph="download" class="primary" aria-describedby="releaseNotesTitle releaseActionHint">${lang('下载并自动核验','Download and verify automatically')}</button>
                </div>
                <p hidden class="muted" id="releaseActionHint">${lang('核验通过后才会继续更新。请选择与当前安装类型匹配的官方包。','The update proceeds only after verification passes. Use the official package for this installation type.')}</p>
              </div>
              <label class="rdt-motion-pref" for="releaseAuto"><span>${lang('启动时检查 GitHub 正式版（每天最多一次）','Check stable GitHub releases on startup (at most once a day)')}</span>
                <input type="checkbox" id="releaseAuto"></label>
            </section>`:'';
        return `<h2>${glyph('info')}<span>${lang('关于','About')}</span></h2>
            <section>
              <div class="rdt-setting-choice"><strong>MatHPC Workbench ${version}</strong>
                <span>${lang('主作者','Lead author')} · Guo Chen</span></div>
              <p>${lang('开源仓库','Source repository')} · ${link(project,'gchenustc/MatHPC-Workbench')}</p>
              <p>${lang('赞助支持','Sponsorship')} · ${lang('支持项目持续开发','Support ongoing development')}</p>
              <p>${lang('意见反馈','Feedback')} · ${link(project+'/issues',lang('报告问题或提交建议','Report an issue or suggest a feature'))}</p>
            </section>${window.rdtRuntimeEvidence?.identityMarkup()??''}${window.rdtRuntimeEvidence?.markup()??''}${update}`;
    }
    function retryHint(){
        if(!Number.isFinite(release.retryAt)||release.retryAt<=Date.now()||release.retryAt>8.64e15)return '';
        const time=new Intl.DateTimeFormat(window.rdtLocale?.language||'zh-CN',{hour:'numeric',minute:'2-digit',month:'numeric',day:'numeric'}).format(release.retryAt);
        return lang('可于 '+time+' 后再查。','Check again after '+time+'.');
    }
    function releaseOffer(tag){
        if(tag==='v0.1.0')return lang('新版从 '+tag+' 重新编号','Version numbering restarts at '+tag);
        return lang('发现新版本 ','New version: ')+tag;
    }
    function statusText(){
        const {tag,status,received,total}=release;
        const mib=bytes=>(bytes/1048576).toFixed(2)+' MiB';
        const edition=release.mode==='portable'?lang('绿色版','Portable'):lang('安装版','Installed');
        switch(status){
        case 'idle':return lang('来源：项目官方 GitHub Releases。','Source: the project’s official GitHub Releases.');
        case 'checking':return lang('正在检查正式版…','Checking stable releases…');
        case 'checkCancelled':return lang('已取消等待检查结果。','Stopped waiting for the update check.');
        case 'available': {
            const found=releaseOffer(tag);
            if(total)return found+' · '+edition+' · '+mib(total);
            const message=release.packageStatus==='unavailable'?
                lang('。未找到与当前安装类型匹配的可校验更新包。','. No verifiable package matches this installation.'):
                lang('。暂未取得用于校验更新包的官方附件信息。','. Workbench could not obtain the official package details needed for verification.');
            return [found+message,retryHint()].filter(Boolean).join(' ');
        }
        case 'current':return lang('已是最新正式版。','You have the latest stable version.');
        case 'missing':return lang('未找到公开正式版。','No public stable release found.');
        case 'invalid':return lang('无法确认发布来源或版本号。','Could not confirm the release source or version.');
        case 'limited':return [lang('GitHub 暂时限制更新查询频率。','GitHub is temporarily rate-limiting update checks.'),retryHint()].filter(Boolean).join(' ');
        case 'forbidden':return [lang('GitHub 拒绝了本次更新查询。','GitHub denied this update check.'),retryHint()].filter(Boolean).join(' ');
        case 'preparing':return lang('正在确认更新包及校验信息…','Checking package details and checksum…');
        case 'downloading':return lang('正在下载 ','Downloading ')+Math.floor(received*100/total)+'% · '+mib(received)+' / '+mib(total);
        case 'copying':return lang('正在复制所选更新包到隔离目录…','Copying the selected package to private staging…');
        case 'shutting-down':return lang('正在确认工作台可以安全退出…','Checking that Workbench can close safely…');
        case 'verifying':return lang('正在校验大小和 SHA-256…','Verifying size and SHA-256…');
        case 'staging':return lang('正在准备原位更新…','Preparing the in-place update…');
        case 'applying':return lang('正在应用更新…','Applying the update…');
        case 'blocked':return lang('更新暂缓：有编辑、传输或其他窗口仍在使用。','Update paused: edits, transfers, a terminal, or another window are still active.');
        case 'cancelled':return lang('已取消更新。','Update cancelled.');
        case 'unavailable':return lang('无法确认当前安装类型或对应的更新包。','Could not identify this installation or its matching update package.');
        case 'failed':
            switch(release.stage){
            case 'download':
                if(release.reason==='limited')return [lang('下载阶段：官方服务暂时限制请求。','Download: the official service is limiting requests.'),retryHint()].filter(Boolean).join(' ');
                if(release.reason==='forbidden')return [lang('下载阶段：官方服务拒绝了下载请求。','Download: the official service denied the download request.'),retryHint()].filter(Boolean).join(' ');
                if(release.reason==='offline'||release.reason==='interrupted')return lang('下载阶段：网络不可用或传输中断。','Download: the network is unavailable or the transfer was interrupted.');
                return lang('下载阶段：官方应答无法验收。','Download: the official response could not be accepted.');
            case 'verify':return release.reason==='wrong-package'?
                lang('核验阶段：所选文件与官方包的名称、格式或大小不符。','Verification: the selected file does not match the official package name, type, or size.'):
                lang('核验阶段：包大小、格式或 SHA-256 校验不通过。未安装。','Verification: size, format, or SHA-256 did not match. Nothing was installed.');
            case 'select':return lang('无法打开本地文件选择框。','Could not open the local file picker.');
            case 'shutdown':return lang('无法安全移交更新，未请求退出。','Could not hand off the update safely. Workbench was not asked to quit.');
            default:return lang('未能准备安装或升级，当前版本未替换。','Could not prepare installation or upgrade. The current version was not replaced.');
            }
        default:return lang('暂时无法检查更新，请稍后重试。','Unable to check for updates. Try again later.');
        }
    }
    function checkedRelease(result){
        if(result?.status!=='available'){
            const status=['current','missing','invalid','limited','forbidden'].includes(result?.status)?result.status:'offline';
            return {status,retryAt:result?.retryAt};
        }
        const {tag,mode,notes,retryAt,source,packageStatus,notesStatus}=result;
        const version=typeof tag==='string'&&tag.length<=80&&
            /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(tag);
        if(!version||!version.slice(1).every(n=>Number.isSafeInteger(Number(n))))return {status:'invalid'};
        const tagOnly=source==='github-latest';
        // Preserve older bridge replies lacking the new fields, but never let an explicit
        // unknown/unavailable state or tag-only fallback enable either install action.
        const hasPackage=!tagOnly&&(packageStatus==='ready'||packageStatus===undefined)&&
            ['portable','installed'].includes(mode)&&!tag.includes('+')&&
            Number.isSafeInteger(result.total)&&result.total>0;
        const packageState=hasPackage?'ready':(!tagOnly&&packageStatus==='unavailable'?'unavailable':'unknown');
        const notesText=typeof notes==='string'?notes.replace(/\r\n?/g,'\n'):'';
        const haveNotes=!tagOnly&&(notesStatus==='available'||notesStatus===undefined)&&Boolean(notesText.trim());
        const noteState=haveNotes?'available':(!tagOnly&&notesStatus==='empty'?'empty':'unknown');
        return {status:'available',tag,mode,retryAt,total:hasPackage?result.total:0,packageStatus:packageState,
            notesStatus:noteState,notes:haveNotes?notesText:''};
    }
    function renderReview(get){
        const review=get('Review'),body=get('Notes'),title=get('NotesTitle');
        review.hidden=!release.tag;
        if(review.hidden){
            delete review.dataset.tag;
            notesViews.delete(review);
            title.textContent='';body.replaceChildren();
            return;
        }
        // Keep the reader in place through progress, but refresh stale placeholders if
        // the confirmed notes or language changes without a change in release tag.
        const {tag,notes,notesStatus}=release;
        const locale=window.rdtLocale?.language;
        const previous=notesViews.get(review);
        if(previous&&previous.tag===tag&&previous.notes===notes&&previous.notesStatus===notesStatus&&previous.locale===locale)return;
        notesViews.set(review,{tag,notes,notesStatus,locale});
        review.dataset.tag=tag;
        title.textContent=lang('更新内容','Release notes')+' · '+tag;
        body.scrollTop=0;
        body.replaceChildren();
        if(notesStatus!=='available'){
            body.textContent=notesStatus==='empty'?
                lang('该版本未提供更新说明正文。可查看发布页。','This release has no notes. You can still view its release page.'):
                lang('本次未取得更新说明。可到发布页阅读。','Workbench could not retrieve the release notes. You can read them on the release page.');
            return;
        }
        // Format only stand-alone headings. All release text, including URLs
        // and inline markup, stays literal and never becomes HTML or a link.
        let offset=0;
        for(const match of notes.matchAll(/^ {0,3}(#{1,4})[ \t]+(\S.*)$/gm)){
            const heading=document.createElement(match[1].length<=2?'h5':'h6');
            heading.textContent=match[2];
            body.append(notes.slice(offset,match.index),heading);
            offset=match.index+match[0].length;
        }
        body.append(notes.slice(offset));
    }
    function canApply(){
        return ['available','blocked','cancelled','failed'].includes(release.status)&&Boolean(release.tag&&release.total&&window.rdtNative?.applyRelease);
    }
    function refreshRelease(){
        if(!document.getElementById('releaseSettings'))return;
        const get=id=>document.getElementById('release'+id);
        get('Status').textContent=statusText();
        get('Check').disabled=running();
        renderReview(get);
        const open=get('Open');
        open.hidden=typeof window.rdtNative.openRelease!=='function';
        open.textContent=release.tag?lang('查看发布页','View release'):lang('查看官方发布列表','View official releases');
        const eligible=canApply();
        get('Apply').hidden=!eligible;
        get('Local').hidden=!eligible||!window.rdtNative.applyLocalRelease;
        get('ActionHint').hidden=!eligible;
        get('ManualHint').hidden=open.hidden||!((release.status==='available'&&release.packageStatus!=='ready')||
            ['limited','forbidden','offline','missing','invalid'].includes(release.status));
        get('Cancel').hidden=!running()||['shutting-down','applying'].includes(release.status);
        get('Cancel').textContent=release.status==='checking'?lang('取消等待','Stop waiting'):lang('取消更新','Cancel update');
        const progress=get('Progress');
        progress.hidden=!running()||release.status==='checking';
        if(['copying','downloading'].includes(release.status)){progress.max=release.total;progress.value=release.received;}
        else progress.removeAttribute('value');
    }
    async function checkRelease(automatic=false){
        if(running())return;
        const request=release={status:'checking'};
        refreshRelease();
        let result;
        try{result=await window.rdtNative.checkRelease();}
        catch{result={status:'offline'};}
        if(release!==request)return;
        release=checkedRelease(result);
        refreshRelease();
        if(automatic&&autoEnabled()&&release.status==='available')
            notify(releaseOffer(release.tag)+lang('。请在「设置 → 关于」查看。','. See Settings → About.'));
    }
    async function applyRelease(manual=false){
        if(!canApply())return;
        const {tag}=release;
        release={...release,status:'preparing'};
        refreshRelease();
        let result;
        try{result=await (manual?window.rdtNative.applyLocalRelease(tag):window.rdtNative.applyRelease(tag));}
        catch{result={status:'failed'};}
        if(release.tag!==tag)return;
        const valid=(result?.tag===undefined||result.tag===tag)&&['applying','blocked','cancelled','unavailable','failed'].includes(result?.status);
        release={...release,status:valid?result.status:'failed',stage:result?.stage,reason:result?.reason,retryAt:result?.retryAt};
        refreshRelease();
        if(!document.getElementById('releaseSettings'))notify(statusText());
    }
    function bindRelease(){
        window.rdtRuntimeEvidence?.bindIdentity();
        window.rdtRuntimeEvidence?.bind();
        if(!document.getElementById('releaseSettings'))return;
        const get=id=>document.getElementById('release'+id);
        get('Auto').checked=autoEnabled();
        get('Auto').onchange=e=>{
            try{localStorage.setItem(autoKey,e.target.checked?'1':'0');}
            catch{e.target.checked=autoEnabled();notify(lang('无法保存检查偏好。','Could not save the update preference.'));}
        };
        get('Check').onclick=()=>checkRelease();
        for(const [key,manual] of [['Apply',false],['Local',true]])get(key).onclick=e=>{
            if(e.isTrusted&&e.currentTarget.isConnected&&!e.currentTarget.hidden&&get('Review').dataset.tag===release.tag)void applyRelease(manual);
        };
        // The main process chooses a fixed official list when no verified tag is known.
        const openOfficial=()=>release.tag?window.rdtNative.openRelease(release.tag):window.rdtNative.openRelease();
        for(const [id,action] of [['Open',openOfficial],['Cancel',()=>window.rdtNative.cancelRelease()]]){
            get(id).onclick=async e=>{
                if(!e.isTrusted||!e.currentTarget.isConnected||e.currentTarget.hidden)return;
                if(id==='Cancel'&&release.status==='checking'){
                    // The native metadata call may be shared. Ignore its late result.
                    release={status:'checkCancelled'};
                    refreshRelease();
                    return;
                }
                if(!await action().catch(()=>false))notify(lang('操作未完成，请重试。','Could not complete the action. Try again.'));
            };
        }
        refreshRelease();
    }
    function startReleaseChecks(toast){
        if(started)return;
        started=true;
        notify=toast;
        window.addEventListener('rdt-language-change',()=>{
            const card=document.getElementById('rdtAbout');
            if(card){card.innerHTML=about(card.dataset.version);bindRelease();}
        });
        if(!window.rdtNative?.checkRelease)return;
        window.rdtNative.onReleaseProgress?.(event=>{
            if(!running()||release.status==='checking'||release.status==='applying')return;
            if(!phases.includes(event?.status)||
                event.tag!==undefined&&event.tag!==release.tag||event.total!==undefined&&event.total!==release.total)return;
            if(['copying','downloading'].includes(event.status)&&(!Number.isSafeInteger(event.received)||event.received<0||event.received>release.total))return;
            release={...release,status:event.status,received:event.received};
            refreshRelease();
        });
        if(!autoEnabled())return;
        try{
            const last=Number(localStorage.getItem(stampKey)),now=Date.now();
            if(last>0&&now>=last&&now-last<86400000)return;
            localStorage.setItem(stampKey,String(now));
        }catch{return;}
        void checkRelease(true);
    }
    const help=(label,text,details=false)=>window.rdtReading.markup(label,text,details);
    function settings(db){
        const profiles=panel('server','我的连接',`<div id="settingsServers"></div>
            ${db.servers.length ? '' : '<p class="muted">尚未添加服务器。可使用右上方的按钮添加 SSH 连接。</p>'}
            <div class="rdt-connection-tools">
              <div class="rd-reading-line"><span>断开将停止终端和文件浏览，保留配置。</span>${help('校园网络','需要校园网络的超算，请先连接学校 VPN。')}</div>
              <button id="disconnect" data-glyph="stop">断开当前连接</button>
            </div>`,'rdt-accounts');
        const appearance=panel('sliders','外观与语言',`<div class="rdt-setting-choice">
            <label for="uiLanguage">界面语言</label>
            <select id="uiLanguage" data-rdt-language>
              <option value="zh-CN" lang="zh-CN" translate="no">简体中文</option><option value="en" lang="en" translate="no">English</option>
            </select></div>
            <div class="rdt-themes" role="group" aria-label="外观">
              <button id="themeLight" data-glyph="sun">浅色</button>
              <button id="themeDark" data-glyph="moon">深色</button>
              <button id="themeAuto" data-glyph="local">跟随系统</button>
            </div>
            <div class="rdt-motion-pref rd-motion-row">
              <label for="rdtReduceMotion">减少界面动效</label>
              ${help('适用范围','取消勾选时遵循系统设置。轨迹播放和手动旋转不受影响。')}
              <input id="rdtReduceMotion" type="checkbox"></div>`);
        const reminders=panel('clock','提醒与后台检查',`<section>
            <div class="rd-reading-actions"><h3>密钥提醒</h3>${help('提醒时间','默认在到期前 7 天、1 天和当天提醒，可在连接设置中修改。提醒使用本机时间，系统省电模式可能延后通知。',true)}</div>
            <div class="rdt-setting-choice"><span class="muted">${db.notifications?'通知已开启':'通知未开启，首页仍显示到期状态'}</span>
              <button id="notify" data-glyph="settings">设置通知权限</button></div></section>
            <section><div class="rd-reading-actions"><h3>后台作业提醒</h3>${help('检查范围与频率','仅检查当前连接服务器上已关注的 Slurm 和 PBS 作业。前台约每 30 秒检查，开启后台检查后，最小化或隐藏到托盘时约每分钟检查一次。完全退出后停止。',true)}</div>
            <div class="rdt-setting-choice"><span class="badge">${db.backgroundJobs?'已开启':'已关闭'}</span>
              <button id="bgJobs" data-glyph="jobs" aria-pressed="${!!db.backgroundJobs}">${db.backgroundJobs?'关闭后台检查':'开启后台检查'}</button>
            </div></section>
            <section><div class="rd-reading-actions"><h3>Windows 作业通知</h3>${help('通知内容','当关注的作业完成、失败、超时、取消或异常停止时，在本机通知。通知只含作业号和状态。系统勿扰设置可能隐藏通知。',true)}</div>
            <div class="rdt-setting-choice"><button id="jobNotify" data-glyph="clock" aria-pressed="${!!db.jobNotifications}">${db.jobNotifications?'关闭作业通知':'开启作业通知'}</button>
              <button id="jobNotifyTest">测试通知</button>
            </div></section>`);
        const backup=panel('shield','备份与导出',`<section><h3>本软件备份</h3>
            <p class="muted">导出连接与收藏。恢复时只新增条目，不覆盖已有配置。</p>
            <div class="toolbar"><button id="backupExport" data-glyph="download">导出</button><button id="backupImport" data-glyph="history">恢复</button></div>
            </section><section><h3>导出到 SSH config</h3>
            <div class="rd-reading-line"><code>~/.ssh/config</code><span>不覆盖同名 Host，不写入密码或私钥内容。</span>
              ${help('如何使用','保存后可在系统终端运行 ssh 别名。密钥通过路径引用。')}</div>
            <div class="rdt-config-fields">
              <input id="rdAlias" placeholder="Host 别名，如 island-hpc" aria-label="Host 别名">
              <select id="rdCfgServer" aria-label="选择服务器"></select>
            </div><button id="rdExpCfg" data-glyph="fileCode" ${db.servers.length?'':'disabled'}>写入 SSH config</button></section>`);
        const history=panel('history','连接历史',`<div class="rdt-setting-choice">
            <span class="muted">记录每次连接的结果，最多保留 200 条。</span>
            <div class="toolbar"><button id="rdHist" data-glyph="history">查看历史</button>
            <button id="rdClr" class="danger" data-glyph="trash">清空历史</button></div></div>`,'rdt-pref-wide');
        const version=/^\d+\.\d+\.\d+$/.test(db.appVersion)?db.appVersion:'';
        return `<div class="rdt-preferences">${profiles}${appearance}${reminders}${backup}${history}
            <section id="rdtAbout" class="card rdt-preference rdt-pref-wide" data-version="${version}" data-rdt-verbatim>${about(version)}</section>
            <div id="rdOut" class="card rdt-pref-wide" role="status" style="display:none"></div></div>
            <p class="muted rdt-app-edition">MatHPC Workbench · 桌面版</p>`;
    }
    function edit(s,esc){
        return `<div class="form rdt-connection">
            <div class="rdt-connection-fields">
              <div class="wide"><label for="name">服务器名称</label>
                <input id="name" placeholder="例如 学校超算" value="${esc(s.name||'')}"></div>
              <div class="rdt-address-fields wide">
                <div><label for="host">主机地址</label><input id="host" autocapitalize="off" spellcheck="false" placeholder="login.example.edu.cn" value="${esc(s.host||'')}"></div>
                <div><label for="port">端口</label><input id="port" type="number" min="1" max="65535" value="${esc(s.port||22)}"></div>
              </div>
              <div><label for="user">用户名</label><input id="user" autocapitalize="off" spellcheck="false" value="${esc(s.user||'')}"></div>
              <div><label for="mode">登录方式</label><select id="mode"><option value="password">账号密码</option><option value="key">私钥文件</option></select></div>
            </div>
            <div id="passwordFields">
              <label for="password">账号密码（留空则连接时输入）</label><input type="password" id="password" autocomplete="off">
              <label class="check"><input type="checkbox" id="remember" ${s.remember?'checked':''}>在本机加密保存密码</label>
            </div>
            <div id="keyFields">
              <label for="keyButton">私钥文件（选择文件）</label>
              <button id="keyButton" data-glyph="key">${s.hasKey&&!s.keyPath?'已配置私钥 · 点击导入新私钥':'选择私钥文件…'}</button>
              <p class="muted" id="oldFingerprint">${s.hasKey&&s.keyPath?'当前私钥文件：'+esc(s.keyPath):(s.hasKey?'当前私钥：'+esc(s.keyFingerprint||'暂不可用'):'尚未选择私钥')}</p>
              ${s.hasKey?'<button id="inspectOldKey" data-glyph="shield">查看当前私钥指纹</button>':''}
              <p class="muted" id="newFingerprint">${s.hasKey?'新私钥尚未选择':''}</p>
              <div class="rd-reading-actions"><label for="keyPath">或填写私钥路径</label>${help('路径优先级','填写路径后，连接将直接使用该文件；优先级低于上方选择的私钥文件。')}</div>
              <div class="row"><input id="keyPath" autocapitalize="off" placeholder="私钥文件的完整路径" value="${esc(s.keyPath||s.rdKeyPath||'')}">
                <button id="keyBrowse" data-glyph="folderOpen" class="small">浏览…</button></div>
              <div class="rdt-connection-fields">
                <div><label for="expires">更换 / 到期时间（可留空）</label><input type="datetime-local" id="expires"></div>
                <div><label for="reminderDays">提前提醒天数</label>
                  <input id="reminderDays" value="${esc(s.reminderDays||'7,1,0')}" placeholder="30,14,7,1,0">
                <small class="rd-caption">逗号分隔，0 为到期时</small></div>
              </div>
              <p class="muted">时区 <b data-rdt-verbatim>${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</b></p>
              <label class="check"><input type="checkbox" id="stopExpired" ${s.stopExpired?'checked':''}>到期后，本机停止用此密钥发起新登录</label>
              <div class="rd-reading-line">${help('本机到期规则','此时间仅管理本机提醒及登录。超算端的授权有效期请以管理员配置为准。')}
                ${help('更换私钥','更换私钥会先验证新连接，验证成功后保存。私钥口令将在连接时单独询问。')}</div>
            </div>
            <label for="startPath">启动目录（可留空）</label>
            <input id="startPath" placeholder="默认进入账号主目录" value="${esc(s.start||'')}">
            <div class="toolbar rdt-save-connection">
              <button class="primary" data-glyph="shield" id="saveServer">验证连接并保存</button>
              ${s.id?'<button class="danger" data-glyph="trash" id="deleteServer">删除</button>':''}
            </div>
        </div>`;
    }
    window.rdtPreferences=Object.freeze({settings,edit,startReleaseChecks,bindRelease});
})();
