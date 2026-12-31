import {plotPalette} from './publication-plot.mjs';
import {indexInterval,previousTurnSample} from './plot-interval.mjs';
import {compactColumn,declaredUnit,distinguishColumns} from './plot-column-labels.mjs';
import {engineTableSchema,engineRow,finishEngineTable,pressureTableSchema,thermoTableSchema} from './plot-engine-tables.mjs';

const numeric=/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/;
const toNumber=s=>numeric.test(s)?Number(s.includes('D')||s.includes('d')?s.replace(/[dD]/,'e'):s):NaN;
// Only test the mantissa: 0D-500 is a true zero and 5e-324 is representable.
const underflow=(token,n)=>n===0&&/^[+-]?[0.]*[1-9]/.test(token);
const empty=s=>/^(?:|N\/A|NaN|NA|[-—]|\.)$/i.test(s);
function fieldError(kind,line,index,from,to=from){
    const issue=Error('line:'+line);
    const detail={kind,line,column:index+1};
    if(kind==='underflow'||kind==='overflow')issue.numericRange=detail;
    else issue.fieldIssue=detail;
    if(from!==undefined)issue.selection=[from,to];
    return issue;
}
function widthError(line,expected,actual,at){
    const issue=Error('line:'+line);
    // split() stops after one excess field, so only a short count is exact.
    issue.widthIssue=actual<expected?{expected,actual}:{expected};
    issue.selection=[at,at];
    return issue;
}
function valueError(kind,line,index,raw,start,delimiter,literal){
    const issue=fieldError(kind,line,index);
    // Replay only the failed line. CP2K mode labels use literal quotes in TSV.
    if(literal){
        let from=0;
        for(let i=0;i<index;i++)from=raw.indexOf('\t',from)+1;
        const end=raw.indexOf('\t',from),part=raw.slice(from,end<0?undefined:end);
        const at=start+from+part.length-part.trimStart().length;
        issue.selection=[at,at+part.trim().length];
    }else{
        const target={index};
        fields(raw,delimiter,line,Infinity,start,target);
        issue.selection=target.selection;
    }
    return issue;
}
export function blockMidpoint(first,last){
    const sum=first+last;
    return Number.isFinite(sum)?sum/2:first/2+last/2;
}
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
function fields(s,delimiter,line,limit=25,offset=0,target){
    if(!target&&!s.includes('"')){
        if(!delimiter)s=s.trim();
        const row=s.split(delimiter || /\s+/,limit+1);
        if(delimiter)for(let i=0;i<row.length;i++)row[i]=row[i].trim();
        return row;
    }
    if(!delimiter){
        offset+=s.length-s.trimStart().length;
        s=s.trim();
    }
    const split=c=>delimiter?c===delimiter:/\s/.test(c);
    let cursor=0,boundary=0;
    const row=[];
    do{
        if(row.length===limit)throw widthError(line,limit,limit+1,offset+boundary);
        while(cursor<s.length && !split(s[cursor]) && /\s/.test(s[cursor]))cursor++;
        let part='',first=cursor,last;
        if(s[cursor]==='"'){
            first=++cursor;
            let from=cursor;
            for(;;){
                const end=s.indexOf('"',from);
                if(end<0)throw fieldError('unclosed',line,row.length,offset+s.length);
                part+=s.slice(from,end);
                cursor=end+1;
                if(s[cursor]!=='"')break;
                part+='"';from=++cursor;
            }
            last=cursor-1;
            while(cursor<s.length && !split(s[cursor]) && /\s/.test(s[cursor]))cursor++;
            if(cursor<s.length && !split(s[cursor]))throw fieldError('quote',line,row.length,offset+cursor,offset+cursor+(s.codePointAt(cursor)>0xffff?2:1));
        }else{
            while(cursor<s.length && !split(s[cursor])){
                if(s[cursor]==='"')throw fieldError('quote',line,row.length,offset+cursor,offset+cursor+1);
                cursor++;
            }
            last=cursor;
            part=s.slice(first,last);
        }
        if(target?.index===row.length){
            const raw=s.slice(first,last);
            const at=offset+first+raw.length-raw.trimStart().length;
            target.selection=[at,at+raw.trim().length];
            return;
        }
        row.push(part.trim());
        if(cursor>=s.length)break;
        boundary=cursor;
        cursor++;
        if(!delimiter)while(cursor<s.length && split(s[cursor]))cursor++;
    }while(cursor<=s.length);
    return row;
}

