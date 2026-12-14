// Three-dimensional engineering-strain stiffness. Normalize both axes,
// including the mixed terms, before interpreting C44, C55 and C66.
import {lines,number,fail,numberPattern} from './spectra-core.mjs';
import {textLines} from './spectra-text.mjs';
import {elasticProperties} from './elastic-tensor.mjs';
import {latticeTracker,resolveElasticCell} from './elastic-lattice.mjs';

export const voigtOrder=['XX','YY','ZZ','YZ','XZ','XY'];
const vaspOrder=['XX','YY','ZZ','XY','YZ','XZ'];
function direction(label){
    const s=label.toUpperCase();
    if(!/^[XYZ]{2}$/.test(s))return;
    return voigtOrder.find(v=>v===s||v===s[1]+s[0]);
}
function checkOrder(tokens,line){
    const order=tokens.map(direction);
    if(order.length!==6||order.includes(undefined)||new Set(order).size!==6)fail('elasticOrder',line);
    return order;
}
function normalize(block,cols,rows,unit){
    const factor=unit==='GPa'?1:unit==='kbar'?0.1:0;
    if(!factor)fail('elasticUnit',block.line);
    const matrix=voigtOrder.map(u=>voigtOrder.map(v=>rows.get(u)[cols.indexOf(v)]*factor));
    return {...block,unit,columns:cols,rows:[...rows.keys()],matrix};
}
function rowOf(tokens,line){
    if(tokens.length!==6)fail('elasticRow',line);
    return tokens.map(x=>number(x,line));
}

// Keep the sequence, including bad final blocks. A restart or a partial
// write must never make a result from an older run look like a new one.
export async function outcarElastic(records){
    const blocks=[];
    let active,cols,rows,run=0,start=1,ionic=0,lattice=latticeTracker();
    const broken=(problem='elasticRow',detail=active.line)=>{
        blocks.push({...active,problem,detail:String(detail)});active=null;
    };
    for await(const {s,line} of records){
        if(/^vasp\.\d+(?:\.\d+)+\b/i.test(s)){
            if(active)broken();
            run++;start=line;lattice=latticeTracker();continue;
        }
        lattice.feed(s,line);
        const head=/^(?:(TOTAL|SYMMETRIZED)\s+)?ELASTIC\s+MODULI\b(.*)$/i.exec(s);
        if(head){
            if(active)broken();
            if(/CONTR.*IONIC\s+RELAXATION/i.test(head[2])){ionic++;continue;}
            if(blocks.length>=1000)fail('elasticLimit');
            if(!run)run=1;
            active={kind:head[1]?.toLowerCase()||'raw',line,run};
            if(lattice.current())active.lattice=lattice.current();
            cols=null;rows=new Map();
            const match=/^\s*\(\s*(kbar|gpa)\s*\)\s*$/i.exec(head[2]);
            if(!match)broken('elasticUnit');
            else active.unit=match[1].toLowerCase()==='gpa'?'GPa':'kbar';
            continue;
        }
        if(!active)continue;
        if(line-active.line>18){broken();continue;}
        if(/^-{3,}$/.test(s))continue;
        try{
            const tokens=s.split(/\s+/);
            if(!cols){
                if(/^direction$/i.test(tokens[0]))tokens.shift();
                cols=checkOrder(tokens,line);
            }else{
                const label=direction(tokens.shift());
                if(!label||rows.has(label))fail('elasticOrder',line);
                rows.set(label,rowOf(tokens,line));
                if(rows.size===6){
                    blocks.push(normalize(active,cols,rows,active.unit));active=null;
                }
            }
        }catch(e){
            if(!e.problem)throw e;
            broken(e.problem,e.detail);
        }
    }
    if(active)broken();
    if(!blocks.length)fail('elasticMissing');
    if(blocks.at(-1).run!==run)blocks.push({kind:'missing',line:start,run,problem:'elasticMissing'});
    // The final block in VASP is normally TOTAL. Never jump backwards
    // across a later clamped-ion table when a concatenated run lacks a banner.
    return {blocks,selected:blocks.length-1,ionic};
}

