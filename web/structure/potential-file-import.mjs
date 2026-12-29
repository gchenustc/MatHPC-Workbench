import {structureControls} from './potential-import-controls.mjs';

function readFiles(ui,entries,signal,potential){
  const {tr,english}=ui;
  const bad=tr('无法解析，请检查结构格式。','Cannot parse this structure. Check the file format.');
  const name=i=>(entries.length>1?(i+1)+'/'+entries.length+' · ':'')+entries[i].file.name+' · ';
  const issue=(i,msg)=>Object.assign(Error(name(i)+msg),{index:i});
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const invalid=entries.findIndex(({file})=>!file.size||file.size>32*1024*1024);
    if(invalid>=0)throw issue(invalid,tr('结构须非空且不超过 32 MiB。','Choose a nonempty structure up to 32 MiB.'));
    if(entries.length>64||entries.reduce((sum,{file})=>sum+file.size,0)>96*1024*1024)
      throw Error(tr('最多选择 64 份结构，合计不超过 96 MiB。','Choose up to 64 structures, up to 96 MiB in total.'));
    const worker=new Worker(new URL('./input-source-worker.mjs',import.meta.url),{type:'module'});
    const values=[];
    let timer,finished=false;
    const end=(fn,v)=>{
      finished=true;
      worker.terminate();clearTimeout(timer);signal.removeEventListener('abort',cancel);fn(v);
    };
    const cancel=()=>end(reject,new DOMException('Cancelled','AbortError'));
    const fail=msg=>{if(!finished)end(reject,issue(values.length,msg));};
    const load=()=>{
      const id=values.length;
      if(id===entries.length)return end(resolve,values);
      const {file,ordinal}=entries[id];
      clearTimeout(timer);
      timer=setTimeout(()=>fail(tr('读取超时，请检查结构或换用较小的文件。','Read timed out. Check the structure or use a smaller file.')),30000);
      try{worker.postMessage({file,ordinal,id,potential});}
      catch{fail(bad);}
    };
    worker.onmessage=({data})=>{
      if(finished)return;
      if(data?.id!==values.length)return fail(bad);
      if(data.error)return fail((english?data.error.en:data.error.zh)||data.error.message||bad);
      if(!data.selected?.frame)return fail(bad);
      values.push(data.selected);load();
    };
    worker.onerror=worker.onmessageerror=()=>fail(bad);
    signal.addEventListener('abort',cancel,{once:true});
    load();
  });
}

// Keep Files and their declarations out of the calculation payload. A batch
// shares one set of declarations. A separately chosen endpoint owns its own.
export function createFileImport(ui,commit){
  const {el,tr}=ui;
  const node=el('div','pw-imports');
  // A selection can span several readers (A and B), trajectory frames,
  // corrections and retries. Only a new primary import starts another one.
  let rows=[],selectionKey=Symbol('selection');
  const skip=ui.btn(tr('移除出错项并重试','Remove failed file and retry'),'skipBadStructure',()=>{
    const g=rows[0]?.group;
    if(!g?.failed||!rows.includes(g.failed)||members(g).length<2)return;
    change(rows.filter(r=>r!==g.failed));reload(g);
  },'plain');
  const groups=()=>[...new Set(rows.map(r=>r.group).filter(Boolean))];
  const members=g=>rows.filter(r=>r.group===g);
  function sync(){
    const current=groups();
    for(const g of current){
      const entries=members(g);
      const label=rows.length===2&&entries.length===1?(rows[0].group===g?'A':'B'):'';
      g.controls.bind(entries.map(e=>e.file),label);
    }
    node.hidden=!current.length;
    node.replaceChildren(skip,...current.map(g=>g.controls.node));
  }
  function publish(){
    const current=groups(),first=rows[0];
    const blocked=rows.some(row=>!row.item),loading=current.some(g=>g.reader);
    const error=current.find(g=>g.error)?.error;
    skip.hidden=!first?.group?.failed||members(first.group).length<2;
    const frameChoice=rows.length===1&&first.file&&first.count>1?
      {count:first.count,ordinal:first.ordinal,name:first.file.name}:null;
    // Preview a good start while B is corrected. Never present B as A.
    const ready=blocked?(first?.item?[first.item]:[]):rows.map(r=>r.item);
    commit(ready,{blocked,loading,frameChoice,error,
      selectionKey:rows.length?selectionKey:null,
      incompletePair:blocked&&rows.length===2&&!!first.item,
      message:error||(loading?tr('正在读取结构…','Reading structure…'):
        blocked?tr('请重新读取结构。','Reload the structure to continue.'):'')});
  }
  function stop(g){
    g.reader?.abort();g.reader=null;
  }
  function invalidate(g){
    stop(g);g.error='';g.failed=null;
    for(const row of members(g))row.item=null;
  }
  async function reload(g){
    const entries=members(g);
    if(!entries.length)return;
    invalidate(g);
    const controller=new AbortController();
    g.reader=controller;
    publish();
    try{
      const selected=await readFiles(ui,entries,controller.signal,g.controls.options());
      if(controller.signal.aborted)return;
      selected.forEach((item,i)=>Object.assign(entries[i],{item,count:item.count,ordinal:item.ordinal}));
    }catch(e){
      if(controller.signal.aborted)return;
      g.controls.node.open=true;g.error=e.message;g.failed=entries[e.index];
    }
    g.reader=null;publish();
  }
  function group(endpoint=false){
    const g={endpoint};
    g.controls=structureControls(ui,()=>reload(g),()=>{
      if(!members(g).length)return;
      invalidate(g);publish();
    },{endpoint});
    return g;
  }
  function change(next){
    for(const g of groups())stop(g);
    rows=next;sync();
  }
  function changeFrame(ordinal,apply){
    const r=rows[0];
    if(rows.length!==1||!r?.file||r.count<2)return;
    invalidate(r.group);
    r.ordinal=ordinal;
    if(!Number.isSafeInteger(ordinal)||ordinal<1||ordinal>r.count){
      r.group.error=tr('请输入 1 到 '+r.count+' 的整数帧号。','Enter a whole frame number from 1 to '+r.count+'.');
    }else if(apply)return reload(r.group);
    publish();
  }
  return {
    node,changeFrame,
    adopt(values){selectionKey=Symbol('selection');change(values.map(item=>({item})));publish();},
    updateFirst(item){if(rows[0]&&!rows[0].file)rows[0].item=item;},
    select(files){
      if(!files.length)return;
      selectionKey=Symbol('selection');
      const g=group();
      change(files.map(file=>({file,group:g,ordinal:1})));return reload(g);
    },
    endpoint(file){
      if(!file||!rows[0]?.item)return;
      const g=group(!rows[0].group?.endpoint);
      change([rows[0],{file,group:g,ordinal:1}]);return reload(g);
    },
    move(i){
      if(i<1||i>=rows.length||rows.some(r=>!r.item))return;
      [rows[i-1],rows[i]]=[rows[i],rows[i-1]];sync();publish();
    },
    drop(i){change(rows.filter((_,index)=>index!==i));publish();},
    cancel(){for(const g of groups())stop(g);}
  };
}
