import {openCustomImport,customProfile,customDetails} from './potential-custom-view.mjs';
import {showPotentialVersions} from './potential-versions-view.mjs';
import {sourceFor} from './potential-sources.mjs';
import {potentials} from './energy-calculator.mjs';
import {modelReason,modelScope} from './potential-model-match.mjs';
import {saveModel,knownVersions,forgetModel,installedBytes,installedBlob,localSibling} from './potential-files.mjs';
import {potentialProfiles,potentialGuidance,potentialGuideFilters,potentialMatchesDirection} from './potential-profiles.mjs';
import {researchUI,setNote} from './research-ui.mjs';

const aborted=()=>new DOMException('Cancelled','AbortError');
const fail=(zh,en)=>{throw Object.assign(Error(zh),{english:en});};
const mib=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KiB':(n/1048576).toFixed(1)+' MiB';
const errorText=(ui,error)=>ui.english&&error.english?error.english:error.message;
function checkRequest(reply){
  if(reply?.ok)return reply;
  if(reply?.error==='cancelled')throw aborted();
  if(reply?.error==='busy')fail('已有下载正在进行。','A download is already in progress.');
  if(reply?.error==='invalid')fail('下载内容与支持的版本不符。请等待适配，或导入指定版本。','Model content changed. Import the specified version or wait for an adapter update.');
  if(reply?.error==='missing')fail('该版本已不在下载源中，请导入已保存的版本。','This model is no longer available at its source. Import a saved copy.');
  fail('下载源未响应，请稍后重试或从本机导入。','The model host is unavailable. Retry later or import a local file.');
}
export async function fetchPotential(id,request,{signal,onProgress,alternate=false}={}){
  const spec=sourceFor(id);
  let token;
  const stop=()=>{if(token)request({id,action:'cancel',token}).catch(()=>{});};
  try{
    signal?.throwIfAborted();
    const start=checkRequest(await request({id,action:alternate?'start-alt':'start'}));
    token=start.token;
    if(start.bytes!==spec.bytes)checkRequest({error:'invalid'});
    signal?.throwIfAborted();
    signal?.addEventListener('abort',stop,{once:true});
    let length=0;
    const parts=[];
    while(true){
      signal?.throwIfAborted();
      const part=checkRequest(await request({id,action:'read',token}));
      if(part.done){
        token=null;
        if(length!==spec.bytes)checkRequest({error:'invalid'});
        return new Blob(parts);
      }
      if(!(part.chunk instanceof Uint8Array)||!part.chunk.length||length+part.chunk.length>spec.bytes)checkRequest({error:'invalid'});
      length+=part.chunk.length;parts.push(part.chunk);onProgress?.(length/spec.bytes);
    }
  }finally{signal?.removeEventListener('abort',stop);stop();}
}
export function calculatorWorker(payload,{signal,onProgress}={}){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const worker=new Worker(new URL('./energy-worker.mjs',import.meta.url),{type:'module'});
    const end=(fn,value)=>{worker.terminate();signal?.removeEventListener('abort',cancel);fn(value);};
    const cancel=()=>end(reject,aborted());
    signal?.addEventListener('abort',cancel,{once:true});
    worker.onmessage=({data})=>{
      if(data.progress)onProgress?.(data.progress);
      else if(data.error)end(reject,Object.assign(Error(data.error),{english:data.english,code:data.code}));
      else end(resolve,data.receipt??data.result);
    };
    worker.onerror=event=>end(reject,Object.assign(Error('计算进程出错，请检查模型版本和可用内存。'),{english:event.message||'Calculator worker failed. Check the model version and available memory.'}));
    try{worker.postMessage(payload);}catch(e){end(reject,e);}
  });
}
export async function installPotential(id,{blob,request,signal,onProgress,alternate=false}={}){
  if(!blob)blob=await fetchPotential(id,request,{signal,alternate,onProgress:v=>onProgress?.(v*.8,'download')});
  signal?.throwIfAborted();
  const receipt=await calculatorWorker({check:id,blob},{signal,onProgress:({fraction})=>onProgress?.(.8+.19*fraction,'check')});
  signal?.throwIfAborted();
  // Copy a browser File to an immutable Blob only after verification. An
  // installed checkpoint must survive removal of the original download.
  const packed=new Blob([await blob.arrayBuffer()]);
  signal?.throwIfAborted();
  await saveModel(id,packed,receipt);
  onProgress?.(1,'ready');
}
export const modelOptionsList=()=>Object.values(potentials).map(m=>[m.id,m.name]);
export {modelReason} from './potential-model-match.mjs';
const prof=(ui,profile,key)=>profile?.[key]?.[ui.english?1:0]??'—';
function readinessPanel(ui,m,frames,v={},ready,reason){
  const {el,tr,ref}=ui,scope=modelScope(m.id,frames,v,reason);
  const area=el('section','pw-readiness'),heading=el('strong');
  area.append(heading);
  let passed=0,known=0;
  function badge(key,label,value,description){
    const state=value==null?'pending':value?'pass':'unmet';
    const prefix=value==null?tr('待核对 · ','Pending · '):value?'✓ ':'× ';
    const chip=ref(el('span','pw-'+state,prefix+label),'scope-'+key);
    if(value!=null){known++;if(value)passed++;}
    if(!description){area.append(chip);return;}
    const line=el('div','pw-check-line');
    line.append(chip,el('div','',description));area.append(line);
  }
  badge('runtime',tr('本机内核','Local runtime'),true);
  badge('installed',ready?tr('已安装并试算','Installed and tested'):tr('尚未安装','Not installed'),!!ready);
  const short=list=>list.slice(0,6).join(' · ')+(list.length>6?' …':'');
  const count=m.elements.length;
  const covered=tr('支持 '+count+' 种元素','Supports '+count+' elements');
  badge('elements',tr('元素','Elements'),scope.elementFit,scope.missing.length?
    tr('不支持 ','Unsupported ')+short(scope.missing):
    frames.length?short(scope.elements)+tr(' 均在支持范围内',' covered'):
    covered+tr('，选结构后逐一核对。','. Select a structure to check each species.'));
  const prefix=i=>frames.length>1&&i?tr('结构 '+i+' · ','Structure '+i+' · '):'';
  badge('size',tr('规模','Size'),scope.sizeFit,frames.length?
    prefix(scope.largestIndex)+(scope.added?tr('加入原子后 ','After insertion '):'')+
      scope.count+' / '+m.maxAtoms+tr(' 个原子',' atoms')+(scope.sizeFit?'':tr(' · 超出本机上限',' · Over the local limit')):
    tr('本机每个结构最多 '+m.maxAtoms+' 个原子。','Up to '+m.maxAtoms+' atoms per structure locally.'));
  const required=scope.boundary==='conflict'?tr('任务需三轴周期，此势只支持非周期分子。','This task needs full periodicity; this potential only accepts open boundaries.'):
    scope.boundary==='bulk'?tr('要求三轴周期','Requires 3D periodicity'):
    scope.boundary==='open'?tr('要求非周期结构','Requires open boundaries'):
    tr('核对计算方法与结构的周期方向','Check the method and periodic axes');
  const axes=scope.axes.map(a=>a?tr(a+' 周期','Periodic '+a):tr('非周期','Open')).join(' / ');
  const current=scope.unknown?tr('请确认结构的周期方向','Confirm the periodic axes'):axes;
  const text=scope.badBoundary?prefix(scope.badFrame)+required+(current?' · '+current:''):
    scope.taskIssue?errorText(ui,scope.taskIssue):!frames.length?required:
    !v.task&&!v.mode?tr('选择任务后核对周期方向','Choose a task to check boundaries'):
    (scope.boundary==='frame'?'':required+' · ')+current+
      (scope.taskFit===null&&!scope.unknown?tr(' · 先处理其他条件',' · Check the other requirements first'):'');
  badge('task',tr('任务与边界','Task and boundaries'),scope.taskFit,text);
  heading.textContent=tr('计算就绪度','Run readiness')+' '+passed+'/'+known;
  const meaning=tr('只统计已核对的条件。就绪度不代表预测精度。','Only checked requirements count. Readiness does not measure accuracy.');
  if(ui.win.rdtReading)ui.win.rdtReading.bind(heading,meaning);else heading.title=meaning;
  if(reason&&(!scope.taskIssue||scope.badBoundary)){
    const why=errorText(ui,reason);
    if(why!==text)area.append(el('p','pw-warning',why));
  }
  return area;
}
export function showModelDetails(ui,id,frame,settings,ready,reason=modelReason(id,frame,settings),frames=frame?[frame]:[]){
  const {el,row,tr,btn,ref}=ui,p=potentialProfiles[id],m=potentials[id];
  const checks=m&&readinessPanel(ui,m,frames?.length?frames:frame?[frame]:[],settings,ready,reason);
  if(m?.local)return customDetails(ui,m.source,reason,checks);
  if(!p)return;
  const s=m&&sourceFor(id);
  const {panel,main,signal}=ui.dialog('pw pw-info',m?.name??p.title,tr('适用范围与依据','Scope and evidence'));
  const profile=el('div','pw-card pw-profile');
  const put=(key,text,tone='',hint)=>{
    const box=el('section','pw-info-line');
    const label=el('strong',tone,key);
    if(hint){
      if(ui.win.rdtReading)ui.win.rdtReading.bind(label,hint);else label.title=hint;
    }
    box.append(label,el('div','',text));profile.append(box);
  };
  if(checks)main.append(checks);
  main.append(profile);
  const scope=tr('体系、优势、局限和温压范围来自作者或论文资料。本机支持和试算状态由软件检查。','Scope, strengths, limitations and conditions come from the authors or their papers. The software checks local support and trial status.');
  for(const [key,cn,en] of [['system','适用体系','Systems'],['pro','优势','Strengths'],['con','局限','Limitations'],
    ['conditions','温度与压力','Temperature & pressure']])
    put(tr(cn,en),prof(ui,p,key),key==='pro'?'rd-positive':key==='con'?'rd-caution':'');
  const guide=potentialGuidance[id];
  if(guide){
    put(tr('训练覆盖','Training scope'),prof(ui,{fit:guide.fit},'fit'),'',
      tr('适用度（按覆盖范围）反映与目标体系的契合程度，预测精度仍需抽查。','Fit (scope-based) describes how closely the training scope matches the target. Validate accuracy on your system.'));
    put(tr('计算开销','Relative cost'),prof(ui,{cost:guide.cost},'cost'),'',
      tr('运行开销线索来自同系列模型或架构。实际速度取决于本机和原子数。','Runtime cost clues come from the model family or architecture. Test speed for your hardware and system size.'));
  }
  if(m){
    put(tr('本机支持','Local support'),tr('能量、力','Energy, forces')+
      (m.molecular?tr('、电荷与自旋输入','; charge and spin inputs'):tr('、三维周期应力','; stress in 3D periodic cells'))+
      (m.magneticMoments?tr('、位点磁矩大小',' and site moment magnitudes'):'')+
      ' · '+m.maxAtoms+tr(' 原子以内',' atoms maximum'));
    const more=el('details','pw-fold');
    more.append(el('summary','',tr('元素与版本信息','Elements and version')),el('p','',m.elements.join(' ')),
      el('p','',s.filename+' · '+s.version+' · '+mib(s.bytes)),el('code','',s.sha256));
    main.append(more);
    const status=ref(el('div','pw-sub'),'sourceStatus');
    const inspect=btn(tr('检查下载源','Check source'),'checkSource',async()=>{
      inspect.disabled=true;
      try{
        const reply=checkRequest(await ui.win.rdtNative.potentialRequest({action:'head',id}));
        status.textContent=tr('文件大小与目录一致。下载时会核验版本和摘要。','Size matches the catalog. Version and hash are checked on download.')+(reply.modified?' '+reply.modified:'');
      }catch(e){setNote(status,errorText(ui,e),true);}finally{inspect.disabled=false;}
    });
    if(ui.win.rdtNative?.potentialRequest)main.append(row(inspect,status));
  }
  put(tr('依据','Evidence'),prof(ui,p,'evidence'));
  put(tr('许可','License'),p.license);
  if(ui.win.rdtReading)profile.lastElementChild.lastElementChild.append('  ',ui.win.rdtReading.hint(tr('资料口径','Source notes'),scope));
  else put(tr('资料口径','Source notes'),scope);
  const source=el('span','pw-source',p.source);
  const copy=btn(tr('复制来源','Copy source'),'copySource',async()=>{
    try{await ui.win.navigator.clipboard.writeText(p.source);if(!signal.aborted)copy.textContent=tr('已复制','Copied');}
    catch{source.focus();const range=ui.doc.createRange();range.selectNodeContents(source);const selection=ui.win.getSelection();selection.removeAllRanges();selection.addRange(range);}
  });
  main.append(row(source,copy));
  panel.showModal();
  return panel;
}

