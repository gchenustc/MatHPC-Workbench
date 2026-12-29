'use strict';
// RDT_CP2K_BAND_SOURCE_ONLY=1. Hand-written .bs and PDOS read via the
// regular file menu and the isolated harness. No external files or jobs.
module.exports=async({cdp,f,wait,nav,assert,click,clickText,saves,root,cp2kFiles})=>{
    const a=root+'/A.bs',b=root+'/B.bs',twin=root+'/twin.bs',bad=root+'/broken.bs',p=root+'/A-k1.pdos',second=root+'/B-BETA-2.pdos';
    const missing=root+'/unmatched.bs',offset=bandsText=>bandsText.replace('Special point 2 .5','Special point 2 .4');
    const bands=gap=>['# Set 1: 2 special points, 2 k-points, 2 bands',
        '# Special point 1 0 0 0 Gamma','# Special point 2 .5 0 0 X',
        '# Point 1 Spin 1: 0 0 0 1','1 0 2','2 '+gap+' 0',
        '# Point 2 Spin 1: .5 0 0 1','1 0 2','2 '+gap+' 0',''].join('\n');
    const pdos=['# Projected DOS for atomic kind Si at iteration step i = 0, E(Fermi) = -0.20 a.u.',
        '# MO Eigenvalue [a.u.] Occupation s p','1 -0.19954 0.0 1.0 0.0',''].join('\n');
    const beta=pdos.replace('-0.20','0.10').replace('-0.19954','0.10046');
    const single=root+'/single.bs',signed=root+'/signed.pdos';
    const singleData=['# Set 1: 1 special points, 1 k-points, 2 bands','# Special point 1 0 0 0 Gamma',
        '# Point 1 Spin 1: 0 0 0 1','1 -.125 1','2 .125 0',''].join('\n');
    const signedData=['# Projected DOS for atomic kind H at iteration step i = 1, E(Fermi) = 0 a.u.',
        '# MO Eigenvalue [a.u.] Occupation s p','1 -.004 1 -1 0','2 .004 0 1 0',''].join('\n');
    for(const [path,data] of [[a,bands(1)],[b,bands(4)],[twin,bands(2)+bands(3)],[missing,offset(bands(5))],
        [single,singleData],[signed,signedData],[p,pdos],[second,beta],[bad,'bad band data']]){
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
    assert.equal(await exec(sel=>document.querySelector(sel+' [type=checkbox]').disabled,panel),true);
    const studio='[data-cp2k-pdos-studio]',disabled=()=>exec(q=>document.querySelector(q)?.disabled,studio);
    assert.equal(await disabled(),true);
    await set('PDOS 文件',p);await tap('读取 PDOS');
    await wait('read PDOS','document.querySelector("dialog[open] .vout-status")?.textContent.includes("1 个可绘制")');
    await tap('加入比较');
    assert.equal(await disabled(),false);
    const confirm='已核对是同一次计算，加入上方 PDOS',joint='导出能带和 PDOS DAT',file='能带文件',manual='指定能带路径（可选）';
    await set(confirm,true);await tap('更新联合图');
    assert.match(await download(joint),/pdos_energy_aligned_eV/);
    const shared=async()=>exec(sel=>{
        const box=document.querySelector(sel),img=box.querySelector('img'),join=box.querySelector('[type=checkbox]');
        return {checked:join.checked,enabled:!join.disabled,cleared:img.hidden&&!img.hasAttribute('src'),
            blocked:[...box.querySelectorAll('button')].filter(b=>b.textContent.startsWith('导出')).every(b=>b.disabled)};
    },panel);
    await set('高斯 σ（eV）','.125');
    assert.deepEqual(await shared(),{checked:true,enabled:true,cleared:true,blocked:true});
    await tap('更新联合图');await ready(1);
    assert.match(await download(joint),/pdos_energy_aligned_eV/);
    // The chosen orbitals identify the PDOS inputs. A previous confirmation
    // cannot silently extend to new rows, even from a file at the same EF.
    await set('轨道','0');await tap('加入比较');
    const invalidated={checked:false,enabled:true,cleared:true,blocked:true};
    assert.deepEqual(await shared(),invalidated);
    assert.match(await cdp.eval(caption),/重新核对/);
    await tap('更新联合图');await ready(1);
    assert.doesNotMatch(await download(joint),/pdos_energy_aligned_eV/);
    await set(confirm,true);await tap('更新联合图');await ready(1);
    assert.match(await download(joint),/pdos_energy_aligned_eV\tdos0_states_per_eV\tdos1_states_per_eV/);
    await exec(()=>[...document.querySelectorAll('dialog[open] .vout-legend button')].at(-1).click());
    assert.deepEqual(await shared(),invalidated);
    await set(confirm,true);await tap('更新联合图');await ready(1);
    await tap('读取能带');await ready(1);
    assert.deepEqual(await shared(),{checked:false,enabled:true,cleared:false,blocked:false});
    assert.doesNotMatch(await download(joint),/pdos_energy_aligned_eV/);
    await set(confirm,true);await tap('更新联合图');await ready(1);
    await set('能量参考','absolute');
    assert.deepEqual(await shared(),{checked:true,enabled:true,cleared:false,blocked:false});
    await set('能量参考','fermi');
    await set(file,twin);await tap('读取能带');await ready(3);
    await set(confirm,true);await tap('更新联合图');await ready(3);
    const twinDat=await download(joint);
    assert.match(twinDat,/# band_record 2 of 2\n# band_header_line 10\n/);
    assert.match(twinDat,/# energy_zero_source pdos_fermi/);
    assert.match(twinDat,/# pdos_gaussian_sigma_eV 0\.125/);
    assert.match(twinDat,/EF_Ha=-0\.2 header_line=1 iteration=0 spin_label=unspecified filename_spin=unspecified columns=1,2/);
    assert.match(twinDat,/pdos_energy_aligned_eV/);
    await set('能带记录','0');
    assert.deepEqual(await shared(),invalidated);
    assert.match(await cdp.eval(caption),/重新核对/);
    await tap('更新联合图');await ready(2);
    assert.doesNotMatch(await download(joint),/pdos_energy_aligned_eV/);
    await set(confirm,true);await tap('更新联合图');await ready(2);
    await exec(()=>document.querySelector('dialog[open] .vout-legend button').click());
    assert.deepEqual(await shared(),{...invalidated,enabled:false});
    await tap('更新联合图');await ready(2);
    await tap('加入比较');
    assert.deepEqual(await shared(),{checked:false,enabled:true,cleared:false,blocked:false});
    console.log('PASS combined plot settings, projection changes, bands-only mode, same-file reload and run switch');
    await set(file,missing);await tap('读取能带');await ready(5);
    assert.match(await cdp.eval(caption),/未定位高对称点 #3 X/);
    assert.match(await download('导出联合 SVG'),/未定位高对称点 · 1/);
    const unseen=await download(joint);
    assert.match(unseen,/# energy_zero_source unshifted/);
    assert.match(unseen,/status=unmatched label=X/);
    assert.match(unseen,/\n1\t2\t1\t0\.5\t0\t0\t0\.5\t2\t5\t5\t0/);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await wait('unmatched k label in English',caption+'.includes("Unmatched k labels")');
    assert.match(await download('Export combined SVG'),/Unmatched k labels · 1/);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');
    await ready(5);
    await set('能量零点（eV）','0');await tap('更新联合图');await ready(5);
    assert.match(await download(joint),/# energy_zero_source manual\n/);
    await set('能量零点（eV）','');
    console.log('PASS bilingual unmatched k point, unchanged sampled energies and explicit zero origins');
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
    await set('高斯 σ（eV）','.001');assert.equal(await disabled(),true);await tap('更新绘图');
    assert.equal(await disabled(),true);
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
    await set('PDOS 文件',second);await tap('读取 PDOS');
    await wait('beta block','document.querySelector("dialog[open] .vout-status")?.textContent.includes("1 个可绘制")');
    await set('自旋标记','ALPHA');await set('轨道','0');await tap('加入比较');
    assert.match(await download('导出 DAT'),/ALPHA（手动标记）.*spin_label=ALPHA filename_spin=BETA/);
    const seen=q=>wait(q,'!!document.querySelector('+JSON.stringify(q)+')');
    const press=(name,root)=>click(root+' [data-rs="'+name+'"]');
    const field=(name,value,root)=>exec((name,value,root)=>{
        const control=document.querySelector(root+' [data-rs="'+name+'"]');
        control.value=value;
        for(const type of ['input','change'])control.dispatchEvent(new Event(type,{bubbles:true}));
    },name,value,root);
    for(const mode of ['fermi','absolute']){
        if(mode==='absolute'){
            await set('高斯 σ（eV）','.025');await set('最小能量（eV）','-6');await set('最大能量（eV）','4');
            await set('能量参考',mode);
        }
        assert.equal(await disabled(),false);
        await click(studio);await seen('.rs-studio [data-rs=energy-review]');
        await press('energy-review','.rs-studio');await seen('.rs-energy-review');
        const note=await exec(()=>document.querySelector('.rs-energy-review').innerText);
        assert.match(note,/文件名标记 BETA/);assert.match(note,/ALPHA/);assert.match(note,/投影列 1/);
        assert.match(note,mode==='fermi'?/绘图时减 EF/:/原文件本征值，未平移/);
        assert.doesNotMatch(note,/\/A-k1\.pdos|\/B-BETA-2\.pdos/);
        await press('close','.rs-energy-review');
        const contents=await require('./check-plot-units.cjs')({assert,field,exec,press,wait,seen},
            'eV','states/eV',{samples:true,references:true});
        assert.equal(contents.length,2);
        for(const [i,[,,x,y,r]] of contents.entries()){
            assert.equal(r.file,i?'B-BETA-2.pdos':'A-k1.pdos');
            assert.equal(r.mode,mode==='fermi'?'absolute':'unshifted');
            const fermi=(i ? .1 : -.2)*27.211386245988;
            assert.equal(r.shift,mode==='fermi'?fermi:0);
            assert.equal(r.headerEF,mode==='absolute'?fermi:undefined);
            assert.equal(r.pdos.spin,i?'ALPHA':'');assert.equal(r.pdos.fileSpin,i?'BETA':'');
            const peak=x[y.indexOf(Math.max(...y))];
            assert.ok(Math.abs(peak-.00046*27.211386245988-(mode==='absolute'?fermi:0))<r.pdos.sigma/4);
        }
        await press('close','.rs-studio');
        await wait('PDOS after studio','!document.querySelector(".rs-studio")');
    }
    console.log('PASS CP2K PDOS studio, raw/shifted eV axes, spin override, real archive bytes and Gaussian peaks');
    await exec(()=>{
        const legend=document.querySelector('dialog[open] .vout-legend');
        for(let i=0;i<12&&legend.querySelector('button');i++)legend.querySelector('button').click();
    });
    await set('PDOS 文件',signed);await tap('读取 PDOS');
    await wait('signed projection','document.querySelector("dialog[open] .vout-status")?.textContent.includes("1 个可绘制")');
    await set('自旋标记','');await set('轨道','0');await tap('加入比较');
    await set(file,single);await tap('读取能带');await wait('partial occupations',caption+'.includes("存在部分占据")');
    await set('高斯 σ（eV）','.025');
    await set(confirm,true);await tap('更新联合图');
    const signedSvg=await download('导出联合 SVG'),signedDat=await download(joint);
    assert.match(signedSvg,/>-1[0-9.]+<\/text>/);
    const samples=signedDat.split('pdos_energy_aligned_eV\tdos0_states_per_eV\n')[1].trim().split('\n').map(line=>line.split('\t').map(Number));
    assert.ok(samples.some(([ev,y])=>ev<0&&y<-15)&&samples.some(([ev,y])=>ev>0&&y>15));
    const ink=await exec(async sel=>{
        const image=document.querySelector(sel+' img');await image.decode();
        const canvas=document.createElement('canvas');
        canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
        const count=(x,y,w,h,predicate)=>{
            const pixels=ctx.getImageData(x,y,w,h).data;
            let hits=0;
            for(let i=0;i<pixels.length;i+=4)if(predicate(pixels[i],pixels[i+1],pixels[i+2]))hits++;
            return hits;
        };
        const blue=(r,g,b)=>b>r+70&&b>g+35,green=(r,g,b)=>g>r+25&&g>b+5;
        return [count(367,142,10,10,blue),count(367,368,10,10,blue),
            count(679,268,95,205,green),count(823,40,94,210,green)];
    },panel);
    assert.ok(ink.every(n=>n>4),'invisible sample or PDOS branch: '+ink);
    console.log('PASS signed projected weights and one-k-point markers, DAT + actual SVG pixels',ink);
    assert.deepEqual(f.unexpected,[]);
    console.log('PASS CP2K changed and delayed band sources, independent PDOS, adaptive standalone / joint Gaussian DAT, grid cap');
};
