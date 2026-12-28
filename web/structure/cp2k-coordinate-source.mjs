import {normalizeElementSymbol} from './md.mjs';

// A CP2K input can name a species CA while assigning it ELEMENT C. Its XYZ
// input uses KIND names, but the default motion trajectory uses real elements.
export function xyzKindMap(reference){
  const cp=reference?.cp2k;
  if(!cp?.xyzKindNames)return;
  const kinds=new Map();
  for(const [name,values] of cp.model?.settings?.kinds??[]){
    if(!name)continue;
    const key=name.toUpperCase();
    const value=normalizeElementSymbol(values?.[0]??name)??'X';
    if(kinds.has(key)&&kinds.get(key)!==value)
      throw Object.assign(Error('CP2K 中同名 KIND '+name+' 指向不同元素，请核对 ELEMENT。'),
        {english:'CP2K KIND '+name+' refers to different elements. Check ELEMENT.'});
    kinds.set(key,value);
  }
  return kinds.size?kinds:undefined;
}

export async function cp2kCoordinatePlan(reference,options,{resolve,detect,read,parse}){
  const {model,input}=reference;
  const coordinates=options.coordinates||model.coordinate,declared=resolve(coordinates);
  // An explicitly selected replacement can have its own format and species.
  const linked=!!model.coordinate&&(!options.coordinates||declared===resolve(model.coordinate));
  const specified=({XYZ:'xyz',PDB:'pdb',CIF:'cif'})[model.format];
  const format=(linked&&specified)||detect(declared)||specified;
  const kindNames=linked&&format==='xyz'&&(!model.format||model.format==='XYZ');
  if(model.atoms.length)reference.expected=model.atoms.map(a=>a.element);
  if(options.trajectory){
    const sameSource=declared===options.trajectory;
    if(declared&&!reference.expected){
      if(sameSource&&['xyz','pdb'].includes(format))reference.expectedFromFirst=true;
      else if(format){
        const initial=await parse(await read(declared),format,
          {reference:{cp2k:{model,initial:true,xyzKindNames:kindNames}}}).getFrame(0);
        reference.expected=initial.atoms.map(a=>a.element);
      }
    }
    const pdb=options.focus?.format==='cp2k-pdb'||(sameSource?format:detect(options.trajectory))==='pdb';
    if(!pdb&&(sameSource?kindNames:model.trajectoryKindNames))reference.xyzKindNames=true;
    return {path:options.trajectory,format:pdb?'cp2k-pdb':'xyz',reference:{cp2k:reference},focus:options.focus};
  }
  if(coordinates&&(options.coordinates||!model.atoms.length)){
    if(!format)throw Error('坐标文件格式需为 XYZ、PDB 或 CIF。');
    if(kindNames)reference.xyzKindNames=true;
    if(options.coordinates&&model.atoms.length)reference.trustOrder=false;
    else if(format!=='cif'&&!model.replicated)reference.trustOrder=true;
    return {path:declared,format,reference:{cp2k:reference}};
  }
  if(!model.atoms.length)throw Error('此文件没有可用坐标。可以在 CP2K 分析中关联独立坐标文件，或继续文本预览。');
  return {path:input,format:'cp2k-input',reference:{cp2k:reference}};
}
