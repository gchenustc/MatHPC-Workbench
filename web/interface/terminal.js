'use strict';

// Each tab owns an xterm, a PTY, and an input queue. Reconnecting replaces the
// connection token, so late reads, async paste and directory replies cannot
// cross into a different shell, even if it happens to use the same server.
class TerminalTab {
    constructor(number,server) {
        this.number=number;
        this.server=server;
        this.screen=new window.Terminal({
            cursorBlink:true, fontSize:13.5,
            fontFamily:'Consolas, "Cascadia Mono", "Courier New", monospace',
            lineHeight:1.25, scrollback:5000, theme:termTheme(), convertEol:false
        });
        if (window.FitAddon?.FitAddon) {
            this.fit=new window.FitAddon.FitAddon();
            this.screen.loadAddon(this.fit);
        }
        this.screen.onData(data=>this.send(data));
        this.screen.onResize(({cols,rows})=>this.resize(cols,rows));
        this.queue=Promise.resolve();
        this.session=null;
        this.ready=this.connecting=this.paused=false;
        this.lastCwd=this.typeBuf='';
        this.reported=false;
        this.dirRevision=this.cwdAt=this.readFailures=this.deferUntil=0;
        this.timer=null;
    }
    get visible() { return page==='terminal' && this===activeTerminal && !!$('#termHolder'); }
    get onScreen() { return !!this.floating || this.visible || (page==='terminal' && !!terminalPanes?.includes(this) && !!this.screen.element?.isConnected); }
    get status() { return this.ready?'ready':this.connecting?'connecting':'idle'; }
    get caption() {
        const saved=db.servers.find(s=>s.id===this.server);
        return this.number+' · '+(saved?.name||saved?.host||rdtLocale.text('终端'));
    }
    enqueue(fn) {
        const result=this.queue.then(fn);
        this.queue=result.catch(()=>{});
        return result;
    }
    send(data) {
        if (!this.ready) return;
        const session=this.session;
        this.enqueue(async()=>{
            if (session!==this.session) return;
            await rpc('ptyInput',{...session,data});
            if (session===this.session) await this.trackTyped(data,session);
        }).catch(()=>{
            if (session===this.session) toast(this.caption+' · '+rdtLocale.text('终端输入发送失败，请检查连接。'));
        });
    }
    resize(cols,rows) {
        if (this.ready && this.onScreen) rpc('ptyResize',{...this.session,cols,rows}).catch(()=>{});
    }
    async connect(server,directory='') {
        if (!server) { toast('请先添加服务器'); return; }
        this.disconnect();
        this.server=server;
        const session=this.session={server,terminalId:crypto.randomUUID()};
        this.connecting=true;
        this.paused=false;
        this.screen.reset();
        this.paint();
        return this.enqueue(async()=>{
            if (session!==this.session) return;
            try {
                const r=await rpc('ptyOpen',{...session,directory});
                if (session!==this.session) return;
                if (r.data) this.screen.write(r.data);
                if (this.onScreen) termDoFit();
                const {cols,rows}=this.screen;
                await rpc('ptyResize',{...session,cols,rows}).catch(()=>{});
                if (session!==this.session) return;
                this.ready=true;
                this.startPolling();
                this.refreshCwd();
                if (this.visible) this.screen.focus();
            } catch(e) {
                if (session!==this.session) return;
                this.disconnect();
                if (e.name!=='AbortError') this.screen.write('\r\n\x1b[31m'+rdtLocale.text('连接失败')+' · '+String(e.message||e)+'\x1b[0m\r\n');
            } finally {
                if (session===this.session) { this.connecting=false;this.paint(); }
            }
        });
    }
    // Queue the close after an in-flight open. Detach first so its late replies
    // cannot repaint the toolbar, type into the next shell or steal focus.
    disconnect(message='',failures=0) {
        this.directoryRead?.abort();
        const session=this.session;
        this.session=null;
        this.ready=this.connecting=false;
        this.paused=true;
        this.stopPolling();
        this.read=this.cwdRead=null;
        this.lastCwd=this.typeBuf='';
        this.reported=false;
        this.dirRevision++;
        this.cwdAt=this.deferUntil=0;
        this.readFailures=failures;
        this.paint();
        if (message) this.screen.write('\r\n\x1b[33m['+rdtLocale.text(message)+']\x1b[0m\r\n');
        if (session) return this.enqueue(()=>rpc('ptyClose',session).catch(()=>toast('终端断开请求失败，请检查连接。')));
    }
    stopPolling() {
        clearInterval(this.timer);
        this.timer=null;
    }
    startPolling() {
        this.stopPolling();
        if ((page!=='terminal'&&!this.floating) || !this.ready) return;
        this.timer=setInterval(()=>this.pull(),this.onScreen?60:600);
        this.pull();
    }
    pull() {
        if (!this.ready || this.read || performance.now()<this.deferUntil) return;
        const session=this.session;
        this.read=rpc('ptyRead',session).then(result=>{
            if (session!==this.session) return;
            this.readFailures=0;
            if (result.data) this.screen.write(result.data);
            if (!result.alive) this.disconnect('终端会话已结束，点击「重新连接」可重开',3);
            else if (this.visible && Date.now()-this.cwdAt>=900) this.refreshCwd();
        }).catch(()=>{
            if (session!==this.session) return;
            if (++this.readFailures<3) { this.deferUntil=performance.now()+400*this.readFailures;return; }
            this.disconnect('终端读取连续失败，请检查连接并重新连接。',3);
        }).finally(()=>{ if (session===this.session) this.read=null; });
    }
    paint() {
        this.floating?.update();
        if (page!=='terminal') return;
        const tab=$('#termTab'+this.number);
        if (tab) {
            tab.textContent=this.caption+(this.floating?' ↗':'');
            tab.dataset.status=this.status;
            tab.title=this.caption+(this.lastCwd?' · '+this.lastCwd:'');
        }
        if (!this.visible) return;
        const state=$('#termState');
        state.dataset.status=this.status;
        state.textContent=rdtLocale.text(this.ready?'已连接':this.connecting?'正在连接…':'未连接');
        $('#termServer').value=this.server;
        $('#termConnect').hidden=this.ready || this.connecting || this.readFailures>=3;
        $('#termConnect').disabled=!this.server;
        $('#termReconnect').hidden=!this.ready && !this.connecting && this.readFailures<3;
        $('#termReconnect').disabled=this.connecting || !this.server;
        $('#termClose').disabled=!this.session;
        $('#termToFiles').disabled=$('#termPasteBtn').disabled=!this.ready;
        $('#termCopyCwd').disabled=!this.lastCwd;
        $('#termCwd').value=this.lastCwd;
        $('#termCwdKind').hidden=!this.lastCwd || this.reported;
        $('#termZoomReset').textContent=Math.round(this.screen.options.fontSize/13.5*100)+'%';
    }
    applyCwd(result) {
        const cwd=result.cwd||'', reported=result.reported!==false;
        if (this.lastCwd===cwd && this.reported===reported) return;
        this.lastCwd=cwd;
        this.reported=reported;
        this.paint();
    }
    async snapshot(signal) {
        if (!this.ready) return;
        const session=this.session,revision=this.dirRevision;
        try {
            const result=await rpc('ptyCwd',session,signal);
            if (session===this.session && revision===this.dirRevision && typeof result?.cwd==='string' &&
                (!result.server||result.server===session.server) && result.alive!==false) return result;
        } catch {}
    }
    refreshCwd() {
        if (!this.ready || this.cwdRead) return;
        this.cwdAt=Date.now();
        const session=this.session,revision=this.dirRevision;
        this.cwdRead=this.snapshot().then(result=>{
            if (session===this.session && revision===this.dirRevision && result) this.applyCwd(result);
        }).finally(()=>{ if (session===this.session) this.cwdRead=null; });
        return this.cwdRead;
    }
    async suggestCwd(cwd,session) {
        if (!this.ready || session!==this.session) return;
        const revision=++this.dirRevision;
        try {
            const result=await rpc('ptySetCwd',{...session,cwd});
            if (session===this.session && revision===this.dirRevision && result?.alive!==false &&
                (!result?.server||result.server===session.server)) this.applyCwd(result?.cwd==null?{cwd,reported:false}:result);
        } catch {}
    }
    async trackTyped(chunk,session=this.session) {
        // Track only short, simple "cd" lines. Never keep arbitrary pasted
        // commands, passwords, history navigation or escape/control sequences.
        for(const ch of String(chunk || '')){
            if(session!==this.session)return;
            if(ch==='\r' || ch==='\n'){
                const line=this.typeBuf;
                this.typeBuf='';
                if(line)await this.applyCd(line.trim(),session);
            }else if(ch==='\x03' || ch==='\x15')this.typeBuf='';
            else if(this.typeBuf===null)continue;
            else if(ch==='\x7f' || ch==='\b')this.typeBuf=this.typeBuf.slice(0,-1);
            else if(ch<' ' || this.typeBuf.length>=4096)this.typeBuf=null;
            else{
                this.typeBuf+=ch;
                const trimmed=this.typeBuf.trimStart();
                if(trimmed && trimmed!=='c' && !/^cd(?: |$)/.test(trimmed))this.typeBuf=null;
            }
        }
    }
    async applyCd(line,session=this.session){
        const m=/^cd(?:\s+(.*))?$/.exec(line);
        if(!m)return;
        let arg=(m[1] || '').trim().replace(/^--\s+/,'');
        const literal=/^'[^']+'$/.test(arg);
        if(literal || /^"[^"]+"$/.test(arg))arg=arg.slice(1,-1);
        if(!arg || arg.startsWith('-') || (!literal && /[~$`*?[\]{}&|;<>\\()'"]/.test(arg)) ||
            (!arg.startsWith('/') && !this.lastCwd))return this.suggestCwd('',session);
        await this.suggestCwd(termNormPath(arg.startsWith('/')?arg:this.lastCwd+'/'+arg),session);
    }
}
function termNormPath(p) {
    const abs = p.startsWith('/');
    const out = [];
    for (const seg of p.split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') { if (out.length) out.pop(); continue; }
        out.push(seg);
    }
    return (abs ? '/' : '') + out.join('/');
}

const terminalTabs=[];
let terminalTiles=false;
let activeTerminal=null, terminalNumber=0, termResize, terminalPanes=null, terminalSelection=0;
const MAX_TERMINAL_TABS=8;

function createTerminal(server) {
    if (terminalTabs.length>=MAX_TERMINAL_TABS) {
        toast(rdtLocale.text('已打开 8 个终端标签，请先关闭一个。'));
        return null;
    }
    const tab=new TerminalTab(++terminalNumber,server);
    terminalTabs.push(tab);
    return tab;
}
function termStopPolling() {
    for (const tab of terminalTabs) if(!tab.floating)tab.stopPolling();
}
function disconnectTerminals(server) {
    for (const tab of terminalTabs) if (!server || tab.server===server) {
        if (tab.session) tab.disconnect('已断开');
        if (server && !db.servers.some(s=>s.id===server)) tab.server='';
    }
}
function terminalTabList() {
    const strip=$('#termTabs');
    strip.replaceChildren();
    for (const tab of terminalTabs) {
        const item=document.createElement('div'),button=document.createElement('button'),close=document.createElement('button');
        item.className='rdt-term-tab';
        item.setAttribute('role','presentation');
        item.classList.toggle('is-active',tab===activeTerminal);
        button.id='termTab'+tab.number;
        button.setAttribute('role','tab');
        button.setAttribute('aria-selected',String(tab===activeTerminal));
        button.setAttribute('data-rdt-verbatim','');
        button.tabIndex=tab===activeTerminal?0:-1;
        button.onclick=()=>mountTerminal(tab);
        button.onkeydown=e=>{
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            const index=terminalTabs.indexOf(tab),count=terminalTabs.length;
            if (e.key==='Delete') { e.preventDefault();closeTerminal(tab,true);return; }
            const next={ArrowLeft:(index+count-1)%count,ArrowRight:(index+1)%count,Home:0,End:count-1}[e.key];
            if (next===undefined) return;
            e.preventDefault();
            mountTerminal(terminalTabs[next],true);
        };
        close.className='term-tab-close';
        close.dataset.glyph='close';
        close.title=rdtLocale.text('关闭终端标签');
        close.setAttribute('aria-label',close.title+' · '+tab.caption);
        close.onclick=e=>closeTerminal(tab,e.detail===0 && document.activeElement===close);
        item.append(button,close);
        strip.append(item);
        tab.paint();
    }
    $('#termNew').disabled=terminalTabs.length>=MAX_TERMINAL_TABS;
    const selected=$('#termTab'+activeTerminal.number);
    selected.setAttribute('aria-controls','termHolder');
    $('#termHolder').setAttribute('aria-labelledby',selected.id);
    markTerminalPanes();
    selected.parentElement.scrollIntoView({block:'nearest',inline:'nearest'});
}
function terminalPaneFor(target) {
    const pane=target?.closest?.('.rdt-term-pane');
    return pane && terminalPanes?.find(t=>t.number===Number(pane.dataset.terminal));
}
function markTerminalPanes() {
    const split=$('#termSplit');
    const docked=terminalTabs.filter(t=>!t.floating),tile=$('#termTile'),pop=$('#termPop');
    tile.hidden=docked.length<3||!!activeTerminal.floating;
    tile.setAttribute('aria-pressed',String(terminalTiles));
    tile.textContent=rdtLocale.text(terminalTiles?'单屏':'多屏');
    tile.title=rdtLocale.text(terminalTiles?'单屏显示，点击标签切换会话':'平铺主窗口的终端标签');
    pop.textContent=rdtLocale.text(activeTerminal.floating?'移回主窗口':'独立窗口');
    pop.title=rdtLocale.text(activeTerminal.floating?'移回主窗口':'移到独立窗口，可拖到另一块显示器');
    pop.setAttribute('aria-label',pop.title);
    split.disabled=docked.length<2||!!activeTerminal.floating;
    split.setAttribute('aria-pressed',String(!!terminalPanes&&!terminalTiles));
    const title=split.disabled?'先打开第二个终端标签':terminalTiles?'切换到双屏':terminalPanes?'单屏显示，点击标签切换会话':'并排查看两个标签，输入只发给当前栏';
    split.title=rdtLocale.text(title);
    split.setAttribute('aria-label',split.title);
    split.textContent=rdtLocale.text(terminalPanes&&!terminalTiles?'单屏':'双屏');
    const holder=$('#termHolder');
    holder.setAttribute('role',terminalPanes?'group':'tabpanel');
    if(terminalPanes) {
        holder.removeAttribute('aria-labelledby');
        holder.setAttribute('aria-label',rdtLocale.text('并排终端'));
    } else holder.removeAttribute('aria-label');
    for(const item of terminalPanes||[]) {
        const pane=$('#termPane'+item.number);
        const caption=pane.querySelector('.rdt-pane-title');
        const current=item===activeTerminal;
        pane.classList.toggle('is-active',current);
        caption.setAttribute('aria-pressed',String(current));
        caption.textContent=item.caption+(current?' · '+rdtLocale.text('当前栏'):'');
        caption.title=rdtLocale.text('切换到此终端')+' · '+item.caption;
        $('#termTab'+item.number).setAttribute('aria-controls',pane.id);
    }
}
function selectTerminal(tab) {
    activeTerminal?.directoryRead?.abort();
    terminalSelection++;
    activeTerminal=tab;
}

// Change the input target without detaching either xterm. Reparenting on
// pointerdown loses selections and can redirect a delayed paste.
function activateTerminalPane(tab) {
    if(!terminalPanes?.includes(tab)||tab===activeTerminal)return;
    $('#termContext').hidden=true;
    selectTerminal(tab);
    terminalTabList();
    tab.refreshCwd();
}

// Only the xterm DOM changes owner. Keep the same emulator, buffer, PTY,
// connection token and input queue for the entire life of the tab.
function placeTerminal(tab,parent) {
    if(tab.screen.element)parent.append(tab.screen.element);
    // On a previously opened terminal xterm updates its browser window here.
    tab.screen.open(parent);
    tab.screen.options.theme=termTheme();
}
function dockTerminal(tab,select=false,closing=false) {
    const floating=tab.floating;
    if(!floating)return;
    tab.floating=null;
    clearInterval(floating.watch);
    if(!closing){
        const fragment=document.createElement('div');
        if(tab.screen.element)fragment.append(tab.screen.element);
        if(page==='terminal'&&$('#termHolder')){
            if(select||activeTerminal===tab||terminalTiles)mountTerminal(select?tab:activeTerminal);
            else terminalTabList();
        }
        if(page!=='terminal')tab.stopPolling();
        else tab.startPolling();
    }
    if(!floating.win.closed)floating.win.close();
}
function floatTerminal(tab) {
    if(tab.floating)return tab.floating.win.focus();
    const win=window.open('about:blank','rdt-terminal-'+crypto.randomUUID(),'popup,width=920,height=630');
    if(!win){toast('未能打开独立窗口，请允许弹窗。');return;}
    const doc=win.document;
    const node=(tag,text)=>{
        const n=doc.createElement(tag);
        if(text)n.textContent=text;
        return n;
    };
    const css=node('link');
    css.rel='stylesheet';css.href=new URL('vendor/xterm.css',location.href).href;
    const style=node('style');
    style.textContent='*{box-sizing:border-box}body{margin:0;display:flex;flex-direction:column;height:100dvh;font:14px system-ui,sans-serif}header{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid #8397b952}strong{flex:1;min-width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}small{font-weight:600}button{font:inherit;color:inherit;background:#7099e41a;padding:6px 11px;border:1px solid #7099e461;border-radius:7px;cursor:pointer}button:focus-visible,button:hover{outline:2px solid #5291f2}main{min-height:0;flex:1;padding:8px;overflow:hidden}.xterm{height:100%}';
    const bar=node('header'),caption=node('strong'),state=node('small'),back=node('button'),pane=node('main');
    back.type='button';back.onclick=()=>dockTerminal(tab,true);
    const copy=node('button'),paste=node('button');
    copy.type=paste.type='button';
    copy.dataset.termCopy=paste.dataset.termPaste=back.dataset.termDock='';
    state.setAttribute('role','status');
    bar.append(caption,state,copy,paste,back);doc.body.append(bar,pane);
    const fit=()=>{if(tab.floating?.win===win&&!win.closed)tab.fit?.fit();};
    const update=()=>{
        if(win.closed)return;
        const theme=termTheme();
        doc.body.style.backgroundColor=theme.background;
        doc.body.style.color=theme.foreground;
        doc.documentElement.lang=document.documentElement.lang;
        doc.title=caption.textContent=tab.caption;
        caption.title=tab.lastCwd;
        state.textContent=rdtLocale.text(tab.ready?'已连接':tab.connecting?'正在连接…':'未连接');
        state.style.color=tab.ready?theme.green:theme.red;
        back.textContent=rdtLocale.text('移回主窗口');
        copy.textContent=rdtLocale.text('复制');
        paste.textContent=rdtLocale.text('粘贴');
        paste.disabled=!tab.ready;
    };
    // Capture the window and connection, even if the main page changes while
    // the system clipboard is asking for permission.
    const current=()=>tab.floating?.win===win&&!win.closed;
    const note=message=>{
        if(!current())return;
        state.textContent=rdtLocale.text(message);
        win.setTimeout(()=>{if(current())update();},2200);
    };
    copy.onclick=async()=>{
        const text=tab.screen.getSelection();
        if(!text)return note('先选中要复制的内容');
        try {
            if(window.rdtNative?.copyTerminal) {
                if(!await window.rdtNative.copyTerminal(text))throw Error('clipboard');
            } else await win.navigator.clipboard.writeText(text);
            note('已复制');
        } catch {note('复制失败');}
    };
    paste.onclick=async()=>{
        const session=tab.session;
        if(!current()||!tab.ready)return;
        try {
            const text=await win.navigator.clipboard.readText();
            if(!current()||!tab.ready||tab.session!==session||!text)return;
            tab.screen.paste(text);tab.screen.focus();
        } catch {note('无法读取剪贴板');}
    };
    tab.floating={win,update};
    const restore=()=>{if(tab.floating?.win===win)dockTerminal(tab);};
    win.addEventListener('pagehide',restore,{once:true});
    tab.floating.watch=setInterval(()=>{if(win.closed)restore();},500);
    win.addEventListener('resize',fit);
    win.addEventListener('keydown',e=>{
        if(!e.ctrlKey||e.altKey||e.metaKey||!['+','=','-','0'].includes(e.key))return;
        e.preventDefault();
        tab.screen.options.fontSize=e.key==='0'?13.5:Math.max(8,Math.min(32,tab.screen.options.fontSize+(e.key==='-'?-1:1)*1.5));
        fit();
    });
    css.onload=fit;doc.head.append(css,style);
    update();
    placeTerminal(tab,pane);
    const remaining=terminalTabs.filter(t=>!t.floating);
    const next=terminalPanes?.find(t=>!t.floating)??remaining[0]??tab;
    if(terminalPanes?.includes(tab))terminalPanes=null;
    mountTerminal(next);
    fit();win.focus();tab.screen.focus();
}
function floatingPlaceholder(tab,holder) {
    const box=document.createElement('div'),message=document.createElement('strong');
    box.className='rdt-term-floating';message.textContent=rdtLocale.text('此终端已在独立窗口打开');
    box.append(message);
    for(const [label,action] of [['显示窗口',()=>tab.floating?.win.focus()],['移回主窗口',()=>dockTerminal(tab,true)]]) {
        const b=document.createElement('button');
        b.type='button';b.textContent=rdtLocale.text(label);b.onclick=action;box.append(b);
    }
    holder.append(box);
}

function toggleTerminalTiles(){
    terminalTiles=!terminalTiles;
    terminalPanes=null;
    mountTerminal(activeTerminal);
}

function toggleTerminalSplit() {
    const docked=terminalTabs.filter(t=>!t.floating);
    if(docked.length<2||activeTerminal.floating)return;
    if(terminalTiles){terminalTiles=false;terminalPanes=null;}
    if(terminalPanes)terminalPanes=null;
    else {
        const i=docked.indexOf(activeTerminal);
        const other=docked[i===0?1:i-1];
        terminalPanes=i===0?[activeTerminal,other]:[other,activeTerminal];
    }
    mountTerminal(activeTerminal);
}
function mountTerminal(tab,focusTab=false) {
    const holder=$('#termHolder');
    $('#termContext').hidden=true;
    if(tab.floating){terminalPanes=null;terminalTiles=false;}
    if(terminalTiles) {
        terminalPanes=terminalTabs.filter(t=>!t.floating);
        if(terminalPanes.length<3) {
            terminalTiles=false;
            if(terminalPanes.length<2)terminalPanes=null;
        }
    }
    if(terminalPanes && !terminalPanes.includes(tab)) {
        const index=terminalPanes.indexOf(activeTerminal);
        terminalPanes[index<0?1:index]=tab;
    }
    selectTerminal(tab);
    holder.classList.toggle('is-split',!!terminalPanes);
    holder.classList.toggle('is-tiled',terminalTiles);
    holder.replaceChildren();
    if(tab.floating)floatingPlaceholder(tab,holder);
    for(const item of terminalPanes||(tab.floating?[]:[tab])) {
        let mount=holder;
        if(terminalPanes) {
            const pane=document.createElement('section'),caption=document.createElement('button');
            pane.className='rdt-term-pane';
            pane.dataset.terminal=String(item.number);
            pane.id='termPane'+item.number;
            pane.setAttribute('aria-labelledby','termTab'+item.number);
            caption.className='rdt-pane-title';
            caption.setAttribute('data-rdt-verbatim','');
            caption.onclick=()=>{activateTerminalPane(item);item.screen.focus();};
            pane.addEventListener('pointerdown',()=>activateTerminalPane(item),true);
            pane.addEventListener('focusin',()=>activateTerminalPane(item));
            mount=document.createElement('div');
            mount.className='rdt-pane-screen';
            pane.append(caption,mount);
            holder.append(pane);
        }
        placeTerminal(item,mount);
    }
    terminalTabList();
    termDoFit();
    if (focusTab) $('#termTab'+tab.number).focus();
    else if (tab.floating) {tab.floating.win.focus();tab.screen.focus();}
    else tab.screen.focus();
    for (const item of terminalTabs) item.startPolling();
    tab.refreshCwd();
}
function newTerminal(server) {
    const tab=createTerminal(server);
    if (!tab) { activeTerminal.paint();return; }
    mountTerminal(tab);
    if (server) tab.connect(server);
}
function closeTerminal(tab,focusTab=false) {
    const index=terminalTabs.indexOf(tab);
    if (index<0) return;
    if (tab.session && !confirm(tab.caption+'\n'+rdtLocale.text('关闭此标签会断开当前终端，正在运行的前台任务可能停止。确认关闭？'))) return;
    dockTerminal(tab,false,true);
    tab.disconnect();
    terminalTabs.splice(index,1);
    tab.screen.dispose();
    if (terminalPanes?.includes(tab)) {
        // Removing a background tile must not redirect the next keystroke.
        // Only move to a neighbour when the selected shell itself was closed.
        const pane=terminalPanes.indexOf(tab);
        const survivor=activeTerminal!==tab ? activeTerminal : terminalPanes[pane+1]||terminalPanes[pane-1];
        terminalPanes=null;
        mountTerminal(survivor,focusTab);
        return;
    }
    if (activeTerminal!==tab) {
        terminalTabList();
        if (focusTab) $('#termTab'+activeTerminal.number).focus();
        else if (!activeTerminal.floating) activeTerminal.screen.focus();
        return;
    }
    let next=terminalTabs[Math.min(index,terminalTabs.length-1)];
    if (!next) {next=createTerminal(tab.server);next.paused=true;}
    mountTerminal(next,focusTab);
}
async function terminalFromFiles(server,directory) {
    // A live PTY might be editing a file, reading a password or holding an
    // unfinished command. Never send keystrokes to navigate it.
    let tab=activeTerminal;
    if (tab?.ready && !tab.floating && tab.server===server) {
        const origin=$('#openInTerm'), selection=terminalSelection;
        const session=tab.session, revision=tab.dirRevision;
        // readForPage returns undefined when navigation cancelled the request.
        // An unreported directory is different: open a fresh tab for it.
        const reply=await readForPage(async signal=>({current:await tab.snapshot(signal)}));
        if (!reply || !origin?.isConnected || page!=='files' || serverId!==server || (path||'/')!==directory ||
            tab!==activeTerminal || tab.floating || selection!==terminalSelection ||
            session!==tab.session || revision!==tab.dirRevision) return;
        const {current}=reply;
        if (current?.reported===true && current.server===server && current.cwd===directory) {
            tab.applyCwd(current);
            page='terminal';
            render();
            return;
        }
    }
    if (!tab || tab.floating || tab.session || (tab.server && tab.server!==server)) tab=createTerminal(server);
    if (!tab) return;
    if (terminalPanes && !terminalPanes.includes(tab)) {
        const index=terminalPanes.indexOf(activeTerminal);
        terminalPanes[index<0?1:index]=tab;
    }
    activeTerminal=tab;
    const connection=tab.connect(server,directory);
    page='terminal';
    render();
    await connection;
}
function termDoFit() {
    for(const tab of terminalPanes||[activeTerminal])if(tab?.onScreen)tab.fit?.fit();
    if (page!=='terminal' || !activeTerminal) return;
    // The tab and its close button stay together even after a resize.
    const strip=$('#termTabs'), item=$('#termTab'+activeTerminal.number)?.parentElement;
    if (strip && item) {
        const tab=item.getBoundingClientRect(), bar=strip.getBoundingClientRect();
        if (tab.left<bar.left) strip.scrollLeft+=tab.left-bar.left;
        else if (tab.right>bar.right) strip.scrollLeft+=tab.right-bar.right;
    }
    if (terminalTiles) $('#termPane'+activeTerminal.number)?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function termZoom(dir) {
    const tab=activeTerminal;
    const screen=tab.screen;
    screen.options.fontSize=dir===0?13.5:Math.max(8,Math.min(32,screen.options.fontSize+dir*1.5));
    tab.paint();
    requestAnimationFrame(()=>{ if (tab.visible) termDoFit(); });
}
function termOpenInFiles() {
    const tab=activeTerminal, origin=$('#termCwd'), session=tab.session, revision=tab.dirRevision;
    return task(async()=>{
        // Keep both the path query and the following list tied to this tab.
        // Either page navigation or a different input target can cancel them.
        const controller=tab.directoryRead=new AbortController();
        try {
            const result=await readForPage(signal=>tab.snapshot(signal),controller);
            if (controller.signal.aborted || !origin?.isConnected || !tab.visible ||
                tab.session!==session || tab.dirRevision!==revision) return;
            if (!result?.cwd) { toast(rdtLocale.text('终端还没有上报当前目录')); return; }
            await loadDir(tab.server,result.cwd,true,false,controller);
        } finally {
            if (tab.directoryRead===controller) tab.directoryRead=null;
        }
    });
}

window.addEventListener('pagehide',e=>{
    if (e.persisted) return;
    for (const tab of terminalTabs)dockTerminal(tab,false,true);
    termStopPolling();
    for (const tab of terminalTabs) if (tab.session) rpc('ptyClose',tab.session).catch(()=>{});
});
