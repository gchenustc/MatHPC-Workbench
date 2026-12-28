import {fail,choice,number} from './potential-study.mjs';
import {resultPrediction} from './potential-results.mjs';

export function ensure(ok,zh,en){
  if(!ok)fail(zh,en);
}
export function budget(ok){
  ensure(ok,'本机计算量或存帧量过大，请减少结构规模、重复次数或采样点。','Local calculation or output too large. Reduce sites, repeats or samples.');
}

export function fields(spec,input){
  const out={};
  for(const {when,key,label,value,options,step,min,max} of spec.fields){
    if(when&&!when(out))continue;
    const x=input[key]===undefined?value:input[key];
    if(options)choice(x,options.map(row=>row[0]));
    else if(typeof value==='number')number(x,min,max,...label,step===1);
    else if(typeof value==='boolean')choice(x,[true,false]);
    else ensure(typeof x==='string'&&x.length<=(key==='targetRows'?1200000:key==='channels'?130000:32000),
      '文本过长或格式无效，请检查'+label[0]+'。','Text too long or invalid. Check '+label[1]+'.');
    out[key]=typeof x==='string'?x.replace(/\r\n?/g,'\n').trim():x;
  }
  return out;
}

// Numeric-only input. Keep actual numbers and units in the result tables,
// never a file path, comments or the verbatim textarea.
export function numericRows(text,width,limit){
  const rows=[];
  for(const [i,line] of text.split('\n').entries()){
    if(!line.trim())continue;
    const tokens=line.trim().split(/\s+/);
    ensure(tokens.length===width&&tokens.every(t=>t.length<=40&&
      /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)&&Math.abs(Number(t))<1e30&&
      (Number(t)!==0||!/[1-9]/.test(t.split(/[eE]/)[0]))),
      '第 '+(i+1)+' 行需要 '+width+' 个有限数，以空格分隔。','Line '+(i+1)+' requires '+width+' finite, space-separated numbers.');
    rows.push(tokens.map(Number));
    ensure(rows.length<=limit,'输入行数不能超过 '+limit+'。','Enter at most '+limit+' rows.');
  }
  return rows;
}

export function sameSites(a,b,fixed=true){
  const equal=(u,v)=>JSON.stringify(u)===JSON.stringify(v);
  return b?.atoms?.length===a.atoms.length&&a.atoms.every((x,i)=>x.element===b.atoms[i]?.element&&String(x.id)===String(b.atoms[i]?.id))&&
    equal(a.origin,b.origin)&&equal(a.pbc,b.pbc)&&(!fixed||equal(a.cell,b.cell));
}

export function packetInfo(packet){
  const row=packet?.rows?.at(-1),model=packet?.models?.find(m=>m.id===row?.modelId);
  ensure(model&&Number.isInteger(row.index)&&row.index===packet.rows.length-1&&packet.settings?.mode&&row.frame?.atoms?.length,
    '请先打开有效的计算结果。','Open a valid calculation result first.');
  return {row,model};
}
export function retain(api,packet,rows){
  api.segment(rows.map(r=>resultPrediction(packet,r.index)),rows);
}

export function check(options){
  if(options.signal?.aborted)throw new DOMException('Cancelled','AbortError');
}
