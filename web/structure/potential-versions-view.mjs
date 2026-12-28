import {potentials} from './energy-calculator.mjs';
import {sourceFor} from './potential-sources.mjs';
import {knownVersions,localSibling,installedBlob} from './potential-files.mjs';
import {upstreamRecord,releaseLine} from './potential-upstream.mjs';
import {setNote} from './research-ui.mjs';

function describe(ui,error){
  if(error.name==='AbortError')return ui.tr('已取消。','Cancelled.');
  return ui.english?error.english||error.message:error.message;
}

// Switching changes only the selected slot. No previous file is overwritten.
// The caller closes the library after it accepts a verified, compatible pick.
export function showPotentialVersions(ui,{selected,onSelect,reasonFor,onInstalled,verify,install}){
  const {win,tr,el,btn,row,ref,select,field,input}=ui;
  const {panel,main,signal}=ui.dialog('pw pw-info pw-versions',tr('版本与更新','Versions & updates'),
    tr('选用前先核验文件并试算，原版本留在本机。','Verify and test before switching. Your existing version stays on this device.'));
  const official=Object.values(potentials).filter(m=>upstreamRecord(m.id));
  const model=select('versionModel',official.map(m=>[m.id,m.name]),official.some(x=>x.id===selected)?selected:official[0].id);
  const area=ref(el('section','pw-versions-list'),'versionList');
  const notice=ref(el('div','pw-message'),'versionStatus');
  notice.setAttribute('role','status');notice.hidden=true;
  const catalog=ref(el('div','pw-version-advisory'),'upstreamReport');
  const request=win.rdtNative?.potentialRequest;
  let available=new Set(),busy,waiting=false,reading=true,epoch=0,pending;
  const meter=el('progress');meter.max=1;
  const cancel=btn(tr('取消','Cancel'),'stopVersion',()=>busy?.abort(),'plain');
  const progress=row(meter,cancel);progress.hidden=true;
  const file=input('file','versionFile',{hidden:true});
  const inspect=btn(tr('检查上游','Check upstream'),'inspectVersions',check,'plain');
  inspect.hidden=!request;
  const address=el('code','pw-source');
  const more=el('details','pw-fold');
  more.append(el('summary','',tr('来源和验证范围','Source & checks')),address,
    el('p','pw-sub',tr('只查询公开版本记录。不传入结构，也不自动下载或替换模型。已适配版本核对 SHA-256、能量和力，周期模型还查压力。试算通过不能保证目标体系的精度。',
      'Only public records are queried. Structures stay local. No automatic downloads or changes. Catalog checks cover SHA-256, energy, forces and periodic pressure. Test accuracy for your system separately.')));
  main.append(field(tr('查看模型','View model'),model),area,notice,progress,row(inspect),catalog,more,file);
  function locks(){
    model.disabled=!!busy||waiting||reading;inspect.disabled=model.disabled;
    for(const b of area.querySelectorAll('button'))b.disabled=model.disabled||b.dataset.unavailable==='true';
    progress.hidden=!busy;
  }
  function paint(){
    const id=model.value,line=releaseLine(id),base=line.indexOf(selected);
    const list=line.slice().reverse().map(other=>{
      const s=sourceFor(other),present=available.has(other),reason=reasonFor(other);
      const card=ref(el('article','pw-card pw-version-row'),'version-'+other);
      const label=el('strong','',s.version),state=el('span','pw-chip'+(present?' pw-pass':''),present?
        tr('本机已安装','Installed'):(s.bytes/1048576).toFixed(1)+' MiB');
      card.append(row(label,state));
      if(other===selected)label.prepend(tr('当前 · ','Current · '));
      const sha=el('details','pw-version-hash');
      sha.append(el('summary','pw-sub','SHA-256 · '+s.sha256.slice(0,12)+'…'),el('code','',s.sha256));
      card.append(sha);
      const current=other===selected;
      const use=onSelect&&!current;
      if(reason&&use)card.append(el('small','pw-warning',describe(ui,reason)));
      const controls=row(),sibling=!present&&localSibling(available,other);
      if(present){
        const action=!use?tr('复检','Verify'):base>line.indexOf(other)?tr('复检并换回','Verify & revert'):tr('复检并选用','Verify & use');
        const choose=btn(action,'activate-'+other,()=>run(other,'verify',use),use?'primary':'plain');
        choose.dataset.unavailable=String(!!reason&&use);
        controls.append(choose);
      }else{
        if(sibling)controls.append(btn(tr('本机复用并试算','Reuse & test'),'reuseVersion-'+other,()=>run(other,'reuse'),'primary'));
        else if(request)controls.append(btn(tr('下载并检查','Get & check'),'fetchVersion-'+other,()=>run(other,'fetch'),'primary'));
        const add=btn(tr('导入','Import'),'loadVersion-'+other,()=>{pending=other;file.value='';file.click();},'plain');
        add.title=s.filename;controls.append(add);
      }
      card.append(controls);return card;
    });
    if(line.length>1)list.push(el('p','pw-sub',tr('同一目标下的不同模型规模。更换前后请用相同结构比较结果。','Model sizes differ for this target. Compare on identical structures before switching.')));
    address.textContent=upstreamRecord(id);area.replaceChildren(...list);locks();
  }
  function report(result){
    catalog.replaceChildren();
    if(!result?.ok){
      const label=({
        limited:tr('上游限制了访问频率，请稍后再查。','Rate limited. Try again later.'),
        format:tr('上游记录格式有变，暂时无法判断。','Upstream format changed. Status unknown.'),
        limit:tr('上游记录过大，暂时无法判断。','The upstream record is too large. Status unknown.'),
        busy:tr('已有查询在进行。','Another check is running.')
      })[result?.error]||tr('未能读取上游记录，仍可使用已安装的版本。','Could not check upstream. Installed versions are unaffected.');
      setNote(notice,label,true);return;
    }
    const entries=result.entries;
    const header=el('strong','',result.kind==='csp'?tr('配套仓库修订','Companion repository revision'):tr('上游近期记录','Upstream records'));
    const info=el('p','pw-sub',result.kind==='csp'?
      tr('此编号指配套仓库，不能与 AI² 归档文件的摘要直接比较。','This revision cannot be compared directly with the AI² archive hash.'):
      tr('同系列可能包含不同数据集及旧版本。未适配的记录只能查看。','The list can include other datasets and older versions. Unverified entries are read-only.'));
    const rows=el('div','pw-tags');
    for(const {version,scope} of entries){
      const item=el('div','pw-version-tag');
      const label={revision:'Git',listed:tr('所选标识','Selected ID'),catalog:tr('已适配','Supported'),unverified:tr('仅资料','Read only')}[scope];
      item.append(el('code','',version),el('span',scope==='listed'?'pw-chip pw-pass':'pw-sub',label));rows.append(item);
    }
    catalog.append(header,info,rows);
  }
  async function check(){
    if(waiting||busy||!request)return;
    waiting=true;locks();catalog.replaceChildren();
    setNote(notice,tr('正在读取上游版本记录…','Checking upstream records…'));
    try{
      const reply=await request({id:model.value,action:'publications'});
      if(!signal.aborted){setNote(notice,'');report(reply);}
    }catch{if(!signal.aborted)report(null);}
    finally{waiting=false;locks();}
  }
  async function refresh(){
    const id=++epoch;reading=true;locks();
    try{
      const found=await knownVersions();
      if(id===epoch&&!signal.aborted){available=found;paint();}
    }catch(e){if(!signal.aborted)setNote(notice,describe(ui,e),true);}
    finally{if(id===epoch){reading=false;locks();}}
  }
  async function run(id,action,use=false,blob){
    if(busy||waiting||reading||signal.aborted)return;
    const ctl=busy=new AbortController();meter.value=0;locks();
    const onProgress=(value,phase)=>{
      meter.value=value;
      setNote(notice,(phase==='download'?tr('正在下载','Downloading'):tr('校验与试算','Checking'))+' · '+Math.round(value*100)+'%');
    };
    try{
      onProgress(0,action==='fetch'?'download':'check');
      if(action==='verify')await verify({check:id},{signal:ctl.signal,onProgress:p=>onProgress(p.fraction,'check')});
      else{
        if(action==='reuse'){
          const other=localSibling(available,id);
          blob=other&&await installedBlob(other);
          if(!blob)throw Error(tr('共用文件已移除。','Shared file removed.'));
        }
        await install(id,{signal:ctl.signal,request,onProgress,blob});
        if(!signal.aborted)onInstalled?.(id);
      }
      ctl.signal.throwIfAborted();signal.throwIfAborted();
      if(use){
        const problem=reasonFor(id);
        if(problem)throw problem;
        onSelect(id);panel.close();return;
      }
      setNote(notice,potentials[id].name+tr(' · 试算通过。',' · Test passed.'));
    }catch(e){if(!signal.aborted)setNote(notice,describe(ui,e),e.name!=='AbortError');}
    finally{busy=null;locks();if(panel.open)await refresh();}
  }
  file.onchange=()=>{if(file.files[0]&&pending)run(pending,'import',false,file.files[0]);};
  model.onchange=()=>{setNote(notice,'');catalog.replaceChildren();paint();};
  signal.addEventListener('abort',()=>busy?.abort(),{once:true});
  paint();panel.showModal();void refresh();return panel;
}