export function showPotentialLibrary({doc=document,selected,frame,frames,settings,onSelect,onChange,review,matching=false,slot}={}){
  const ui=researchUI(doc),{win,el,ref,tr,input,btn,select,row}=ui;
  const {main,panel,signal}=ui.dialog('pw pw-library',tr('势函数中心','Potential library'),
    slot||tr('仅按需获取模型文件，结构和计算留在本机。','Get weights on demand. Structures and calculations stay local.'));
  const query=input('search','modelSearch',{placeholder:tr('搜索名称、体系或方法','Search models or systems')});
  query.setAttribute('aria-label',query.placeholder);
  const how=el('details','pw-fold pw-how');
  how.append(el('summary','',tr('怎么选势？','How to choose a potential')));
  const tips=el('div','pw-tips');
  for(const [title,body] of [
    [tr('选体系','Choose a system'),tr('按材料和训练任务筛选，核对元素、边界与计算方法。','Filter by chemistry and training task. Check elements, boundaries and method.')],
    [tr('看范围','Check the scope'),tr('对照训练覆盖与目标温压。温压范围和就绪度不能保证预测精度。','Compare training coverage with target conditions. Conditions and readiness do not guarantee accuracy.')],
    [tr('先试算','Run a small test'),tr('开销只作同系列参考。先用小结构试算，再与目标条件下的参考值比较。','Cost is relative within a family. Test a small structure and compare with reference data at your target conditions.')]
  ]){
    const block=el('section');block.append(el('strong','',title),el('p','pw-sub',body));tips.append(block);
  }
  how.append(tips);
  const filter=select('modelFilter',[['all',tr('可用版本','Supported versions')],['installed',tr('本机已安装','Installed')],
    ['custom',tr('自定义势','Custom potentials')],['match',tr('匹配结构与任务','Fits input and task')],['learn',tr('全部资料','All profiles')]],matching?'match':'all');
  const reasonFor=id=>review?review(id,filter.value==='match'):modelReason(id,frame,settings);
  filter.setAttribute('aria-label',tr('筛选','Filter'));
  const direction=select('modelDirection',[['all',tr('全部适用方向','All scopes')],...potentialGuideFilters.map(x=>[x.id,tr(...x.label)])],'all');
  direction.setAttribute('aria-label',tr('按适用方向筛选','Filter by application scope'));
  const toolbar=row(query,filter,direction);
  toolbar.classList.add('pw-filters');
  for(const control of [query,filter,direction])control.style.maxWidth='100%';
  query.style.flex='1 1 190px';
  filter.style.flex='1 1 150px';
  direction.style.flex='1 1 185px';
  const counter=ref(el('span','pw-sub'),'modelCount'),cards=el('div','pw-models');
  const file=input('file','modelImport',{hidden:true});
  const message=ref(el('div','pw-message'),'modelStatus');message.setAttribute('role','status');
  const meter=el('progress');meter.max=1;
  const cancel=btn(tr('取消','Cancel'),'cancelModel',()=>busy?.abort());
  const strip=row(meter,cancel);strip.hidden=true;
  const versions=btn(tr('版本与更新','Versions & updates'),'versions',()=>{
    if(busy)return;
    showPotentialVersions(ui,{selected,reasonFor,verify:calculatorWorker,install:installPotential,
      onInstalled:id=>{onChange?.(id,'install');void refresh();},
      onSelect:onSelect&&(id=>{onSelect(id);panel.close();})});
  },'plain');
  const custom=btn(tr('自定义势','Custom potential'),'customImport',()=>{
    if(busy)return;
    openCustomImport(ui,{worker:calculatorWorker,installed,added:async id=>{
      filter.value='custom';query.value='';direction.value='all';
      await refresh();
      await onChange?.(id,'install');
      note(onSelect&&!reasonFor(id)?tr('已保存。点「选用」返回当前任务。','Saved. Select Use to return to your task.'):tr('已保存在本机。','Saved locally.'));
      cards.querySelector('[data-rs="model-'+id+'"]')?.scrollIntoView({block:'nearest'});
    }});
  },'plain');
  custom.dataset.glyph='layers';
  const helpBar=el('div','pw-guide-bar');helpBar.append(how,row(custom,versions,counter));
  main.append(helpBar,toolbar,message,strip,file,cards);
  const request=win.rdtNative?.potentialRequest;
  let installed=new Set(),busy=null,importId=null;
  function note(text,error=false){setNote(message,text,error);}
  async function refresh(){
    try{installed=await knownVersions();}
    catch(e){note(errorText(ui,e),true);}
    if(!signal.aborted)draw();
  }
  async function run(id,action,blob){
    if(busy)return;
    const m=potentials[id],abort=new AbortController();
    busy=abort;strip.hidden=false;meter.value=0;draw();
    try{
      if(action==='remove'){
        await forgetModel(id);
        note(m.name+tr(' 已移除，已保存的结果仍可查看。',' removed. Saved results remain available.'));
      }else{
        const onProgress=(v,kind)=>{
          meter.value=v;
          note(m.name+' · '+(kind==='download'?tr('下载','Downloading'):tr('校验与试算','Checking'))+' '+Math.floor(v*100)+'%');
        };
        onProgress(0,action.startsWith('download')?'download':'check');
        if(action==='reuse'){
          const sibling=localSibling(installed,id);
          blob=sibling&&await installedBlob(sibling);
          if(!blob)fail('共用文件已移除，请刷新模型库。','The shared file was removed. Refresh the model library.');
        }
        if(action==='verify'&&m.local){
          const stored=await installedBlob(id);
          const receipt=await calculatorWorker({custom:id,blob:stored},{signal:abort.signal,onProgress:({fraction})=>onProgress(fraction,'check')});
          if(receipt.sha256!==m.digest)fail('本机版本已损坏。','The installed file is damaged.');
        }else if(action==='verify')await calculatorWorker({check:id},{signal:abort.signal,onProgress:({fraction})=>onProgress(fraction,'check')});
        else await installPotential(id,{request,blob,signal:abort.signal,onProgress,alternate:action==='download-alt'});
        note(m.name+tr(' 已通过文件校验和本机试算。',' passed file verification and local calculation.'));
      }
      onChange?.(id,action);
    }catch(e){note(e.name==='AbortError'?tr('已取消。','Cancelled.'):errorText(ui,e),e.name!=='AbortError');}
    finally{busy=null;strip.hidden=true;await refresh();}
  }
  function draw(){
    versions.disabled=custom.disabled=!!busy;
    const profiles={...potentialProfiles};
    for(const m of Object.values(potentials))if(m.local&&installed.has(m.id))profiles[m.id]=customProfile(m.source);
    const ids=Object.keys(profiles).filter(id=>{
      const p=profiles[id];
      if(filter.value==='custom'&&!potentials[id]?.local)return false;
      if(filter.value!=='learn'&&!potentials[id])return false;
      if(filter.value==='installed'&&!installed.has(id))return false;
      if(filter.value==='match'&&(!frame||reasonFor(id)))return false;
      if(potentials[id]?.local?direction.value!=='all':!potentialMatchesDirection(id,direction.value))return false;
      return [id,p.title,potentials[id]?.name,...p.system,...p.pro].join(' ').toLowerCase().includes(query.value.trim().toLowerCase());
    });
    ids.sort((a,b)=>(b===selected)-(a===selected)||installed.has(b)-installed.has(a));
    counter.textContent=(filter.value==='match'?ids.length+tr(' 个匹配 · ',' matches · '):'')+installed.size+tr(' 个已安装',' installed')+' · '+mib(installedBytes(installed));
    const nodes=ids.map(id=>{
      const m=potentials[id],p=profiles[id],s=m&&(m.source??sourceFor(id)),ready=installed.has(id),reason=reasonFor(id);
      const card=ref(el('article','pw-card pw-model'+(id===selected?' is-active':'')),'model-'+id);
      const details=()=>showModelDetails(ui,id,frame,settings,ready,reason,frames);
      const primary=btn(m?.name??p.title,'details-'+id,details,'pw-link');
      const overview=tr('优势 · ','Strengths · ')+prof(ui,p,'pro')+'\n'+tr('局限 · ','Limits · ')+prof(ui,p,'con');
      if(win.rdtReading)win.rdtReading.bind(primary,overview);else primary.title=overview;
      const badge=el('span','pw-chip'+(ready?' pw-pass':''),!m?tr('仅资料','Profile only'):ready?tr('已安装','Installed'):localSibling(installed,id)?tr('文件可复用','Weights available'):mib(s.bytes));
      const badges=row(badge);
      if(m?.local)badges.prepend(el('span','pw-chip',tr('自定义','Custom')));
      if(id===selected)badges.prepend(el('span','pw-chip pw-selected',tr('当前','Current')));
      card.append(row(primary,badges),el('p','pw-desc',prof(ui,p,'system')));
      if(reason&&m)card.append(el('small','pw-warning',errorText(ui,reason)));
      const controls=row();
      if(m){
        if(ready&&onSelect){
          const use=btn(tr('选用','Use'),'use-'+id,()=>{onSelect(id);panel.close();},'primary');
          use.disabled=!!reason||!!busy;controls.append(use);
        }
        if(!ready&&onSelect&&filter.value==='match'&&!reason){
          const pick=btn(tr('先选用','Select now'),'choose-'+id,()=>{onSelect(id);panel.close();},'pw-link');
          pick.title=tr('先设置参数。运行前还需获取并校验模型。','Set up the task now. Install and verify the model before running.');
          pick.disabled=!!busy;controls.append(pick);
        }
        const sibling=!ready&&localSibling(installed,id);
        if(sibling){
          const reuse=btn(tr('复用并试算','Reuse & test'),'reuse-'+id,()=>run(id,'reuse'),'primary');
          reuse.title=tr('复用本机文件，单独校验所选分支。','Reuse local weights. Check this head separately.')+' '+potentials[sibling].name;
          reuse.disabled=!!busy;controls.append(reuse);
        }else if(!ready&&request&&!m.local){
          let host;
          if(s.alternate){
            host=select('host-'+id,[['primary','Hugging Face'],['alternate','ModelScope']],'primary');
            host.setAttribute('aria-label',tr('下载来源','Download source')+' · '+m.name);
            host.title=tr('两处使用相同的文件摘要和试算要求。','Both sources require the same file hash and self-test.');
            host.disabled=!!busy;controls.append(host);
          }
          const get=btn(tr('下载并检查','Get & check'),'get-'+id,()=>run(id,host?.value==='alternate'?'download-alt':'download'),'primary');
          if(host)host.onchange=()=>{get.title=s.filename+' · '+(host.value==='alternate'?s.alternate:s.url);};
          get.title=s.filename+' · '+s.url;get.disabled=!!busy;controls.append(get);
        }
        const add=btn(ready?tr('复检','Verify'):tr('导入','Import'),'import-'+id,()=>{
          if(ready)return run(id,'verify');
          importId=id;file.value='';file.click();
        });
        add.title=ready?tr('重新校验文件并试算','Recheck and run a local test'):s.filename;
        add.disabled=!!busy;controls.append(add);
        if(ready){
          const remove=btn(tr('移除','Remove'),'remove-'+id,()=>{
            const msg=localSibling(installed,id)?tr('移除此分支？共用文件将保留。','Remove this head? Shared weights will be kept.'):tr('仅移除此版本的本机模型文件？','Remove just this local model version?');
            if(win.confirm(msg+'\n'+m.name))run(id,'remove');
          },'plain');
          remove.disabled=!!busy;controls.append(remove);
        }
      }
      controls.append(btn(tr('详情','Details'),'about-'+id,details,'plain'));
      card.append(controls);
      return card;
    });
    cards.replaceChildren(...nodes);
    if(!nodes.length)cards.append(el('p','pw-sub',filter.value==='match'&&!frame?
      tr('选好结构后即可筛选匹配项。','Select a structure to filter compatible models.'):
      filter.value==='match'&&!query.value&&direction.value==='all'?tr('没有能直接替换的版本。请检查边界、任务参数和其他已选势。','No direct replacement. Check boundaries, task parameters and other selected models.'):
      tr('暂无匹配版本。','No matching version.')));
  }
  file.onchange=()=>{const blob=file.files[0];if(blob&&importId)run(importId,'import',blob);};
  query.oninput=filter.onchange=direction.onchange=draw;
  signal.addEventListener('abort',()=>busy?.abort(),{once:true});
  draw();panel.showModal();void refresh();
  return panel;
}
