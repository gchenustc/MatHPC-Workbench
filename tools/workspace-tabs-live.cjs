// Real workbench and parser workers, with synthetic file and PTY transports.
module.exports=async({cdp,f,wait,until,nav,assert,click,clickText,button,set,field,sid,root,listing,openSource,frame,cp2kFiles,screenshot,chooseAtom,xyz})=>{
    const dir=root+"/结构 八's/h4.0",input=dir+'/input.inp';
    const inline=`&SUBSYS
 &CELL
  ABC 8 9 10
 &END CELL
 &COORD
  SCALED
  Si 0.25 0.5 0
 &END COORD
&END SUBSYS
`;
    const external='&SUBSYS\n &TOPOLOGY\n  COORD_FILE_NAME atoms.xyz\n  COORD_FILE_FORMAT XYZ\n &END TOPOLOGY\n&END SUBSYS\n';
    const start=root+'/start.inp',backup=dir+'/run-1.restart.bak-2';
    const files={[start]:inline,[backup]:inline,[input]:inline,[dir+'/external.inp']:external,[dir+'/atoms.xyz']:'2\nexample\nSi 0 0 0\nSi 2 2 2\n',
        [root+'/invalid.inp']:'&GLOBAL\n RUN_TYPE ENERGY\n&END GLOBAL\n',[root+'/repeat.inp']:inline+inline,
        [root+'/include.restart']:'@INCLUDE geometry.inc\n',[root+'/geometry.inc']:inline};
    f.files.set(root+'/笔记 01.txt','sample');
    Object.assign(cp2kFiles,files);
    for(const [name,text] of Object.entries(files))f.files.set(name,text);
    await wait('overview navigation initialized','!!document.querySelector("#resumeFiles")?.onclick');
    await cdp.eval('(()=>{const button=document.querySelector("#resumeFiles")||document.querySelector("#sidebar [data-nav=files]");button?.click()})()');
    await wait('file page or server picker','!!document.querySelector("#serverChoices button") || !!document.querySelector("#fileList")');
    if(await cdp.eval('!!document.querySelector("#serverChoices button")'))await click('#serverChoices button');
    await listing();
    await cdp.eval('window.rdtNative.copyTerminal=async text=>{window.fixture.copied=text;return true}');
    await click('#copyDirPath');assert.equal(await cdp.eval('fixture.copied'),root);
    await click('[data-file-name="XDATCAR"] .copy-entry-path');
    assert.equal(await cdp.eval('fixture.copied'),root+'/XDATCAR');
    const note=root+'/笔记 01.txt';
    await cdp.eval('fixture.copied=null;document.querySelector(\'[data-file-name="笔记 01.txt"]\').dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}))');
    await click('#copyMenuPath');
    assert.equal(await cdp.eval('fixture.copied'),note);
    await click('#previewFile');await wait('reader','!!$("#copyPath") && !busyCount');
    await cdp.eval('fixture.copied=null');await click('#copyPath');
    assert.equal(await cdp.eval('fixture.copied'),note);
    await click('#readerBack');await listing();
    await openSource();await frame(1,4);
    await clickText('.swb summary','结构与轨迹对比');await button('打开结构对比');
    await set('B 来源','remote');await set('B 帧序号',1);
    const status='document.querySelector(".swb-compare .swb-measure").textContent';
    const read=async path=>{await cdp.eval('document.querySelector("#messages").replaceChildren()');await set('对比路径',path);await button('载入对比');};
    const ready=async n=>{
        await wait('CP2K comparison result',status+' && !'+status+'.includes("正在读取")');
        assert.ok((await cdp.eval(status)).includes('B '+n+' 个原子'),await cdp.eval(status));
        const error=await cdp.eval('document.querySelector("#messages .toast")?.textContent || ""');
        assert.equal(error,'','CP2K comparison error');
    };
    await read(input);await ready(1);
    assert.equal(f.calls.filter(c=>c.action==='structureRead'&&c.args.path===input&&c.args.server===sid).length,1);
    const reads=path=>f.calls.filter(c=>c.action==='structureRead'&&c.args.path===path&&c.args.server===sid).length;
    const reload='.swb-compare [data-rs=reloadComparisonB]';
    assert.ok(await cdp.eval('('+field('B 沿用 A 的 LAMMPS 设置')+').disabled'));
    // Change B on the simulated server without touching its input field.
    const invalid=files[root+'/invalid.inp'];
    const beforeA=f.calls.filter(c=>c.args.path===root+'/XDATCAR'&&c.args.server===sid);
    assert.ok(beforeA.length,'A must be a file from the selected server');
    f.files.set(input,invalid);
    await click(reload);await wait('surface changed B',status+'.includes("没有可用坐标")');
    assert.equal(await cdp.eval('document.querySelector(".swb-compare-index").textContent'),'');
    assert.ok(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'));
    f.files.set(input,external);
    await button('载入对比');await ready(2);
    assert.equal(reads(input),3,'retry on the same path must read the actual file');
    assert.ok(f.calls.some(c=>c.args.path===dir+'/atoms.xyz'&&c.args.server===sid));
    await set('A 帧序号',2);await button('载入对比');await ready(2);
    assert.equal(reads(input),3,'frame changes reuse the loaded B');
    f.files.set(input,inline);
    await click(reload);await ready(1);assert.equal(reads(input),4);
    assert.equal(await cdp.eval('('+field('A 帧序号')+').value'),'2');
    await frame(1,4);
    await read(dir+'/external.inp');await ready(2);
    for(const [path,error] of [['invalid.inp','没有可用坐标'],['repeat.inp','多个 SUBSYS']]){
        await read(path);await wait(error,status+'.includes('+JSON.stringify(error)+')');
        assert.equal(await cdp.eval('document.querySelector(".swb-compare-index").textContent'),'');
    }
    await read('include.restart');await ready(1);
    await read(backup);await ready(1);
    // A choice about a previous trajectory is not consent to pair a new input by position.
    await set('对比路径','XDATCAR');
    await set('B 帧序号',3);
    await cdp.eval(field('按顺序配对')+'.click()');
    await button('载入对比');
    await wait('B has its own third frame',status+'.includes("RMS")');
    const pair=()=>cdp.eval('['+field('A 帧序号')+'.value,'+field('B 帧序号')+'.value,'+field('按顺序配对')+'.checked]');
    assert.deepEqual(await pair(),['2','3',true]);
    await click(reload);
    await wait('reload keeps the requested B frame without assuming its order',status+'.includes("尚未建立原子配对")');
    assert.deepEqual(await pair(),['2','3',false]);
    await cdp.eval(field('按顺序配对')+'.click()');
    await set('对比路径',input);
    assert.deepEqual(await pair(),['2','1',false],'new B keeps A, drops the old frame and atom-order confirmation');
    await button('载入对比');await ready(1);
    await read(backup);await ready(1);
    f.deferRpc('structureRead',input);
    try{
        const count=reads(input);
        await read(input);await until('hold an in-flight B read',()=>reads(input)>count);
        await read(dir+'/external.inp');await ready(2);
    }finally{f.releaseRpc();}
    await wait('outdated B request settled','!busyCount');
    await ready(2);
    const idleB='!busyCount && !document.querySelector(".swb-compare-dialog[open]") && fixture.activeWorkers===1';
    const closingRead=async mode=>{
        const closeWorkbench=mode==='exit',escape=mode==='escape';
        const blocked=escape?root+'/geometry.inc':input;
        f.deferRpc('structureRead',blocked);
        try{
            const n=reads(blocked);
            await read(escape?'include.restart':input);
            await until('pending CP2K input B read',()=>reads(blocked)>n);
            assert.equal(await cdp.eval('document.querySelector(".swb-compare form button[type=submit]").disabled'),true);
            await cdp.eval('document.querySelector(".swb-compare form button[type=submit]").click()');
            if(escape){
                for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
            }else await button('关闭结构对比');
            assert.equal(await cdp.eval('document.querySelector(".swb-compare-index").textContent'),'','stop B before releasing the delayed read');
            if(closeWorkbench)await button('关闭工作台');
            assert.equal(reads(blocked),n+1,'one read per submit, including repeated clicks');
        }finally{f.releaseRpc();}
        if(closeWorkbench){
            await listing();await wait('both parser workers released','!busyCount && fixture.activeWorkers===0');
        }else{
            await wait('no old worker or pending B after close',idleB);
            assert.equal(await cdp.eval('document.querySelector(".swb-compare .swb-compare-index").textContent'),'');
            assert.ok(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'));
            await button('打开结构对比');
        }
    };
    await closingRead('close');
    await closingRead('escape');
    await set('B 来源','local');
    assert.ok(await cdp.eval('document.querySelector('+JSON.stringify(reload)+').hidden'));
    const local=async text=>{
        await cdp.eval(`(()=>{const file=${field('对比文件')},dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(text)}],'test.inp'));file.files=dt.files;file.dispatchEvent(new Event('change'));})()`);
        await button('载入对比');
    };
    const calls=()=>f.calls.filter(c=>['structureRead','structureStat'].includes(c.action)).length;
    const before=calls();
    await local(external);await wait('local file needs a folder',status+'.includes("配套文件")');
    await local(inline);await ready(1);
    assert.equal(calls(),before);
    await set('B 来源','remote');await closingRead('exit');
    // A and B can both be CP2K input, including absolute names with spaces and Unicode.
    await cdp.eval('document.querySelector(\'[data-file-name="start.inp"]\').dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}))');
    await click('#cp2kGeometry');
    await wait('CP2K A opened','!!document.querySelector(".swb .swb-frame-label")?.textContent');
    await clickText('.swb summary','结构与轨迹对比');await button('打开结构对比');
    await set('B 来源','remote');await set('B 帧序号',1);
    await read(input);await ready(1);
    assert.match(await cdp.eval(status),/A 1 个原子.*B 1 个原子/);
    assert.ok(reads(start));const persistedA=reads(start);
    await read(dir+'/external.inp');await ready(2);
    assert.equal(reads(start),persistedA);
    const size=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    const inspectSource=async(word,ready)=>{
        await wait('B reread and progress localization',
            'document.querySelector("[data-rs=reloadComparisonB]")?.textContent==='+JSON.stringify(word)+
            ' && document.querySelector(".swb-compare-index").textContent.includes('+JSON.stringify(ready)+')');
        const over=await cdp.eval('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve([...document.querySelectorAll(".swb-compare-dialog,.swb-compare-source,.swb-compare-stage")].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)))))');
        assert.deepEqual(over,[],'B comparison should fit');
        const dialog=await cdp.eval('(()=>{const d=document.querySelector(".swb-compare-dialog"),b=d.querySelector("[data-rs=reloadComparisonB]");return {open:d.open,modal:d.matches(":modal"),visible:b.checkVisibility(),bounds:d.getBoundingClientRect().toJSON(),source:b.getBoundingClientRect().toJSON()}})()');
        assert.ok(dialog.open&&dialog.modal&&dialog.visible&&dialog.bounds.width>0&&dialog.bounds.height>0,JSON.stringify(dialog));
    };
    await size(1320,884);await inspectSource('重读 B','B 已就绪');
    await screenshot('32-reload-b-zh','.swb-compare-source');
    await size(390,780);await cdp.eval('window.rdtLocale.setLanguage("en")');
    await inspectSource('Reload B','B ready');
    await cdp.eval('document.querySelector(".swb-compare-source").scrollIntoView({block:"center"})');
    await screenshot('32-reload-b-mobile-en','.swb-compare-source');
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await inspectSource('重读 B','B 已就绪');
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await button('关闭结构对比');
    // Same-server geometry on both sides, with a local change on the left.
    await chooseAtom();assert.deepEqual(await xyz(),[2,4.5,0]);
    await set('X',2.75);await button('预览原子修改');await button('应用修改');
    assert.deepEqual(await xyz(),[2.75,4.5,0]);
    await button('打开结构对比');
    assert.equal(await cdp.eval(field('A 来源')+'.value'),'draft');
    await set('对比路径',input);
    await cdp.eval(field('按顺序配对')+'.click()');
    await button('载入对比');await ready(1);
    assert.match(await cdp.eval(status),/RMS 位移 0\.75 Å/);
    await set('A 来源','source');
    assert.ok(await cdp.eval('document.querySelector(".swb-compare-stage").hidden'));
    await cdp.eval(field('按顺序配对')+'.click()');
    await button('载入对比');await ready(1);
    assert.match(await cdp.eval(status),/RMS 位移 0 Å/);
    assert.equal(reads(start),persistedA);
    await button('关闭结构对比');await button('撤销');
    assert.deepEqual(await xyz(),[2,4.5,0]);
    await button('关闭工作台');await listing();
    await wait('CP2K A/B released','fixture.activeWorkers===0');
    // Keep overwrite coverage on an in-memory RPC shim: no server or disk writes.
    const sourcePath=root+'/outside.extxyz';
    const rpcShim=`(()=>{
      window.__overwriteFixture={probes:[],writes:[],targets:{'ordinary.extxyz':{sameSource:false,expected:'ordinary-digest'},'changed.extxyz':{sameSource:false,expected:'before-change'},'outside.extxyz':{sameSource:true,expected:'source-digest'},'wrong.vasp':{sameSource:false,expected:'wrong-digest'}}};
      const original=window.fetch.bind(window);
      window.fetch=async(input,init)=>{
        const url=typeof input==='string'?input:input?.url;
        if(url==='/rpc'&&init?.method==='POST'){
          const request=JSON.parse(init.body),args=JSON.parse(request.json||'{}'),fixture=window.__overwriteFixture;
          if(request.action==='structureExportProbe'){
            const target=fixture.targets[args.name];
            fixture.probes.push({...args});
            return new Response(JSON.stringify({value:target?{path:${JSON.stringify(root)}+'/'+args.name,exists:true,sameSource:target.sameSource,canReplace:true,expected:target.expected}:{path:${JSON.stringify(root)}+'/'+args.name,exists:false}}),{headers:{'Content-Type':'application/json'}});
          }
          if(request.action==='structureExport'){
            fixture.writes.push({...args});
            if(args.name==='changed.extxyz')return new Response(JSON.stringify({error:'目标摘要已变化，拒绝覆盖，请重新检查后再试。'}),{headers:{'Content-Type':'application/json'}});
            return new Response(JSON.stringify({value:{path:${JSON.stringify(root)}+'/'+args.name,replaced:!!args.replaceConfirmed}}),{headers:{'Content-Type':'application/json'}});
          }
        }
        return original(input,init);
      };
    })()`;
    await cdp.eval(rpcShim);
    await nav('概览');await nav('文件');await listing();
    const exportNamed=async name=>{
        await button('导出');
        if(await cdp.eval('!!document.querySelector(".swb-review:not([hidden])")'))await button('接受警告并导出');
        await wait('remote export filename chooser','!!document.querySelector(".swb-export-dialog[open]")');
        await cdp.eval(`document.querySelector('#structureExportName').value=${JSON.stringify(name)}`);
        await clickText('.swb-export-dialog button','继续');
    };
    const overwrite=async()=>wait('structure overwrite dialog','!!document.querySelector(".swb-overwrite-dialog[open]")');
    await clickText('#fileList .open .fileName','outside.extxyz');
    await wait('XYZ workbench opened','!!document.querySelector(".swb")');
    await set('格式','extxyz');await set('保存位置','remote');
    await exportNamed('ordinary.extxyz');await overwrite();
    await clickText('.swb-overwrite-dialog button','取消');
    assert.equal(await cdp.eval('__overwriteFixture.writes.length'),0,'ordinary overwrite cancellation sends no write');
    await exportNamed('ordinary.extxyz');await overwrite();
    await clickText('.swb-overwrite-dialog button','覆盖保存');
    await wait('ordinary replacement RPC','__overwriteFixture.writes.length===1');
    let writes=await cdp.eval('__overwriteFixture.writes');
    assert.equal(writes[0].name,'ordinary.extxyz');assert.equal(writes[0].format,'extxyz');
    assert.equal(writes[0].replaceConfirmed,true);assert.equal(writes[0].sourceConfirmed,undefined);
    await exportNamed('wrong.vasp');
    await wait('cross-format overwrite rejected','document.querySelector(".swb-status").textContent.includes("格式")');
    assert.equal(await cdp.eval('__overwriteFixture.writes.length'),1,'cross-format target is never written');
    await cdp.eval('document.querySelector("#messages").replaceChildren()');
    await exportNamed('changed.extxyz');await overwrite();
    await clickText('.swb-overwrite-dialog button','覆盖保存');
    await wait('digest conflict reported','__overwriteFixture.writes.length===2 && document.querySelector(".swb-status").textContent.includes("摘要已变化")');
    assert.equal(await cdp.eval('__overwriteFixture.writes.length'),2);
    await exportNamed('outside.extxyz');await overwrite();
    await clickText('.swb-overwrite-dialog button','覆盖保存');await overwrite();
    assert.equal(await cdp.eval('document.querySelector(".swb-overwrite-dialog h2").textContent'),'确认替换正在查看的源文件？');
    await clickText('.swb-overwrite-dialog button','取消');
    assert.equal(await cdp.eval('__overwriteFixture.writes.length'),2,'source overwrite requires its second confirmation');
    await exportNamed('outside.extxyz');await overwrite();
    await clickText('.swb-overwrite-dialog button','覆盖保存');await overwrite();
    await clickText('.swb-overwrite-dialog button','确认替换源文件');
    await wait('confirmed source replacement RPC','__overwriteFixture.writes.length===3');
    writes=await cdp.eval('__overwriteFixture.writes');
    assert.equal(writes[2].source,sourcePath);assert.equal(writes[2].name,'outside.extxyz');
    assert.equal(writes[2].replaceConfirmed,true);assert.equal(writes[2].sourceConfirmed,true);
    assert.ok(await cdp.eval('__overwriteFixture.probes.every(p=>p.format==="extxyz")'),'format is present on every probe');
    await button('关闭工作台');await listing();
    await wait('parser workers released after export QA','fixture.activeWorkers===0');
    console.log('PASS CP2K comparison, error recovery, local isolation, path copy and remote overwrite confirmations');
    assert.deepEqual(f.unexpected,[]);assert.deepEqual(cdp.errors,[]);
};
