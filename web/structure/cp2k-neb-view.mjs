import {mountViewport} from './visual/viewport.mjs';
import {researchUI} from './research-ui.mjs';
import {prepareCp2kNeb,buildCp2kNeb,cp2kNebProfile} from './cp2k-neb.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';

function controls(parent,title) {
  const doc=parent.ownerDocument;
  const el=(tag,text='',className='')=>Object.assign(doc.createElement(tag),{textContent:text,className});
  const button=(text,fn,className='')=>{
    const node=Object.assign(el('button',text,className),{type:'button'});node.addEventListener('click',fn);return node;
  };
  const field=(text,node)=>{const label=el('label','','vout-field');label.append(el('span',text),node);return label;};
  const select=items=>{
    const node=el('select');
    node.replaceChildren(...items.map(([value,text])=>Object.assign(el('option',text),{value})));
    return node;
  };
  const fields=(...children)=>{const group=el('div','','vout-actions');group.append(...children);return group;};
  const input=(type,attrs={})=>Object.assign(el('input'),{type,...attrs});
  const dialog=el('dialog','','cp2k-builder cp2k-project-dialog');
  const head=el('header','','cp2k-builder-header');
  const body=el('div','','cp2k-project-pane is-active');
  head.append(el('h2',title),button('关闭',()=>dialog.close()));
  dialog.append(head,body);parent.append(dialog);
  return {doc,el,button,field,select,fields,input,dialog,body};
}
const f=value=>Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '—';

export function openCp2kNebBuilder(parent,{start,settings,loadEndpoint,saveArchive}) {
  const {tr}=researchUI(parent.ownerDocument);
  const {el,button,field,select,fields,input,dialog,body}=controls(parent,'生成 CP2K NEB 项目');
  const endpoint=input('text',{placeholder:'终点结构文件名或服务器绝对路径'});
  const confirmed=input('checkbox'), inheritCell=input('checkbox'), minimum=input('checkbox',{checked:true});
  const count=input('number',{value:'7',min:3,max:32}), processCount=input('number',{value:'1',min:1});
  const spring=input('number',{value:'.02',step:'any',min:0});
  const type=select(['CI-NEB','IT-NEB','D-NEB','B-NEB'].map(s=>[s,s]));
  const steps=input('range',{min:0,max:6,value:0});
  const picture=el('p','','vout-caption'), status=el('p','','vout-status');status.setAttribute('role','status');
  const images=el('div','','cp2k-neb-images');
  const stages=['起点','插值预览','终点'].map(label=>{
    const item=el('section'), canvas=el('canvas','','cp2k-builder-canvas');
    canvas.setAttribute('aria-label',label+'三维结构');canvas.tabIndex=0;
    item.append(el('h3',label),canvas);images.append(item);
    return mountViewport(canvas,{});
  });
  let end,plan,disposed=false,busy=false,lastType;
  const save=button('导出 NEB 项目 ZIP',()=>void exportNeb(),'primary');
  const browse=button('读入终点',()=>void load());
  body.append(fields(field('终点结构',endpoint),browse),
    fields(field('确认原子顺序一致',confirmed),field('终点沿用起点晶胞与周期边界',inheritCell),field('按最小镜像插值',minimum)),
    fields(field('图像总数',count),field('BAND 方法',type),field('弹簧常数',spring),field('每图像进程数',processCount)),
    status,images,fields(field('预览图像',steps),picture,save));
  function paintViewport(which,frame,fit=false) {
    stages[which].update(frame,-1,[],{renderMode:'atoms',projection:'orthographic',overlays:true});
    if (fit) stages[which].fit();
  }
  function update() {
    plan=undefined;
    if (end) try {
      const final=inheritCell.checked ? {...end,cell:start.cell,pbc:start.pbc,pbcKnown:start.pbcKnown,origin:start.origin} : end;
      plan=prepareCp2kNeb(start,final,{images:count.valueAsNumber,minimumImage:minimum.checked,confirmOrder:confirmed.checked});
      steps.max=String(plan.count-1);
      steps.value=String(Math.min(+steps.value,plan.count-1));
      const warning=start.atoms.some(atom=>atom.movable?.includes(false)) ? '项目将包括起点结构的固定原子约束。' : '';
      status.textContent='已核对 '+start.atoms.length+' 个原子 · 最大位移 '+f(plan.max)+' Å · '+plan.wrapped+' 个原子跨周期。'+warning;
      paintViewport(2,plan.frameAt(plan.count-1),true);showImage(true);
    } catch(error) {status.textContent=error.message;}
    save.disabled=busy || !plan || lastType!==endpoint.value.trim();
  }
  function showImage(fit=false) {
    if (!plan) return;
    paintViewport(1,plan.frameAt(+steps.value),fit);
    picture.textContent=(+steps.value+1)+' / '+plan.count;
  }
  async function load() {
    if (busy || !endpoint.value.trim()) return;
    busy=true;browse.disabled=true;save.disabled=true;status.textContent='正在读取终点结构…';
    const target=endpoint.value.trim();
    try {
      const next=await loadEndpoint(target);
      if (disposed) return;
      end=next;lastType=target;paintViewport(2,end,true);update();
    } catch(error) {if (!disposed) status.textContent=error.message;}
    finally {if (!disposed) {busy=false;browse.disabled=false;save.disabled=!plan || lastType!==endpoint.value.trim();}}
  }
  async function exportNeb() {
    if (!plan || busy || lastType!==endpoint.value.trim()) return;
    try {
      busy=true;save.disabled=true;
      const packageData=buildCp2kNeb(start,plan,settings.options,{type:type.value,spring:spring.valueAsNumber,
        processors:processCount.valueAsNumber,constraintBasis:settings.constraintBasis});
      const result=await saveArchive(settings.options.project+'-neb.zip',packageData.files);
      if (!disposed) status.textContent=result?.cancelled ? '已取消保存。' : '已保存 NEB 输入及全部图像。';
    } catch(error) {if (!disposed) status.textContent=error.english ? tr(error.message,error.english) : error.message;}
    finally {if (!disposed) {busy=false;save.disabled=!plan;}}
  }
  endpoint.addEventListener('input',()=>{save.disabled=lastType!==endpoint.value.trim() || !plan;});
  for (const node of [confirmed,inheritCell,minimum,count]) node.addEventListener('change',update);
  steps.addEventListener('input',()=>showImage());
  dialog.addEventListener('close',()=>{disposed=true;stages.forEach(view=>view.dispose());dialog.remove();},{once:true});
  dialog.showModal();paintViewport(0,start,true);update();status.textContent='当前工作台结构是起点。请选择终点；预览将显示线性插值。';
  return ()=>{if (dialog.open) dialog.close();};
}