export function matrixElastic(text,{unit,order}){
    let cols=order==='voigt'?voigtOrder:order==='vasp'?vaspOrder:null;
    const rows=new Map();
    let line,header=false,labeled,comment=false;
    for(const record of lines(text)){
        const s=record.s;
        if(!rows.size){
            const units=s.match(/\b(?:[GMkT]?Pa|k?bars?|N\s*\/\s*m|eV\s*\/\s*(?:Å|A|ang(?:strom)?)(?:\^?3|³)?)\b/gi)||[];
            if(units.some(u=>u.toLowerCase()!==unit?.toLowerCase()))fail('elasticUnit',record.line);
            if(/^[#!]/.test(s)){
                // Some files use a comment for the only shear-order header.
                const labels=s.match(/\b[XYZ]{2}\b/ig)||[];
                if(labels.length>=3){
                    const order=checkOrder(labels,record.line);
                    if(header&&order.join()!==cols.join())fail('elasticOrder',record.line);
                    cols=order;header=true;
                }
            }
        }
        const body=s.split(/[#!]/,1)[0].trim();
        if(!body)continue;
        const tokens=body.split(/[\s,，]+/);
        if(!rows.size){
            const parts=/^direction$/i.test(tokens[0])?tokens.slice(1):tokens;
            if(parts.length&&parts.every(direction)){
                const order=checkOrder(parts,record.line);
                if(header&&order.join()!==cols.join())fail('elasticOrder',record.line);
                cols=order;header=true;continue;
            }
            if(!comment&&!header&&!tokens.some(x=>numberPattern.test(x))&&!parts.some(direction)&&/^[\p{L}]/u.test(body)){
                // ELASTIC_TENSOR.in may start with a nonnumeric title.
                comment=true;continue;
            }
        }
        if(!cols||rows.size>=6)fail('elasticRow',record.line);
        line??=record.line;
        const label=direction(tokens[0]);
        if(labeled===undefined)labeled=!!label;
        if(labeled!==!!label)fail('elasticOrder',record.line);
        if(label)tokens.shift();
        const axis=label||cols[rows.size];
        if(rows.has(axis))fail('elasticOrder',record.line);
        rows.set(axis,rowOf(tokens,record.line));
    }
    if(rows.size!==6)fail('elasticRow',line);
    return normalize({kind:'matrix',run:1,line},cols,rows,unit);
}

export async function nativeElastic(p,io){
    const {elasticSource:mode,elasticUnit:unit,elasticOrder:order}=p;
    const elasticFile=mode==='outcar'?p.elasticOutcar:p.elasticMatrix;
    let result;
    if(mode==='outcar'){
        const bytes=await io.bytes(elasticFile,256);
        result=await outcarElastic(textLines(bytes,{limit:768*1048576,
            progress:(_,f)=>io.progress(f,elasticFile)}));
    }else{
        if(mode!=='matrix'&&mode!=='paste')fail('selectFile');
        const text=mode==='matrix'?await io.text(elasticFile,1):p.stiffness;
        result={blocks:[matrixElastic(text,{unit,order})],selected:0,ionic:0};
    }
    let chosen;
    if(p.elasticCell){
        chosen={source:p.elasticCell};
        try{
            const {parseVasp}=await import('./vasp.mjs');
            const text=await io.text(p.elasticCell,8);
            chosen.vectors=parseVasp(text,/^CONTCAR/i.test(p.elasticCell)?'contcar':'poscar').getFrame(0).cell;
        }catch(e){
            // This input is optional: bad cell data block crystal directions,
            // not Cartesian analysis. Never substitute a different cell.
            if(e.name==='AbortError')throw e;
        }
    }
    for(const block of result.blocks)if(block.matrix){
        block.directionCell=resolveElasticCell(block,chosen);
        try{block.result=elasticProperties(block.matrix);}
        catch(e){if(!e.problem)throw e;block.problem=e.problem;block.detail=e.detail;}
    }
    return {type:'elastic',source:mode==='paste'?'Cᵢⱼ 6 × 6':elasticFile,...result};
}