// Only match known exports by their ordered header. A user column named "step"
// or "record" on its own carries no special meaning.
function columnRoles(labels,counts,rows,flag){
    const starts=(...keys)=>keys.every((key,i)=>key instanceof RegExp?key.test(labels[i]):labels[i]===key);
    let xIndex=0,signals,optional=false,packageData=false,diagnostic;
    if(starts('record_index','source_line')&&labels.length>2){
        const steps=labels.flatMap((s,i)=>i>=2&&/^step$/i.test(s)&&counts[i]===rows?[i]:[]);
        if(steps.length===1&&labels.some((_,i)=>i>=2&&i!==steps[0]&&i!==flag&&counts[i]))xIndex=steps[0];
        signals=labels.map((_,i)=>i).slice(2);
        optional=true;
    }else if(starts('step','value','segment','record','break_before')){
        signals=[1];
    }else if(starts('sample',/^x\[.*\]$/,'value','trailing_mean','drift_fit','break_before')){
        if(counts[1]===rows)xIndex=1;
        signals=[2,3,4];optional=true;diagnostic='raw';
    }else if(starts('first_sample','last_sample','first_x','last_x','block_mean','break_before')){
        if(counts[2]===rows)xIndex=2;
        signals=[4];optional=true;diagnostic='blocks';
    }else if(starts('lag_samples',/^lag\[.*\]$/,'autocorrelation')){
        if(counts[1]===rows)xIndex=1;
        signals=[2];optional=true;diagnostic='acf';
    }else if(starts('x','y','break_before')){
        signals=[1];optional=true;packageData=true;
    }
    const axes=[],skipped=[],primary=[],other=[];
    for(let i=0;i<labels.length;i++){
        if(i===flag)continue;
        if(counts[i]===rows||(packageData&&i===0&&counts[i]>0))axes.push(i);
        if(!counts[i]){
            if(!optional)throw Object.assign(Error('empty'),{emptyColumn:i+1});
            skipped.push(labels[i]);continue;
        }
        if(i!==xIndex)(!signals||signals.includes(i)?primary:other).push(i);
    }
    if(!primary.length||!axes.includes(xIndex))throw Error('empty');
    return {axes,xIndex,skipped,primary,other,diagnostic};
}

// Keep original column numbers and the two endpoint columns. A block mean
// belongs at the same midpoint used by MD diagnostics, not at its first row.
function mdColumns(table,axisUnit,valueUnit,rows){
    const {diagnostic,units,primary,axes,columns,names}=table;
    if(!diagnostic||!axisUnit)return;
    if(diagnostic!=='acf'&&valueUnit)for(const i of primary)units[i]||=valueUnit;
    if(diagnostic!=='blocks'){
        units[1]||=axisUnit;
        return;
    }
    units[2]||=axisUnit;units[3]||=axisUnit;
    if(!axes.includes(2)||!axes.includes(3)||units[2]!==units[3]||names.includes('block_center'))return;
    const middle=new Float64Array(rows);
    for(let i=0;i<rows;i++)middle[i]=blockMidpoint(columns[2][i],columns[3][i]);
    table.centerIndex=table.xIndex=columns.length;
    axes.unshift(table.centerIndex);
    table.other.push(2);table.other.sort((a,b)=>a-b);
    columns.push(middle);names.push('block_center');units.push(units[2]);
}

function commentFields(comment,delimiter,width){
    if(comment){
        // A tab can stand for a missing unit, including in the first or
        // last column. Only treat it as padding if the field count demands it.
        for(const candidate of new Set([comment,comment.trim()])){
            try{
                const parts=fields(candidate,delimiter,0,width);
                if(parts.length===width)return parts;
            }catch{ /* A free-text comment need not be a valid table header. */ }
        }
    }
}

