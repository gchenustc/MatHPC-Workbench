'use strict';
// RDT_CP2K_LAB_ONLY=1. Real host editors, synthetic in-memory input and saves.
// Engine invocation has its own opt-in WSL suite.
module.exports=async ({cdp,wait,nav,assert,screenshot})=>{
  const {md,input}=await import('./cp2k-lab-cases.mjs');
  const {frameOf}=await import('../web/structure/cp2k-lab-source.mjs');
  const {cp2kRecord}=await import('./cp2k-research-cases.mjs');
  const {cp2kLabTools}=await import('../web/interface/cp2k-lab-tools.mjs');
  const {call,size,key,idle,click,select,upload,toggle,choose,lab,close,pageText,source,edit}=
    await require('./cp2k-lab-controls.cjs')({cdp,wait,nav,assert});
  const before=await call(async md=>{
    const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
    const {cp2kInitialSource,readCp2kInput}=await import('/structure/cp2k-input.mjs');
    const src=cp2kInitialSource(readCp2kInput(md));
    fixture.labSaves=[];
    fixture.labSave=async(name,files)=>{fixture.labSaves.push({name,files});return {cancelled:false};};
    openCp2kBuilder({parent:document.querySelector('#app'),frame:src.getFrame(0),sourceName:'water',
      settings:src.cp2kSettings,save:()=>{throw Error('unexpected save')},saveArchive:fixture.labSave,labTool:11});
    return document.querySelector('.cp2k-builder-preview').value;
  },md);
  try{
    await lab();
    assert.equal(await cdp.eval('document.querySelector(".cp2k-lab").dataset.page'),'11');
    await size(1360,640);
    for(const id of [30,1]){
      await choose(id);
      assert.ok(await call(id=>{
        const nav=document.querySelector('.cl-nav'),link=nav.querySelector('[data-tool="'+id+'"]').getBoundingClientRect();
        const box=nav.getBoundingClientRect(),search=nav.querySelector('input').getBoundingClientRect();
        return search.top>=box.top && link.top>=search.bottom && link.bottom<=box.bottom;
      },id),'Tool '+id+' must be visible below the search field');
    }
    await cdp.eval('document.querySelector(".cl-nav input").focus()');
    await cdp.send('Input.insertText',{text:'29'});
    await key('Enter');
    await wait('filter opens tool','!!document.querySelector(".cp2k-lab[data-page=\\"29\\"]")');
    await key('Escape');
    await wait('Esc returns to host','!document.querySelector(".cp2k-lab")');
    assert.equal(await cdp.eval('document.querySelector(".cp2k-builder-preview").value'),before);
    assert.equal(await cdp.eval('fixture.labSaves.length'),0);
  }finally{await close();}

  // The two schemas and profile replies are fixtures. Switching never reuses a stale verification.
  const profile=(target,version,type)=>({
    target,version,executable:target==='wsl'?'/opt/cp2k.ssmp':'/usr/bin/cp2k',flags:[target+'-flag'],
    schema:require('node:zlib').gzipSync(JSON.stringify({version:'CP2K version '+version,
      sections:[['FORCE_EVAL/DFT/XC/VDW_POTENTIAL/PAIR_POTENTIAL',false,null,[0]]],
      keywords:[['TYPE','keyword',1,type,'',false,[],['DFTD3','DFTD3(BJ)']]]})).toString('base64')
  });
  await call(async (md,profiles)=>{
    const {openCp2kLab}=await import('/structure/cp2k-lab-view.mjs');
    await openCp2kLab({parent:document.querySelector('#app'),main:'demo.inp',files:new Map([['demo.inp',md]]),
      preflight:{localAvailable:true,remoteDirectory:'/tmp',check:async({mode,labTask,text})=>{
        if(labTask!=='profile'||text!==undefined)throw Error('Unexpected input transfer');
        return profiles[mode];
      }},initialPage:2});
  },md,{wsl:profile('wsl','2026.2','DFTD3(BJ)'),remote:profile('remote','9.1','DFTD3')});
  await idle();
  const live=()=>cdp.eval('document.querySelector(".cl-target").dataset.live');
  try{
    await click('读取版本与参数表');await idle();assert.equal(await live(),'true');
    await select('mode','remote');await idle();assert.equal(await live(),'false');
    await click('读取版本与参数表');await idle();assert.equal(await live(),'true');
    for(const item of ['2026.2','9.1','wsl-flag','remote-flag','DFTD3(BJ)'])assert.ok((await pageText()).includes(item),item);
    for(const page of [1,3,5,7,13,14]){await choose(page);assert.match(await pageText(),/SSH/);}
    await choose(2);await select('mode','wsl');await idle();assert.equal(await live(),'false');
    await click('读取版本与参数表');await idle();assert.equal(await live(),'true');
    await select('exe','/opt/other');assert.equal(await live(),'false');
  }finally{await key('Escape');await wait('left profile','!document.querySelector(".cp2k-lab")');}

  // Return a normal footer and complete trajectories for the wrong task
  // first. Only a fresh matching response can clear the warning.
  const solverLog=cp2kRecord(frameOf(await input(md)),{id:'WBPROBE'});
  for(const [lang,width] of [['zh',960],['en',390]]){
    await size(width,680);
    const label=(zh,en)=>lang==='zh'?zh:en;
    await call(async(md,profile,lang,solverLog)=>{
      await window.rdtLocale.setLanguage(lang);
      const {openCp2kLab}=await import('/structure/cp2k-lab-view.mjs');
      let attempts=0,solverAttempt=0;
      const xyz=[0,1,2].map(i=>'3\ni = '+i+', time = '+i*.5+'\nO 0 0 0\nH 1 0 0\nH 0 1 0\n').join('');
      await openCp2kLab({parent:document.querySelector('#app'),main:'demo.inp',files:new Map([['demo.inp',md]]),
        preflight:{localAvailable:true,check:async({mode,labTask,text})=>{
          if(mode!=='wsl')throw Error('Unexpected target');
          if(labTask==='profile')return profile;
          if(labTask==='trial'&&/\bRUN_TYPE\s+ENERGY_FORCE\b/.test(text)){
            const log=++solverAttempt===1?solverLog.replace('WBPROBE','OTHER').replace('[hartree] -1','[hartree] -999.123'):
              solverAttempt===2?solverLog.replace('MODULE QUICKSTEP','MISSING'):solverLog;
            return {...profile,trial:{text:log,seconds:solverAttempt,code:0}};
          }
          if(labTask!=='trial'||!/\bRUN_TYPE\s+MD\b/.test(text)||!/\bSTEPS\s+2\b/.test(text))throw Error('Unexpected input');
          const log=['GLOBAL| Project name WBPROBE','GLOBAL| Run type '+(++attempts===1?'ENERGY':'MD'),
            'MD_PAR| Number of time steps 2','MD_PAR| Time step [fs] 0.500000','SCF run converged in 6',
            'ENERGY| total [hartree] -17.2','MD| Step number 2','MD| Time [fs] 1.0','PROGRAM ENDED AT 12'].join('\n');
          const reply=attempts===3?log.replace('GLOBAL| Project name WBPROBE\n',''):log;
          return {...profile,trial:{text:reply,seconds:1,code:0},outputs:{'WBPROBE-pos.xyz':xyz,'WBPROBE-vel.xyz':xyz}};
        }},initialPage:2});
    },md,profile('wsl','2026.2','DFTD3(BJ)'),lang,solverLog);
    try{
      await idle();await click(label('读取版本与参数表','Read version and schema'));await idle();
      await choose(6);await select('task','MD');await idle();
      const prepare=label('准备试算副本','Prepare trial input'),run=label('在 WSL 试算','Run in WSL');
      const mismatch=label('试算结果不匹配','Trial result mismatch'),done=label('已完成 · MD','Completed · MD');
      await click(prepare);await idle();await click(run);await idle();
      const warning=await pageText();
      for(const part of [mismatch,label('日志第 2 行','Log line 2'),label('预期 MD','expected MD'),
        label('实际 ENERGY','observed ENERGY'),label('数值仅供排查','Values are for diagnosis only')])
        assert.ok(warning.includes(part),[part,warning.slice(0,650)].join(' / '));
      assert.ok(!warning.includes(done));
      assert.equal(await call(()=>{const n=document.querySelector('.cl-page');return n.scrollWidth>n.clientWidth+2;}),false);
      await choose(20);
      const excluded=await pageText();
      assert.ok(excluded.includes(label('未自动用作对比基准','not used as the baseline')),excluded.slice(0,460));
      assert.ok(!excluded.includes('-17.2'));
      await choose(6);assert.ok((await pageText()).includes(mismatch));
      await click(prepare);await idle();assert.ok(!(await pageText()).includes(mismatch));
      await click(run);await idle();const ok=await pageText();
      assert.ok(ok.includes(done)&&!ok.includes(mismatch),ok.slice(0,650));
      await choose(20);assert.ok((await pageText()).includes(label('使用当前草稿的短试算','Using this draft’s short trial')));
      await choose(6);
      await click(run);await idle();
      const partial=await pageText();
      assert.ok(partial.includes(label('试算来源待核对','Unverified trial source'))&&!partial.includes(done),partial.slice(0,480));
      await choose(5);assert.ok((await pageText()).includes(label('试算来源待核对','Unverified trial source')));
      await choose(20);assert.ok((await pageText()).includes(label('未自动用作对比基准','not used as the baseline')));
      await choose(6);
      await select('task','ENERGY');await idle();
      assert.doesNotMatch(await pageText(),/WBPROBE|-17\.2/);
      assert.ok(!(await pageText()).includes(run));
      await choose(36);
      await click(label('生成对照','Prepare comparisons'));await idle();
      await click(label('按预算运行 WSL 试算','Run budgeted WSL trials'));await idle();
      const comparison=await pageText();
      assert.ok(comparison.includes(label('结构信息缺失或不一致','Missing or different geometry')),comparison.slice(0,660));
      assert.ok(!comparison.includes(label('差异超限','Differences exceed limits')));
      const rows=await call(()=>[...document.querySelectorAll('.cl-page table tbody tr')].map(row=>
        [...row.cells].map(c=>c.textContent)));
      assert.ok(rows.length>=3);
      assert.equal(rows[0][1],mismatch);
      assert.deepEqual(rows[0].slice(2),Array(7).fill('—'));
      assert.ok(rows.slice(1).some(r=>r[2]==='-1'));
      assert.ok(await call(()=>[...document.querySelectorAll('.cl-page details pre')].some(n=>n.textContent.includes('-999.123'))));
      await click(label('导出数据表','Export data')+' · scf');await idle();
      const tsv=await call(()=>document.querySelector('.cl-page pre').textContent);
      assert.ok(!tsv.includes('-999.123')&&tsv.includes('\t-1\t'),tsv.slice(0,450));
      assert.equal(tsv.trimEnd().split('\n')[1],rows[0].join('\t'));
      await click(label('返回','Back'));await idle();
    }finally{
      await key('Escape');await wait('left trial','!document.querySelector(".cp2k-lab")');
      await call(()=>window.rdtLocale.setLanguage('zh'));
    }
  }

  const main=md.replace('    TIMESTEP [fs] 0.5','    @INCLUDE control.inc').replace(/\n/g,'\r\n');
  const control='    TIMESTEP [fs] 0.5   # keep precision\r\n! untouched\n';
  const open=async (lang,theme)=>{
    await call(async (main,control,lang,theme)=>{
      document.documentElement.dataset.theme=theme;
      await window.rdtLocale.setLanguage(lang);
      const {readCp2kEditableProject}=await import('/structure/cp2k-workflows.mjs');
      const {openCp2kProjectEditor,loadSchema}=await import('/structure/cp2k-project-view.mjs');
      await loadSchema();
      const read=async path=>{
        if(path==='/model/job.inp')return main;
        if(path==='/model/control.inc')return control;
        throw Error('unexpected read '+path);
      };
      const project=await readCp2kEditableProject('/model/job.inp',read);
      openCp2kProjectEditor({parent:document.querySelector('#app'),project,read,save:fixture.labSave});
    },main,control,lang,theme);
    await lab();
  };
  try{
    for (const [w,h,lang,theme] of [[390,640,'en','dark'],[720,540,'zh','light'],[960,700,'en','light'],[1360,900,'zh','dark']]){
      await size(w,h);await open(lang,theme);
      for(let i=1;i<=55;i++){
        await choose(i);
        const result=await call(async()=>{
          await new Promise(requestAnimationFrame);
          const root=document.querySelector('.cp2k-lab'),center=root.querySelector('.cl-page');
          const overflow=[root,...root.querySelectorAll('.cl-header,.cl-footer,.cl-space,.cl-page,.cl-source,.cl-main')]
            .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.clientWidth,n.scrollWidth]);
          return {overflow,heading:root.querySelector('.cl-main h3').textContent,body:center.innerText.slice(0,300),height:center.clientHeight};
        });
        const msg=[w,lang,theme,i,JSON.stringify(result)].join(' ');
        assert.ok(result.heading.endsWith(cp2kLabTools[i-1].name[lang==='en'?1:0]),msg);
        assert.ok(result.body.trim() && result.height>=100,msg);
        assert.doesNotMatch(result.body,/TypeError|undefined|\[object Object\]|Cannot read properties|is not (a function|defined)/,msg);
        assert.deepEqual(result.overflow,[],msg);
      }
      assert.equal(await source(),main.replaceAll('\r\n','\n'));
      if(w<880){
        await click(lang==='en'?'Source':'原文','.cl-header');
        assert.equal(await cdp.eval('document.activeElement.classList.contains("cl-text")'),true);
        await click(lang==='en'?'Tools':'返回工具','.cl-source');
      }
      await key('Escape');
      await wait('lab left source untouched','!document.querySelector(".cp2k-lab")');
      await close();
      console.log('PASS CP2K lab 55 tools',w,h,lang,theme);
    }
    if(process.env.RDT_DOC_SCREENSHOTS)for(const lang of ['en','zh']){
      await size(1520,970);await open(lang,'light');
      for(const i of [1,21,31,37,46,51]){
        await choose(i);
        await call(()=>document.querySelector('.cl-page').scrollTo(0,0));
        await screenshot('lab290-'+i+'-'+lang,'.cp2k-lab');
      }
      await key('Escape');
      await wait('lab capture closed','!document.querySelector(".cp2k-lab")');
      await close();
    }
    assert.equal(await cdp.eval('fixture.labSaves.length'),0);
    await open('zh','light');await choose(11);
    const tstep=await cdp.eval('[...document.querySelector("[data-param=which]").options].find(o=>o.text.includes("TIMESTEP")).value');
    await select('which',tstep);
    const unit=await cdp.eval('document.querySelector(".cl-page select[data-param^=unit]").dataset.param');
    await select(unit,'ps');
    assert.match(await pageText(),/0\.0005/);
    await click('预览换算');
    assert.match(await pageText(),/control\.inc/);
    await click('加入联动修改');await choose(12);
    await click('合并预览');await click('确认暂存');await idle();
    assert.match(await pageText(),/0\.0005/);
    await click('撤销','.cl-footer');await idle();assert.doesNotMatch(await pageText(),/0\.0005/);
    await click('重做','.cl-footer');await idle();assert.match(await pageText(),/0\.0005/);
    await edit((await source())+'&NOT_FINISHED\n');
    assert.equal(await cdp.eval('document.querySelector(".cl-page").inert'),true);
    await click('暂存原文','.cl-source');await idle();
    assert.equal(await cdp.eval('document.querySelector(".cl-footer .primary").disabled'),true);
    await click('撤销','.cl-footer');await idle();
    await click('返回并暂存','.cl-footer');
    await wait('staged in project','!document.querySelector(".cp2k-lab")');
    assert.equal(await cdp.eval('fixture.labSaves.length'),0);
    await cdp.eval('[...document.querySelectorAll(".cp2k-project-footer button")].find(b=>b.textContent==="保存项目副本 ZIP").click()');
    const out=await cdp.eval('fixture.labSaves[0]');
    assert.equal(out.name,'job-edited.zip');
    assert.deepEqual(out.files,[{name:'job.inp',text:main},{name:'control.inc',text:control.replace('[fs] 0.5','[ps] 0.0005')}]);
    console.log('PASS CP2K lab conversion, queue, undo/redo, invalid draft recovery, staging and exact multi-file export');
    await lab();
    const final='3\nfinal\nO 7.0 6.207 6.0\nH 7.857 6.793 6.0\nH 6.243 6.793 6.0\n';
    const psf='PSF\n3 !NATOM\n1 W 1 W O O -0.8 16\n2 W 1 W H H 0.4 1\n3 W 1 W H H 0.4 1\n2 !NBOND: bonds\n1 2 1 3';
    const exported=async()=>{
      await click('另存此方案 ZIP');await idle();
      const last=await cdp.eval('fixture.labSaves.at(-1)');
      await click('返回');await idle();
      return last;
    };
    await choose(15);
    for (const [k,v] of Object.entries({up:'2',down:'3',fm:'3',afm:'1'}))await select(k,v);
    await click('FM + AFM · ZIP');
    const spin=await exported();
    for(const [dir,mult,moment] of [['FM',3,1],['AFM',1,-1]]){
      const inp=spin.files.find(f=>f.name===dir+'/job.inp').text;
      assert.match(inp,new RegExp('MULTIPLICITY\\s+'+mult+'\\b'));
      assert.match(inp,new RegExp('&KIND H_WBB[^]*?MAGNETIZATION\\s+'+moment+'\\b'));
    }
    await select('down','2');
    assert.doesNotMatch(await pageText(),/FM \+ AFM · ZIP/);
    await choose(19);await click('预览对角化');
    assert.match(await pageText(),/DIAGONALIZATION/);
    await click('返回');
    await choose(20);await select('new','57');await click('预览对照');
    assert.match(await pageText(),/MAX_SCF\s+57/);
    await click('返回');
    await choose(21);await select('xs','180 260');await select('ys','25 45');
    await click('完整扫描 ZIP');
    const grid=await exported(),gridInputs=grid.files.filter(f=>f.name.endsWith('job.inp'));
    assert.equal(gridInputs.length,4);
    for(const cutoff of [180,260])for(const rel of [25,45]){
      const cases=gridInputs.filter(f=>f.text.includes('CUTOFF [Ry] '+cutoff) && f.text.includes('REL_CUTOFF [Ry] '+rel));
      assert.equal(cases.length,1);
      assert.match(cases[0].text,/RUN_TYPE ENERGY_FORCE/);
    }
    await choose(25);
    await click('预览本阶段 ZIP');
    const geo=await exported();
    assert.match(geo.files.find(f=>f.name==='01-geo/job.inp').text,/RUN_TYPE GEO_OPT/);
    await select('stage','1');assert.doesNotMatch(await pageText(),/预览本阶段 ZIP/);
    await upload('log1',[['01-geo.out','SCF run NOT converged\nABORT\n']]);
    assert.doesNotMatch(await pageText(),/预览本阶段 ZIP/);
    await choose(27);await select('TRAJECTORYi','2');await select('VELOCITIESi','3');
    assert.match(await pageText(),/同步间隔 6/);
    await select('TRAJECTORYf','JOB.INP');
    assert.match(await pageText(),/同名冲突/);
    assert.doesNotMatch(await pageText(),/预览打印设置/);
    await select('TRAJECTORYf','new.xyz');
    await click('预览打印设置');
    const printed=await exported();
    assert.match(printed.files.find(f=>f.name==='job.inp').text,/FILENAME =new.xyz/);
    assert.equal(printed.files.find(f=>f.name==='control.inc').text,control.replace('[fs] 0.5','[ps] 0.0005'));
    console.log('PASS CP2K lab spin, solver and SCF comparison, grid, AIMD gates and MD cadence through export');
    await choose(28);await upload('end',[['end.xyz',final]]);
    await toggle('confirmOrder');
    await wait('NEB model ready','!!document.querySelector(".cl-model[data-ready] canvas")');
    await select('image','6');
    assert.match(await pageText(),/最近原子对/);
    await click('预览 NEB 副本');
    const neb=await exported();
    assert.equal(neb.files.filter(f=>/\.xyz$/.test(f.name)).length,7);
    assert.match(neb.files.find(f=>f.name==='job.inp').text,/NUMBER_OF_REPLICA\s+7/);
    await upload('end',[['bad.xyz',final.replace('H 7.857','He 7.857')]]);
    assert.doesNotMatch(await pageText(),/预览 NEB 副本/);
    await choose(29);await select('sites','1 2');
    assert.match(await pageText(),/各窗|势能曲线/);
    await upload('samples',[['W01.xyz',final+final],['W02.xyz',final]]);
    assert.match(await pageText(),/与上一窗重叠/);
    assert.equal(await cdp.eval('document.querySelectorAll(".cl-page svg[role=img]").length'),2);
    await click('预览采样 ZIP');
    const umb=await exported();
    assert.equal(umb.name,'umbrella.zip');
    assert.equal(umb.files.filter(f=>/W\d+\/job.inp/.test(f.name)&&f.text.includes('&RESTRAINT')).length,5);
    assert.ok(!umb.files.some(f=>f.name.endsWith('.xyz')));
    await select('kind','meta');
    assert.match(await pageText(),/单丘宽度/);
    await click('预览采样 ZIP');
    assert.match((await exported()).files.find(f=>f.name.endsWith('job.inp')).text,/&METADYN/);
    await choose(30);await upload('psf',[['water.psf',psf]]);
    for (const [key,v] of Object.entries({parameter:'water.prm',linkKind:'H',qmCharge:'0',sites:'1 2'}))await select(key,v);
    await wait('two PSF bonds and one boundary','!!document.querySelector(\'.cl-model[data-bonds="2"][data-boundaries="1"][data-ready]\')');
    assert.match(await pageText(),/1 ↔ 3/);
    await click('已核对分区，预览改动');
    const qm=await exported();
    assert.match(qm.files.find(f=>f.name==='job.inp').text,/&LINK[\s\S]*?QM_INDEX\s+1[\s\S]*?MM_INDEX\s+3/);
    const text=qm.files.find(f=>f.name==='job.inp').text;
    for(const tag of ['E_COUPL GAUSS','USE_GEEP_LIB 6','COMMENSURATE TRUE','EWALD_TYPE NONE']) assert.ok(text.includes(tag),tag);
    assert.ok(!qm.files.some(f=>/\.(psf|prm)$/.test(f.name)));
    await upload('psf',[['repeated.psf',psf.replace('1 2 1 3','1 2 2 1')]]);
    assert.doesNotMatch(await pageText(),/已核对分区，预览改动/);
    assert.equal(await source(),main.replaceAll('\r\n','\n'));
    assert.equal(await cdp.eval('fixture.labSaves.length'),9);
    await key('Escape');await wait('left designs','!document.querySelector(".cp2k-lab")');
    console.log('PASS CP2K lab NEB replicas, umbrella histograms, metadynamics, PSF links and invalid replacements');
  } finally {
    await close();
    await cdp.send('Emulation.clearDeviceMetricsOverride');
  }
};