export function openCp2kNebResult(parent,{bands,entries,read,openFrame,saveDat}) {
  const {doc,el,button,field,select,fields,dialog,body}=controls(parent,'CP2K NEB 能量剖面');
  const iterations=select(bands.map((band,i)=>[String(i),'优化迭代 '+band.iteration+' · '+band.energies.length+' 个图像']));
  const axis=select([['distance','累计路径距离（bohr）'],['replica','图像序号']]);
  const replica=select([]), source=select([]), status=el('p','','vout-status');
  const canvas=el('canvas','','vout-plot');
  canvas.setAttribute('aria-label','CP2K NEB 能量剖面');
  const open=button('查看此图像的结构',()=>void show());
  const vibration=button('用此图像生成振动输入',()=>void show('vibration'));
  const save=button('导出当前剖面 DAT',()=>void saveResult());
  body.append(fields(field('路径优化记录',iterations),field('横轴',axis)),canvas,
    fields(field('图像',replica),field('坐标文件',source),open,vibration,save),status);
  let busy=false,disposed=false,rows=[], band;
  function render() {
    band=bands[+iterations.value];rows=cp2kNebProfile(band);
    const previous=replica.value;
    replica.replaceChildren(...rows.map(item=>Object.assign(el('option','图像 '+item.replica+' · '+f(item.relative)+' eV'),{value:String(item.replica)})));
    if (previous && rows.some(row=>String(row.replica)===previous)) replica.value=previous;
    const highest=Math.max(...rows.map(row=>row.relative));
    status.textContent='最高图像相对起点 '+f(highest)+' eV · 相对终点 '+f(highest-rows.at(-1).relative)+' eV';
    candidates();draw();
  }
  function candidates() {
    const n=+replica.value;
    const ranked=entries.filter(item=>/\.xyz$/i.test(item.name)).sort((a,b)=>
      Number(new RegExp('Replica_nr_0*'+n+'(?:[-_.]|$)','i').test(b.name))-
      Number(new RegExp('Replica_nr_0*'+n+'(?:[-_.]|$)','i').test(a.name)));
    source.replaceChildren(Object.assign(el('option','选择图像对应的坐标'),{value:''}),
      ...ranked.map(item=>Object.assign(el('option',item.name),{value:item.path})));
    if (ranked[0] && new RegExp('Replica_nr_0*'+n+'(?:[-_.]|$)','i').test(ranked[0].name)) source.value=ranked[0].path;
    open.disabled=vibration.disabled=!source.value || !openFrame || busy;
  }
  function draw() {
    const selected=rows[+replica.value-1], key=axis.value;
    paintOutcarPlot(canvas,{rows,axis:{label:axis.selectedOptions[0]?.textContent,value:row=>row[key]},
      curves:[{color:plotColors[0],unit:'相对起点能量（eV）',value:row=>row.relative}],active:selected?.[key]});
  }
  async function show(task) {
    if (!source.value || busy || !openFrame) return;
    busy=open.disabled=vibration.disabled=true;
    let file;
    try {
      const selectedPath=source.value, before=band.iteration, energy=rows[+replica.value-1].energy;
      file=await read(selectedPath,'trajectory','unknown');
      if (disposed) return;
      const matched=file.data.runs.flatMap(run=>run.rows).filter(row=>row.step===before && Math.abs(row.trajectoryEnergy-energy)<1e-6);
      if (matched.length!==1) throw Error('该坐标文件在所选迭代中没有唯一的能量和步号匹配。');
      await openFrame(selectedPath,matched[0],task);
    } catch(error) {if (!disposed) status.textContent=error.message;}
    finally {file?.close();if (!disposed) {busy=false;open.disabled=vibration.disabled=!source.value;}}
  }
  async function saveResult() {
    try {
      await saveDat('neb',['# CP2K BAND '+band.method+' · iteration '+band.iteration,
        'replica\tpath_bohr\tenergy_Ha\trelative_eV',...rows.map(row=>[row.replica,row.distance,row.energy,row.relative].join('\t')),''].join('\n'));
    } catch(error) {status.textContent=error.message;}
  }
  replica.addEventListener('change',()=>{candidates();draw();});
  source.addEventListener('change',()=>{open.disabled=vibration.disabled=!source.value || !openFrame || busy;});
  axis.addEventListener('change',draw);iterations.addEventListener('change',render);
  iterations.value=String(bands.length-1);
  const observer=new doc.defaultView.ResizeObserver(draw);observer.observe(canvas);
  dialog.addEventListener('close',()=>{disposed=true;observer.disconnect();dialog.remove();},{once:true});
  dialog.showModal();render();
  return ()=>{if (dialog.open) dialog.close();};
}
