// Numerical NEP energy files only. No commands, includes, paths or user code.
// https://github.com/brucefan1983/GPUMD/blob/master/potentials/nep/nep_model_format.md
import {nepLayout,nep89Kernel,supported} from './nep89.mjs';
import {scalar,demand} from './potential-custom-data.mjs';

const matches=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/;
const limit=2_000_000;
function number(token){
  const n=Number(token);
  demand(token?.length<=48&&matches.test(token)&&Number.isFinite(n)&&Number.isFinite(Math.fround(n)),
    'NEP 参数含无效数值。','Invalid or nonfinite NEP parameter.');
  return n;
}
function integer(x,lo,hi,label){
  demand(Number.isInteger(x)&&scalar(x,lo,hi),'请检查 NEP 的 '+label+'，本机支持 '+lo+' 至 '+hi+' 的整数。',
    'Check NEP '+label+'. Supported integer range is '+lo+' to '+hi+'.');
  return x;
}
function* lines(text){
  for(const [line] of text.matchAll(/[^\r\n]+/g)){
    const content=line.split('#',1)[0].trim();
    if(!content)continue;
    demand(content.length<=262144,'NEP 单行过长，请分行保存。','NEP line too long. Split numerical blocks over more lines.');
    yield content.split(/\s+/);
  }
}
function parseRecords(reader,modern,zbl){
  const fields=new Map(),blocks=new Map();
  const legacy=['cutoff','n_max','basis_size','l_max','ann'];
  if(zbl)legacy.unshift('zbl');
  const names=new Set([...legacy,'zbl','format_version','model','energy_reference','smooth_cutoff']);
  let block,index=0;
  for(let item=reader.next();!item.done;item=reader.next()){
    const tokens=item.value;
    if(block&&index<block.length){
      demand(index+tokens.length<=block.length,'NEP 数值块超出声明长度。','NEP data exceed the declared block length.');
      for(const token of tokens)block[index++]=number(token);
      continue;
    }
    const key=tokens[0].toLowerCase();
    if(modern&&key==='@'){
      const name=tokens[1]?.toLowerCase();
      demand(tokens.length===3&&['parameters','q_scaler'].includes(name)&&!blocks.has(name),
        'NEP 数据块未知或重复。','Unknown or duplicate NEP block.');
      block=new Float64Array(integer(number(tokens[2]),1,limit,name));
      index=0;blocks.set(name,block);continue;
    }
    demand((modern?names.has(key):key===legacy.shift())&&!fields.has(key),
      'NEP 字段未知、重复或顺序错误。请核对模型格式。','Unknown, repeated or out-of-order NEP field. Check the model format.');
    if(key==='model')demand(tokens.length===2&&tokens[1].toLowerCase()==='nep',
      '仅支持 NEP 能量模型。电荷、自旋、温度、偶极和极化模型需要专用内核。',
      'Only NEP energy models are supported. Charge, spin, temperature, dipole and polarizability models require dedicated kernels.');
    fields.set(key,key==='model'?['nep']:tokens.slice(1).map(number));
    if(!modern&&!legacy.length)break;
  }
  demand(!modern||block&&block.length===index&&blocks.size===2&&fields.has('model')&&
    fields.get('format_version')?.length===1&&fields.get('format_version')[0]===1,
    '需要完整的 format_version 1 能量模型、parameters 和 q_scaler。','Expected a complete format_version 1 energy model with parameters and q_scaler.');
  const field=(key,lo=2,hi=lo)=>{
    const list=fields.get(key);
    demand(list&&scalar(list.length,lo,hi),'请检查 NEP 的 '+key+' 参数个数。','Check the NEP '+key+' field length.');
    return list;
  };
  return {fields,blocks,field};
}

