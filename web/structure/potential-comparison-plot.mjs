import {sciencePlot,seriesColor} from './science-plot.mjs';
import {memberTrace,overlayData,overlayTable} from './potential-comparison-traces.mjs';
import {traceNavigation} from './potential-trace-navigation.mjs';
import {timeWindowView} from './potential-window-view.mjs';
import {downloadText} from './potential-result-view.mjs';
import {prettyNumber,setNote} from './research-ui.mjs';

export function showOverlay(ui,batch,{segments,reference,fixed,showMember,saveText,saveChart,state={}}){
  const {doc,tr,el,btn,row,select,ref}=ui;
  const {panel,main,signal}=ui.dialog('pw pw-info pw-overlay',tr('多势叠图','Compare curves'),
    fixed?tr('固定构型 · 参照 A 为第 ','Fixed geometries · Reference A is #')+(reference+1)+tr(' 帧',''):
    tr('各势独立演化，以各自分段的起点为参照。','Independent runs, each relative to its own segment start.'));
  // Even after a file import or programmatic open, Escape closes just this plot.
  panel.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing&&!e.defaultPrevented&&e.target.closest('dialog')===panel){
      e.preventDefault();e.stopPropagation();panel.close();
    }
  },{signal});
  const choose=select('traceMetric',[]),segment=select('traceSegment',segments.map(k=>[k,tr('第 ','Segment ')+(k+1)+tr(' 段','')]));
  choose.setAttribute('aria-label',tr('对比指标','Quantity'));
  segment.setAttribute('aria-label',tr('运行段','Segment'));
  segment.hidden=!!fixed||segments.length<2;
  if(segments.includes(state.segment))segment.value=String(state.segment);
  const note=ref(el('p','pw-sub'),'traceNote'),error=ref(el('div','pw-sub'),'traceStatus');
  error.setAttribute('role','status');
  let hit,data,navigate,revision=0,saving=false;
  function openAt(member,index){
    const trace=memberTrace(data,choose.value,plot.model()?.curves??[],member,index,tr);
    if(!trace)return;
    if(state.cursor?.member!==member||state.cursor.index!==index)state.cursor={member,index};
    panel.close();
    showMember(batch.entries[member].packet,index,trace);
  }
  const locate=btn(tr('查看选中帧','Open selected frame'),'traceFrame',()=>{
    if(!hit)return;
    const {c,j}=hit;openAt(c.member,c.refs[j]);
  },'primary');
  function pick(point){
    hit=point;locate.disabled=false;
    state.cursor={member:point.c.member,index:point.c.refs[point.j],anchor:point.anchor};
    locate.textContent=tr('查看第 ','Open frame ')+(state.cursor.index+1)+tr(' 帧','');
  }
  const plot=sciencePlot(ui,{signal,key:'groupPlot',onPick:pick,navigate:(key,focus)=>navigate?.(key,focus)});
  const write=(name,text)=>saveText?saveText(name,text):downloadText(doc,name,text);
  const windowView=timeWindowView(ui,batch,{plot,state,signal,openAt,write});
  const studio=btn(tr('科研绘图','Plot studio'),'traceStudio',async()=>{
    const {showFigureStudio}=await import('./figure-studio.mjs');
    if(!signal.aborted&&plot.model())showFigureStudio(doc,{...plot.model(),kind:'data'},saveChart,panel);
  },'plain');
  const save=btn(tr('导出图中数据','Export plot data'),'traceExport',async()=>{
    if(saving||!plot.model())return;
    const request=revision;
    const name='comparison-'+data.axis+'-'+choose.value+'.tsv';
    const text=overlayTable(data,choose.value,plot.model().curves);
    saving=save.disabled=true;
    try{
      const answer=await write(name,text);
      if(!signal.aborted&&request===revision)setNote(error,answer?.cancelled||answer===false?tr('已取消。','Cancelled.'):tr('已提交保存。','Sent to local storage.'));
    }catch(e){if(!signal.aborted&&request===revision)setNote(error,ui.english?e.english||e.message:e.message,true);}
    finally{saving=false;save.disabled=!plot.model();}
  },'plain');
  function draw(){
    revision++;
    const key=choose.value;
    const curves=data.series(key);
    navigate=traceNavigation(curves);
    if(key!==state.metric||data.segment!==state.segment)state.cursor=null;
    state.metric=key;state.segment=data.segment;
    hit=null;locate.disabled=true;locate.textContent=tr('查看选中帧','Open selected frame');
    save.disabled=saving||!curves.length;studio.disabled=!curves.length;setNote(error,'');
    if(!curves.length){
      plot.set(null);windowView.refresh(data,key);note.textContent=tr('所选分段缺少两套可比结果。','This segment lacks two usable results.');return;
    }
    for(const c of curves){c.color=seriesColor(c.member);c.dash=c.member>=8;}
    const xLabel=tr(...data.labels.slice(0,2)),yLabel=choose.selectedOptions[0].text;
    const unit=data.metrics.find(v=>v[0]===key)[3];
    const description=data.startMismatch?tr('缺少共同起点。已停用相对能量和共同时间窗统计，可分别查看各势的记录。',
      'No shared starting state. Relative energies and common windows are unavailable. Inspect each run separately.'):
      fixed?tr('各势使用同一组固定构型。','All models use the same fixed geometries.'):
      data.axis==='timeFs'?tr('按实测时间绘制。同一时刻的构型可能不同。','Recorded times are used. Geometries at equal times may differ.'):
      tr('仅连接同一势、同一段内的记录。各势的采样点可能不同。','Only samples within each run segment are joined. Sampling points can differ.');
    const shown=new Set(curves.map(c=>c.member)).size;
    note.textContent=description+(shown<batch.entries.length?tr(' 已显示 ',' Showing ')+shown+' / '+batch.entries.length:'');
    plot.set({title:yLabel,xLabel,yLabel,curves,
      hint:tr('左右选帧，上下切换势并定位最近的实测点。','Left/right selects frames. Up/down finds the nearest sample in another model.'),
      describe:({c,x,y,j,anchor,crossed})=>{
        const note=anchor&&anchor.x!==x?tr(' · 最近采样，目标 ',' · nearest sample to ')+prettyNumber(anchor.x,9)+
          (data.axis==='timeFs'?' fs':''):crossed?tr(' · 跨过断点',' · crossed a gap'):'';
        return c.label+' · '+tr('帧 ','Frame ')+(c.refs[j]+1)+' · '+xLabel+' '+prettyNumber(x,7)+' · '+prettyNumber(y,8)+' '+unit+note;
      }});
    if(state.cursor){
      const {member,index,anchor}=state.cursor;
      const i=curves.findIndex(c=>c.member===member&&c.refs.includes(index));
      if(i>=0){
        const c=curves[i],j=c.refs.indexOf(index);
        pick({c,j,anchor});plot.focusAt(i,j,anchor);
      }else state.cursor=null;
    }
    windowView.refresh(data,key);
  }
  function reload(){
    const previous=choose.value||state.metric;
    data=overlayData(batch,{fixed,reference,segment:Number(segment.value)});
    choose.replaceChildren(...data.metrics.map(([key,zh,en,unit])=>new ui.win.Option(tr(zh,en)+' ('+unit+')',key)));
    if(data.metrics.some(x=>x[0]===previous))choose.value=previous;
    draw();
  }
  choose.onchange=draw;segment.onchange=reload;
  const bar=row(segment,choose,studio);
  main.append(bar,plot.box,note,row(locate,save),error,windowView.root);
  panel.showModal();reload();
}
