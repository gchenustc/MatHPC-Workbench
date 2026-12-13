// Static interface templates. Login, backup, validation and RPCs stay with
// the desktop controllers. Always escape values originating in a profile.
(() => {
    'use strict';
    const {glyph}=window.rdtSymbols;
    function panel(icon,label,body,classes=''){
        return `<section class="card rdt-preference ${classes}"><h2>${glyph(icon)}<span>${label}</span></h2>${body}</section>`;
    }
    function settings(db){
        const profiles=panel('server','我的连接',`<div id="settingsServers"></div>
            ${db.servers.length ? '' : '<p class="muted">尚未添加服务器。可使用右上方的按钮添加 SSH 连接。</p>'}
            <div class="rdt-connection-tools">
              <p class="muted">需要校园网络的超算，请先连接学校 VPN。断开后终端与文件浏览都会停止，配置保留。</p>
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
            <p class="muted">界面配色。选择会记住，下次打开沿用。</p>
            <label class="rdt-motion-pref" for="rdtReduceMotion">
              <span>减少界面动效</span><input id="rdtReduceMotion" type="checkbox"></label>
            <p class="muted">取消勾选时遵循系统设置。轨迹播放和手动旋转不受影响。</p>`);
        const reminders=panel('clock','提醒与后台检查',`<section>
            <h3>密钥提醒</h3>
            <p class="muted">默认在到期前 7 天、1 天和当天提醒，可在连接设置中修改。提醒使用本机时间，系统省电模式可能延后通知。</p>
            <div class="rdt-setting-choice"><span class="muted">${db.notifications?'通知已开启':'通知未开启，首页仍显示到期状态'}</span>
              <button id="notify" data-glyph="settings">设置通知权限</button></div></section>
            <section><h3>后台作业提醒</h3>
            <p class="muted">仅检查当前连接服务器上已关注的 Slurm 和 PBS 作业。前台约每 30 秒检查，开启后台检查后，最小化或隐藏到托盘时约每分钟检查一次。完全退出后停止。</p>
            <div class="rdt-setting-choice"><span class="badge">${db.backgroundJobs?'已开启':'已关闭'}</span>
              <button id="bgJobs" data-glyph="jobs" aria-pressed="${!!db.backgroundJobs}">${db.backgroundJobs?'关闭后台检查':'开启后台检查'}</button>
            </div></section>
            <section><h3>Windows 作业通知</h3>
            <p class="muted">当关注的作业完成、失败、超时、取消或异常停止时，在本机通知。通知只含作业号和状态。系统勿扰设置可能隐藏通知。</p>
            <div class="rdt-setting-choice"><button id="jobNotify" data-glyph="clock" aria-pressed="${!!db.jobNotifications}">${db.jobNotifications?'关闭作业通知':'开启作业通知'}</button>
              <button id="jobNotifyTest">测试通知</button>
            </div></section>`);
        const backup=panel('shield','备份与导出',`<section><h3>本软件备份</h3>
            <p class="muted">导出连接与收藏。恢复时只新增条目，不覆盖已有配置。</p>
            <div class="toolbar"><button id="backupExport" data-glyph="download">导出</button><button id="backupImport" data-glyph="history">恢复</button></div>
            </section><section><h3>导出到 SSH config</h3>
            <p class="muted">把某个连接写成 <code>~/.ssh/config</code> 里的一段，方便在系统终端直接 <code>ssh 别名</code>。只写公钥路径，不写密码或私钥内容；已存在的同名 Host 不会被覆盖。</p>
            <div class="rdt-config-fields">
              <input id="rdAlias" placeholder="Host 别名，如 island-hpc" aria-label="Host 别名">
              <select id="rdCfgServer" aria-label="选择服务器"></select>
            </div><button id="rdExpCfg" data-glyph="fileCode" ${db.servers.length?'':'disabled'}>写入 SSH config</button></section>`);
        const history=panel('history','连接历史',`<div class="rdt-setting-choice">
            <span class="muted">记录每次连接的结果，最多保留 200 条。</span>
            <div class="toolbar"><button id="rdHist" data-glyph="history">查看历史</button>
            <button id="rdClr" class="danger" data-glyph="trash">清空历史</button></div></div>`,'rdt-pref-wide');
        return `<div class="rdt-preferences">${profiles}${appearance}${reminders}${backup}${history}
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
              <label for="password">账号密码（留空时连接时输入）</label><input type="password" id="password" autocomplete="off">
              <label class="check"><input type="checkbox" id="remember" ${s.remember?'checked':''}>在本机加密保存密码</label>
            </div>
            <div id="keyFields">
              <label for="keyButton">私钥文件（选择文件）</label>
              <button id="keyButton" data-glyph="key">${s.hasKey&&!s.keyPath?'已配置私钥 · 点击导入新私钥':'选择私钥文件…'}</button>
              <p class="muted" id="oldFingerprint">${s.hasKey&&s.keyPath?'当前私钥文件：'+esc(s.keyPath):(s.hasKey?'当前私钥：'+esc(s.keyFingerprint||'暂不可用'):'尚未选择私钥')}</p>
              ${s.hasKey?'<button id="inspectOldKey" data-glyph="shield">查看当前私钥指纹</button>':''}
              <p class="muted" id="newFingerprint">${s.hasKey?'新私钥尚未选择':''}</p>
              <label for="keyPath">或私钥路径（可手填，如 C:\\Users\\你\\.ssh\\id_rsa）</label>
              <div class="row"><input id="keyPath" autocapitalize="off" placeholder="私钥文件的完整路径" value="${esc(s.keyPath||s.rdKeyPath||'')}">
                <button id="keyBrowse" data-glyph="folderOpen" class="small">浏览…</button></div>
              <p class="muted">填写路径后，连接将直接使用该文件；优先级低于上方选择的私钥文件。</p>
              <div class="rdt-connection-fields">
                <div><label for="expires">更换 / 到期时间（可留空）</label><input type="datetime-local" id="expires"></div>
                <div><label for="reminderDays">提前提醒天数（逗号分隔，0 为到期时）</label>
                  <input id="reminderDays" value="${esc(s.reminderDays||'7,1,0')}" placeholder="30,14,7,1,0"></div>
              </div>
              <p class="muted">时区 ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)} · 可自定义提前提醒的天数</p>
              <label class="check"><input type="checkbox" id="stopExpired" ${s.stopExpired?'checked':''}>到期后，本机停止用此密钥发起新登录</label>
              <p class="muted">此时间仅管理本机提醒及登录。超算端的授权有效期请以管理员配置为准。</p>
              <p class="muted">更换私钥会先验证新连接，验证成功后保存。私钥口令将在连接时单独询问。</p>
            </div>
            <label for="startPath">启动目录（可留空）</label>
            <input id="startPath" placeholder="默认进入账号主目录" value="${esc(s.start||'')}">
            <div class="toolbar rdt-save-connection">
              <button class="primary" data-glyph="shield" id="saveServer">验证连接并保存</button>
              ${s.id?'<button class="danger" data-glyph="trash" id="deleteServer">删除</button>':''}
            </div>
        </div>`;
    }
    window.rdtPreferences=Object.freeze({settings,edit});
})();
