'use strict';
// Real xterm instances and page navigation. Synthetic PTYs let us delay one
// reply while the other tab stays responsive. SSH transport has a loopback test.
module.exports=async({cdp,wait,nav,click,assert,sid,screenshot})=>{
    const run=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    async function openWindow(){
        const {x,y}=await cdp.eval('(()=>{const b=$("#termPop");b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
        for(const type of ['mousePressed','mouseReleased'])await cdp.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
    }
    const ready=n=>wait('ready tab '+n,'activeTerminal?.number==='+n+' && activeTerminal.ready && !activeTerminal.connecting && !!$("#termCwd")?.value');
    const resize=async(width,height)=>{
        await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await settle();
    };
    await wait('home ready','!!document.querySelector("#resumeFiles")?.onclick');
    await run(sid=>{
        const original=rpc;
        db.servers.push({...db.servers[0],id:'other',name:'Second shell'});
        window.tabFake={sessions:new Map(),closed:[],sent:[],errors:[],next:0,allow:false};
        window.confirm=message=>{tabFake.prompt=message;return tabFake.allow;};
        window.rdtNative.copyTerminal=async text=>{tabFake.copied=text;return true;};
        Object.defineProperty(navigator.clipboard,'readText',{configurable:true,value:()=>new Promise(r=>{tabFake.paste=r;})});
        rpc=async(action,p,...more)=>{
            if (action==='list' && tabFake.holdList) {
                tabFake.holdList=false;
                await new Promise(resolve=>{
                    tabFake.releaseList=resolve;
                    more[0]?.addEventListener('abort',()=>{tabFake.listAborted=true;resolve();},{once:true});
                });
                return {path:p.path,entries:[]};
            }
            if (!action.startsWith('pty')) return original(action,p,...more);
            const f=tabFake,id=p.terminalId;
            if (!id || ![sid,'other'].includes(p.server)) f.errors.push(action+' missing id');
            if (action==='ptyOpen'){
                if(f.sessions.has(id))f.errors.push('duplicate');
                const index=++f.next;
                f.sessions.set(id,{server:p.server,cwd:p.directory||'/mock/文件 '+index,out:''});
                if(f.hold){f.hold=false;await new Promise(r=>{f.open=r;});}
                return {data:'session '+index+'\r\n'};
            }
            const s=f.sessions.get(id);
            if (!s || s.server!==p.server) f.errors.push(action+' wrong target');
            if(action==='ptyClose'){ f.sessions.delete(id);f.closed.push(id);return {}; }
            if(action==='ptyRead'){
                if(f.delayed===id){
                    f.delayed='';
                    await new Promise(r=>{f.read=r;});
                    return {data:'old session response',alive:true};
                }
                const data=s.out;s.out='';
                return {data,alive:true};
            }
            if(action==='ptyCwd' && f.holdCwd===id){
                f.holdCwd=null;
                await new Promise(resolve=>{
                    f.releaseCwd=resolve;
                    more[0]?.addEventListener('abort',()=>{f.aborted=true;resolve();},{once:true});
                });
            }
            if(action==='ptyInput')f.sent.push([id,p.data]);
            if(action==='ptySetCwd')s.cwd=p.cwd;
            if(action==='ptyCwd' || action==='ptySetCwd')return {server:p.server,cwd:s.cwd,alive:true,reported:action==='ptyCwd'&&!s.estimated};
            return {};
        };
        return true;
    },sid);
    if(process.env.RDT_TERMINAL_DIRECTORY_ONLY==='1'){
        return require('./terminal-directory-live.cjs')({cdp,wait,nav,click,assert,sid,screenshot,run,settle,ready,resize,openWindow});
    }
    await nav('终端');await ready(1);
    const first=await cdp.eval('activeTerminal.session.terminalId');
    await click('#termCopyCwd');
    assert.equal(await cdp.eval('tabFake.copied'),'/mock/文件 1');
    await click('#termNew');await ready(2);
    const second=await cdp.eval('activeTerminal.session.terminalId');
    assert.notEqual(second,first);
    await resize(1360,860);
    await click('#termSplit');await settle();
    await screenshot?.('10a-terminal-split');
    assert.deepEqual(await cdp.eval('[...document.querySelectorAll(".rdt-term-pane")].map(p=>p.dataset.terminal).sort()'),['1','2']);
    assert.equal(await cdp.eval('document.querySelectorAll(".rdt-term-pane.is-active").length'),1);
    await click('#termPane1 .rdt-pane-title');await ready(1);
    assert.equal(await cdp.eval('document.querySelector("#termPane1").classList.contains("is-active")'),true);
    await cdp.eval('activeTerminal.screen.input("SPLIT_ONE\\r",true)');
    await wait('split input belongs to first','tabFake.sent.length===1');
    assert.deepEqual(await cdp.eval('tabFake.sent[0]'),[first,'SPLIT_ONE\r']);
    await click('#termPasteBtn');
    await wait('split paste pending','!!tabFake.paste');
    await click('#termPane2 .rdt-pane-title');await ready(2);
    await cdp.eval('tabFake.paste("STALE_SPLIT")');await settle();
    assert.equal(await cdp.eval('tabFake.sent.length'),1);
    assert.equal(await cdp.eval('document.querySelector("#termPane2").classList.contains("is-active")'),true);
    await cdp.eval('activeTerminal.screen.input("SPLIT_TWO\\r",true)');
    await wait('split input belongs to second','tabFake.sent.length===2');
    assert.deepEqual(await cdp.eval('tabFake.sent[1]'),[second,'SPLIT_TWO\r']);
    await resize(390,720);
    assert.equal(await cdp.eval('(()=>{const a=document.querySelector("#termPane1").getBoundingClientRect(),b=document.querySelector("#termPane2").getBoundingClientRect();return b.top>=a.bottom-1})()'),true);
    await click('#termSplit');
    assert.equal(await cdp.eval('tabFake.sessions.size===2 && terminalTabs.length===2 && terminalTabs.every(t=>t.ready)'),true);
    assert.equal(await cdp.eval('document.querySelectorAll(".rdt-term-pane").length'),0);
    await resize(1360,860);
    await cdp.eval('activeTerminal.screen.input("ONLY_TWO",true)');
    await wait('typed in second','tabFake.sent.length===3');
    assert.deepEqual(await cdp.eval('tabFake.sent[2]'),[second,'ONLY_TWO']);
    await click('#termPasteBtn');
    await click('#termTab1');await ready(1);
    await cdp.eval('tabFake.paste("STALE");activeTerminal.screen.input("cd /work\\r",true)');
    await wait('typed in first','$("#termCwd").value==="/work"');
    assert.deepEqual(await cdp.eval('tabFake.sent.slice(3)'),[[first,'cd /work\r']]);
    await cdp.eval('tabFake.sessions.get(terminalTabs[1].session.terminalId).out="second only"');
    await click('#termTab2');await ready(2);
    await wait('second mounted','activeTerminal.screen.buffer.active.getLine(1)?.translateToString(true)==="second only"');
    assert.equal(await cdp.eval('$("#termCwd").value'),'/mock/文件 2');
    await cdp.eval('$("#termServer").value="other";$("#termServer").dispatchEvent(new Event("change"))');
    await ready(3);assert.equal(await cdp.eval('activeTerminal.server'),'other');
    assert.equal(await cdp.eval('tabFake.sessions.size'),3);
    await click('#termTile');await settle();
    assert.equal(await cdp.eval('document.querySelectorAll("#termHolder .xterm").length'),3);
    await click('#termPane2 .rdt-pane-title');await ready(2);
    await screenshot?.('10b-terminal-grid');
    await click('#termTile');await settle();
    assert.equal(await cdp.eval('document.querySelectorAll("#termHolder .xterm").length'),1);
    await click('#termTab3');await ready(3);
    const third=await cdp.eval('activeTerminal.session.terminalId');
    await openWindow();
    await wait('third detached','terminalTabs[2].floating?.win.document.querySelector(".xterm") && activeTerminal.number===1');
    await cdp.eval('terminalTabs[2].screen.input("detached",true);activeTerminal.screen.input("docked",true)');
    await wait('two windows two ptys','tabFake.sent.length===6');
    assert.deepEqual(await cdp.eval('tabFake.sent.slice(4).sort()'),[[third,'detached'],[first,'docked']].sort());
    await nav('概览');
    assert.equal(await cdp.eval('terminalTabs.filter(t=>t.timer!==null).length'),1);
    await cdp.eval('tabFake.sessions.get(terminalTabs[2].session.terminalId).out="independent pane"');
    await wait('detached tab still receiving','terminalTabs[2].screen.buffer.active.getLine(1)?.translateToString(true)==="independent pane"');
    await cdp.eval('terminalTabs[2].floating.win.close()');
    await wait('return when popup closes','!terminalTabs[2].floating');
    assert.equal(await cdp.eval('terminalTabs.every(t=>t.timer===null)'),true);
    await nav('终端');await ready(1);
    await click('#termTab3');await ready(3);await settle();
    assert.equal(await cdp.eval('activeTerminal.screen.element.ownerDocument===document'),true);
    assert.equal(await cdp.eval('activeTerminal.screen.buffer.active.getLine(1).translateToString(true)'),'independent pane');
    await openWindow();
    await wait('detach again','!!terminalTabs[2].floating');
    await cdp.eval(`(()=>{
        const tab=terminalTabs[2],pop=tab.floating.win;
        tab.screen.select(0,0,7);
        pop.document.querySelector("[data-term-copy]").click();
        Object.defineProperty(pop.navigator.clipboard,"readText",{configurable:true,value:()=>new Promise(r=>tabFake.popPaste=r)});
        pop.document.querySelector("[data-term-paste]").click();
    })()`);
    await wait('independent clipboard','!!tabFake.popPaste && tabFake.copied==="session"');
    await cdp.eval('tabFake.popPaste("floating paste")');
    await wait('independent paste target','tabFake.sent.length===7');
    assert.deepEqual(await cdp.eval('tabFake.sent.at(-1)'),[third,'floating paste']);
    await cdp.eval('tabFake.popPaste=null;terminalTabs[2].floating.win.document.querySelector("[data-term-paste]").click()');
    await wait('independent paste pending','!!tabFake.popPaste');
    await cdp.eval('terminalTabs[2].floating.win.document.querySelector("[data-term-dock]").click()');
    await cdp.eval('tabFake.popPaste("STALE_FLOATING")');
    await ready(3);await settle();
    assert.equal(await cdp.eval('terminalTabs[2].session.terminalId'),third);
    assert.equal(await cdp.eval('tabFake.sent.length'),7);
    await nav('概览');
    assert.equal(await cdp.eval('terminalTabs.every(t=>t.timer===null)'),true);
    await nav('终端');await ready(3);
    assert.equal(await cdp.eval('tabFake.next'),3);
    await click('#termTab1');await ready(1);
    assert.equal(await cdp.eval('$("#termCwd").value'),'/work');
    await cdp.eval('tabFake.delayed=activeTerminal.session.terminalId');
    await wait('held read','!!tabFake.read');
    await click('#termReconnect');await ready(1);
    await cdp.eval('tabFake.read()');await settle();
    assert.ok(await cdp.eval('activeTerminal.screen.buffer.active.getLine(0).translateToString(true).startsWith("session 4")'));
    assert.equal(await cdp.eval('activeTerminal.screen.buffer.active.getLine(1).translateToString(true)'),'');
    assert.equal(await cdp.eval('tabFake.sessions.size'),3);
    assert.deepEqual(await cdp.eval('tabFake.closed'),[first]);
    await click('#termSplit');await settle();
    assert.equal(await cdp.eval('document.querySelectorAll("#termHolder .xterm").length'),2);
    await click('#termTab2 + button');
    assert.ok(await cdp.eval('tabFake.prompt.includes("前台任务")&&terminalTabs.length===3'));
    await cdp.eval('tabFake.allow=true');await click('#termTab2 + button');
    await wait('only tab 2 closed','tabFake.sessions.size===2 && terminalTabs.length===2');
    assert.deepEqual(await cdp.eval('tabFake.closed'),[first,second]);
    assert.equal(await cdp.eval('document.querySelectorAll("#termHolder .xterm").length'),1);
    await ready(1);
    await cdp.eval('tabFake.hold=true');await click('#termNew');
    await wait('held open','!!tabFake.open');
    await click('#termTab4 + button');await cdp.eval('tabFake.open()');
    await wait('late open cannot remain','tabFake.sessions.size===2 && terminalTabs.every(t=>t.ready)');
    await click('#termTab1');await ready(1);
    await resize(1360,860);
    await screenshot?.('10-terminal-tabs');
    await cdp.eval('rdtLocale.setLanguage("en")');await resize(390,720);
    await cdp.eval('$("#termTab1").focus()');
    for (const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await ready(3);
    assert.equal(await cdp.eval('document.activeElement.id'),'termTab3');
    for(let i=5;i<=10;i++){await click('#termNew');await ready(i);}
    assert.ok(await cdp.eval('$("#termNew").disabled && terminalTabs.length===8 && tabFake.sessions.size===8'));
    await settle();
    assert.equal(await cdp.eval('document.documentElement.scrollWidth<=innerWidth+1'),true);
    assert.equal(await cdp.eval('$("#termNew").getAttribute("aria-label")'),'New terminal');
    assert.equal(await cdp.eval('$("#termTabs").querySelectorAll("[aria-selected=true]").length'),1);
    assert.equal(await cdp.eval('$("#termHolder").querySelectorAll(".xterm").length'),1);
    await click('#termCopyCwd');
    assert.equal(await cdp.eval('tabFake.copied'),'/mock/文件 11');
    await click('#termClose');
    await wait('disconnect only selected tab','!activeTerminal.ready && tabFake.sessions.size===7');
    assert.equal(await cdp.eval('$("#termCopyCwd").disabled && !$("#termCwd").value'),true);
    await cdp.eval('disconnectTerminals()');
    await wait('no orphan shells','!tabFake.sessions.size');
    assert.deepEqual(await cdp.eval('tabFake.errors'),[]);
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS terminal tabs: independent commands, split panes, focus and paste isolation, scrollback, copy, 2 servers, navigation, late replies, cancel/close, reconnect, keyboard, narrow layout and limit');
};
