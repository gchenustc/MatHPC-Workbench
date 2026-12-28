import {describeCustom,demand,localLimit,digestOf} from './potential-custom-data.mjs';
import {readPair,pairKernel} from './potential-pair.mjs';
import {readModelFile,setCandidate,useCustomSources} from './potential-files.mjs';
import {supported} from './nep89.mjs';
import {calculate} from './energy-calculator.mjs';

function size(bytes){
  demand(bytes>0&&bytes<=localLimit,'请选择非空的势文件，最大 16 MiB。','Select a nonempty model file of at most 16 MiB.');
}
export async function decodeCustom(raw,digest){
  size(raw.byteLength);
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);}
  catch{demand(false,'需要 UTF-8 文本势文件，不支持二进制或压缩包。','Use UTF-8 model text. Binary files and archives are unsupported.');}
  let kernel,data;
  if(text.trimStart().startsWith('{')){
    data=readPair(text.trim(),supported);
    kernel=pairKernel;
  }else if(/^nep/i.test(text.trimStart())){
    const {readNep,runNep}=await import('./potential-nep-file.mjs');
    data=readNep(text);kernel=runNep;
  }else{
    demand(false,'无法识别势文件，请选择对势 JSON 或支持的 nep.txt。','Unrecognized model. Choose pair JSON or a supported nep.txt.');
  }
  const source=describeCustom(data.info,digest??await digestOf(raw),raw.byteLength);
  return {source,data,kernel};
}

export async function loadCustom(source){
  // readModelFile verifies byte count and the full digest in the worker.
  const decoded=await decodeCustom(await readModelFile(source.id),source.sha256);
  demand(JSON.stringify(decoded.source)===JSON.stringify(source),
    '势文件和本机索引不一致，请重新导入。','Local file and index differ. Import the file again.');
  return decoded;
}

// Run in a dedicated, disposable worker. These checks establish numerical
// consistency on one small geometry, never accuracy or a training range.
export async function checkCustom(blob,progress,expected){
  demand(blob instanceof Blob,'请选择一个本地文件。','Choose a local file.');
  size(blob.size);
  const {source,data:{probe}}=await decodeCustom(await blob.arrayBuffer());
  demand(!expected||expected===source.id,'文件与已安装版本不一致。','File differs from the installed revision.');
  await useCustomSources([source]);
  setCandidate(source.id,blob);
  const positions=probe.positions??[[0,0,0],[probe.r,0,0]];
  const sample=dx=>calculate({units:'angstrom',pbc:[false,false,false],atoms:probe.elements.map((element,i)=>({
    element,position:positions[i].map((v,k)=>i===1&&k===0?v+dx:v)
  }))},{model:source.id});
  const h=1e-5;
  progress?.(.25);
  const base=await sample(0);
  progress?.(.5);
  const plus=await sample(h);
  progress?.(.75);
  const minus=await sample(-h);
  const force=base.forces[1][0],numeric=(minus.energy-plus.energy)/(2*h);
  const residual=Math.abs(force-numeric);
  demand(residual<2e-5*Math.max(1,Math.abs(force),Math.abs(numeric))&&
    Math.hypot(...base.netForce)<1e-7*Math.max(1,base.maxForce)&&Math.abs(base.energy)<1e10&&base.maxForce<1e10,
    '小结构的力与能量差分不一致或数值异常，请检查参数。','Force and energy derivative disagree or values are out of range. Check the parameters.');
  progress?.(1);
  return {id:source.id,sha256:source.sha256,bytes:source.bytes,source,residual,force,numeric,energy:base.energy};
}
