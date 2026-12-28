// Shared conventions for bounded, local output checks. Line numbers are 1-based.
// Only numerical results, fixed identifiers and provenance go into the DAT.
export const maxOutputBytes=24*1024*1024;
export function requireAudit(ok,zh,en,line,source='main') {
    if(!ok)throw Object.assign(new Error(en),{zh,line,source});
}
export function auditLines(text,source='main'){
    requireAudit(typeof text==='string'&&text.trim().length,'请先选择文件或粘贴输出。','Choose a file or paste output first.',null,source);
    requireAudit(text.length<=maxOutputBytes&&new TextEncoder().encode(text).length<=maxOutputBytes,
        '单个文件上限为 24 MiB，请截取完整的运行段。','Maximum 24 MiB per file. Select a complete run.',null,source);
    requireAudit(!/[\0\uFFFD]/.test(text),'需要 UTF-8 文本。','UTF-8 text is required.',null,source);
    const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/,500001);
    requireAudit(lines.length<=500000&&lines.every(s=>s.length<=65536),
        '最多 50 万行，每行上限 65536 字符。','Maximum 500,000 lines and 65,536 characters per line.',null,source);
    return lines;
}
export const words=s=>s.trim().split(/\s+/);
export const finite=Number.isFinite;
export function real(value){
    if(typeof value==='number')return finite(value)?value:null;
    if(typeof value!=='string'||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[dDeE][-+]?\d+)?$/.test(value))return null;
    const v=Number(value.replace(/[dD]/,'E'));
    return finite(v)?v:null;
}
export function integer(value,min=0){
    return /^\d+$/.test(value)&&Number.isSafeInteger(+value)&&+value>=min?+value:null;
}
export const components=['xx','yy','zz','xy','xz','yz'];
export const meanPressure=values=>(values[0]+values[1]+values[2])/3;
export const determinant=([[x,y,z],[a,b,c],[p,q,r]])=>x*(b*r-c*q)-y*(a*r-c*p)+z*(a*q-b*p);
export function atIndex(array,index,source='main'){
    const item=array[integer(index??0)];
    requireAudit(item,'所选运行段或帧不存在。','Selected run or frame is unavailable.',null,source);
    return item;
}
export function datTable(meta,columns,rows) {
    const cell=value=>{
        if(value==null||typeof value==='number'&&!finite(value))return 'NA';
        return String(value).replace(/[\t\r\n]+/g,' ');
    };
    return [...Object.entries(meta).map(([k,v])=>'# '+k+' = '+cell(v)),
        '# '+columns.join('\t'),...rows.map(row=>row.map(cell).join('\t'))].join('\n')+'\n';
}
