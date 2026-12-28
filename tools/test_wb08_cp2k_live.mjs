// Run with node tools/test_wb08_cp2k_live.mjs /path/to/chromium
// Reuses the repository's loopback renderer fixture without modifying that harness.
import {readFileSync} from 'node:fs';
import inputJobDriver from './input-job-driver.cjs';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInThisContext} from 'node:vm';

if (!process.env.NODE_TEST_CONTEXT && (process.argv[2] || process.env.RDT_CHROMIUM)) {
  const file=fileURLToPath(new URL('./test_structure_live.js',import.meta.url));
  const harness=readFileSync(file,'utf8');
  const anchor="    if (process.env.RDT_CP2K_LESSONS_ONLY==='1')";
  if (harness.split(anchor).length!==2) throw Error('CP2K fixture hook moved');
  const symbol=Symbol.for('mathpc.qa.wb08.cp2k');
  Object.defineProperty(globalThis,symbol,{value:exercise});
  const branch="    return globalThis[Symbol.for('mathpc.qa.wb08.cp2k')]({cdp,f,wait,nav,assert});\n";
  runInThisContext('(function(require,__filename,__dirname){'+harness.replace(anchor,branch+anchor)+'\n})',
    {filename:file})(createRequire(file),file,dirname(file));
} else {
  console.log('CP2K live fixture skipped (provide a Chromium executable or RDT_CHROMIUM).');
}

