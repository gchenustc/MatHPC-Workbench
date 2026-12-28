// User files are inert numerical inputs. Neither a filename nor a URL is a
// model identifier. Changing one byte creates a new selectable revision.
export const localLimit=16*1024*1024;
export const isCustomId=id=>typeof id==='string'&&/^local-[0-9a-f]{32}$/.test(id);
export function demand(ok,zh,en){
  if(!ok)throw Object.assign(new Error(zh),{english:en,code:'custom-model'});
}
export const digestOf=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),n=>n.toString(16).padStart(2,'0')).join('');
export const scalar=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
const plain=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=160&&!/[\p{C}\p{Zl}\p{Zp}<>\\]/u.test(s);
export function describeCustom({family,title,version,reference='',scope='',elements,cutoff,angular},sha256,bytes){
  demand(['lj','morse','nep4','nep4_zbl'].includes(family)&&plain(title)&&title.length<=48&&
    /^[\p{L}\p{N}][\p{L}\p{N} ()+._·-]*$/u.test(title)&&plain(version)&&/^[A-Za-z0-9][A-Za-z0-9_.+-]{0,31}$/.test(version),
    '请检查名称与版本。名称限 48 字，版本限 32 位字母、数字和 . _ + -。','Check the model name (up to 48 characters) and version (up to 32 letters, digits, dots, underscores, pluses or hyphens).');
  demand((reference===''||plain(reference))&&(scope===''||plain(scope)),'来源和适用条件各限 160 字纯文本。','Use at most 160 plain text characters each for source and scope.');
  demand(typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256)&&Number.isSafeInteger(bytes)&&scalar(bytes,1,localLimit)&&
    Array.isArray(elements)&&elements.length>0&&elements.length<=89&&elements.every(e=>typeof e==='string'&&/^[A-Z][a-z]?$/.test(e))&&
    new Set(elements).size===elements.length&&scalar(cutoff,.5,30)&&
    (family.startsWith('nep')?scalar(angular,.5,cutoff):angular===undefined),
    '模型摘要、元素或截断范围无效。','Invalid model identity, elements or cutoff.');
  const id='local-'+sha256.slice(0,32),familyLabel={lj:'LJ',morse:'Morse'}[family];
  const prefix=familyLabel&&!title.toLowerCase().includes(familyLabel.toLowerCase())?familyLabel+' · ':'';
  const name=prefix+title+' · '+version+' · '+sha256.slice(0,8);
  return Object.freeze({id,name,title,family,version,reference,scope,elements:Object.freeze(elements.slice()),cutoff,
    ...(angular===undefined?{}:{angular}),sha256,bytes,tag:'local_'+family+'_'+sha256.slice(0,20),local:true});
}
export function restoreCustom(raw){
  const clean=describeCustom(raw,raw.sha256,raw.bytes);
  demand(clean.id===raw.id&&clean.name===raw.name&&clean.tag===raw.tag,
    '自定义势索引已改变，请重新导入。','The local model index changed. Import the original file again.');
  return clean;
}
