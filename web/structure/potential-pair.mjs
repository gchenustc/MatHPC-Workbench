import {demand,scalar} from './potential-custom-data.mjs';

export const pairSchema='MatHPC-Pair-1';
export function pairExample(family){
  const lj=family==='lj',element=lj?'Ar':'Cu';
  return {format:pairSchema,name:lj?'LJ Ar demo':'Morse Cu demo',version:'1',family,
    reference:'Illustrative parameters only',scope:'Teaching example. No validated range.',
    units:{energy:'eV',length:'angstrom'},cutoff:lj?8.5:6.5,smoothing:'shifted-force',
    pairs:[{elements:[element,element],...(lj?{epsilon:.0103,sigma:3.4}:{depth:.2,alpha:1.4,r0:2.6})}]};
}

function fields(record,keys){
  demand(record&&typeof record==='object'&&!Array.isArray(record)&&Object.keys(record).every(key=>keys.includes(key)),
    '参数含未知字段，请对照模板检查。','Unexpected parameter field. Check the template.');
}
// With duplicate keys JSON.parse silently keeps the last value. Reject a
// second definition even if a field name is escaped differently.
function uniqueKeys(text){
  const stack=[];
  for(const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)){
    if(token==='{')stack.push(new Set());
    else if(token==='}')stack.pop();
    else if(token.endsWith(':')){
      const keys=stack.at(-1),key=JSON.parse(token.slice(0,-1));
      demand(!keys.has(key),'发现重复字段，请保留一组定义。','Duplicate JSON key. Keep a single definition.');
      keys.add(key);
    }
  }
}
const pairKey=(a,b)=>a<b?a+'-'+b:b+'-'+a;
function interaction(lj,p){
  if(lj)return r=>{
    const t=(p.sigma/r)**6;
    return [4*p.epsilon*t*(t-1),24*p.epsilon*t*(1-2*t)/r];
  };
  return r=>{
    const t=Math.exp(p.alpha*(p.r0-r));
    return [p.depth*t*(t-2),2*p.depth*p.alpha*t*(1-t)];
  };
}
export function readPair(text,supported){
  demand(text.length<=1048576,'对势参数文件过大。','Pair parameter file too large.');
  let f;
  try{f=JSON.parse(text);}catch{demand(false,'对势 JSON 无法解析，请使用模板。','Cannot parse pair JSON. Start with a template.');}
  uniqueKeys(text);
  fields(f,['format','name','version','reference','scope','units','family','cutoff','smoothing','pairs']);
  demand(f.format===pairSchema&&['lj','morse'].includes(f.family)&&f.smoothing==='shifted-force',
    '请使用 MatHPC-Pair-1 模板并指定 shifted-force 截断方式。','Use MatHPC-Pair-1 with shifted-force smoothing.');
  fields(f.units,['energy','length']);
  demand(f.units.energy==='eV'&&f.units.length==='angstrom','仅接受 eV 和 Å。请先转换参数单位。','Convert parameters to eV and angstrom before import.');
  demand(Array.isArray(f.pairs)&&f.pairs.length>0&&f.pairs.length<=4005&&scalar(f.cutoff,.5,30),
    '请提供元素对，并将截断半径设为 0.5 至 30 Å。','Provide element pairs and a cutoff of 0.5 to 30 Å.');
  const lj=f.family==='lj',elements=new Set(),table=new Map(),pairs=f.pairs;
  for(const [index,p] of pairs.entries()){
    fields(p,lj?['elements','epsilon','sigma']:['elements','depth','alpha','r0']);
    demand(Array.isArray(p.elements)&&p.elements.length===2&&p.elements.every(e=>supported.includes(e)),
      '第 '+(index+1)+' 对需要两个受支持的元素符号。','Pair '+(index+1)+' requires two supported element symbols.');
    const [a,b]=p.elements,key=pairKey(a,b);
    demand(!table.has(key),'元素对 '+key+' 重复定义。','Duplicate element pair '+key+'.');
    demand(scalar(lj?p.epsilon:p.depth,1e-12,1e5)&&scalar(lj?p.sigma:p.r0,.1,30)&&
      (lj?p.sigma<f.cutoff:scalar(p.alpha,1e-5,100)&&p.r0<f.cutoff),
      '请检查 '+key+' 的正值参数。σ 或 r₀ 必须小于截断半径。','Check positive parameters for '+key+'. σ or r₀ must be below the cutoff.');
    const evaluate=interaction(lj,p),[uc,dc]=evaluate(f.cutoff);
    elements.add(a);elements.add(b);
    table.set(key,r=>{
      if(r>=f.cutoff)return [0,0];
      const [u,d]=evaluate(r);
      // Force-shifted potential. Energy AND force are continuous at rc.
      return [u-uc-(r-f.cutoff)*dc,d-dc];
    });
  }
  for(const a of elements)for(const b of elements)if(a<=b)demand(table.has(pairKey(a,b)),
    '缺少 '+a+'-'+b+' 参数，不自动混合。','Missing '+a+'-'+b+' parameters. No mixing rule is assumed.');
  return {info:{family:f.family,title:f.name,version:f.version,reference:f.reference,scope:f.scope,elements:[...elements],cutoff:f.cutoff},
    pairs,table,probe:{elements:pairs[0].elements,r:Math.min(f.cutoff*.96,lj?pairs[0].sigma*1.08:pairs[0].r0*1.05)}};
}

export function pairKernel({table},species,getShell,gradient,progress){
  const bySite=new Map(),energies=species.map((a,i)=>{
    if(!(i%32))progress?.(i/species.length);
    if(!bySite.has(a))bySite.set(a,new Map());
    const row=bySite.get(a);
    let energy=0;
    for(const edge of getShell(i)){
      const {j,x,y,z,r}=edge,b=species[j];
      if(!row.has(b))row.set(b,table.get(pairKey(a,b)));
      // neighborTable visits both directions, including periodic self-images.
      const [u,d]=row.get(b)(r),scale=.5*d/r;
      energy+=u*.5;
      gradient(i,edge,x*scale,y*scale,z*scale);
    }
    return energy;
  });
  return {energies};
}