async function exercise({cdp,f,wait,nav,assert}) {
  const chooseTask=inputJobDriver(cdp,wait);
  const query=x=>'document.querySelector('+JSON.stringify(x)+')';
  const js=(fn,...args)=>cdp.eval('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const root='dialog.cp2k-builder[open]',preview='.cp2k-builder-preview';
  const field=id=>root+' [data-cp2k-field="'+id+'"]';
  const settle=()=>cdp.eval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const visible=s=>wait(s,'Boolean('+query(s)+'?.getClientRects().length)');
  const tap=async s=>{
    await visible(s);
    const {x,y}=await js(s=>{
      const node=document.querySelector(s);
      if (!node || node.matches(':disabled')) throw Error('Missing or disabled '+s);
      node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      const box=node.getBoundingClientRect();
      return {x:Math.max(1,Math.min(innerWidth-2,box.left+box.width/2)),y:Math.max(1,Math.min(innerHeight-2,box.top+box.height/2))};
    },s);
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
    await settle();
  };
  const choose=async(s,value)=>{
    await visible(s);
    // A native <select> popup is not a renderer node. Set an actual option and dispatch native control events.
    await js((s,v)=>{
      const node=document.querySelector(s);
      if (node.tagName!=='SELECT' || node.disabled || ![...node.options].some(o=>o.value===v && !o.disabled))
        throw Error('Not an enabled option: '+s+' '+v);
      node.focus();
      node.value=v;
      node.dispatchEvent(new Event('input',{bubbles:true}));
      node.dispatchEvent(new Event('change',{bubbles:true}));
    },s,value);
    await settle();
  };
  const type=async(s,value)=>{
    await tap(s);
    const focused=await cdp.eval('document.activeElement==='+query(s));
    assert.ok(focused,s+' focus');
    for (const type of ['rawKeyDown','keyUp'])
      await cdp.send('Input.dispatchKeyEvent',{type,key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
    if (value==='') {
      for(const type of ['rawKeyDown','keyUp'])
        await cdp.send('Input.dispatchKeyEvent',{type,key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    } else await cdp.send('Input.insertText',{text:String(value)});
    await settle();
    assert.equal(await cdp.eval(query(s)+'.value'),String(value));
  };
  const activatePane=async id=>{
    const pane=await js(s=>document.querySelector(s).closest('.cp2k-builder-pane').id,field(id));
    await tap(root+' [role=tab][aria-controls="'+pane+'"]');
  };
  const openGroup=async id=>{
    const group=root+' details:has([data-cp2k-field="'+id+'"])';
    if (!await cdp.eval(query(group)+'.open')) await tap(group+' > summary');
  };
  const text=()=>cdp.eval(query(preview)+'.value');
  const available=root+' .cp2k-builder-footer-actions button.primary:enabled';
  const inactive=async id=>assert.ok(await cdp.eval('!'+query(field(id))+'?.getClientRects().length'),id+' inactive');
  const bad=async id=>{
    await visible(field(id)+'[aria-invalid="true"]');
    assert.equal(await text(),'');
    assert.equal(await cdp.eval('Boolean('+query(available)+')'),false);
  };
  const key=async(key,code)=>{for(const type of ['rawKeyDown','keyUp'])
    await cdp.send('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode:code});};
  const close=async ()=>{await key('Escape',27);await wait('CP2K dialog closed','!'+query(root));};
  const label=id=>cdp.eval(query(field(id))+'.closest("label").firstElementChild.textContent');
  const checkpoint=(rule)=>(async()=>assert.match(await text(),rule))();

  await wait('real home loaded','!!document.querySelector("#downloadsHome")');
  await nav('本地');
  await tap('#localStructureTools');
  await tap('#localStructureHub[open] #localNewStructure');
  await choose('.swb-new-structure [name=template]','fcc');
  await tap('.swb-new-structure [data-action=open]:enabled:not([hidden])');
  await wait('synthetic unsaved FCC','!!document.querySelector(".swb-canvas") && document.querySelector(".swb-frame-label")?.textContent.includes("4")');
  const selectExit=await js(()=>{
    const tab=[...document.querySelectorAll('.swb-inspector-shell [role=tab]')].find(n=>n.textContent==='导出');
    return tab?.id;
  });
  assert.ok(selectExit,'actual export tab');
  await tap('[id='+JSON.stringify(selectExit)+']');
  await tap('[data-work-tool=calculation]');
  const launcher='[data-work-panel=calculation] button[data-engine=cp2k]';
  const initialCalls=f.calls.length;

  for(const {en,width,height} of [{en:false,width:1280,height:900},{en:true,width:390,height:700}]) {
    await js(en=>window.rdtLocale.setLanguage(en?'en':'zh-CN'),en);
    // Open the real inspector route before resizing the generator dialog. The
    // narrow workbench uses a separate drawer for its inspector launchers.
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await settle();
    await tap(launcher);
    await visible(root);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await settle();
    const initial=await text();
    assert.equal(initial.includes('&VDW_POTENTIAL'),false);
    await activatePane('dispersion');
    await openGroup('dispersion');
    await inactive('dispersionModel');
    const layout=await js(s=>{
      const el=document.querySelector(s), r=el.getBoundingClientRect();
      return {edge:r.right<=innerWidth+1 && r.left>=-1, fits:el.scrollWidth<=el.clientWidth+2};
    },root);
    assert.deepEqual(layout,{edge:true,fits:true});
    await tap(field('dispersion'));
    await visible(field('dispersionModel'));
    assert.match(await label('dispersionModel'),en?/^Damping model$/:/^阻尼模型$/);
    await checkpoint(/TYPE DFTD3\(BJ\)/);
    await choose(field('dispersionModel'),'DFTD3');
    await checkpoint(/TYPE DFTD3\n/);
    assert.doesNotMatch(await text(),/DFTD3\(BJ\)/);
    assert.equal((await text()).match(/^\s*&PAIR_POTENTIAL\s*$/gm).length,1);
    await type(field('dispersionFile'),'data/d3 parameters.dat');
    await bad('dispersionFile');
    await type(field('dispersionFile'),'dftd3.dat');
    await checkpoint(/TYPE DFTD3\n/);
    await checkpoint(/PARAMETER_FILE_NAME dftd3\.dat\n/);
    await choose(field('functional'),'PADE');
    await bad('dispersionModel');
    await choose(field('functional'),'PBE');
    await checkpoint(/TYPE DFTD3\n/);
    await tap(field('dispersion'));
    await inactive('dispersionModel');
    assert.equal(await text(),initial,'opt-out is byte-identical');
    await activatePane('run');
    await chooseTask('cp2k','GEO_OPT');
    await activatePane('optimizer');
    await openGroup('bfgsTrustRadius');
    await visible(field('bfgsTrustRadius'));
    await inactive('lbfgsHistory');
    assert.match(await label('bfgsTrustRadius'),en?/^BFGS trust radius/:/^BFGS 信赖半径/);
    await type(field('bfgsTrustRadius'),0);
    await bad('bfgsTrustRadius');
    await type(field('bfgsTrustRadius'),.15);
    await checkpoint(/&BFGS\s+TRUST_RADIUS \[angstrom\] 0\.15/);
    await choose(field('optimizer'),'LBFGS');
    await inactive('bfgsTrustRadius');
    assert.match(await label('lbfgsHistory'),en?/^L-BFGS history length$/:/^L-BFGS 历史长度$/);
    await type(field('lbfgsHistory'),2.5);
    await bad('lbfgsHistory');
    await type(field('lbfgsHistory'),8);
    await checkpoint(/&LBFGS\s+MAX_H_RANK 8/);
    assert.doesNotMatch(await text(),/TRUST_RADIUS/);
    await choose(field('optimizer'),'CG');
    await inactive('lbfgsHistory');
    await inactive('bfgsTrustRadius');
    assert.doesNotMatch(await text(),/MAX_H_RANK|TRUST_RADIUS/);
    await activatePane('run');
    await chooseTask('cp2k','CELL_OPT');
    await activatePane('optimizer');
    await choose(field('optimizer'),'LBFGS');
    await checkpoint(/&CELL_OPT\s+OPTIMIZER LBFGS/);
    await checkpoint(/&LBFGS\s+MAX_H_RANK 8/);
    const working=await text();
    await choose(field('optimizer'),'BFGS');
    await checkpoint(/&BFGS\s+TRUST_RADIUS \[angstrom\] 0\.15/);
    await choose(field('optimizer'),'LBFGS');
    assert.equal(await text(),working);
    await visible(available);
    await close();
    console.log((en?'en':'zh-CN')+' '+width+'px: public CP2K F01/F02 edits, translations, denied export/recovery, mutually exclusive preview and opt-out bytes passed');
  }
  assert.deepEqual(f.calls.slice(initialCalls).filter(c=>/upload|submit|export|write/i.test(c.action)),[],
    'scientific preview is local and does not start calculations');
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  // For exact synthetic source controls, mount the same production generator with a parsed document.
  await js(async()=>{
    const {buildCp2kInput,defaultCp2kOptions}=await import('/structure/cp2k-builder.mjs');
    const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
    const {readCp2kInput,cp2kInitialSource}=await import('/structure/cp2k-input.mjs');
    const frame={units:'angstrom',atoms:[{element:'O',position:[0,0,0]},{element:'H',position:[.757,.586,0]},{element:'H',position:[-.757,.586,0]}]};
    const original=buildCp2kInput(frame,{...defaultCp2kOptions(frame,'wb08-browser-source'),
      run:'VIBRATIONAL_ANALYSIS',vibrationDx:.02,vibrationIr:true,smearing:true}).text
      .replace('DX [bohr] 0.02','DX [angstrom] 0.01058354421806').replace('&SMEAR ON','&SMEAR .FALSE.');
    const parsed=cp2kInitialSource(readCp2kInput(original));
    fixture.wb08InputSaves=[];
    openCp2kBuilder({parent:document.querySelector('#app'),frame:parsed.getFrame(0),settings:parsed.cp2kSettings,
      save:async file=>{fixture.wb08InputSaves.push(file.text);}});
  });
  await visible(root);
  await activatePane('smearing');
  await openGroup('smearing');
  assert.equal(await cdp.eval(query(field('smearing'))+'.checked'),false);
  await inactive('electronicTemperature');
  await inactive('addedMos');
  await activatePane('vibrationDx');
  await visible(field('vibrationDx'));
  assert.ok(Math.abs(Number(await cdp.eval(query(field('vibrationDx'))+'.value'))-.02)<1e-14);
  assert.equal(await cdp.eval(query(field('vibrationIr'))+'.checked'),true);
  const loaded=await text();
  assert.match(loaded,/INTENSITIES TRUE/);
  assert.match(loaded,/&MOMENTS ON\s+PERIODIC FALSE/);
  assert.doesNotMatch(loaded,/&SMEAR|ADDED_MOS/);
  await tap(available);
  await wait('in-memory .inp exported','fixture.wb08InputSaves.length===1');
  assert.deepEqual(await cdp.eval('fixture.wb08InputSaves'),[loaded]);
  await close();
  assert.deepEqual(cdp.errors,[]);
  assert.deepEqual(f.unexpected,[]);
  console.log('BC1/BC2: parsed source restores DX/IR, preserves disabled SMEAR and re-exports identical preview to local fixture');
}
