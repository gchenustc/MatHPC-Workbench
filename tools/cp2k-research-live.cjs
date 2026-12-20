'use strict';
// RDT_CP2K_RESEARCH_ONLY=1. Real browser input, in-memory synthetic projects and archive callbacks.
module.exports=async ({cdp,wait,nav,assert})=>{
  const {md,water,periodic}=await import('./cp2k-lab-cases.mjs');
  const {log,dump,pressure,outcar}=await import('./cp2k-research-cases.mjs');
  const {call,size,key,idle,click,select,upload,toggle,choose,pageText,source}=
    await require('./cp2k-lab-controls.cjs')({cdp,wait,nav,assert});
  const open=async(text,page,extra={})=>{
    await call(async(text,page,extra)=>{
      const {openCp2kLab}=await import('/structure/cp2k-lab-view.mjs');
      document.documentElement.dataset.theme=page%2?'dark':'light';
      window.rdtLocale.setLanguage('zh');
      fixture.wb18=[];
      await openCp2kLab({parent:document.querySelector('#app'),main:'demo.inp',
        files:new Map([['demo.inp',text],...Object.entries(extra)]),initialPage:page,
        saveArchive:async(name,files)=>{fixture.wb18.push({name,files});return {cancelled:false};}});
    },text,page,extra);
    await idle();
  };
  const status=()=>cdp.eval('document.querySelector(".cl-status").textContent');
  const text=()=>cdp.eval('document.querySelector(".cl-page").textContent');
  const act=async label=>{await click(label);await idle();};
  const read=async expected=>assert.match(await text(),expected);
  const findOption=async(field,r)=>{
    const values=await call(k=>[...document.querySelector('.cl-page [data-param="'+k+'"]').options].map(o=>[o.value,o.textContent]),field);
    const choice=values.find(q=>r.test(q[1]));
    assert.ok(choice,field+' '+r+' '+JSON.stringify(values.slice(0,10)));
    await select(field,choice[0]);await idle();return choice[0];
  };
  const last=()=>cdp.eval('fixture.wb18.at(-1).files');
  const fit=async()=>{
    const dims=await call(()=>[document.querySelector('.cp2k-lab'),document.querySelector('.cl-page')]
      .map(n=>[n.scrollWidth,n.clientWidth]));
    assert.ok(dims.every(([s,c])=>s<=c+2),JSON.stringify(dims));
  };
  const save=async(label,required=true)=>{
    if(label)await act(label);
    await fit();
    const before=await cdp.eval('fixture.wb18.length');
    const consent=await call(()=>{const n=document.querySelector('[data-confirm=model]');
      if(!n)return false;
      const buttons=[...n.closest('.cl-page').querySelectorAll('button')].filter(b=>!b.hidden&&b.textContent!=='返回');
      const blocked=buttons.filter(b=>['另存此方案 ZIP','确认暂存','加入联动修改'].includes(b.textContent));
      if(!blocked.length||!blocked.every(b=>b.disabled))throw Error('Missing confirmation gate');
      n.click();return true;});
    if(required)assert.ok(consent,'No consent for '+label+' '+await status());
    await act('另存此方案 ZIP');
    assert.equal(await cdp.eval('fixture.wb18.length'),before+1,await status());
    const got=await last();
    await act('返回');return got;
  };
  const leave=async()=>{
    await key('Escape');await wait('closed lab','!document.querySelector(".cp2k-lab")');
  };
  const checks=async()=>{
    await open(water,21);await size(390,640);
    await select('xs','180 260');await select('ys','45');await select('force','');
    const a=['C260_R45.out',log()],b=['C180_R45.out',log(180)];
    await upload('grid',[a]);await upload('grid',[a,b]);await read(/建议 C180_R45/);
    await act('另存检查点 · 2');const checkpoint=(await last())[0];
    assert.equal(checkpoint.name,'grid.json');
    assert.equal((await save('生成复核算例',false)).length,3);
    await leave();await open(water,21);await upload('checkpoint',[[checkpoint.name,checkpoint.text]]);
    await act('恢复设置并合并');await read(/建议 C180_R45/);
    await upload('grid',[['C312_R45.out',log(312,45,-2)]]);await read(/建议 —/);
    await leave();await open(water,21);await select('xs','180 260');await select('ys','45');
    await upload('grid',[a,[b[0],b[1].replace(/QS\| Density .*\n/,'')]]);await read(/只供预览/);await read(/建议 —/);
    await upload('grid',[['C210_R45.out',log()]]);await read(/C210_R45/);
    await leave();
    console.log('PASS 01–05 appended scans, missing evidence, snapshot restore, suspended and reviewed anchor');
    await open(water,31);await select('task','MD');
    const draft=await save('预览变更');assert.match(draft[0].text,/RUN_TYPE MD/);
    assert.equal(await source(),water);
    await choose(32);const pick=await findOption('pick',/^CUTOFF /);await select('new'+pick,'150');
    await read(/资源/);assert.match((await save('预览变更'))[0].text,/CUTOFF.*150/);
    await choose(33);await select('error','SCF did not converge\nWFN not found');await act('分析错误');
    assert.match((await save('预览变更',false))[0].text,/MAX_SCF 200/);
    await choose(34);await upload('schema',[['other.json',JSON.stringify({version:'TEST 9.2',
      sections:[['FORCE_EVAL/DFT/MGRID',false,null,[0]]],keywords:[['CUTOFF','keyword',1,'500','eV',false,[],[]]]})]]);
    await select('query','MGRID/CUTOFF');await toggle('diff');await read(/TEST 9.2/);await read(/不同/);
    await leave();await open('@SET C 90\n'+water.replace('CUTOFF [Ry] 90','@INCLUDE mesh.inc'),35,
      {'mesh.inc':' CUTOFF [Ry] $C\n'});
    for(const [re,x] of [[/@SET C/,'150'],[/^EPS_SCF/,'1e-7']]){
      const i=await findOption('edit',re);await act('加入编辑');await select('edit'+i,x);
    }
    await act('预览变更');await read(/展开后生效/);
    const copy=await save();assert.equal(copy.length,2);
    assert.match(copy.find(q=>q.name==='demo.inp').text,/@SET C 150/);
    assert.match(copy.find(q=>q.name==='mesh.inc').text,/\$C/);
    await leave();
    console.log('PASS 06–10 guarded goal, impact, SCF repair, per-version definitions and linked includes');
    await open(periodic,36);await size(960,700);
    await act('生成对照');assert.ok((await save('预览 ZIP')).length>=4);
    await choose(37);await select('cutoff','90 110');await select('relative','25');
    const {input}=await import('./cp2k-lab-cases.mjs');
    const {frameOf}=await import('../web/structure/cp2k-lab-source.mjs');
    const {cp2kRecord}=await import('./cp2k-research-cases.mjs');
    const f=frameOf(await input(periodic));
    const joint=await save('预览 ZIP');
    assert.equal(joint.filter(f=>f.name.endsWith('.inp')).length,2);assert.match(joint[0].text,/WBJ0001/);
    const log1=cp2kRecord(f,{id:'WBJ0001'}),log2=cp2kRecord(f,{id:'WBJ0002'})
      .replace('45.0','55.0').replace('[hartree] -1','[hartree] -1.01');
    await upload('experiments',[['1.out',log1],['2.out',log2]]);await read(/有效 \/ 总数 2 \/ 2/);
    await choose(38);const extra=await save('登记补算并预览');assert.match(extra[0].text,/CUTOFF.*100/);
    await choose(37);await read(/WBJ0003/);
    await choose(39);await select('measure','1 5 10 1024 100\n2 3 10 1080 130');
    await act('重新估算');await read(/墙钟/);await read(/效率/);
    await select('measure','1 5 10');await act('重新估算');await read(/五列/);
    await choose(40);await upload('logs',[['demo.out','GLOBAL| Project name demo\nGLOBAL| Run type ENERGY_FORCE\nABORT\n']]);
    await act('核对任务状态');const retry=await save('仅导出失败的原始输入');
    assert.equal(retry[0].text,periodic);
    await upload('logs',[['demo.out',log1.replace('WBJ0001','demo')]]);
    await act('核对任务状态');assert.doesNotMatch(await text(),/仅导出失败/);
    console.log('PASS 11–15 solver inputs, observed conditions, adaptive point, forecasts, retry and stale results');
    await size(390,640);
    await choose(41);await select('l','1');await select('us','0 1');
    const uFiles=await save('分卷生成 × 2');assert.match(uFiles[1].text,/U_MINUS_J/);
    await choose(42);await select('sites','2 3');await select('parallel','3');
    await act('生成磁态');const spins=await save('分卷生成 × 2');
    assert.match(spins[1].text,/MAGNETIZATION\s+-1/);
    await choose(43);await select('vacua','12');await select('dipole','both');
    const slabs=await save('分卷生成 × 2');assert.match(slabs[1].text,/SURFACE_DIPOLE_CORRECTION/);
    await choose(44);await select('density','0.1');await act('装填分子');
    const xyz=await save('XYZ');assert.ok(parseInt(xyz[0].text)>3);
    const solution=await save('预览输入');assert.match(solution[0].text,/&COORD/);
    await choose(45);
    const psf='PSF\n3 !NATOM\n1 W 1 W O O -0.8 16\n2 W 1 W H H 0.4 1\n3 W 1 W H H 0.4 1\n2 !NBOND: bonds\n1 2 1 3';
    await upload('psf',[['water.psf',psf]]);await select('centers','1');await select('radii','0.4 1.2');
    await read(/最近 MM/);await fit();const region=await save('导出数据表 · regions',false);
    assert.match(region[0].text,/0\.4/);
    await leave();
    console.log('PASS 16–20 U, magnetic sites, slab dipoles, packed water and radius sensitivity');
    const xyzText=[0,1,2].map(i=>'3\ni = '+i+', time = '+i*.5+'\nO 7 6.207 6\nH '+(7.7+.03*i)+' 6.793 6\nH 6.243 6.793 6\n').join('');
    const energy='# Step Nr. Time[fs] Kin.[a.u.] Temp[K] Pot.[a.u.] Cons Qty[a.u.] UsedTime[s]\n'+
      '0 0 1 300 -3 -2 1\n1 0.5 1 3000 -3 -1.9999 1\n2 1 1 300 -3 -1.9998 1\n';
    await open(md,46);
    await upload('energy',[['demo.ener',energy]]);await upload('xyz',[['water.xyz',xyzText]]);
    assert.match((await save('导出数据表 · aimd-quality',false))[0].text,/3000/);
    await choose(47);await select('cvtype','coord');await select('a','1');await select('b','2 3');
    await toggle('bias');
    const cv=await save('预览反应坐标');assert.match(cv[0].text,/&COORDINATION/);assert.match(cv[0].text,/&RESTRAINT/);
    await choose(48);await act('载入合成示例');await act('计算自由能');
    const pmf=await save('导出数据表 · wham',false);
    assert.equal(pmf[0].text.trim().split('\n').length,21);assert.match(pmf[0].text,/SE_kJ_mol/);
    await choose(49);await upload('path',[['path.xyz',xyzText]]);await select('energies','-2 -1 -2');
    await toggle('confirm');
    const peak=await save('预览振动任务');assert.match(peak[0].text,/VIBRATIONAL_ANALYSIS/);
    await upload('path',[['next.xyz',xyzText]]);assert.doesNotMatch(await text(),/预览振动任务/);
    await leave();await open(periodic,50);
    await select('sites','1 2');
    const cells='# Step Time [fs] Ax [Angstrom] Ay Az Bx By Bz Cx Cy Cz [Angstrom] Volume [Angstrom^3]\n'+
      '0 0 14 0 0 0 13 0 0 0 12 2184\n2 1 12 0 0 0 12 0 0 0 12 1728\n';
    await upload('xyz',[['water.xyz',xyzText]]);await upload('cells',[['run.cell',cells]]);
    const trajectory=await save('导出数据表 · variable-cell',false);
    assert.match(trajectory[0].text,/2184/);assert.match(trajectory[0].text,/1728/);assert.match(trajectory[0].text,/missing/);
    console.log('PASS 21–25 AIMD, collective bias, WHAM, peak reset and variable cells with an explicit gap');
    await choose(51);await upload('positions',[['small.dump',dump]]);
    await select('types','H O');await act('筛选构型');await act('送入批量标注');
    await select('engine','vasp');await select('model','lj');const cases=await save('预览标注任务');
    assert.ok(cases.some(x=>x.name.endsWith('/in.validate')));assert.ok(cases.some(x=>x.name.endsWith('/POTCAR.spec')));
    assert.ok(!cases.some(x=>x.name.endsWith('/POTCAR')));
    const manifest=(await save('另存完整清单',false))[0];
    const {readJobs}=await import('../web/structure/cp2k-lab-labels.mjs');
    const [job]=await readJobs([manifest]);
    const reference=[['OUTCAR',outcar(job)]];
    await choose(53);await upload('jobs',[[manifest.name,manifest.text]]);await upload('reference',reference);
    await upload('dumps',[['WBL0001.dump',dump]]);await upload('pressure',[['log.lammps',pressure]]);
    await act('核对并回读');await read(/RMSE/);
    await act('在三维结构中定位');await act('最大误差');await read(/ID 3/);await fit();
    assert.match((await save('导出数据表 · force-errors-WBL0001',false))[0].text,/norm_eVA/);
    await choose(55);await upload('reference',reference);await act('核对并回读');await fit();
    await toggle('virial');const dp=await save('预览 DeepMD 数据集');for(const file of ['coord.raw','virial.raw','force.raw','energy.raw','type_map.raw']){
      assert.ok(dp.some(q=>q.name.endsWith('/'+file)),file);
    }
    await upload('reference',[['OUTCAR','truncated']]);await act('核对并回读');
    assert.doesNotMatch(await text(),/预览 DeepMD 数据集/);await leave();
    console.log('PASS 26–30 selected dump, generated VASP and LAMMPS, validated ordered forces, 3D largest error and raw data');
  };
  try{await checks();} catch(e){
    console.error('Research flow',await status().catch(()=>''),(await pageText().catch(()=>'')).slice(-650));throw e;
  }
};
