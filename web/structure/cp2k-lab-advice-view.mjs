import {loc,value,insist} from './cp2k-lab-source.mjs';
import {diagnoses} from './cp2k-lab-design-view.mjs';
import {purpose,purposeDraft,taskAdvice,systemAdvice,impactRows,changeLiteral,repairAdvice,localDefinitions,schemaMatrix,sourceLinks,jointEdit} from './cp2k-lab-advice.mjs';

export function textBox(u,key,label,initial='',rows=5){
  const area=u.el('textarea');area.rows=rows;area.dataset.param=key;area.spellcheck=false;
  area.value=u.mut(key,initial);
  area.oninput=()=>{u.form[key]=area.value;};
  return wrap();
  function wrap(){const n=u.el('label','','cl-block');n.append(u.el('span',label),area);return n;}
}
const options=(items,t)=>Object.entries(items).map(([k,v])=>[k,t(v[0],v[1])]);
const summary=(s,t)=>s?t(s[3],s[4]):'';
const fmt=(s,t)=>!s?t('无定义','Absent'):s.kind==='section'?'& '+(s.parameter||'')+(s.repeat?' × n':''):
  [s.kind,s.count===1?'':s.count==null?'':'× '+s.count,s.defaultValue==null||s.defaultValue===''?'—':'= '+s.defaultValue,s.unit,
    s.repeat?t('可重复','repeatable'):'',s.choices?.join(' / ')].filter(Boolean).join(' ');