// Explicit column/unit lists can come from a different tool than the data.
// Infer their separator independently. Retain the original position so a
// pasted declaration can be corrected without replacing the data below it.
function declaredFields(comment,kind,width,bodyLine){
    if(!comment)return;
    const {text,line,start,singular}=comment;
    let syntax;
    for(const raw of new Set([text,text.trim()])){
        const delimiter=separator(raw);
        const offset=raw===text?start:start+text.length-text.trimStart().length;
        try{
            const values=fields(raw,delimiter,line,width,offset);
            if(values.length===width)return {values,raw,delimiter,offset,line};
        }catch(e){
            if(e.fieldIssue)syntax??=e;
        }
    }
    if(syntax)throw syntax;
    // A single "# unit: eV" is a general note, not a unit for every column.
    if(singular&&!separator(text.trim()))return;
    const from=start+text.length-text.trimStart().length;
    throw Object.assign(Error('line:'+line),{commentIssue:{kind,expected:width,bodyLine},
        selection:[from,from+text.trim().length]});
}

function checkLabels(row,declared,line,kind){
    const {values,raw,offset,delimiter}=declared;
    for(let i=0;i<row.length;i++){
        // A header in the body may fill blanks. Two explicit declarations
        // must agree on every column, including the placement of blanks.
        if(!kind&&!row[i])row[i]=values[i];
        else if((kind||values[i])&&row[i]!==values[i]){
            const issue=valueError(kind==='units'?'unitConflict':'headerConflict',declared.line,i,raw,offset,delimiter,false);
            issue.fieldIssue.headerLine=line;
            throw issue;
        }
    }
}

