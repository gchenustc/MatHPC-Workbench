'use strict';

// Synthetic, hand-computable records only. No simulation or external file.
// Two velocities (3,4,0), (0,0,0) give max=5, RMS=sqrt(12.5).
const log='/fixture/velocity-check.out', path='/fixture/vel.xyz';
const xyz=(step,time,first='3 4 0',extra='')=>'2\ni = '+step+(time==null?'':', time = '+time)+', E = -1'+extra+'\nHe '+first+'\nHe 0 0 0\n';
const tail=xyz(20,10,'0 0 8');
const pair=unit=>[5,10].map(step=>xyz(step,step/2,'3 4 0',unit ? ', unit='+unit : '')).join('');
const gapped=[0,5,10,25,30].map(step=>xyz(step,step/2,'3 4 0',', unit=m/s')).join('');
const samples={
  '/fixture/broken-plan.inp':'&MOTION\n',
  '/fixture/two-vel.xyz':pair('m/s')+pair('nm/ps'),
  '/fixture/same-vel.xyz':pair('m/s')+pair('m/s'),
  '/fixture/unknown-vel.xyz':pair('m/s')+pair(),
  [log]:[' **** PROGRAM STARTED AT 2026-01-01',' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type MD',
    ' GLOBAL| Project name synthetic',' MD_PAR| Velocities 5 vel.xyz',
    ...[5,10,15,20].flatMap(i=>[' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: -1',
      ' MD| Step number    '+i,' MD| Time [fs]    '+(.5*i),' MD| Potential energy [hartree]    -1   -1',' MD| *******']),
    ' **** PROGRAM ENDED AT 2026-01-01',''].join('\n'),
  '/fixture/velocity-check.inp':['&MOTION',' &MD','  TIMESTEP 0.5',' &END MD',' &PRINT','  &VELOCITIES ON',
    '   FORMAT XYZ','   FILENAME =vel.xyz','   UNIT bohr*au_t^-1','   &EACH','    MD 5','   &END EACH',
    '  &END VELOCITIES',' &END PRINT','&END MOTION',''].join('\n'),
  [path]:xyz(5,2.5)+xyz(10,5.25,'6 8 0')+xyz(15,null,'0 0 1')+tail.slice(0,-4),
  '/fixture/raw-header.xyz':xyz(5,2.5,'3 4 0',', velocity_unit=angstrom*fs^-1'),
  '/fixture/raw-nm.xyz':xyz(5,2.5,'3 4 0',', unit=nm*ps^-1'),
  '/fixture/mixed.xyz':xyz(5,2.5,'3 4 0',', unit=m/s')+xyz(10,5,'6 8 0',', unit=angstrom*fs^-1'),
  '/fixture/demo-pos-1.xyz':xyz(5,2.5),
  '/fixture/demo-frc-1.xyz':xyz(5,2.5),
  '/fixture/other-frc-1.xyz':xyz(5,2.5,'6 8 0'),
  '/fixture/invalid.xyz':'2\ni = 5, time = 2.5, E = -1\nHe NaN 0 0\nHe 0 0 0\n'
};

