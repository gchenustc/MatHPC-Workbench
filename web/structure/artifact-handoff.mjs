// Local File objects only. Never accept RPC, server paths, scripts or arbitrary ZIP entries.
import {parseVasp} from './vasp.mjs';
import {scanLines} from './md-stream.mjs';
import {batchArchive} from './batch.mjs';

const MiB=1024*1024;
export const artifactRoutes=Object.freeze({
    'relax-static':Object.freeze({source:'CONTCAR',folder:'static',target:'POSCAR'}),
    'scf-dos':Object.freeze({source:'CHGCAR',folder:'dos',target:'CHGCAR'})
});
const plans=new WeakMap();
const real=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
function fail(code,zh,en){throw Object.assign(new Error(zh),{handoff:code,english:en});}
function gridError(){
    fail('grid','CHGCAR 网格或附加数据不完整、数值无效或格式暂不支持。','CHGCAR grid or auxiliary data is incomplete, invalid or unsupported.');
}
function geometryError(){
    fail('geometry','需要有效的 VASP 结构，含明确元素名、正整数计数和完整坐标。','Use a valid VASP structure with explicit element names, positive counts and complete coordinates.');
}
function checkName(name){
    // One portable directory component, never an absolute or relative user path.
    if(typeof name!=='string'||!/^[A-Za-z0-9_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff-]{0,47}$/.test(name)||
        /^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])$/i.test(name))
        fail('folder','目标仅限 ZIP 内一个文件夹，限 1–48 个汉字、字母、数字、下划线或连字符。','Use one ZIP folder name of 1–48 letters, Chinese characters, digits, underscores or hyphens.');
}
function checkFile(file,name){
    if(!file || file.name!==name || typeof file.arrayBuffer!=='function')
        fail('name','请选择本机文件 '+name+'。','Choose the local file named '+name+'.');
    const limit=name==='CHGCAR'?63:8;
    if(!Number.isSafeInteger(file.size)||file.size<1||file.size>MiB*limit)
        fail('size',name+' 不能为空或超过 '+limit+' MiB。',name+' must be nonempty and at most '+limit+' MiB.');
}
async function snapshot(file,name,signal){
    signal?.throwIfAborted();
    checkFile(file,name);
    let bytes;
    try {bytes=new Uint8Array(await file.arrayBuffer());}
    catch{fail('read','文件已更改或无法读取，请重新选择。','The file changed or could not be read. Select it again.');}
    if(file.size!==bytes.length)fail('read','读取的文件大小已变化，请重新选择。','File size changed. Select the file again.');
    signal?.throwIfAborted();
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const sha256=Array.from(hash,v=>v.toString(16).padStart(2,'0')).join('');
    signal?.throwIfAborted();
    return {bytes,meta:Object.freeze({name,size:bytes.length,sha256})};
}

