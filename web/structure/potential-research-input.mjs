import {setNote} from './research-ui.mjs';
import {methodExtra,methods} from './potential-research.mjs';
import {openResult} from './potential-results.mjs';
import {taskText} from './potential-tasks.mjs';
import {potentials} from './energy-calculator.mjs';

export async function readStudyData(file){
  if(!file?.size||file.size>32*1024*1024)throw Object.assign(Error('请选择非空且不超过 32 MiB 的文本文件。'),{english:'Choose a nonempty text file up to 32 MiB.'});
  try{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if(!text.trim()||text.includes('\0'))throw Error();
    return text;
  }catch{
    throw Object.assign(Error('无法读取，请选择 UTF-8 文本文件。'),{english:'Cannot read this file. Choose UTF-8 text.'});
  }
}

// The packet is attached to the displayed structure, never to a global
// "last result". Reading a replacement invalidates the previous attachment.
export function createStudyInput(ui,box,{signal,changed,attach,latest,detach}){
  const {tr,el,ref,btn,row,input}=ui;
  const file=input('file','researchFile',{hidden:true});
  const title=ref(el('strong'),'researchSource');
  const hint=ref(el('div','pw-sub'),'methodDataHint');
  const message=ref(el('div','pw-sub'),'methodDataStatus');
  const load=btn('','selectResearchFile',()=>{file.value='';file.click();},'plain');
  const use=btn(tr('使用最近结果','Use latest result'),'useRecentPacket',()=>{reset();attach(latest());},'plain');
  const clear=btn(tr('移除','Remove'),'removeMethodData',()=>{reset();changed();},'pw-link');
  const actions=row(load,use,clear);
  box.append(title,hint,actions,message,file);
  let generation=0,key,type,data,name,reading=false,error;
  function reset(){
    generation++;reading=false;data=name=error=null;file.value='';
  }
  function sync(values,source){
    const extra=methodExtra(values);
    if(key!==values.task||type!==extra){reset();key=values.task;type=extra;}
    const packet=source?.packet;
    box.hidden=!['packet','data'].includes(type);
    if(box.hidden)return {};
    const result=type==='packet',spec=methods[key];
    const id=packet?.rows.at(-1)?.modelId;
    const brief=packet&&taskText(packet.settings.mode,ui.english)+' · '+packet.rows.length+tr(' 帧',' frames')+' · '+(potentials[id]?.name??id);
    title.textContent=result?tr('计算结果','Input result'):tr('参考数据','Reference data');
    hint.textContent=result?(brief||tr('导入结果包，预览末帧并沿用模型。','Import a result to preview its final frame and reuse the model.')):
      [name,spec.dataHelp&&tr(...spec.dataHelp)].filter(Boolean).join('\n');
    hint.hidden=!hint.textContent;
    use.hidden=!result||!latest()||latest()===packet;
    clear.hidden=result||!data&&!error;
    load.textContent=result?tr('选择 .mhresult','Choose .mhresult'):tr('选择数据文件','Choose data file');
    setNote(message,reading?tr('正在读取并校验…','Reading and validating…'):error,!!error);
    return {packet:result&&!reading&&!error?packet:null,data:!result&&!reading&&!error?data:null,reading,error};
  }
  file.onchange=async()=>{
    const selected=file.files?.[0];
    if(!selected)return;
    if(type==='packet')detach?.();
    reset();const stamp=generation;
    reading=true;changed();
    try{
      const value=type==='packet'?await openResult(selected):await readStudyData(selected);
      if(stamp!==generation||signal.aborted)return;
      reading=false;
      if(type==='packet')attach(value);
      else{data=value;name=selected.name;}
    }catch(e){
      if(stamp===generation)error=ui.english&&e.english?e.english:e.message;
    }finally{
      if(stamp===generation&&!signal.aborted){reading=false;changed();}
    }
  };
  return {sync,reset};
}
