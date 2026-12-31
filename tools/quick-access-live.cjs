// Exercise the actual hit targets. The fixture holds only synthetic file data.
module.exports=async({cdp,size,lang,settle,wait,pair,capture,assert,sid,root,source,f})=>{
    const q=JSON.stringify;
    const get=s=>'document.querySelector('+q(s)+')';
    const key=async (key,modifiers=0)=>{
        const code={Tab:9,Escape:27,Home:36,ArrowRight:39,ArrowUp:38,ArrowDown:40,Enter:13,F3:114}[key]||key.toUpperCase().charCodeAt(0);
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,modifiers,windowsVirtualKeyCode:code});
        await settle();
    };
    const coordinates=async s=>{
        await cdp.eval(get(s)+'.scrollIntoView({block:"nearest",inline:"nearest"})');
        await settle();
        const result=await cdp.eval('(()=>{const el='+get(s)+';const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;'+
            'const hit=document.elementFromPoint(x,y);return [x,y,r.width>0 && !el.disabled && el.contains(hit),hit?.outerHTML.slice(0,140)]})()');
        assert.ok(result[2],s+' obscured at '+result);
        return {x:result[0],y:result[1]};
    };
    const mouse=(type,p,buttons=0,button='left')=>cdp.send('Input.dispatchMouseEvent',{type,...p,buttons,button,clickCount:1});
    const hit=async s=>{
        const p=await coordinates(s);
        await mouse('mouseMoved',p);await mouse('mousePressed',p,1);await mouse('mouseReleased',p);
        await settle();
    };
    const bar='dialog.rdt-quick',input=bar+' input';
    const shown=()=>wait('palette input focused','document.activeElement.matches('+q(input)+')');
    const active=()=>cdp.eval(get('#quickOptions [aria-selected=true] strong')+'?.textContent');
    const filtered=async text=>{
        await cdp.send('Input.insertText',{text});await settle();
    };
    await hit('#quickAccess');await shown();
    const initial=await active();
    assert.ok(initial);
    await key('ArrowDown');assert.notEqual(await active(),initial);
    await key('ArrowUp');assert.equal(await active(),initial);
    await key('ArrowUp');assert.notEqual(await active(),initial);
    await key('ArrowDown');assert.equal(await active(),initial);
    assert.ok(await cdp.eval('getComputedStyle('+get('.rdt-quick-item[aria-selected=true]')+').backgroundColor!=="rgba(0, 0, 0, 0)"'));
    await filtered('unsupported_made_up_9794');
    assert.ok(await cdp.eval('!!'+get('.rdt-quick-empty')));
    await key('Enter');await shown();
    await key('Escape');
    assert.equal(await cdp.eval('document.activeElement.id'),'quickAccess');
    // Scientific names copied from papers and filenames often use Unicode
    // dashes or a slash. Searching must not trigger the chooser by itself.
    for(const text of ['HOMO-LUMO','HOMO–LUMO','HOMO/LUMO','HOMO‑LUMO','HOMO−LUMO','HOMO.LUMO']){
        await key('k',2);await shown();await filtered(text);
        assert.match(await active()||'',/CP2K/,text);
        await key('Escape');
    }
    await key('k',2);await shown();await filtered('…/—');
    assert.ok(await cdp.eval('!!'+get('.rdt-quick-empty')));
    await key('Enter');await shown();await key('Escape');
    await key('k',2);await shown();
    await filtered('VASP');
    await wait('VASP generator is selected',get('#quickOptions [aria-selected=true] strong')+'?.textContent.includes("VASP")');
    await key('Enter');
    await wait('VASP input editor',get('dialog.input-start[open] [data-start-input=vasp][aria-pressed=true]')+'?.isConnected');
    await hit('dialog.input-start[open] [data-start-input=close]');
    await key('k',2);await shown();await filtered('local');
    assert.equal(await active(),await cdp.eval(get('#sidebar [data-nav=local]')+'.textContent'));
    await key('Enter');
    await wait('local files page',get('#localFiles')+'?.isConnected');
    await key('k',2);await shown();await filtered('settings');await key('Enter');
    await wait('preferences page',get('#rdtReduceMotion')+'?.isConnected');
    await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    await hit('#rdtReduceMotion');
    assert.equal(await cdp.eval('rdtQuick.limited()'),true);
    await hit('[data-nav="home"]');
    assert.equal(await cdp.eval('getComputedStyle('+get('.rdt-hero-copy')+').animationName'),'none');
    await hit('#resumeFiles');
    if(await cdp.eval('!!'+get('#serverChoices button')))await hit('#serverChoices button');
    await wait('files loaded',get('#filter')+'?.isConnected');
    await hit('#quickAccess');await shown();await capture('quick-files');
    await filtered('filter');
    assert.match(await active(),/筛选当前目录|Filter folder/);
    await key('Enter');
    await wait('current action has focus','document.activeElement.id==="filter"');
    await key('k',2);
    assert.ok(!await cdp.eval('!!'+get(bar)),'does not steal Ctrl+K in filter');
    await hit('#railToggle');await coordinates('#quickAccess');await hit('#railToggle');
    for (const locale of ['en','zh-CN']){
        await lang(locale);
        const en=locale==='en';
        const direct=en?'Open remote path':'输入路径直达';
        await hit('#quickAccess');await shown();await filtered(direct);
        assert.equal(await active(),direct);
        await key('Enter');
        await wait('remote path input focused','document.activeElement.id==="jumpPath"');
        assert.equal(await cdp.eval(get('#sheetTitle')+'.textContent'),en?'Open remote path':'路径直达');
        assert.equal(await cdp.eval(get('#jumpGo')+'.textContent'),en?'Open path':'打开路径');
        await filtered('relative.txt');await key('Enter');
        assert.equal(await cdp.eval('document.activeElement.id'),'jumpPath','Keep invalid input open for correction');
        await hit('#closeSheet');
        for(const [w,h,d] of [[1360,860,1],[960,700,1.25],[747,573,1.5],[600,480,1.5],[448,660,2],[338,580,2]]){
            await size(w,h,d);await settle();
            assert.equal(await cdp.eval('document.documentElement.scrollWidth<=innerWidth+1'),true,'scroll width at '+w+' '+locale);
            await hit('#quickAccess');await shown();
            await key('ArrowUp');
            await coordinates('.rdt-quick-item[aria-selected=true]');
            if(w===448)await capture('quick-compact-'+locale);
            await key('Escape');
            for(const s of ['[data-order="time"]','#logs .rs-open-timeline','#filter','#upload','#switchServer','#multi','#fileList .file .star'])await coordinates(s);
            if(w===448 || w===960)await capture('files-'+w+'-'+locale);
        }
        await size();
    }
    await cdp.eval('setDarkMode(true)');await lang('en');
    await hit('#quickAccess');await shown();
    await capture('quick-files-en');await filtered('timeline');
    assert.equal(await active(),'Case timeline');await key('Escape');
    await cdp.eval('setDarkMode(false)');
    await cdp.eval('entries=Array.from({length:20000},(_,i)=>({name:"file"+(20000-i),dir:false,size:i+1,modified:1600000000000-i*5000}));directoryTruncated=true;limit=100;drawFiles()');
    const name=()=>cdp.eval(get('#fileList .fileName')+'.textContent');
    assert.equal(await name(),'file1');
    await hit('[data-order=name]');assert.equal(await name(),'file20000');
    await hit('[data-order=size]');assert.equal(await name(),'file1');
    await hit('[data-order=time]');assert.equal(await name(),'file20000');
    await hit('[data-order=time]');assert.equal(await name(),'file1');
    await hit('#filter');await filtered('file9999');
    assert.equal(await name(),'file9999');
    assert.equal(await cdp.eval(get('#fileCount')+'.textContent'),'1 / 20000+');
    console.log('PASS quick access, keyboard and search, motion preference, 2 languages × 6 layouts, 20k-entry natural sorting and filtering');
};