// Validate the complete declared grids, without materializing density arrays or
// mixing augmentation records into density. Unknown formats fail closed.
async function inspect(bytes,charge,signal){
    let frame,remaining=0,atoms=0,readingPositions=false,grid,blocks=0,aux=0;
    const header=[];
    const consume=(line,at,end,number)=>{
        if(!frame){
            if(at>8*MiB || number>100100)geometryError();
            const clean=line.replace(/[!#].*$/,'').trim();
            if(number!==1 && !clean)return;
            header.push(line);
            if(header.length<7)return;
            if(header.length===7){
                const counts=clean.split(/\s+/);
                if(counts.length>256||!counts.every(v=>/^\d+$/.test(v)&&+v>0))geometryError();
                atoms=counts.reduce((sum,v)=>sum+Number(v),0);
                if(!Number.isSafeInteger(atoms)||atoms>100000)geometryError();
                remaining=atoms;
                return;
            }
            if(!readingPositions){
                if(/^s/i.test(clean))return;
                if(!/^[dck]/i.test(clean))geometryError();
                readingPositions=true;return;
            }
            if(--remaining)return;
            const text=charge?header.join('\n')+'\n':new TextDecoder('utf-8',{fatal:true}).decode(bytes);
            frame=parseVasp(text).getFrame(0);
            if(frame.atoms.length!==atoms||frame.atoms.some(a=>!a.element))geometryError();
            header.length=0;
            return;
        }
        if(!charge||!line.trim())return;
        const parts=line.trim().split(/\s+/);
        if(remaining){
            if(parts.length>remaining||parts.some(s=>!real.test(s)||!Number.isFinite(Number(s.replace(/[dD]/,'e')))))gridError();
            remaining-=parts.length;return;
        }
        const augmentation=/^augmentation\s+occupancies\s+(\d+)\s+(\d+)$/i.exec(line.trim());
        if(augmentation){
            if(!grid||+augmentation[1]!==aux+1||++aux>atoms)gridError();
            remaining=Number(augmentation[2]);
            if(!Number.isSafeInteger(remaining)||remaining>bytes.length)gridError();
            return;
        }
        if((aux && aux!==atoms)||parts.length!==3||parts.some(v=>!/^\d+$/.test(v)||+v<1||+v>50000))gridError();
        const shape=parts.map(Number);
        if(grid&&shape.some((n,i)=>n!==grid[i]))gridError();
        grid=shape;aux=0;
        remaining=shape.reduce((n,x)=>n*x,1);
        if(remaining>bytes.length||++blocks>4)gridError();
    };
    try{
        await scanLines(bytes.length,async (at,n)=>{
            if(at)await new Promise(resolve=>setTimeout(resolve,0));
            signal?.throwIfAborted();
            return bytes.subarray(at,at+n);
        },consume,undefined,65536);
    }catch(e){
        signal?.throwIfAborted();
        if(e.handoff)throw e;
        if(frame&&charge)gridError();
        geometryError();
    }
    if(!frame)geometryError();
    if(charge && (remaining||![1,2,4].includes(blocks)||(aux && aux!==atoms)))gridError();
    const groups=[];
    for(const atom of frame.atoms){
        const prior=groups.at(-1);
        if(prior && prior.type===atom.type && prior.element===atom.element)prior.count++;
        else groups.push({type:atom.type,element:atom.element,count:1});
    }
    return {frame,order:groups.map(g=>g.element+' × '+g.count).join(' · '),
        grid:grid?.join(' × '),blocks};
}

export async function previewArtifactHandoff({mapping,folder,source,reference,signal}){
    if(!Object.hasOwn(artifactRoutes,mapping))fail('route','请选择支持的交接流程。','Choose a supported handoff.');
    const route=artifactRoutes[mapping];
    folder??=route.folder;
    checkName(folder);
    checkFile(source,route.source);checkFile(reference,'POSCAR');
    const charge=mapping==='scf-dos';
    const ref=await snapshot(reference,'POSCAR',signal);
    const target=await inspect(ref.bytes,false,signal);
    const file=await snapshot(source,route.source,signal);
    const input=await inspect(file.bytes,charge,signal);
    if(input.order!==target.order)
        fail('order','元素顺序或数量不一致。来源：'+input.order+'；参照：'+target.order,
            'Species order or count differs. Source: '+input.order+'; reference: '+target.order);
    const differs=(v,w)=>v.some((n,i)=>!Number.isFinite(n)||!Number.isFinite(w[i])||Math.abs(n-w[i])>1e-5);
    if(charge && (input.frame.cell.some((v,i)=>differs(v,target.frame.cell[i]))||
        input.frame.atoms.some((a,i)=>differs(a.position,target.frame.atoms[i].position))))
        fail('mismatch','CHGCAR 晶胞或逐原子坐标与 DOS 的 POSCAR 不符。请核对同一构型及原子顺序。',
            'CHGCAR cell or atom coordinates differ from the DOS POSCAR. Check the structure and atom order.');
    signal?.throwIfAborted();
    const targetPath=folder+'/'+route.target;
    const summary=Object.freeze({mapping,source:file.meta,reference:ref.meta,targetPath,
        size:file.meta.size,sha256:file.meta.sha256,order:input.order,atoms:input.frame.atoms.length,
        ...(charge?{grid:input.grid,blocks:input.blocks}:{}),
        archiveName:'VASP-'+mapping+'-'+file.meta.sha256.slice(0,12)+'.zip'});
    plans.set(summary,{source,reference,busy:false});
    return summary;
}

// Bind confirmation to the exact immutable preview and re-read BOTH files.
// Nothing is saved on selection, mismatch, cancellation or an invalidated plan.
export async function exportArtifactHandoff(preview,{confirmed,saveZip,signal}={}){
    const plan=plans.get(preview);
    if(!plan||plan.busy||confirmed!==true||typeof saveZip!=='function')
        fail('confirm','请完成核对并明确确认后再另存。','Review and explicitly confirm the preview before saving.');
    plan.busy=true;
    try{
        const ref=await snapshot(plan.reference,'POSCAR',signal);
        const file=await snapshot(plan.source,preview.source.name,signal);
        if(ref.meta.sha256!==preview.reference.sha256 || file.meta.sha256!==preview.source.sha256){
            plans.delete(preview);
            fail('changed','文件与预览不再相同，请重新核对。','A file changed after preview. Review the files again.');
        }
        const manifest={schema:'mathpc-vasp-handoff/1',...preview};
        const zip=batchArchive([{name:preview.targetPath,bytes:file.bytes},
            {name:'handoff.json',text:JSON.stringify(manifest,null,2)+'\n'}]);
        signal?.throwIfAborted();
        const result=await saveZip(preview.archiveName,zip);
        if(result?.error)throw Error(result.error);
        if(!result?.cancelled)plans.delete(preview);
        return result;
    }finally{plan.busy=false;}
}