module.exports=async function({cdp,files,wait,assert,click,clickText,set,field,sid,screenshot,saves}) {
  const q=JSON.stringify,main='.cp2k-output',tl='dialog.cp2k-project-dialog[open]';
  const inspect=main+' .cp2k-step-card .cp2k-velocity-evidence';
  const coverage=main+' .cp2k-source-column .cp2k-scan-table', sources=tl+' .cp2k-timeline-sources';
  const txt=selector=>'document.querySelector('+q(selector)+')?.textContent';
  const text=selector=>cdp.eval(txt(selector));
  const has=(selector,value)=>wait(value,txt(selector)+'?.includes('+q(value)+')',5000);
  const btn=(label,scope=main)=>clickText(scope+' button',label);
  const input=(label,value,scope=main)=>set(label,value,scope);
  const get=(label,scope=main)=>cdp.eval(field(label,scope)+'?.value');
  const open=async()=>{
    await cdp.eval('openDir('+q(sid)+',"/fixture",false)');
    await wait('normal file listing','[...document.querySelectorAll("#fileList .fileName")].some(n=>n.textContent==="velocity-check.out")');
    await cdp.eval('[...document.querySelectorAll("#fileList .file")].find(n=>n.querySelector(".fileName").textContent==="velocity-check.out").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}))');
    await click('#cp2kFile');
    await wait('CP2K analysis loaded','!!document.querySelector(".cp2k-output .review-results:enabled")');
  };
  const attach=async(name,format='velocity-xyz',unit='unknown')=>{
    await input('同目录文件',name);await input('文件类型',format);
    if (format==='velocity-xyz') await input('速度单位',unit);
    await btn('读取配套文件');
    await wait('companion read finished','!!document.querySelector(".cp2k-output .review-results:enabled")');
  };
  const readback=async(label,scope=main)=>{
    const n=(await saves()).length;
    await btn(label,scope);
    await wait('DAT saved','window.fixture.saves.length>'+n);
    const raw=(await saves()).at(-1).text;
    const [header,...rows]=raw.split(/\r?\n/).filter(line=>line && !line.startsWith('#'));
    const keys=header.split('\t').map(item=>item.split(' [')[0]);
    assert.equal(new Set(keys).size,keys.length);
    return rows.map(line=>{
      const fields=line.split('\t');assert.equal(fields.length,keys.length,header+' / '+line);
      return Object.fromEntries(keys.map((key,i)=>[key,fields[i]]));
    });
  };
  const key=async(key,code)=>{
    for (const type of ['keyDown','keyUp']) await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code});
  };
  const cadence=main+' .cp2k-velocity-cadence', comparison=tl+' .cp2k-velocity-cadence';
  const checkRows=scope=>readback('导出速度间隔核验 DAT',scope);
  const verifyGap=async(scope,evidence)=>{
    const rows=await checkRows(scope);
    assert.deepEqual(rows.map(row=>row.step),['0','5','10','25','30']);
    assert.deepEqual(rows.map(row=>row.raw_time_fs),['0','2.5','5','12.5','15']);
    assert.ok(rows.every(row=>row.source===path && row.segment==='1' && row.file_segment==='1' &&
      row.declared_stride==='5' && row.observed_stride==='5' && row.stride_source==='declared' &&
      row.missing_windows==='1' && row.missing_points==='2' && row.velocity_unit==='m/s'));
    const gap=rows[3];
    assert.deepEqual([gap.interval_reason,gap.previous_line,gap.velocity_line,gap.previous_step,gap.delta,
      gap.interval_missing_points,gap.first_missing,gap.last_missing],['gap','9','13','10','15','2','15','20']);
    await has(scope,'疑缺点数2');
    const heading=scope+' summary';
    await cdp.eval('document.querySelector('+q(heading)+').focus()');
    assert.ok(await cdp.eval('document.activeElement===document.querySelector('+q(heading)+')'),'focus interval details');
    await key(' ',32);
    assert.ok(await cdp.eval('document.querySelector('+q(heading)+').parentElement.open'),'open interval details');
    await has(scope+' table','15 … 20');
    for (const [line,step] of [[9,10],[13,25]]) {
      await btn(String(line),scope+' table');
      await has(evidence+' pre','i = '+step+',');
      await key('Escape',27);
      assert.ok(await cdp.eval('document.activeElement?.textContent==='+q(String(line))));
    }
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:640,deviceScaleFactor:1,mobile:false});
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await has(scope+' table','Multiple of the stride');
    assert.doesNotMatch(await text(scope),/[\u3400-\u9fff]/u);
    assert.ok(await cdp.eval('(()=>{const p=document.querySelector('+q(scope)+');return p.clientWidth>0 && p.scrollWidth-p.clientWidth<=1})()'));
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');await has(scope+' table','整倍间隔');
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await cdp.eval('document.querySelector('+q(heading)+').focus()');
    await key('Escape',27);
    assert.ok(await cdp.eval('document.activeElement===document.querySelector('+q(heading)+') && !document.activeElement.parentElement.open'));
  };
  const selectedUnit=async(scope,segment,unit,source='header')=>{
    const rows=await checkRows(scope);
    assert.equal(rows.length,2);
    assert.ok(rows.every(row=>row.file_segment===String(segment) && row.velocity_unit===unit &&
      row.segment_unit===unit && row.segment_unit_source===source && row.velocity_unit_source===source));
    return rows;
  };
  const layouts=async(scope,evidence)=>{
    let lightPlot;
    for (const [width,height] of [[390,640],[960,700],[1360,900]]) for(const lang of ['zh-CN','en']) for(const theme of ['light','dark']) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await cdp.eval('setThemePreference('+q(theme)+');window.rdtLocale.setLanguage('+q(lang)+')');
      await has(evidence+' summary',lang==='en' ? 'Inspect raw velocity frame' : '核对速度原帧');
      await cdp.eval('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
      const check=await cdp.eval('(()=>{const root=document.querySelector('+q(scope)+'), panel=document.querySelector('+q(evidence)+');'+
        'const pane=root.querySelector(".cp2k-project-pane")||root;return [root.scrollWidth-root.clientWidth,panel.scrollWidth-panel.clientWidth,panel.getBoundingClientRect().width,document.documentElement.scrollWidth-innerWidth,pane.scrollWidth-pane.clientWidth];})()');
      if (check[0]>1 || check[1]>1 || check[3]>1 || check[4]>1) console.error(await cdp.eval('Array.from(document.querySelectorAll('+q(scope+' *')+')).filter(n=>n.clientWidth&&n.scrollWidth-n.clientWidth>2).map(n=>[n.tagName,n.className,n.scrollWidth,n.clientWidth]).slice(0,20)'));
      assert.ok(check[0]<=1 && check[1]<=1 && check[2]>0 && check[3]<=1 && check[4]<=1,'layout '+[scope,width,lang,theme,check]);
      const readings=await cdp.eval('Array.from(document.querySelectorAll('+q(evidence+' .cp2k-speed-reading .output-check-value')+'),n=>[Number(n.textContent),n.getBoundingClientRect().top,n.parentElement.offsetTop])');
      assert.equal(readings.length,2);
      assert.ok(readings.every(row=>Number.isFinite(row[0])), 'Both speed measurements must remain visible');
      if (readings[0][2]===readings[1][2]) assert.ok(Math.abs(readings[0][1]-readings[1][1])<1,'Align speed readings when labels wrap');
      const panel=scope===main ? cadence : comparison;
      assert.ok(await cdp.eval('(()=>{const p=document.querySelector('+q(panel)+');return p.clientWidth>0 && p.scrollWidth-p.clientWidth<=1})()'));
      if (lang==='en') {
        assert.match(await text(panel),/Velocity sampling intervals/);
        assert.doesNotMatch(await text(panel),/[\u3400-\u9fff]/u);
      }
      const image=await cdp.eval('document.querySelector('+q(scope+' .vout-plot')+').toDataURL()');
      if (theme==='light') lightPlot=image;
      else assert.ok(lightPlot!==image,'theme change must repaint plot colors');
      if (lang==='en') {
        assert.match(await text(evidence),/Maximum atomic speed/);
        if (scope===tl) assert.ok(await cdp.eval('document.querySelector("dialog[open] option[value=maxSpeed]")?.textContent.includes("Maximum atomic speed")'));
        assert.doesNotMatch(await text(evidence),/[\u3400-\u9fff]/u);
      }
      if (lang==='en' && theme==='dark' || lang==='zh-CN' && theme==='light') {
        await screenshot('velocity-'+(scope===main?'output':'timeline')+'-'+width+'-'+lang+'-'+theme,evidence);
      }
    }
    await cdp.eval('setThemePreference("light");window.rdtLocale.setLanguage("zh-CN")');
    await cdp.send('Emulation.clearDeviceMetricsOverride');
  };

  await wait('synthetic workspace ready','typeof openDir==="function" && document.querySelector("#sidebar button")!==null');
  await open();
  await clickText(main+' summary','结构关联');
  await input('CP2K 输入文件','velocity-check.inp');
  await btn('读取输入的写出设置');
  await has(coverage,'FILENAME =vel.xyz');
  assert.match(await text(coverage),/MD 间隔 5/);
  await btn('选择输入声明的速度文件');
  assert.equal(await get('同目录文件'),'vel.xyz');
  assert.equal(await get('文件类型'),'velocity-xyz');
  assert.equal(await get('速度单位'),'unknown');
  const profileLabel='确认同段速度和 .ener 的原始版本';
  assert.equal(await get(profileLabel),'');
  await input(profileLabel,'2026.2');
  assert.equal(await get(profileLabel),'2026.2');
  await input('同目录文件','raw-header.xyz');
  assert.equal(await get(profileLabel),'');
  await input(profileLabel,'9.1');
  await btn('选择输入声明的速度文件');
  assert.equal(await get(profileLabel),'');
  await btn('读取配套文件');
  await has(inspect,'最大原子速率 5');
  const plan=await text(coverage);
  for(const label of ['已配对 1 条','独立 2 条','跳过未完整帧 1','时间不一致 1','缺少匹配时间 1','单位未确认，仅原值']) assert.ok(plan.includes(label),plan);
  assert.equal(await get('绘图项目'),'velocity');
  assert.equal(await cdp.eval('document.querySelector("[data-md-log=cp2k]").hidden'),true);
  await wait('independent speed plot','!!document.querySelector(".cp2k-output .vout-chart canvas")?.offsetWidth');
  assert.equal(await cdp.eval('[...document.querySelectorAll(".cp2k-output button")].find(n=>n.textContent==="在结构工作台查看此步").hidden'),true);
  await click(inspect+' summary');
  await has(inspect+' pre','He 3 4 0');
  await cdp.eval(field('定位数据记录',main)+'.focus()');
  await key('ArrowRight',39);
  await has(inspect+' pre','He 6 8 0');
  await has(inspect,'原文行 5');
  await key('Home',36);
  await has(inspect+' pre','He 3 4 0');
  await layouts(main,inspect);
  const initial=await checkRows(cadence);
  assert.deepEqual(initial.map(row=>row.velocity_match),['log','time','missingTime']);
  assert.ok(initial.every(row=>row.stride_source==='declared' && row.declared_stride==='5' && row.observed_stride==='5'));
  assert.equal(initial.at(-1).raw_time_fs,'');
  let rows=await readback('导出当前曲线 DAT');
  assert.equal(rows.length,3);assert.equal(+rows[0].maxSpeed,5);
  assert.ok(Math.abs(+rows[0].rmsSpeed-Math.sqrt(12.5))<1e-12);
  assert.equal(rows[0].time_fs,'2.5');assert.equal(rows[2].time_fs,'');
  assert.deepEqual(rows.map(row=>row.velocity_match),['log','time','missingTime']);
  assert.equal(rows[0].velocity_unit,'unknown');assert.equal(rows[1].velocity_line,'5');
  files.set(path,samples[path]+tail.slice(-4));
  await btn('刷新');
  await has(coverage,'已配对 2 条');
  rows=await readback('导出全部列 DAT');
  assert.equal(rows.length,4);assert.equal(rows[3].maxSpeed,'8');assert.equal(rows[3].velocity_line,'13');
  assert.deepEqual((await checkRows(cadence)).map(row=>row.velocity_line),['1','5','9','13']);
  await input('数据组','steps');await input('绘图项目','velocity');
  assert.ok(await cdp.eval('document.querySelector('+q(cadence)+').hidden'));
  rows=await readback('导出当前曲线 DAT');
  assert.deepEqual(rows.map(r=>r.maxSpeed),['5','','','8']);
  assert.equal(rows[1].rmsSpeed,'');
  for(const kind of ['force-xyz','trajectory']) {
    await attach('vel.xyz',kind);
    await has(main+' .vout-status','速度文件只能按速度 XYZ 读取。');
  }
  for(const name of ['demo-pos-1.xyz','demo-frc-1.xyz']){
    await attach(name);await has(main+' .vout-status','该文件已有其他用途');
  }
  await attach('invalid.xyz');await has(main+' .vout-status','未找到完整的 CP2K 速度 XYZ 帧');
  await attach('raw-header.xyz');
  await has(inspect,'帧头声明');
  assert.equal((await readback('导出全部列 DAT'))[0].velocity_unit,'Å/fs');
  await attach('raw-nm.xyz');
  await has(inspect,'nm/ps');
  rows=await readback('导出全部列 DAT');
  assert.deepEqual([rows[0].velocity_unit,rows[0].velocity_unit_source,rows[0].maxSpeed],['nm/ps','header','5']);
  // A failed read of a *different* path must leave the checked companion in place.
  await attach('invalid.xyz');
  await has(main+' .vout-status','未找到完整的 CP2K 速度 XYZ 帧');
  assert.equal((await checkRows(cadence))[0].source,'/fixture/raw-nm.xyz');
  // But a broken replacement of the selected source must never masquerade as its old rows.
  files.set('/fixture/raw-nm.xyz',samples['/fixture/invalid.xyz']);
  await attach('raw-nm.xyz');
  await has(main+' .vout-status','未找到完整的 CP2K 速度 XYZ 帧');
  await has(main+' .vout-status','已移除旧关联。');
  assert.equal(await get('数据组'),'steps','source invalidation must fall back to the primary sequence');
  assert.ok(await cdp.eval('document.querySelector('+q(cadence)+').hidden'));
  assert.equal(await text(inspect+' pre'),'');
  assert.ok((await readback('导出全部列 DAT')).every(row=>!('maxSpeed' in row)));
  files.set('/fixture/raw-nm.xyz',samples['/fixture/raw-nm.xyz']);
  await attach('raw-nm.xyz');
  await has(inspect,'nm/ps');
  await attach('raw-header.xyz','velocity-xyz','m/s');
  await has(coverage,'单位冲突');
  await attach('mixed.xyz');
  await has(main+' .vout-chart','速度单位不同，不合并绘图');
  rows=await readback('导出全部列 DAT');
  assert.deepEqual(rows.map(row=>row.velocity_unit),['m/s','Å/fs']);
  assert.ok((await checkRows(cadence)).every(row=>row.segment_unit_source==='conflict' && row.velocity_match==='unit'));
  files.set(path,gapped);
  await attach('vel.xyz');
  await verifyGap(cadence,inspect);
  await screenshot('40-cp2k',cadence,true);
  await input('CP2K 输入文件','broken-plan.inp');await btn('读取输入的写出设置');
  await has(main,'尚未闭合');
  assert.equal((await checkRows(cadence))[0].stride_source,'observed');
  await input('CP2K 输入文件','velocity-check.inp');await btn('读取输入的写出设置');
  await has(cadence,'按计划步距');
  await attach('two-vel.xyz');
  const choices=await cdp.eval('[...'+field('数据组',main)+'.options].filter(n=>n.textContent.includes("two-vel.xyz")).map(n=>n.value)');
  assert.equal(choices.length,2);
  for (const index of [0,1,0]) {
    const unit=index ? 'nm/ps' : 'm/s';
    await input('数据组',choices[index]);
    const selected=await selectedUnit(cadence,index+1,unit);
    assert.ok(selected.every(row=>row.velocity_match==='segment' && row.file_unit_conflict==='1' &&
      !row.declared_stride && row.stride_source==='insufficient'));
    await has(cadence,'全文件单位存在冲突');await has(main+' .vout-curve',unit);
    await cdp.eval('window.rdtLocale.setLanguage("en")');await has(cadence,'Units conflict in the file');
    assert.doesNotMatch(await text(cadence),/[\u3400-\u9fff]/u);
    await cdp.eval('window.rdtLocale.setLanguage("zh-CN")');await has(cadence,'全文件单位存在冲突');
    assert.ok((await readback('导出当前曲线 DAT')).every(row=>row.velocity_unit===unit && row.velocity_unit_source==='header'));
  }
  await attach('same-vel.xyz');
  assert.ok((await selectedUnit(cadence,1,'m/s')).every(row=>row.velocity_match==='segment' && row.file_unit_conflict==='0'));
  await attach('unknown-vel.xyz');
  const unknown=(await get('数据组')).replace(/:0$/,':1');
  await input('数据组',unknown);
  assert.ok((await selectedUnit(cadence,2,'unknown','unknown')).every(row=>row.velocity_match==='segment'));
  await has(main+' .vout-curve','单位未确认');
  for (let n=0;n<4;n++) await btn('移除',main+' .cp2k-source-column');
  assert.ok(await cdp.eval('document.querySelector('+q(cadence)+').hidden'));
  files.set(path,samples[path]+tail.slice(-4));
  await attach('vel.xyz','velocity-xyz','bohr/au_time');
  await has(inspect,'用户指定');
  assert.equal((await readback('导出当前曲线 DAT'))[0].velocity_unit_source,'user');
  await btn('保存分析会话');await btn('关闭分析');await open();
  await has(inspect,'用户指定');
  assert.equal((await readback('导出当前曲线 DAT'))[0].velocity_unit,'bohr/au_time');
  await btn('移除',main+' .cp2k-source-column');
  assert.equal(await text(inspect+' pre'),'');
  assert.equal(await cdp.eval('!!document.querySelector(".cp2k-output .vout-chart-head option[value=velocity]")'),false);
  await attach('demo-pos-1.xyz','trajectory');await has(main+' .vout-status','已读取 demo-pos-1.xyz');
  await input('同目录文件','demo-frc-1.xyz');await input('文件类型','force-xyz');
  await input('力轨迹单位','Ha/bohr');
  await input('同目录文件','other-frc-1.xyz');
  assert.equal(await get('力轨迹单位'),'unknown','another force source must not inherit the previous unit');
  await input('力轨迹单位','eV/Å');await btn('读取配套文件');
  await has(main+' .vout-status','已读取 other-frc-1.xyz');
  assert.equal((await readback('导出全部列 DAT'))[0].maxFileForce,'10');
  assert.ok((await saves()).at(-1).text.includes('maxFileForce [eV/Å]'));
  files.set('/fixture/other-frc-1.xyz',xyz(5,2.5,'5 12 0'));
  await btn('刷新');
  await has(main+' .vout-status','力文件已替换，请重新指定单位。');
  assert.equal(await get('力轨迹单位'),'unknown');
  assert.ok((await readback('导出全部列 DAT')).every(row=>!('maxFileForce' in row)));
  await attach('demo-frc-1.xyz','force-xyz');await has(main+' .vout-status','已读取 demo-frc-1.xyz');
  await btn('续跑与算例对比');
  const load=async(name,kind,unit='unknown')=>{
    await wait('timeline sources ready','[...document.querySelectorAll("dialog[open] button")].some(n=>n.textContent==="读取文件" && !n.disabled)');
    await input('同目录文件',name,tl);await input('文件格式',kind,tl);
    if (kind==='velocity-xyz') await input('速度单位',unit,tl);
    await btn('读取文件',tl);await has(tl+' .vout-status','请选择要加入的文件段');
  };
  await load('/fixture/demo-frc-1.xyz','force-xyz');
  await input('力单位','Ha/bohr',tl);
  await input('指定路径（可选）','/fixture/other-frc-1.xyz',tl);
  assert.equal(await get('力单位',tl),'unknown');
  await input('力单位','eV/Å',tl);
  await input('同目录文件','/fixture/demo-frc-1.xyz',tl);
  assert.equal(await get('指定路径（可选）',tl),'');
  assert.equal(await get('力单位',tl),'unknown');
  await load(log,'auto');await btn('加入所选文件段',tl);
  await load(path,'velocity-xyz','bohr/au_time');
  await input('速度单位','m/s',tl);
  assert.ok(await cdp.eval('[...document.querySelectorAll("dialog[open] button")].find(n=>n.textContent==="加入所选文件段").disabled'));
  await load(path,'velocity-xyz','bohr/au_time');await btn('加入所选文件段',tl);
  await has(sources,'已配对 2 条');
  const timelineEvidence=tl+' .cp2k-velocity-evidence';
  await click(timelineEvidence+' summary');
  await has(timelineEvidence+' pre','He 3 4 0');
  assert.equal(await get('数据来源类型',tl),'velocity-xyz');
  await layouts(tl,timelineEvidence);
  rows=(await readback('导出时间轴 DAT',tl)).filter(r=>r.source_kind==='velocity-xyz');
  assert.equal(rows.length,4);assert.equal(rows[0].maxSpeed,'5');assert.equal(rows[0].raw_time_fs,'2.5');
  assert.equal(rows.find(row=>row.step==='15').velocity_match,'missingTime');
  assert.deepEqual((await checkRows(comparison)).map(row=>row.raw_time_fs),['2.5','5.25','','10']);
  await btn('保存到分析会话',tl);await btn('关闭',tl);
  await wait('timeline closed','!document.querySelector("dialog[open]")');
  await btn('续跑与算例对比');await has(sources,'已配对 2 条');
  await click(sources+' tbody tr:last-child button');
  assert.equal(await text(timelineEvidence+' pre'),'');
  assert.equal(await cdp.eval(field('数据来源类型',tl)+'.querySelector("option[value=velocity-xyz]")!==null'),false);
  assert.ok(await cdp.eval('document.querySelector('+q(comparison)+').hidden'));
  await load('/fixture/two-vel.xyz','velocity-xyz');
  assert.equal(await get('文件中的运行段',tl),'');
  assert.ok(await cdp.eval('[...document.querySelectorAll("dialog[open] button")].find(n=>n.textContent==="加入所选文件段").disabled'));
  await input('加入哪个续跑段','0',tl);
  await input('文件中的运行段','0',tl);await btn('加入所选文件段',tl);
  assert.ok((await selectedUnit(comparison,1,'m/s')).every(row=>row.velocity_match==='log'));
  await has(sources,'已配对 2 条');
  await input('加入哪个续跑段','',tl);await input('文件中的运行段','1',tl);await btn('加入所选文件段',tl);
  await selectedUnit(comparison,2,'nm/ps');await has(comparison,'全文件单位存在冲突');
  await has(tl,'不叠加曲线');
  await input('定位速度记录','0',tl);await selectedUnit(comparison,1,'m/s');
  await click(sources+' tbody tr:last-child button');await selectedUnit(comparison,1,'m/s');
  await click(sources+' tbody tr:last-child button');
  assert.ok(await cdp.eval('document.querySelector('+q(comparison)+').hidden'));
  await load('/fixture/two-vel.xyz','velocity-xyz');
  await input('加入哪个续跑段','0',tl);await input('文件中的运行段','1',tl);await btn('加入所选文件段',tl);
  assert.ok((await selectedUnit(comparison,2,'nm/ps')).every(row=>row.velocity_match==='log'));
  await has(sources,'已配对 2 条');
  assert.ok((await readback('导出时间轴 DAT',tl)).filter(r=>r.source_kind==='velocity-xyz')
    .every(r=>r.velocity_unit==='nm/ps' && r.velocity_unit_source==='header'));
  await click(sources+' tbody tr:last-child button');
  await btn('关闭',tl);
  await input('CP2K 输入文件','velocity-check.inp');await btn('读取输入的写出设置');await has(coverage,'FILENAME =vel.xyz');
  files.set(path,gapped);
  await btn('续跑与算例对比');await load(path,'velocity-xyz');
  await input('加入哪个续跑段','0',tl);await btn('加入所选文件段',tl);
  await verifyGap(comparison,timelineEvidence);
  await btn('关闭',tl);
  console.log('PASS CP2K interval audit: gap 10:25, source lines 9:13, suspected 15/20, Esc focus, file/segment units, explicit timeline pairing, independent DAT and language switching.');
  console.log('PASS CP2K synthetic velocity XYZ: declared vs observed, missing time, tail completion, role guards, header/user/raw/conflicting units, keyboard, 24 layout cases, independent and matched DAT readback, session recovery, legacy position/force, timeline and removal.');
};
module.exports.files=samples;
