'use strict';
// RDT_CP2K_VIBRATION_SOURCE_ONLY=1. Hand-authored spectra and modes; the
// ordinary file menu, readers, plots and DAT writer run in isolated Edge.
module.exports=async({cdp,f,wait,nav,assert,click,clickText,saves,root,cp2kFiles})=>{
    const a=root+'/first.mol',b=root+'/second.mol',log=root+'/vibration.out',empty=root+'/empty.out';
    const early=root+'/early.out',blank=root+'/blank.mol',broken=root+'/broken.out';
    const mol=freq=>'[Molden Format]\n[FREQ]\n'+freq+'\n[FR-COORD]\nH 0 0 0\n[FR-NORM-COORD]\nvibration 1\n0.5 0 0\n';
    const firstMatch=[' PROGRAM STARTED AT 1',' VIB| Frequency (cm^-1)   620',' VIB| IR int (KM/Mole)   8.25',
        ' PROGRAM STARTED AT 2',' VIB| Frequency (cm^-1)   -322 -333',' VIB| IR int (KM/Mole)   0.25 0.30',''].join('\n');
    const runs=[' PROGRAM STARTED AT 1',' VIB| Frequency (cm^-1)   -80 100 200',
        ' PROGRAM STARTED AT 2',' VIB| Frequency (cm^-1)   360',' VIB| IR int (KM/Mole)   4.25',''].join('\n');
    for(const [path,text] of [[a,mol(-24.5)],[b,mol(620)],[log,runs],[empty,''],[early,firstMatch],[blank,' \n'],[broken,'unreadable']]){
        cp2kFiles[path]=text;f.files.set(path,text);
    }
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const tap=label=>clickText('dialog[open] button',label);
    const set=(field,value,which=0)=>exec((key,value,i)=>{
        const el=[...document.querySelectorAll('dialog[open] label')].filter(n=>n.firstElementChild.textContent===key)[i]?.control;
        if(!el||el.disabled)throw Error('Missing control '+key);
        el.value=value;if(el.value!==value)throw Error('Unexpected '+key);
        for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}));
    },field,value,which);
    const snapshot=()=>exec(()=>{
        const box=document.querySelector('dialog[open]'),q=s=>box.querySelector(s);
        const buttons=[...box.querySelectorAll('button')];
        const run=box.querySelectorAll("select")[2];
        return {status:q('.vout-status').innerText,current:q('.vout-caption').textContent,
            run:run.selectedOptions[0]?.textContent||'',runDisabled:run.disabled,
            confirm:q('input[type=checkbox]').checked,play:buttons.some(b=>b.textContent==='暂停模态'),
            exports:buttons.filter(b=>/导出|Export/.test(b.textContent)&&b.offsetWidth&&!b.disabled).length};
    });
    async function cleared(){
        const view=await snapshot();
        assert.equal(view.exports,0);assert.equal(view.play,false);assert.equal(view.confirm,false);
        assert.equal(view.run,'');assert.equal(view.current,'');
    }
    const download=async()=>{
        const n=(await saves()).length;await tap('导出振动 DAT');await wait('DAT saved','fixture.saves.length==='+String(n+1));
        return (await saves()).at(-1).text;
    };
    const done=()=>wait('vibration reader idle','![...document.querySelectorAll("dialog[open] button")].find(b=>b.textContent==="读取振动数据").disabled');
    const load=async()=>{await tap('读取振动数据');await done();return snapshot();};
    const molden='Molden 模态文件',freq='频率日志',file='指定路径（可选）';
    await wait('overview','!!document.querySelector("#downloadsHome")');
    await nav('文件');await click('#serverChoices button:nth-child(1)');
    await wait('Molden in file list','[...document.querySelectorAll("#fileList .fileName")].some(n=>n.textContent==="first.mol")');
    await exec(()=>[...document.querySelectorAll('#fileList .file')].find(row=>row.querySelector('.fileName').textContent==='first.mol')
        .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));
    await click('#cp2kFile');
    await wait('initial mode','document.querySelector("dialog[open] .vout-caption")?.textContent.includes("-24.5")');
    assert.match(await download(),/1\t-24.5\t1/);
    await tap('播放模态');assert.equal((await snapshot()).play,true);
    await set(molden,b);await cleared();assert.match((await snapshot()).status,/文件已更改/);
    assert.match((await load()).current,/620/);
    const single=await download();assert.ok(single.includes(b));assert.doesNotMatch(single,/log_segment|first\.mol/);
    await set(freq,early);await cleared();
    const paired=await load();
    assert.equal(paired.runDisabled,true);assert.match(paired.run,/第 1 段 · 1 个模态/);
    assert.match(paired.current,/620.*8.25 km\/mol/);
    const matched=await download();assert.ok(matched.includes(b+' | '+early));assert.match(matched,/# log_segment 1\n/);
    // No phantom second source or run number when a log is empty or unmatched.
    for(const path of [empty,log]){
        await set(freq,path);await cleared();const fallback=await load();
        assert.match(fallback.status,/Molden/);assert.equal(fallback.run,'');assert.equal(await download(),single);
    }
    await set(molden,blank);const logOnly=await load();assert.match(logOnly.status,/Molden 文件为空/);
    const fromLog=await download();assert.ok(fromLog.includes(log));assert.ok(!fromLog.includes(blank));
    await set(freq,empty);assert.match((await load()).status,/为空/);await cleared();
    await set(molden,'');await set(freq,log);
    const latest=await load();
    assert.match(latest.status,/1 个模态 · 0 个虚频/);assert.match(latest.current,/360.*4.25 km\/mol/);
    assert.match(await download(),/# log_segment 2\n/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    assert.match((await snapshot()).status,/Imaginary modes · 0/);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await exec(()=>document.querySelector('dialog[open] input[type=checkbox]').click());
    assert.ok((await snapshot()).confirm);
    await set('日志运行段','0');
    const first=await snapshot();assert.equal(first.confirm,false);
    assert.match(first.status,/3 个模态 · 1 个虚频.*默认显示等高/);assert.match(first.current,/-80.*虚频/);
    const table=await download();assert.match(table,/# log_segment 1\n/);assert.match(table,/1\t-80\t1/);
    assert.doesNotMatch(table,/4.25/);
    // Reading a good or broken log must not repopulate after either path is edited.
    for(const [path,index] of [[early,0],[broken,1]]){
        await set(molden,b);await set(freq,path);f.deferRpc('structureRead',path);
        try{
            const before=f.calls.length,started=()=>f.calls.slice(before).some(c=>c.action==='structureRead'&&c.args.path===path);
            await tap('读取振动数据');
            for(let i=0;i<100&&!started();i++)await new Promise(resolve=>setTimeout(resolve,20));
            assert.ok(started());await set(file,index?log:a,index);await cleared();
        }finally{f.releaseRpc();}
        await done();await cleared();assert.match((await snapshot()).status,/文件已更改/);
    }
    await set(freq,'');await set(file,a);assert.match((await load()).current,/-24.5/);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS CP2K vibration source changes, delayed reads, empty inputs, actual segments, IR reset, summaries and DAT');
};
