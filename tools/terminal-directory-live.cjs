'use strict';
// Real Files button and xterms with synthetic PTYs. A directory shortcut
// must never type into an existing editor, password prompt, or partial line.
module.exports=async({cdp,wait,nav,click,assert,sid,screenshot,run,settle,ready,resize,openWindow})=>{
    const directory="/fixture/含 空格/John's files";
    const files=async dir=>{
        await run(server=>{serverId=server;},sid);
        await nav('文件');
        await wait('files ready','page==="files" && !!$("#openInTerm") && !busyCount');
        await run((server,dir)=>{serverId=server;path=dir;renderFiles();},sid,dir);
    };
    const open=async dir=>{
        await files(dir);await click('#openInTerm');
        await wait('terminal directory resolved','page==="terminal" && !busyCount && activeTerminal.ready && !activeTerminal.connecting');
    };
    const id=()=>cdp.eval('activeTerminal.session.terminalId');
    const sent=()=>cdp.eval('tabFake.sent');
    await open('/fixture');await ready(1);
    const first=await id();
    await cdp.eval('activeTerminal.screen.input("unfinished",true)');
    await wait('partial input pending','tabFake.sent.length===1');
    await open('/fixture');
    assert.equal(await id(),first);
    assert.deepEqual(await sent(),[[first,'unfinished']],'revisiting a directory must not submit the partial line');
    assert.equal(await cdp.eval('tabFake.next'),1);
    await cdp.eval('new Promise(r=>activeTerminal.screen.write("\\x1b[?1049h\\x1b[HEditor buffer",r))');
    await open(directory);
    assert.notEqual(await id(),first);
    await ready(2);
    assert.equal(await cdp.eval('$("#termCwd").value'),directory);
    assert.deepEqual(await sent(),[[first,'unfinished']]);
    assert.equal(await cdp.eval('terminalTabs[0].screen.buffer.active.type'),'alternate');
    assert.ok(await cdp.eval('terminalTabs[0].screen.buffer.active.getLine(0).translateToString(true).includes("Editor buffer")'));
    await click('#termCopyCwd');
    assert.equal(await cdp.eval('tabFake.copied'),directory);
    await cdp.eval('$("#termServer").value="other";$("#termServer").dispatchEvent(new Event("change"))');
    await ready(3);
    await run(dir=>{tabFake.sessions.get(activeTerminal.session.terminalId).cwd=dir;},directory);
    await open(directory);await ready(4);
    assert.equal(await cdp.eval('activeTerminal.server'),sid);
    assert.equal(await cdp.eval('tabFake.sessions.size'),4);
    assert.deepEqual(await sent(),[[first,'unfinished']]);
    // A pending remote listing cannot take us back to Files after another
    // shell was selected, even if that listing returns a successful result.
    await cdp.eval('tabFake.holdList=true');
    await click('#termToFiles');
    await wait('listing held','!!tabFake.releaseList');
    await click('#termTab2');await ready(2);
    await cdp.eval('tabFake.releaseList()');await settle();
    assert.equal(await cdp.eval('page'),'terminal','a late list must not navigate away from the next tab');
    assert.ok(await cdp.eval('tabFake.listAborted && !busyCount'));
    await click('#termTab1');await ready(1);
    await click('#termToFiles');
    await wait('confirmed directory opens in Files','page==="files" && path==="/fixture" && !busyCount && !!$("#fileList")');
    assert.equal(await cdp.eval('serverId'),sid);
    for(const [lang,width,size,query] of [['zh-CN',1080,'m','独立窗口'],['en',390,'s','pop out']]){
        await resize(width,760);
        await run(lang=>rdtLocale.setLanguage(lang),lang);
        await run(size=>setFileToolSize(size),size);
        await settle();
        await cdp.eval('$("#dualFiles").focus()');
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await wait('directory shortcut keyboard hint','document.activeElement?.id==="openInTerm" && !!$("#openInTerm").getAttribute("aria-describedby")');
        const [label,hint,fits]=await run(()=>{
            const b=$('#openInTerm'),tip=document.getElementById(b.getAttribute('aria-describedby'));
            const r=tip.getBoundingClientRect();
            return [b.getAttribute('aria-label'),tip.textContent,r.left>=7 && r.right<=document.documentElement.clientWidth-7 && r.bottom<=document.documentElement.clientHeight && document.documentElement.scrollWidth<=innerWidth+1];
        });
        assert.match(label,lang==='en'?/Open Terminal/i:/在当前目录打开终端/);
        assert.match(hint,lang==='en'?/same server.*new one/i:/同一服务器.*新开终端/);
        assert.ok(fits,lang+' shortcut bounds');
        await screenshot?.('39-files-hint-'+lang);
        await run(query=>{
            document.activeElement.blur();
            document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));
            const input=document.querySelector('.rdt-quick[open] input');
            input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));
        },query);
        await wait('terminal shortcut is searchable','[...document.querySelectorAll("#quickOptions strong")].some(e=>/终端|Terminal/i.test(e.textContent))');
        await cdp.eval('$(".rdt-quick[open]").close()');await settle();
    }
    await cdp.eval('rdtLocale.setLanguage("zh-CN");setFileToolSize("m")');
    await resize(1360,860);
    await click('#openInTerm');await ready(1);
    assert.equal(await id(),first);
    assert.deepEqual(await sent(),[[first,'unfinished']]);
    await click('#termTab4');await ready(4);
    // A new destination or leaving Files must invalidate the request even
    // if the PTY has not changed. The navbar should stay usable while waiting.
    const hold=async()=>{
        await files(directory);
        await cdp.eval('tabFake.aborted=false;tabFake.releaseCwd=null;tabFake.holdCwd=activeTerminal.session.terminalId');
        await click('#openInTerm');
        await wait('held cwd query','!!tabFake.releaseCwd');
    };
    await hold();
    await nav('概览');
    await settle();
    assert.ok(await cdp.eval('tabFake.aborted && busyCount===0 && page==="home"'),'navigation must release the pending Files task');
    await cdp.eval('tabFake.releaseCwd()');
    await settle();
    assert.equal(await cdp.eval('page'),'home');
    await hold();
    await cdp.eval('path="/fixture/next";tabFake.releaseCwd()');
    await wait('stale destination ignored','busyCount===0 && page==="files"');
    assert.equal(await cdp.eval('path'),'/fixture/next');
    await hold();
    await cdp.eval('activeTerminal.dirRevision++;tabFake.releaseCwd()');
    await wait('stale revision ignored','busyCount===0 && page==="files"');
    assert.equal(await cdp.eval('tabFake.next'),4);
    await cdp.eval('tabFake.sessions.get(activeTerminal.session.terminalId).estimated=true');
    await open(directory);await ready(5);
    assert.equal(await cdp.eval('tabFake.sessions.size'),5,'an inferred directory must not activate a live terminal');
    for(let i=6;i<=8;i++){await click('#termNew');await ready(i);}
    const eighth=await id();
    await open('/mock/文件 8');
    assert.equal(await id(),eighth);
    await files(directory);await click('#openInTerm');
    await wait('limit keeps the original Files page','!busyCount && page==="files" && $("#messages").textContent.includes("8")');
    assert.deepEqual(await cdp.eval('[activeTerminal.session.terminalId,terminalTabs.length,tabFake.sessions.size,tabFake.next,tabFake.closed.length]'),[eighth,8,8,8,0]);
    assert.deepEqual(await sent(),[[first,'unfinished']]);
    console.log('PASS terminal directory: navigation abort, stale paths and revisions, estimated cwd, reuse at limit and no ninth PTY');
    await nav('终端');await ready(8);
    await resize(1360,860);await click('#termTile');await settle();
    const close=async(n,remaining)=>{
        await click('#termTab'+n+' + button');
        await wait('only tab '+n+' closed','tabFake.sessions.size==='+remaining+' && terminalTabs.length==='+remaining);
        await settle();
    };
    const panes=()=>cdp.eval('[...document.querySelectorAll("#termHolder .rdt-term-pane")].map(p=>Number(p.dataset.terminal))');
    const focused=()=>cdp.eval('document.activeElement===activeTerminal.screen.textarea');
    // Every row should use the available width, including a last row with
    // fewer shells. A tab selected above a scrolling grid must stay in view.
    const grid=async(count,width,height)=>{
        await resize(width,height);
        await settle();
        const state=await run(()=>{
            const holder=$('#termHolder'),area=holder.getBoundingClientRect();
            const cells=[...holder.querySelectorAll('.rdt-term-pane')].map(n=>n.getBoundingClientRect());
            const rows=[...new Set(cells.map(r=>r.top))].map(top=>cells.filter(r=>r.top===top));
            const current=$('#termPane'+activeTerminal.number).getBoundingClientRect();
            const tab=$('#termTab'+activeTerminal.number).parentElement.getBoundingClientRect();
            const strip=$('#termTabs').getBoundingClientRect();
            return {sizes:rows.map(row=>row.length),minHeight:Math.min(...cells.map(r=>r.height)),
                widths:rows.map(row=>Math.round(row.at(-1).right-row[0].left)),
                equal:rows.every(row=>row.every(r=>Math.abs(r.width-row[0].width)<1)),
                overflow:holder.scrollWidth-holder.clientWidth,visible:current.top>=area.top-1 && current.bottom<=area.bottom+1,
                viewport:[Math.round(current.top),Math.round(current.bottom)],height:document.documentElement.clientHeight,
                tabVisible:tab.left>=strip.left-1 && tab.right<=strip.right+1,
                cols:activeTerminal.screen.cols,rows:activeTerminal.screen.rows};
        });
        const cols=width<=800?1:width>1150&&count>4?3:2;
        const expected=Array.from({length:Math.ceil(count/cols)},(_,i)=>Math.min(cols,count-i*cols));
        const message=count+' tabs at '+width+'px '+JSON.stringify(state);
        assert.deepEqual(state.sizes,expected,message);
        assert.ok(state.visible && state.minHeight>=169 && state.overflow<=1 && state.cols>5 && state.rows>=3,message);
        assert.ok(state.viewport[0]>=-1 && state.viewport[1]<=state.height+1 && state.tabVisible,message);
        assert.ok(state.equal && Math.max(...state.widths)-Math.min(...state.widths)<=1,message);
    };
    await grid(8,390,720);
    await click('#termTab1');await ready(1);await grid(8,390,720);
    await click('#termTab8');await ready(8);await grid(8,390,720);
    await screenshot?.('39-eight-narrow');
    await grid(8,940,700);await grid(8,1360,860);
    await cdp.eval('setDarkMode(true)');await click('#termFull');await grid(8,1360,920);
    assert.ok(await cdp.eval('termFullscreen'));
    await screenshot?.('39-eight-wide');
    await click('#termFull');await cdp.eval('setDarkMode(false)');await settle();
    await cdp.eval('tabFake.allow=true');
    await close(2,7);
    assert.equal(await id(),eighth,'closing a background tile redirected the keyboard to another shell');
    assert.deepEqual(await panes(),[1,3,4,5,6,7,8]);
    assert.ok(await focused());
    await cdp.send('Input.insertText',{text:'after-close'});
    await wait('keyboard still in eighth shell','tabFake.sent.length===2');
    assert.deepEqual(await sent(),[[first,'unfinished'],[eighth,'after-close']]);
    await grid(7,390,720);await grid(7,940,700);await grid(7,1360,860);
    for (const width of [800,801,1150,1151])await grid(7,width,740);
    for(const n of [3,4,5,6]){
        await close(n,9-n);
        await grid(9-n,390,720);await grid(9-n,940,700);await grid(9-n,1360,860);
    }
    assert.deepEqual(await panes(),[1,7,8]);
    await screenshot?.('39-three-tiles');
    assert.equal(await id(),eighth);
    await close(7,2);
    assert.deepEqual(await panes(),[1,8]);
    await screenshot?.('39-two-panes');
    assert.equal(await id(),eighth);
    assert.ok(await focused());
    assert.equal(await cdp.eval('$("#termSplit").getAttribute("aria-pressed")'),'true');
    await cdp.eval('$("#termTab8").focus()');
    for (const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Delete',code:'Delete',windowsVirtualKeyCode:46});
    await wait('delete on focused tab leaves first session','tabFake.sessions.size===1 && activeTerminal.number===1');
    assert.equal(await cdp.eval('document.activeElement.id'),'termTab1');
    assert.deepEqual(await panes(),[]);
    assert.deepEqual(await sent(),[[first,'unfinished'],[eighth,'after-close']]);
    assert.equal(await cdp.eval('activeTerminal.screen.buffer.active.type'),'alternate');
    console.log('PASS tiled terminal: target and physical keyboard input preserved across close, split fallback and Delete focus');
    await cdp.eval('disconnectTerminals()');
    await wait('no orphan sessions','!tabFake.sessions.size');
    assert.deepEqual(await cdp.eval('tabFake.errors'),[]);
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS terminal directory: exact reuse, partial command, alternate screen, literal paths and server isolation');
};
