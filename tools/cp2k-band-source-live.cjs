'use strict';
// RDT_CP2K_BAND_SOURCE_ONLY=1. Hand-written .bs and PDOS read via the
// regular file menu and the isolated harness. No external files or jobs.
module.exports=async({cdp,f,wait,nav,assert,click,clickText,saves,root,cp2kFiles})=>{
    const a=root+'/A.bs',b=root+'/B.bs',bad=root+'/broken.bs',p=root+'/A-k1.pdos';
    const bands=gap=>['# Set 1: 2 special points, 2 k-points, 2 bands',
        '# Special point 1 0 0 0 Gamma','# Special point 2 .5 0 0 X',
        '# Point 1 Spin 1: 0 0 0 1','1 0 2','2 '+gap+' 0',
        '# Point 2 Spin 1: .5 0 0 1','1 0 2','2 '+gap+' 0',''].join('\n');
    const pdos=['# Projected DOS for atomic kind Si at iteration step i = 0, E(Fermi) = -0.20 a.u.',
        '# MO Eigenvalue [a.u.] Occupation s p','1 -0.19954 0.0 1.0 0.0',''].join('\n');
    for(const [path,data] of [[a,bands(1)],[b,bands(4)],[p,pdos],[bad,'bad band data']]){
        cp2kFiles[path]=data;f.files.set(path,data);
    }
    const exec=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const set=(label,value)=>exec((label,value)=>{
        const item=[...document.querySelectorAll('dialog[open] label')].find(l=>l.firstElementChild.textContent===label)?.control;
        if(!item||item.disabled)throw Error('Control unavailable: '+label);
        if(item.type==='checkbox')item.checked=value;
        else {item.value=value;if(item.value!==String(value))throw Error('Invalid control value: '+value);}
        for(const type of ['input','change'])item.dispatchEvent(new Event(type,{bubbles:true}));
    },label,value);
    const tap=label=>clickText('dialog[open] button',label);
    const panel='dialog[open] details.vout-panel',caption='document.querySelector("'+panel+' .vout-caption")?.textContent';
    const ready=gap=>wait('band gap '+gap,caption+'.includes("采样带边差 '+gap+' eV")');
    const invalid=async()=>{
        const view=await exec(sel=>{
            const section=document.querySelector(sel);
            return {hidden:section.querySelector('img').hidden,join:section.querySelector('[type=checkbox]').checked,
                disabled:[...section.querySelectorAll('button')].filter(b=>b.textContent.startsWith('导出')||b.textContent==='更新联合图').map(b=>b.disabled)};
        },panel);
        assert.deepEqual(view,{hidden:true,join:false,disabled:[true,true,true]});
    };
    async function download(button){
        const before=(await saves()).length;
        await tap(button);await wait('DAT save','fixture.saves.length==='+String(before+1));
        return (await saves()).at(-1).text;
    }
    function checkGrid(data,heading){
        assert.ok(data.includes(heading));
        const rows=data.slice(data.indexOf(heading)).trim().split('\n').slice(1).map(line=>line.split('\t').map(Number));
        assert.ok(rows.length>=2001&&rows.length<=4001);
        const height=Math.max(...rows.map(row=>row[1]));
        assert.ok(height>395.8&&height<=398.943,'missing peak: '+height);
        let area=0;
        for(let i=1;i<rows.length;i++)area+=(rows[i][0]-rows[i-1][0])*(rows[i][1]+rows[i-1][1])/2;
        assert.ok(Math.abs(area-1)<1e-6,'unexpected weight: '+area);
    }
    await wait('overview','!!document.querySelector("#downloadsHome")');
    await nav('文件');await click('#serverChoices button:nth-child(1)');
    await wait('bands in file list','[...document.querySelectorAll("#fileList .fileName")].some(n=>n.textContent==="A.bs")');
    await exec(()=>[...document.querySelectorAll('#fileList .file')].find(row=>row.querySelector('.fileName').textContent==='A.bs')
        .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));
    await click('#cp2kFile');await ready(1);
    await set('PDOS 文件',p);await tap('读取 PDOS');
    await wait('read PDOS','document.querySelector("dialog[open] .vout-status")?.textContent.includes("1 个可绘制")');
    await tap('加入比较');
    const confirm='已核对是同一次计算，加入上方 PDOS',joint='导出能带和 PDOS DAT',file='能带文件',manual='指定能带路径（可选）';
    await set(confirm,true);await tap('更新联合图');
    assert.match(await download(joint),/pdos_energy_aligned_eV/);
    await set(file,b);await invalid();
    assert.match(await download('导出 DAT'),/A-k1\.pdos/); // Independent PDOS remains valid.
    await tap('读取能带');await ready(4);
    const result=await download(joint);
    assert.ok(result.startsWith('# CP2K '+b+'\n# energy_zero_eV 0\n'));assert.doesNotMatch(result,/pdos_energy/);
    // Delay a valid and a malformed read. Neither may publish after a source edit.
    for(const path of [a,bad]){
        await set(file,path);await invalid();f.deferRpc('structureRead',path);
        try{
            const before=f.calls.length,started=()=>f.calls.slice(before).some(c=>c.action==='structureRead'&&c.args.path===path);
            await tap('读取能带');
            for(let i=0;i<100&&!started();i++)await new Promise(resolve=>setTimeout(resolve,20));
            assert.ok(started());await set(manual,b);await invalid();
        }finally{f.releaseRpc();}
        await wait('ready to read','![...document.querySelectorAll("dialog[open] button")].find(b=>b.textContent==="读取能带").disabled');
        await invalid();assert.match(await cdp.eval(caption),/文件已更改/);
        await tap('读取能带');await ready(4);
    }
    await set(manual,a);await invalid();await tap('读取能带');await ready(1);
    await set('高斯 σ（eV）','.001');await tap('更新绘图');
    assert.match(await cdp.eval('document.querySelector("dialog[open] .vout-status").textContent'),/4001/);
    await set(confirm,true);await tap('更新联合图');assert.match(await cdp.eval(caption),/4001/);
    for(const [lo,hi] of [['最小能量（eV）','最大能量（eV）'],['最低能量（eV）','最高能量（eV）']]){
        await set(lo,'-.25');await set(hi,'.25');
    }
    await tap('更新绘图');await tap('更新联合图');
    checkGrid(await download('导出 DAT'),'energy_eV\t');
    const aligned=await download(joint);
    assert.ok(aligned.startsWith('# CP2K '+a+'\n# energy_zero_eV -5.44227'));
    checkGrid(aligned,'pdos_energy_aligned_eV\t');
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS CP2K changed and delayed band sources, independent PDOS, adaptive standalone / joint Gaussian DAT, grid cap');
};