export function advicePage(u){
  const {p,t,add,box,bar,button,jump,table,field,toggle,form,fold,el,note,h,go,preview,render,mut,pre}=u;
  const route=n=>button(u.label(n),()=>go(n)),review=t('预览变更','Preview changes');
  const row=t('原文','Source');
  if(u.page===31){
    add(bar(field('system',t('体系','System'),'molecule',options(systemAdvice,t),true),
      field('task',t('研究目标','Goal'),'ENERGY_FORCE',options(taskAdvice,t),true)));
    const q=purpose(p,form.system,form.task);
    add(box('cl-road',...[summary(q.model,t),t(q.goal[2],q.goal[3])].map(text=>note(text))),
      note(t('建议先核对周期方向 ','Review periodic axes ')+q.model[2]+' · CELL '+(q.boundary??'?')+' · POISSON '+(q.poisson??'?')+
        t('。任务预设保留现有边界、基组和自旋。',' · The preset retains boundaries, basis and spin.'),q.mismatch?'warn':'good'),
      bar(...q.items.map(r=>jump(r))),bar(...q.routes.map(route)),
      note(t('预设只作起点。MD 使用 20 步 NVE。已有偏置、重启或控温需先分离。','Starting points only. MD uses 20 NVE steps. Separate bias, restart and thermostat settings first.')),
      button(review,()=>preview(purposeDraft(p,form.system,form.task),form.task,{physics:true}),'primary'));
  }
  if(u.page===32){
    const items=impactRows(p);
    insist(items.length,'没有可追踪的已知字段。','No recognized fields.');
    add(field('pick',t('从参数出发','Start with a setting'),'0',items.map(({row},i)=>[i,row.key+' · '+loc(row)]),true));
    const entry=items[+form.pick],{row:r,rule:v,route:path,spec}=entry;
    const key='new'+form.pick;
    add(bar(jump(r),field(key,r.key,value(r),null,true),button(review,()=>preview(changeLiteral(p,entry,form[key]),r.key,{physics:true}))),
      note(fmt(spec,t)),box('cl-origin',el('strong',value(r)+'  →  '+form[key]),el('small',path+'  →  '+v[1])),
      box('cl-road',...[[t('精度与模型','Accuracy & model'),t(v[2],v[3])],[t('资源','Resources'),t(v[4],v[5])],
        [t('核对输出','Inspect outputs'),v[6]]].map(([key,text])=>box('cl-card',el('strong',key),el('p',text)))),
      bar(route(v[7]),route(5)),note(t('这里列出可能受影响的量，需实算验证变化的方向和大小。','Check the direction and magnitude of each effect with measured results.')));
  }
  if(u.page===33){
    add(textBox(u,'error',t('粘贴报错原文','Paste the error text')),bar(u.upload('errlog',t('或选择日志','Or select a log')),
      button(t('分析错误','Analyze error'),()=>render(),'primary')));
    const text=u.first('errlog')?.text||form.error;
    const {cases,checks}=repairAdvice(p,text,u.profile);
    if(text)add(fold(t('当前分析的末段','Analyzed log tail'),text.slice(-1600)));
    if(checks.length)add(table([t('需核对','Review'),row,t('关联行','Related')],checks.map(x=>[t(...diagnoses[x.code]),jump(x.row),jump(x.other)])));
    if(!cases.length)add(note(t('没有匹配的修复规则。请查看预检和原始日志。','No matching repair. Review the preflight and original log.')),bar(route(5),route(9)));
    for(const c of cases)add(box('cl-card',el('strong',t(...c.title)),el('p',t(...c.why)),
      bar(...c.rows.map(jump),c.make?button(review,()=>preview(c.make(),t(...c.title),{physics:c.physics})):null,route(c.tool))));
  }
  if(u.page===34){
    const profiles=[{schema:u.ref,name:t('参考 9.1','Reference 9.1')},...[...u.state.targets].map(([k,{result:r}])=>
      ({schema:r.schema,name:(k==='wsl'?'WSL':'SSH')+' '+r.version}))];
    add(bar(route(2),field('query',t('过滤区块或字段','Filter section or keyword'),'',null,true),
      toggle('all',t('同时检索未写入的字段','Search omitted fields too'),false,true),toggle('diff',t('仅差异','Differences only'),false,true)),
      note(t('仅比较已读取的参数表。未定义项或相同默认值都不能证明实际运行结果。','Only loaded schemas are compared. Missing fields or identical defaults cannot establish runtime behavior.')));
    add(u.upload('schema',t('本机参数表 · CP2K --xml 或 Workbench JSON','Local schema · CP2K --xml or Workbench JSON'),true));
    const external=u.data('schema');
    insist(external.length<=4,'一次最多读取四份参数表。','Choose up to four schemas.');
    for(const f of external){
      const v=f.parsed??=localDefinitions(f.text);
      profiles.push({...v,name:f.name+' · '+v.name});
    }
    const rows=schemaMatrix(p,profiles,form.query,form.all).filter(x=>!form.diff||['diff','absent'].includes(x.state));
    const states={absent:t('缺少定义','Absent'),same:t('一致','Same'),reference:t('仅参考','Reference only'),diff:t('不同','Changed')};
    add(h(t('参数定义','Definitions')+' · '+rows.length),table([row,t('参数','Parameter'),t('结论','Result'),...profiles.map(x=>x.name)],
      rows.map(x=>[jump(x.row),x.path+'/'+x.key,states[x.state],...x.specs.map(s=>fmt(s,t))])));
  }
  if(u.page===35){
    const {edges,nodes,editable}=sourceLinks(p),selected=mut('edits',[]);
    add(note(t('在定义处一次修改多个文件，先查看展开差异。共享引用请先建立局部副本。','Edit source definitions across files and inspect the expansion first. Localize shared includes before editing.')),
      bar(route(7),route(8)),box('cl-tree',...edges.slice(0,100).map(x=>{
        const n=box('cl-branch',jump(x.row),el('span',x.kind==='use'?'$'+x.label+' ← '+x.from:x.kind==='if'?'@IF '+x.label:'@'+x.kind.toUpperCase()),el('strong','→ '+x.to));
        n.style.paddingInlineStart=Math.min(x.d.depth,6)*12+'px';return n;
      })),fold(t('完整引用与条件','References & conditions')+' · '+nodes.length,
        table([row,t('来源','Origin'),t('作用','Effect')],nodes.map(x=>[jump(x.row),x.d.raw,x.to])),false));
    insist(editable.length,'没有可安全编辑的单行值。','No eligible single-line values.');
    add(bar(field('edit',t('定义位置','Definition'),'0',editable.map(({row,label},i)=>[i,label+' · '+loc(row)]),true),
      button(t('加入编辑','Add field'),()=>{if(!selected.includes(+form.edit))selected.push(+form.edit);render();})));
    for(const i of selected){
      const item=editable[i];
      add(bar(jump(item.row),field('edit'+i,item.label,item.initial),button('×',()=>{selected.splice(selected.indexOf(i),1);render();})));
    }
    if(selected.length)add(button(review,async()=>{
      const result=await jointEdit(p,selected.map(i=>({...editable[i],text:form['edit'+i]})));
      preview(result.files,t('联动与生效行','Linked edits and effective lines'),{physics:true,expansion:result.diff});
    },'primary'));
  }
}
