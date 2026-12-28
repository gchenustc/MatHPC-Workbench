// Exercise the actual hit targets. The fixture holds only synthetic file data.
module.exports=async({cdp,size,lang,settle,wait,pair,capture,assert,sid,root,source,f})=>{
    const q=JSON.stringify;
    const get=s=>'document.querySelector('+q(s)+')';
    const key=async (key,modifiers=0)=>{
        const code={Tab:9,Escape:27,Home:36,ArrowRight:39,Enter:13,F3:114}[key]||key.toUpperCase().charCodeAt(0);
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
    const start=async()=>{
        const media=(motion,contrast='none')=>cdp.send('Emulation.setEmulatedMedia',{features:[
            {name:'prefers-reduced-motion',value:motion},{name:'forced-colors',value:contrast}]});
        await media('no-preference');
        const visibleMotion='getComputedStyle(document.querySelector(".rdt-hero-copy")).animationName';
        await cdp.eval('window.demoServers=db.servers;db.servers=[];home()');
        await wait('welcome entrance exists',visibleMotion+'==="rdt-rise"');
        await media('reduce','active');
        await wait('forced colors icons visible','getComputedStyle(document.querySelector(".rdt-symbol")).forcedColorAdjust==="none"');
        await media('reduce');
        await cdp.eval('home()');await settle();
        assert.equal(await cdp.eval(visibleMotion),'none');
        assert.equal(await cdp.eval('getComputedStyle(document.querySelector("#first")).transitionDuration'),'0s');
        const view='document.querySelector("#welcomeCrystal").toDataURL()';
        const initial=await cdp.eval(view);
        const p=await coordinates('#welcomeCrystal'),to={x:p.x+58,y:p.y-24};
        await mouse('mousePressed',p,1);await mouse('mouseMoved',to,1);await mouse('mouseReleased',to);await settle();
        assert.notEqual(await cdp.eval(view)===initial,true,'drag rotates lattice');
        await cdp.eval(get('#welcomeCrystal')+'.focus()');
        await key('Home');
        assert.ok(await cdp.eval(view)===initial,'Home resets pose');
        await key('ArrowRight');
        assert.ok(await cdp.eval(view)!==initial,'arrow rotates');
        for (const name of ['NaCl','CsCl','ZnS']){
            await hit('#modelSwitch');
            assert.equal(await cdp.eval(get('#modelName')+'.innerText'),name);
            assert.equal((await cdp.eval(view))===initial,name==='ZnS','preview '+name);
            await capture('example-'+name);
        }
        await hit('#homeLanguage');await wait('English shortcut','document.documentElement.lang==="en"');
        await hit('#homeLanguage');await wait('Chinese shortcut','document.documentElement.lang==="zh-CN"');
        await hit('#homeNewStructure');await wait('new structure from overview',get('.swb-new-structure[open]'));await key('Escape');
        for(const [start,hub,group] of [['structure','Structure','structure'],['results','Results','results'],['plots','Plots','visuals']]){
            await hit('#home-tool-tab-'+group);
            await hit('[data-start="'+start+'-hub"]');await wait(start+' category',get('#local'+hub+'Hub[open]'));
            await key('Escape');
            await hit('[data-nav="home"]');
        }
        await hit('#homeCalculationInputs');await wait('direct inputs',get('dialog.input-start[open] [data-start-input=cp2k][aria-pressed=true]'));
        await key('Escape');await wait('inputs closed','!'+get('dialog.input-start[open]'));
        await hit('[data-nav="local"]');await hit('#localInputsTools');await wait('inputs category',get('#localInputsHub[open]'));
        await key('Escape');await hit('[data-nav="home"]');
        await hit('[data-start="features"]');await wait('feature catalog',get('[data-feature=structure]'));
        await hit('[data-nav="home"]');await hit('#home-tool-tab-jobs');
        await hit('[data-start="settings"]');await wait('server settings',get('#addSettings'));
        await hit('[data-nav="home"]');await hit('#first');await key('Tab');
        assert.equal(await cdp.eval('document.activeElement.id'),'closeSheet');
        await key('Tab',8);
        assert.equal(await cdp.eval('document.activeElement.id'),'saveServer');
        await cdp.eval('document.querySelector("#mode").value="key";document.querySelector("#mode").dispatchEvent(new Event("change"));');
        await coordinates('#keyButton');await coordinates('#saveServer');await key('Escape');
        assert.equal(await cdp.eval('document.activeElement.id'),'first');
        await cdp.eval('db.servers=demoServers;home()');await settle();
        console.log('PASS launch actions, crystal mouse/keyboard controls, language switch, dialog focus cycle, Escape, and private key form');
        await hit('#homeNewStructure');await wait('new structure with a server',get('.swb-new-structure[open]'));await key('Escape');
    };
    await size();await start();
    await hit('#resumeFiles');
    if(await cdp.eval('!!'+get('#serverChoices button')))await hit('#serverChoices button');
    await wait('file listing',get('#filter')+'?.isConnected');
    await key('f',2);
    assert.equal(await cdp.eval('document.activeElement.id'),'filter');
    await cdp.send('Input.insertText',{text:'INCAR'});
    await hit('#multi');await hit('#fileList .file .open');
    assert.equal(await cdp.eval('selectedPaths.size'),1);
    await hit('#multi');
    for(const mode of ['s','l','m']){
        await hit('[data-fs="'+mode+'"]');
        assert.ok(await cdp.eval('document.querySelector("#fileTools").dataset.size==='+q(mode)));
        for(const s of ['#upload','#switchServer','#multi','#hidden'])await coordinates(s);
    }
    await hit('#fileList .file .star');await wait('menu accessible',get('#previewFile')+'?.isConnected');
    await hit('#previewFile');
    await wait('INCAR preview',get('#searchText')+'?.isConnected');
    await key('f',2);assert.equal(await cdp.eval('document.activeElement.id'),'searchText');
    await pair(258,'text-reader');
    await hit('#editText');await wait('editor',get('#editArea')+'?.isConnected');
    await key('f',2);assert.equal(await cdp.eval('document.activeElement.id'),'editQuery');
    const excerpt=await cdp.eval('document.querySelector("#editArea").value.trim().slice(0,3)');
    assert.ok(excerpt);
    await cdp.send('Input.insertText',{text:excerpt});await key('Enter');
    assert.equal(await cdp.eval('document.querySelector("#editArea").selectionEnd-document.querySelector("#editArea").selectionStart'),excerpt.length);
    await pair(260,'editor');
    await key('Escape');
    const check=async (s,expect=true)=>assert.equal(await cdp.eval(s),expect,s);
    await cdp.eval('showDiff({path:"/fixture/INCAR"},{path:"/fixture/relax/INCAR"},'+
        q('PREC = Accurate\nENCUT = 400\nEDIFF = 1E-5\nISPIN = 2\nIBRION = 2\nISIF = 3\nNSW = 80\nLREAL = Auto')+','+
        q('PREC = Accurate\nENCUT = 500\nEDIFF = 1E-6\nISPIN = 2\nIBRION = 2\nISIF = 2\nNSW = 80\nLREAL = Auto\nLWAVE = .FALSE.')+')');
    await check(get('#diffStep')+'.textContent','1 / 3');
    await pair(278,'compare-text');
    await hit('#diffNext');await check(get('#diffStep')+'.textContent','2 / 3');
    await hit('#diffOnly');await check(get('#diffResult')+'.matches(".is-filtered")');
    await hit('#diffPrev');await check(get('#diffStep')+'.textContent','1 / 3');
    await key('Escape');
    const file=root+'/relaxation.dat';
    const series=Array.from({length:80},(_,i)=>[i*.25,(300+16*Math.cos(i/6)+Math.sin(i*.8)).toFixed(3),(-.1035+.012*Math.exp(-i/16)).toFixed(8)].join('    '));
    series.splice(3,0,'# WARNING: Reached requested sample interval');
    series.splice(28,0,'# ERROR: Missing optional data in reference file');
    series.splice(56,0,'# WARNING: Repeated print request');
    f.files.set(file,series.join('\n'));
    await cdp.eval('loadFile('+q(sid)+','+q(file)+')');
    await hit('#warningsBtn');await wait('matched warnings','document.querySelectorAll("#warnList [data-kind]").length===3');
    await pair(280,'warning-list');
    const setChoice=async(s,v)=>cdp.eval('(()=>{const n='+get(s)+';n.value='+q(v)+';n.dispatchEvent(new Event("change",{bubbles:true}))})()');
    await setChoice('#warnType','ERROR');await check('document.querySelectorAll("#warnList [data-kind]").length',1);
    await hit('#warnList [data-kind=ERROR]');await check(get('#content mark')+'.textContent.includes("ERROR: Missing optional data")');
    await hit('#analysisBtn');await wait('numeric quick view',get('#chart')+'?.width>300');
    await setChoice('#nRows','0');await setChoice('#y2Col','2');
    await hit('#chart');await check(get('#quickValues')+'.textContent.length>0');
    const result=await cdp.eval(get('#quickValues')+'.textContent');
    await key('ArrowRight');assert.notEqual(await cdp.eval(get('#quickValues')+'.textContent'),result);
    await pair(282,'quick-chart');
    await hit('#zoomIn');await check(get('#chartHint')+'.textContent.includes("40/40")');
    await hit('#chartReset');
    await size(446,620,2);await settle();
    await coordinates('#chart2');await coordinates('#saveChart');await coordinates('#y2Col');
    await check(get('#quickDisplay')+'.scrollWidth<='+get('#quickDisplay')+'.clientWidth+1');
    await size();await settle();
    await hit('.rdt-quick-chart .rs-studio-open');
    await wait('quick chart to plot studio',get('.rs-studio img')+'?.naturalWidth>0');
    await key('Escape');await wait('only native nested dialog closed','!document.querySelector(".rs-studio[open]") && !!document.querySelector("#saveChart")');
    await cdp.eval('window.rdtNative.saveStructureImage=async (name,format,buf)=>{const v=new DataView(buf);window.quickPng=[name,format,v.getUint32(16),v.getUint32(20)];return {cancelled:false}}');
    await hit('#saveChart');await wait('quick PNG output','!!window.quickPng');
    assert.deepEqual(await cdp.eval('window.quickPng.slice(1)'),['png',1800,1800]);
    await setChoice('#y2Col','');await hit('#saveChart');await wait('one preview PNG','window.quickPng[3]===900');
    console.log('PASS text comparison hunks, warning filters, quick charts and plot studio, one- and two-panel PNG saves');
    await key('Escape');await hit('#readerBack');
    await wait('back in directory',get('#filter')+'?.isConnected');
    await cdp.eval('filter="";renderFiles()');
    await hit('[data-nav=terminal]');await wait('terminal opens once','activeTerminal.ready && !activeTerminal.connecting');await settle();
    const width=await cdp.eval('activeTerminal.screen.cols');
    await hit('#railToggle');await wait('terminal widens on collapse','activeTerminal.screen.cols>'+width);
    await hit('#railToggle');await wait('terminal resizes back','activeTerminal.screen.cols==='+width);
    await hit('#termFull');await wait('full screen','termFullscreen && activeTerminal.screen.cols>'+width);
    await key('Escape');await wait('restore normal layout','!termFullscreen && activeTerminal.screen.cols==='+width);
    await hit('.theme-toggle');await hit('.theme-toggle');
    assert.equal(f.calls.filter(row=>row.action==='ptyOpen').length,1);
    console.log('PASS file filtering, multi-select, icon sizes, reader and editor search, rail and fullscreen fit with a single PTY');
    const sweep=async(label)=>{
        const sizes=[[360,720,1.5],[500,600,2],[640,480,1],[960,700,1.5],[1180,760,1]];
        for(const [w,h,dpr] of sizes){
            await size(w,h,dpr);await settle();
            const result=await cdp.eval('(()=>{const items=[...document.querySelectorAll("#app button,#app input,#app select,#sidebar button,#modal button")];'+
                'return {width:document.documentElement.scrollWidth,viewport:innerWidth,'+
                'missing:items.filter(b=>b.hasAttribute("data-glyph") && !rdtSymbols.names.includes(b.dataset.glyph)).map(b=>b.id),'+
                'outside:items.filter(b=>{const r=b.getBoundingClientRect();return r.width && !b.closest(".crumb,.xterm")&&(r.left< -1||r.right>innerWidth+1)}).map(b=>b.id||b.outerHTML.slice(0,55))}})()');
            assert.ok(result.width<=result.viewport+1 && !result.outside.length && !result.missing.length, label+' at '+w+': '+JSON.stringify(result));
        }
        await size();await settle();
    };
    for(const language of ['zh-CN','en']){
        await lang(language);
        for(const id of ['home','files','local','jobs','transfers','settings','terminal']){
            await hit('[data-nav="'+id+'"]');
            if(id==='local')await wait('workspace loaded',get('#localFiles')+'?.isConnected');
            if(id==='jobs'){await hit('#loadJobs');await wait('job visible',get('#jobsResult button')+'?.isConnected');}
            await sweep(language+': '+id);
            if(id==='settings'){
                await hit('#addSettings');await sweep(language+': server editor');await key('Escape');
            }
        }
    }
    await lang('zh-CN');await hit('[data-nav=home]');
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS 2 languages × 5 sizes × 8 desktop views with 1× to 2× pixel ratios');
};