export function readNep(text){
  demand(!/^[\r\n\uFEFF]/.test(text),'NEP 文件需要从首行模型声明开始。','Start the NEP file with its model header on line one.');
  const reader=lines(text),header=reader.next().value??[];
  const [name,types,...elements]=header,modern=name==='nep';
  demand(modern||name==='nep4'||name==='nep4_zbl','仅接受 NEP4、NEP4_ZBL 或 format_version 1 的 NEP 能量文件。',
    'Use an NEP4, NEP4_ZBL or format_version 1 NEP energy file.');
  demand(/^[1-9]\d?$/.test(types)&&Number(types)===elements.length&&new Set(elements).size===elements.length&&
    elements.every(e=>supported.includes(e)),'请核对 NEP 的元素数量、顺序和符号。','Check the element count, order and supported symbols.');
  const {fields,blocks,field}=parseRecords(reader,modern,name==='nep4_zbl');
  const ref=modern?field('energy_reference',elements.length):null;
  const [nr,na]=field('n_max'),[br,ba]=field('basis_size'),[neurons,reserved]=field('ann');
  const [order,q222,q1111,...extra]=field('l_max',3,7);
  demand([2,3,4].includes(order)&&[0,2].includes(q222)&&[0,1].includes(q1111)&&extra.every(x=>x===0),
    '本机支持 l_max 2–4、q₂₂₂ 和 q₁₁₁₁。其他角向项暂不支持。','Supported angular orders are 2–4 with optional q222 and q1111 only.');
  demand(reserved===0,'仅支持单隐层 NEP 网络。','Only a single hidden layer is supported.');
  const radii=field('cutoff',modern?4:2,2*elements.length+2);
  const perType=radii.length>4;
  demand(radii.length===4||!modern&&radii.length===2||perType&&radii.length===2*elements.length+2,
    '截断半径和近邻数与元素声明不符。','Inconsistent cutoff and neighbor fields.');
  if(radii.length>=4)for(const n of radii.slice(-2))integer(n,0,2147483647,'cutoff');
  const limits=elements.map((_,i)=>perType?radii.slice(i*2,i*2+2):radii.slice(0,2));
  demand(limits.every(([r,a])=>scalar(a,modern?3:.5,r)&&r<=30),
    '本机要求角向半径不超过径向半径，最大 30 Å。','Angular cutoff must not exceed the radial cutoff. Local limit is 30 Å.');
  const cutoff=Math.max(...limits.map(x=>x[0])),angular=Math.max(...limits.map(x=>x[1]));
  const zbl=fields.has('zbl')?field('zbl'):null;
  // The reference implementation uses the angular neighbor list for ZBL.
  demand(!zbl||zbl[0]>=0&&zbl[0]<zbl[1]&&limits.every(([,a])=>zbl[1]<=a),
    '仅支持固定半径 ZBL，外半径不能超过任一角向截断。','Use fixed ZBL radii within every angular cutoff. Flexible ZBL is unsupported.');
  const layout=nepLayout({elements,cutoff,angular,cutoffs:perType?limits:null,order,q222:!!q222,q1111:!!q1111,
    nr:1+integer(nr,0,15,'n_max'),na:1+integer(na,0,14,'n_max'),
    br:1+integer(br,0,16,'basis_size'),ba:1+integer(ba,0,16,'basis_size'),
    neurons:integer(neurons,1,300,'ann'),pairMajor:modern,reference:ref,zbl,
    smooth:fields.has('smooth_cutoff')?integer(field('smooth_cutoff',1)[0],1,4,'smooth_cutoff'):1});
  demand(layout.length<=limit&&layout.features<=150,'模型超出本机 NEP 容量。','Model exceeds local NEP limits.');
  const weights=new Float64Array(layout.length);
  if(modern){
    const parameters=blocks.get('parameters'),q=blocks.get('q_scaler');
    demand(parameters.length===layout.scales&&q.length===layout.features,'NEP 数值块和网络维度不一致。','NEP block sizes disagree with the network dimensions.');
    weights.set(parameters);weights.set(q,layout.scales);
  }else{
    let i=0;
    for(const tokens of reader)for(const t of tokens){
      demand(i<weights.length,'NEP 文件有多余的参数。','Unexpected trailing NEP parameters.');
      weights[i++]=number(t);
    }
    demand(i===weights.length,'NEP 参数缺失。','Incomplete NEP parameters.');
  }
  const symbols=elements.length>6?elements.length+' elements':elements.join(' ');
  const family=zbl?'nep4_zbl':'nep4',version=modern?'format-1':'NEP4';
  const r=Math.min(2.3,angular*.71);
  const probe={elements:[elements[0],elements.at(-1),elements[0]],positions:[[0,0,0],[r,.07*r,0],[.3*r,.9*r,.12*r]]};
  return {info:{family,title:'NEP '+symbols,version,elements,cutoff,angular},weights,layout,probe};
}

export function runNep({weights,layout},species,getShell,gradient,progress){
  const kernel=nep89Kernel(weights,species,layout);
  const energies=species.map((_,i)=>{
    if(!(i%32))progress?.(i/species.length);
    return kernel(i,getShell(i),(edge,x,y,z)=>gradient(i,edge,x,y,z));
  });
  return {energies};
}