function declaration(raw,start,line){
    const prefix=/^\s*[#%]\s*(columns?|units?)\s*:/i.exec(raw);
    if(!prefix)return;
    const at=prefix[0].length;
    return {text:raw.slice(at),start:start+at,line,kind:/^c/i.test(prefix[1])?'columns':'units',singular:!/s$/i.test(prefix[1])};
}

function parseDeclarations(text,latest,width,line){
    if(!latest)return;
    const {kind}=latest;
    if(!latest.repeated)return declaredFields(latest,kind,width,line);
    // Only replay repeated declarations once the first record gives us
    // the width. Keep constant space even for long streams of comments.
    let first,start=0;
    const end=/\r\n?|\n/g;
    for(let n=1;n<=latest.line;n++){
        const match=end.exec(text),item=declaration(text.slice(start,match.index),start,n);
        start=end.lastIndex;
        if(item?.kind!==kind)continue;
        const next=declaredFields(item,kind,width,line);
        if(first&&next)checkLabels(first.values,next,first.line,kind);
        first??=next;
    }
    return first;
}

// Numeric headings often label a pressure or temperature series. A broken
// first data record must never be silently discarded just because its X
// coordinate happens to contain text.
const axisHeading=/^(?:x|t|r|q|k|time|step|frame|sample|index|distance|radius|energy|temperature|pressure|volume|frequency|wavelength|angle|strain|displacement|时间|步号|帧号|序号|距离|半径|能量|温度|压力|体积|频率|波长|角度|应变|位移)(?:\s*(?:\([^()]{1,32}\)|\[[^\[\]]{1,32}\]|_(?:fs|ps|ns|k|gpa|ev|thz|nm|ang)))?$/iu;
function columnHeader(row,line,declared,headerLine,hasBody){
    const [first,...labels]=row;
    if(numeric.test(first)||first&&empty(first)||!labels.some(s=>!empty(s)))return false;
    if(!labels.some(s=>numeric.test(s)))return true;
    const special=/^[+-]?(?:inf(?:inity)?|nan)$/i;
    if(!hasBody||declared!==undefined||row.length>25||!first||first.length>180||
        !/^\p{L}/u.test(first)||special.test(first)||
        labels.some(s=>empty(s)||special.test(s)||s.length>180||numeric.test(s)&&!Number.isFinite(toNumber(s))))return false;
    if(axisHeading.test(first)||headerLine===line)return true;
    const error=Error('line:'+line);
    error.headerCandidate={line,names:row};
    throw error;
}

const intervalTitle='# MatHPC | X interval | raw finite pairs | inclusive bounds';
const intervalColumns='x\ty\tbreak_before\tsample\trun';
const intervalKey=/\b(?:lower|upper|axis|runs|selected|count)\s*=/i;
const turnPrefix='# turn_before_sample=';
const positiveId=s=>/^[1-9]\d{0,15}$/.test(s)&&Number.isSafeInteger(+s)?+s:0;

// Only an all-runs export can distinguish measured turns from hard breaks.
// Never infer permission from the shape of an old DAT or from column names.
function intervalTurns(text){
    const meta=/^# lower=(\S+) upper=(\S+) axis=(?:left|right) runs=([1-9]\d*) selected=all(?:\r\n?|\n)# count=([1-9]\d*) ([^\r\n]*)/.exec(text);
    if(!text.includes(turnPrefix))return;
    const lo=meta&&toNumber(meta[1]),hi=meta&&toNumber(meta[2]);
    const runs=meta&&positiveId(meta[3]),count=meta&&positiveId(meta[4]);
    // Bad metadata disables sharing, but the break flags still need checking.
    let valid=Number.isFinite(lo)&&Number.isFinite(hi)&&lo<hi&&runs>=2&&runs<=count&&
        !underflow(meta[1],lo)&&!underflow(meta[2],hi)&&!intervalKey.test(meta[5]);
    let last=0,run=1,marker=0,at=0,source;
    return {
        note(raw,trimmed,line){
            if(!trimmed.startsWith(turnPrefix)){
                // All keys used to authorize sharing were declared in the first three lines.
                if(intervalKey.test(trimmed))valid=false;
                return;
            }
            const sample=positiveId(raw.slice(turnPrefix.length));
            if(!raw.startsWith(turnPrefix)||!last||!sample||sample<=marker||at)valid=false;
            marker=sample;at=line;
        },
        row(values,i,line,blank,hard){
            const sample=positiveId(values[3]),id=positiveId(values[4]),flag=toNumber(values[2]);
            const marked=at===line-1&&sample===marker;
            // A missing draw break would let indexInterval infer a turn even
            // without our metadata. Reject that contradiction at the flag.
            if(i&&flag===0&&(marked||id===run+1))return false;
            if(flag===1)run++;
            if(values[2]!==String(flag)||id!==run||sample<=last||(i&&!flag&&sample!==last+1))valid=false;
            const turn=valid&&marked&&!blank&&flag===1&&sample===last+1;
            if(turn&&!source)source=hard.slice();
            if(source)source[i]=turn?0:hard[i];
            last=sample;at=0;
            return true;
        },
        finish({columns:[x,y],hard:gaps}){
            if(!valid||at||!source||run!==runs||x.length!==count)return;
            const sourceGaps=source.subarray(0,count);
            const idx=indexInterval({x,y,gaps,sourceGaps},lo,hi);
            if(idx.count!==count||idx.runs!==runs)return;
            // Check from the end so an earlier rejected marker cannot
            // disguise the back-and-forth jump preceding a later one.
            let shared=false;
            for(let r=runs;r>1;r--){
                const i=idx.spans[2*(r-1)];
                if(sourceGaps[i])continue;
                if(previousTurnSample(idx,r)==null)sourceGaps[i]=1;
                else shared=true;
            }
            if(shared)return sourceGaps;
        }
    };
}

// Allocate numeric columns directly. No array of all lines, boxed numbers or
// second copy of a million-point column is needed when changing X.
export function readPlotTable(text,name='data',{headerLine}={}){
    if(text.length>12*1024*1024)throw Error('fileSize');
    let capacity=0;
    const records=/^[^\S\r\n]*[^\s#%]/gm;
    while(records.test(text))capacity++;
    if(!capacity)throw Error('empty');
    let turns,intervalHeader,intervalReport=false;
    let header,declared,units,unitLabels,delimiter,width,labels,columns,counts,hard,flag=-1;
    let mathpc=false,axisUnit,valueUnit,cp2k=false,pressure,thermo=false,engine;
    let blank=false,packageData=false,rows=0,line=0,start=text.charCodeAt(0)===0xfeff?1:0;
    const end=/\r\n?|\n/g;
    while(start<text.length){
        line++;
        const match=end.exec(text);
        const rowStart=start,raw=text.slice(start,match?match.index:text.length);
        start=match?end.lastIndex:text.length;
        const trimmed=raw.trim();
        if(!trimmed){blank=rows>0;continue;}
        if(trimmed[0]==='#'||trimmed[0]==='%'){
            if(turns&&line>3)turns.note(raw,trimmed,line);
            if(!width){
                const note=trimmed.slice(1).trim();
                if(note==='CP2K')cp2k=true;
                else if(note==='LAMMPS thermo'||note.startsWith('LAMMPS thermo from '))thermo=true;
                else if(note.startsWith('LAMMPS pressure check;'))pressure='check';
                else if(note.startsWith('LAMMPS principal pressures;'))pressure='principal';
                else if(note.startsWith('MatHPC |')){
                    mathpc=true;
                    if(trimmed===intervalTitle){
                        // Leading notes cannot erase a recorded break. Borrowing
                        // a turn still requires the original, unprefixed report.
                        intervalReport=true;
                        if(line===1&&raw===intervalTitle)turns=intervalTurns(text.slice(start));
                    }
                }
                else if(mathpc&&note.startsWith('observable='))axisUnit=/ axis=\S+ unit=(\S{1,80})$/.exec(note)?.[1];
                else if(mathpc&&note.startsWith('value_unit='))valueUnit=note.slice(11,91).trim();
                else{
                    const item=declaration(raw,rowStart,line);
                    if(item?.kind==='columns'){item.repeated=!!declared;declared=item;}
                    else if(item){item.repeated=!!units;units=item;}
                    else if(!intervalHeader){
                        // Even old interval exports without turn notes have explicit breaks.
                        header=note;
                        if(intervalReport&&(header===intervalColumns||header.startsWith(intervalColumns+'\t')))
                            intervalHeader=line;
                    }
                }
            }
            continue;
        }
        if(!width)delimiter=separator(raw);
        // Give known engine exports room for a complete summary. Generic
        // tables keep their old limit even if their headers look similar.
        const limit=width||((delimiter==='\t'&&(cp2k||thermo||/^(?:time_(?:fs|ps)\t)?ionic_step\t/.test(raw)))?96:25);
        // cp2kDat writes literal TSV, including quotes inside a mode label.
        const literal=engine?.engine==='CP2K';
        const row=literal?raw.split('\t',width+1).map(s=>s.trim()):fields(raw,delimiter,line,limit,rowStart);
        if(!width){
            // A damaged first pressure record must not set the width and turn
            // source lines into ordinary Y values. Match the writer's schema first.
            if(pressure){
                labels=declared?.text.split('\t',16).map(s=>s.trim())??[];
                unitLabels=commentFields(units?.text,delimiter,labels.length);
                if(!cp2k&&delimiter==='\t')
                    engine=pressureTableSchema(pressure,labels,unitLabels);
                if(!engine)throw Object.assign(Error('line:'+line),{pressureHeader:true});
            }else if(thermo&&(/^\s*record_index\b/.test(declared?.text)||/^\s*index\tline\b/.test(units?.text))){
                labels=declared?.text.split('\t',97).map(s=>s.trim())??[];
                unitLabels=units?.text.split('\t',97).map(s=>s.trim());
                if(labels.length>96)throw Error('columns');
                if(!cp2k&&delimiter==='\t'&&!declared?.repeated&&!units?.repeated)
                    engine=thermoTableSchema(labels,unitLabels);
                if(!engine)throw Object.assign(Error('line:'+line),{thermoHeader:true});
            }
            width=engine?labels.length:row.length;
            if(width<2||width>limit)throw Error('columns');
            let titled=false;
            if(!engine){
                const names=parseDeclarations(text,declared,width,line);
                if(intervalHeader){
                    const expected=header.split('\t');
                    if(width!==expected.length)throw widthError(line,expected.length,width,rowStart+raw.length);
                    if(names)checkLabels(expected,names,intervalHeader,'columns');
                }
                unitLabels=parseDeclarations(text,units,width,line)?.values;
                const repeated=names&&row[0]&&!empty(row[0])&&!numeric.test(row[0])&&row.every((s,i)=>s===names.values[i]);
                titled=repeated||columnHeader(row,line,declared,headerLine,capacity>1);
                if(titled&&intervalHeader)
                    checkLabels(header.split('\t'),{values:row,line,raw,offset:rowStart,delimiter},intervalHeader,'columns');
                if(titled&&names)checkLabels(row,names,line);
                labels=titled?row:names?.values??commentFields(header,delimiter,width)??[];
            }
            if(titled&&delimiter==='\t')engine=engineTableSchema(labels,cp2k);
            if(width>25&&!engine)throw Error('columns');
            if(width>=3&&!engine?.thermo){
                flag=labels.indexOf('break_before');
                if(flag===0||flag!==labels.lastIndexOf('break_before'))throw Error('columns');
                packageData=flag===2&&labels[0]==='x'&&labels[1]==='y';
            }
            if(turns&&(titled||declared||delimiter!=='\t'||width!==5||!intervalHeader||!packageData))turns=null;
            // A short malformed body following a wide header cannot trigger
            // width * physicalLines worth of allocation.
            capacity=Math.min(capacity-Number(titled),Math.floor((text.length+1)/width));
            columns=Array.from({length:width},(_,i)=>i===flag||engine?.text?.includes(i)?null:new Float64Array(capacity));
            counts=new Uint32Array(width);
            hard=new Uint8Array(capacity);
            if(titled)continue;
        }
        if(row.length!==width){
            // Stop before the extra separator, or at the end to append a missing cell.
            let at=raw.length;
            if(row.length>width&&delimiter){
                at=-1;
                for(let i=0;i<width;i++)at=raw.indexOf(delimiter,at+1);
            }else if(row.length>width){
                const word=/\S+/g;
                for(let i=0;i<width;i++)word.test(raw);
                at=word.lastIndex;
            }
            throw widthError(line,width,row.length,rowStart+at);
        }
        if(rows>=capacity)throw Error('line:'+line);
        if(engine?.reason!==undefined&&!engine.validReason(row[engine.reason]))
            throw valueError('reason',line,engine.reason,raw,rowStart,delimiter,literal);
        if(blank)hard[rows]=1;
        for(let j=0;j<width;j++){
            if(!columns[j]&&j!==flag)continue;
            const token=row[j],n=toNumber(token);
            if(underflow(token,n))
                throw valueError('underflow',line,j,raw,rowStart,delimiter,literal);
            if(n===Infinity||n===-Infinity)
                throw valueError('overflow',line,j,raw,rowStart,delimiter,literal);
            if(j===0&&engine?.engine==='LAMMPS'&&(!Number.isSafeInteger(n)||n<1))
                throw valueError('record',line,j,raw,rowStart,delimiter,literal);
            if(j===flag){
                if(n!==0&&n!==1)throw valueError('flag',line,j,raw,rowStart,delimiter,literal);
                if(n===1)hard[rows]=1;
                continue;
            }
            if(Number.isFinite(n)){
                if(j===engine?.scf&&n!==0&&n!==1)throw valueError('scf',line,j,raw,rowStart,delimiter,literal);
                counts[j]++;
            }else{
                const required=j===0&&!engine&&!(packageData&&token==='NaN');
                const missing=empty(token);
                if(required||!missing)throw valueError(missing?'axis':'number',line,j,raw,rowStart,delimiter,literal);
            }
            columns[j][rows]=n;
        }
        if(turns&&!turns.row(row,rows,line,blank,hard))
            throw valueError('flag',line,flag,raw,rowStart,delimiter,literal);
        blank=false;
        if(engine)engineRow(engine,row,columns,rows,hard);
        rows++;
    }
    if(!rows)throw Error('empty');
    const roles=engine?finishEngineTable(engine,labels,columns,counts,rows,unitLabels):
        columnRoles(Array.from({length:width},(_,i)=>labels[i]||''),counts,rows,flag);
    const names=columns.map((_,i)=>compactColumn(labels[i]||(i===0?'X':name+(width>2?' '+i:'')),512));
    const table={...roles,names,connect:packageData?'rows':'auto',units:roles.units??names.map((_,i)=>(unitLabels?.[i]||'').slice(0,80)),
        columns:columns.map(c=>c?.subarray(0,rows)),explicit:flag>=0||!!engine,hard:hard.subarray(0,rows)};
    const source=turns?.finish(table);
    if(source)table.intervalSourceGaps=source;
    mdColumns(table,axisUnit,valueUnit,rows);
    distinguishColumns(table);
    return table;
}

// Do not serialize a log to a temporary DAT or round-trip its numeric fields
// through strings just to open the plot. Only retain usable numeric columns.
export async function pressurePlotTable({kind,labels,units,total,rows},pause){
    const schema=pressureTableSchema(kind,labels,units);
    if(!schema||!total)throw Error('pressureUnavailable');
    const counts=new Uint32Array(labels.length),hard=new Uint8Array(total);
    const columns=labels.map((_,i)=>schema.x.includes(i)||schema.signals.includes(i)?new Float64Array(total):undefined);
    const numeric=[...schema.x,...schema.signals];
    let i=0;
    for(const row of rows()){
        for(const j of numeric){
            const v=row[j];
            columns[j][i]=v;
            if(Number.isFinite(v))counts[j]++;
        }
        engineRow(schema,row,columns,i,hard);
        i++;
        if(pause&&i%8192===0&&!await pause())return;
    }
    if(i!==total)throw Error('pressureUnavailable');
    const roles=finishEngineTable(schema,labels,columns,counts,total,units);
    return {...roles,names:labels,columns,hard,explicit:true,connect:'auto'};
}

function curveBreaks(x,{hard,explicit},connect){
    if(connect==='rows')return hard;
    let direction=0,gaps=hard;
    for(let i=1;i<x.length;i++){
        if(!Number.isFinite(x[i])||!Number.isFinite(x[i-1])){direction=0;continue;}
        const change=Math.sign(x[i]-x[i-1]);
        if(hard[i]){
            // Infer a fresh sweep from inside its own block. A lone reverse
            // step at the end of a short blank-delimited run stays a reset.
            if(explicit||change!==direction||(i+2<x.length&&!hard[i+1]&&!hard[i+2]))direction=0;
            continue;
        }
        if(!direction)direction=change;
        else if(direction!==change){
            // Count the step away from the turning point as the first of
            // two reverse steps. A repeated endpoint contributes no step,
            // so only then do we need a second sample beyond this row.
            const reverse=i+1<x.length&&!hard[i+1]&&Math.sign(x[i+1]-x[i])===-direction&&
                (change===-direction||i+2<x.length&&!hard[i+2]&&Math.sign(x[i+2]-x[i+1])===-direction);
            if(!change&&!reverse)continue;
            if(gaps===hard)gaps=hard.slice();
            gaps[i]=1;
            if(reverse)direction=0;
        }
    }
    return gaps;
}

// Only recognised engine schemas can identify an unlabelled counter.
// Keep counters distinct from physical time without rewriting axis titles.
function tableAxisUnit(table,index){
    if(table.units[index])return table.units[index];
    if(table.indexDerived&&index===table.xIndex)return 'index';
    const key=table.names[index];
    if((table.engine==='CP2K'&&key==='step')||(table.engine==='VASP'&&key==='ionic_step'))return 'step';
    if(table.engine==='CP2K'&&key==='evaluation')return 'index';
    if(table.engine==='VASP'&&key==='scf_iteration')return 'iteration';
    return '';
}

export function plotTableCurves(table,{xIndex=table.xIndex,connect=table.connect,offset=0}={}){
    if(!table.axes.includes(xIndex)||!['auto','rows'].includes(connect))throw Error('columns');
    const {columns,units,primary,other}=table,names=table.plotNames??table.names;
    const x=columns[xIndex],gaps=curveBreaks(x,table,connect),xUnit=tableAxisUnit(table,xIndex);
    // Replacing a signal with X releases the old X into that signal's slot.
    // Keep the original measurement order and all hidden reference columns.
    return [...primary,...other].map((index,i)=>{
        const sourceIndex=index===xIndex?table.xIndex:index;
        const curve={xLabel:names[xIndex],label:names[sourceIndex],x,y:columns[sourceIndex],gaps,sourceIndex,
            xUnit,unit:units[sourceIndex],color:plotPalette[(offset+i)%plotPalette.length],imported:true};
        // A measured turn belongs only to the original X/Y projection.
        // Other columns and swapped axes keep all of the file boundaries.
        const source=xIndex===0&&sourceIndex===1&&table.intervalSourceGaps?table.intervalSourceGaps:table.hard;
        if(gaps!==source)curve.sourceGaps=source;
        if(i>=primary.length)curve.visible=false;
        return curve;
    });
}

export function importPlotTable(text,name='data',offset=0){
    return plotTableCurves(readPlotTable(text,name),{offset});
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
    return {x,y,gaps,label:options.label,color:options.color,
        xUnit:declaredUnit(options.xUnit),unit:declaredUnit(options.unit)};
}
