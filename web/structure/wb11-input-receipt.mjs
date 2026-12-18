// Opt-in local receipt; recognized content does not establish common provenance.
const format='mathpc-run-receipt',schema=1;
const engines=new Set(['cp2k','vasp','lammps']);
const idPattern=/^[0-9a-f]{32}$/;
const keys=['format','schema','engine','runId','inputs','requirements','outputs'];
const unsafe=/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
const req=/^[A-Za-z0-9_.-]{1,128}$/;
const unique=items=>[...new Set(items)].slice(0,128);
export const runReceiptLimit=65536;
export function logicalPath(value,pattern=false){
    if(typeof value!=='string'||!value||value.length>256||unsafe.test(value))return '';
    const plain=pattern?value.replaceAll('<band>','0'):value;
    if(/[:"<>|\\]/.test(plain)||!pattern&&/[*?]/.test(plain))return '';
    const parts=plain.split('/');
    return parts.length<=8&&parts.every(p=>p&&p.length<=128&&p===p.trim()&&p!=='.'&&p!=='..'&&!p.endsWith('.')&&
        !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(p))?value:'';
}
export function runReceipt(engine,summary,runId){
    if(!engines.has(engine)||!idPattern.test(runId??'')||!summary?.generated?.rows?.length)return null;
    const literals=key=>(summary[key]?.rows||[]).filter(row=>row.literal).map(row=>row.title);
    const inputs=unique(literals('generated').map(x=>logicalPath(x)).filter(Boolean));
    if(!inputs.length)return null;
    // CP2K dependency values may be private paths. Only keep a safe name
    // or the requirement key, never the value following a colon.
    const requirements=unique(literals('required').map(x=>
        /^[A-Za-z][A-Za-z0-9_-]{0,48}(?=:)/.exec(x)?.[0]||req.test(x)&&logicalPath(x)||'').filter(Boolean));
    const outputs=unique([...(engine==='cp2k'?['STDOUT']:[]),...literals('expected').map(x=>logicalPath(x,true)).filter(Boolean)]);
    return {format,schema,engine,runId,inputs,requirements,outputs};
}
export function parseRunReceipt(text){
    if(typeof text!=='string'||text.length>runReceiptLimit||new TextEncoder().encode(text).length>runReceiptLimit)return null;
    try{
        const item=JSON.parse(text);
        if(!item||Array.isArray(item)||keys.length!==Object.keys(item).length||!keys.every(k=>Object.hasOwn(item,k))||
            item.format!==format||item.schema!==schema||!engines.has(item.engine)||!idPattern.test(item.runId??''))return null;
        if(!['inputs','requirements','outputs'].every(key=>{
            const v=item[key];
            return Array.isArray(v)&&v.length<=128&&new Set(v).size===v.length&&
                v.every(x=>logicalPath(x,key==='outputs')&&(key!=='requirements'||req.test(x)));
        })||!item.inputs.length)return null;
        return item;
    }catch{return null;}
}
function matchesPattern(pattern,name){
    // Match this small glob in bounded time. Receipt patterns are user data,
    // not a regular-expression program.
    if(!/[*?]|<band>/.test(pattern))return pattern.toLowerCase()===name.toLowerCase();
    const values=Array.from(name.toLowerCase());
    const tokens=pattern.toLowerCase().split(/(<band>)/).flatMap(p=>p==='<band>'?[p]:[...p]);
    let previous=new Uint8Array(values.length+1);previous[0]=1;
    for(const token of tokens){
        const next=new Uint8Array(values.length+1);
        if(token==='*')next[0]=previous[0];
        for(let i=1;i<=values.length;i++){
            const c=values[i-1];
            next[i]=token==='*'?previous[i]||c!=='/'&&next[i-1]:
                token==='<band>'?/[0-9]/.test(c)&&(previous[i-1]||next[i-1]):
                previous[i-1]&&(c===token||token==='?'&&c!=='/');
        }
        previous=next;
    }
    return Boolean(previous[values.length]);
}
export function identifyObservedOutput(head='',tail=head,{name='',sampleComplete=false}={}){
    if(!head||typeof head!=='string'||typeof tail!=='string')return null;
    const first=head.slice(0,262144),last=tail.slice(-262144),stem=name.split('/').at(-1);
    if(/^\s*vasp\.\d|^\s*FREE ENERGIE OF THE ION-ELECTRON SYSTEM|^\s*POSITION\s+TOTAL-FORCE/m.test(first))
        return {engine:'vasp',role:'log',kind:'vasp',ended:/^\s*Voluntary context switches\s*:/im.test(last)};
    if(/^\s*(?:CP2K\|\s+version string|GLOBAL\|\s+Run type|ENERGY\|\s+Total FORCE_EVAL|MD\|\s+Potential energy)/im.test(first))
        return {engine:'cp2k',role:'log',kind:'cp2k',ended:/^\s*\*+\s+PROGRAM ENDED AT/im.test(last)};
    if(/^\s*LAMMPS\s*\([^)]+\)/m.test(first) || /^\s*Step\s+[\w/ ]*(?:PotEng|TotEng|Press)[\w/ ]*$/m.test(first)&&/^\s*\d+\s+[+-]?\d/m.test(first))
        return {engine:'lammps',role:'log',kind:'lammps',ended:/^\s*Total wall time:\s+\d+:\d+:\d+/m.test(last)};
    if(/\.pdos$/i.test(stem)&&(/^#\s*Projected DOS for /im.test(first)||/^#\s*MO\s+Energy\s*\[a\.u\.\]\s+Occupation\s+Total/im.test(first))&&
        /^\s*\d+\s+[+-]?[\d.]+(?:[EeDd][+-]?\d+)?\s+[+-]?[\d.]+(?:[EeDd][+-]?\d+)?\s+[+-]?[\d.]+/m.test(first)){
        const grouped=/^#\s*Projected DOS for (?:list|atom group)\b/im.test(first)||/-list\d+[._-]/i.test(stem);
        return {engine:'cp2k',role:grouped?'ldos':'pdos',kind:'cp2k',ended:null};
    }
    if(/\.ener$/i.test(stem)&&/^#\s*Step\b[^\r\n]*\bTime\b[^\r\n]*\bPot\./im.test(first) &&
        /^\s*\d+\s+[+-]?\d[^\r\n]*$/m.test(first))return {engine:'cp2k',role:'ener',kind:'cp2k',ended:null};
    if(/^DOSCAR$/i.test(stem)){
        const lines=first.split(/\r?\n/),nums=text=>text?.trim().split(/\s+/).map(Number);
        const a=nums(lines[0]),b=nums(lines[5]),point=nums(lines[6]);
        if(a?.length>=4&&Number.isInteger(a[0])&&a[0]>0&&b?.length>=5&&b.every(Number.isFinite)&&
            Number.isInteger(b[2])&&b[2]>0&&point?.length>=3&&point.every(Number.isFinite))
            return {engine:'vasp',role:'dos',kind:'electronic',ended:sampleComplete?lines.slice(6).filter(x=>x.trim()).length>=b[2]:null};
    }
    if(/^ITEM: TIMESTEP\r?\n\s*\d+\r?\nITEM: NUMBER OF ATOMS\r?\n\s*\d+\r?\nITEM: BOX BOUNDS\b[\s\S]*?^ITEM: ATOMS\b/im.test(first))
        return {engine:'lammps',role:'dump',kind:'structure',ended:null};
    return null;
}
function roleFor(engine,name){
    if(name==='STDOUT'&&engine==='cp2k'||/(?:^|\/)OUTCAR$|(?:^|\/)log\.lammps(?:$|[._-])|\.log$/i.test(name))return 'log';
    if(/list.*\.pdos$/i.test(name))return 'ldos';
    if(/\.pdos$/i.test(name))return 'pdos';
    if(/\.ener$/i.test(name))return 'ener';
    if(/(?:^|\/)DOSCAR$/i.test(name))return 'dos';
    if(/\.(?:lammpstrj|dump)$/i.test(name))return 'dump';
    return '';
}
export function plannedOutputCandidate(receipt,name){
    return receipt?.outputs?.some(x=>x==='STDOUT'?/\.(?:out|log|txt)$/i.test(name):matchesPattern(x,name))??false;
}
export function assessRunReceipt(receipt,files,{complete=true}={}){
    if(!receipt||!Array.isArray(files))return [];
    const sources=files.slice(0,256).map(source=>{
        const name=logicalPath(source?.name);
        const kind=identifyObservedOutput(source?.head,source?.tail,{name,sampleComplete:source?.sampleComplete});
        const marker=/^[#!]\s*MATHPC-RUN-ID:\s*([0-9a-f]{32})\s*$/gmi;
        const markers=[...new Set([...String(source?.head??'').slice(0,262144).matchAll(marker)].map(m=>m[1].toLowerCase()))];
        return {name,kind,markers,source};
    }).filter(row=>row.name);
    return receipt.outputs.flatMap(name=>{
        const role=roleFor(receipt.engine,name);
        const fits=sources.filter(s=>matchesPattern(name,s.name)||name==='STDOUT'&&s.kind?.engine==='cp2k'&&s.kind.role==='log');
        if(!fits.length)return {name,status:complete?'missing':'notInspected'};
        if(fits.length>1&&(!/[*?]|<band>/.test(name)||new Set(fits.map(s=>s.name.toLowerCase())).size!==fits.length))return {name,status:'ambiguous'};
        return fits.map(({kind,markers,source})=>{
            if(source.unreadable)return {name,status:'notInspected'};
            if(!kind||!role||kind.engine!==receipt.engine||(kind.role!==role&&!(role==='pdos'&&kind.role==='ldos')))return {name,status:'unrecognized'};
            if(markers.length&&(markers.length!==1||markers[0]!==receipt.runId))return {name,status:'conflict'};
            return {name,status:kind.ended===false?'incomplete':'recognized',origin:markers.length?'declared':'unknown',kind:kind.kind,source};
        });
    });
}
