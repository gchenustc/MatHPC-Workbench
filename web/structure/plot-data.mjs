import {plotPalette} from './publication-plot.mjs';

const numeric=/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const toNumber=s=>numeric.test(s) ? Number(s.replace(/[dD]/,'e')) : NaN;
const empty=s=>/^(?:|N\/A|NaN|NA|[-—]|\.)$/i.test(s);
function separator(s){
    let quoted=false,comma=false;
    for(const ch of s){
        if(ch==='"')quoted=!quoted;
        if(!quoted && ch==='\t')return '\t';
        if(!quoted && ch===',')comma=true;
    }
    return comma?',':null;
}
// Quoted delimiters and escaped quotes are part of a label. A malformed
// quoted record is rejected on its own line rather than shifting the columns.
function fields(s,delimiter,line){
    if(!delimiter)s=s.trim();
    if(!s.includes('"'))return s.split(delimiter || /\s+/,26).map(part=>part.trim());
    const split=c=>delimiter?c===delimiter:/\s/.test(c);
    let cursor=0;
    const row=[];
    do{
        if(row.length===25)throw Error('line:'+line);
        while(cursor<s.length && !split(s[cursor]) && /\s/.test(s[cursor]))cursor++;
        let part='';
        if(s[cursor]==='"'){
            cursor++;
            let from=cursor;
            for(;;){
                const end=s.indexOf('"',from);
                if(end<0)throw Error('line:'+line);
                part+=s.slice(from,end);
                cursor=end+1;
                if(s[cursor]!=='"')break;
                part+='"';from=++cursor;
            }
            while(cursor<s.length && !split(s[cursor]) && /\s/.test(s[cursor]))cursor++;
            if(cursor<s.length && !split(s[cursor]))throw Error('line:'+line);
        }else{
            const start=cursor;
            while(cursor<s.length && !split(s[cursor])){
                if(s[cursor]==='"')throw Error('line:'+line);
                cursor++;
            }
            part=s.slice(start,cursor);
        }
        row.push(part.trim());
        if(cursor>=s.length)break;
        cursor++;
        if(!delimiter)while(cursor<s.length && split(s[cursor]))cursor++;
    }while(cursor<=s.length);
    return row;
}

// Strict numeric tables only. Empty cells and blank lines interrupt, never interpolate.
export function importPlotTable(text,name='data',offset=0) {
    if (text.length>12*1024*1024) throw Error('fileSize');
    let header,delimiter,width,labels,previous,direction=0,breakLine=false;
    const x=[],columns=[],gaps=[];
    let line=0;
    for (const raw of text.replace(/^\ufeff/,'').split(/\r\n|\r|\n/)) {
        line++;
        if (!raw.trim()) {if (x.length) breakLine=true;continue;}
        if (/^\s*[#%]/.test(raw)) {
            if (!x.length) header=raw.replace(/^\s*[#%]\s*(?:columns?\s*:\s*)?/i,'').trim();
            continue;
        }
        if(!width)delimiter=separator(raw);
        const row=fields(raw,delimiter,line);
        if (!width) {
            width=row.length;
            if (width<2 || width>25) throw Error('columns');
            columns.push(...Array.from({length:width-1},()=>[]));
            if ((!row[0] || !numeric.test(row[0]) && !empty(row[0])) &&
                row.slice(1).some(s=>!empty(s)) && row.slice(1).every(s=>!numeric.test(s))) {labels=row;continue;}
            if (header) {
                try {
                    const names=fields(header,delimiter,line);
                    if(names.length===width)labels=names;
                } catch { /* An unrelated free-text comment is not a column header. */ }
            }
        }
        const value=toNumber(row[0]);
        if (row.length!==width || !Number.isFinite(value)) throw Error('line:'+line);
        if (previous!=null && !direction) direction=Math.sign(value-previous);
        x.push(value);gaps.push(breakLine || direction*(value-previous)<0 ? 1 : 0);
        previous=value;breakLine=false;
        for (let j=1;j<width;j++) {
            const n=toNumber(row[j]);
            if (!Number.isFinite(n) && !empty(row[j])) throw Error('line:'+line);
            columns[j-1].push(n);
        }
    }
    if (!x.length || columns.some(col=>!col.some(Number.isFinite))) throw Error('empty');
    const coords=Float64Array.from(x),breaks=Uint8Array.from(gaps);
    return columns.map((col,i)=>({xLabel:(labels?.[0] || 'X').slice(0,180),label:(labels?.[i+1] || name+(columns.length>1 ? ' '+(i+1) : '')).slice(0,180),
        x:coords,gaps:breaks,y:Float64Array.from(col),color:plotPalette[(offset+i)%plotPalette.length],imported:true}));
}

export function tabularCurve(rows,axis,value,options={}) {
    const x=new Float64Array(rows.length),y=new Float64Array(rows.length),gaps=new Uint8Array(rows.length);
    let i=0;
    for (const row of rows) {
        const a=axis(row,i),b=value(row,i);
        x[i]=Number.isFinite(a) ? a : NaN;y[i]=Number.isFinite(b) ? b : NaN;
        gaps[i]=i>0 && (row.breakBefore || a<x[i-1] || options.breakEqual && a===x[i-1]) ? 1 : 0;
        i++;
    }
    return {x,y,gaps,label:options.label,color:options.color};
}
