// Text thermo, multi-line thermo and LAMMPS' documented compact YAML records.
// Keep file order and source line numbers. Input commands in a log are metadata only.
import {appendThermoRow} from './lammps-rows.mjs';
import {phaseCommand} from './lammps-wb11-stage.mjs';
const one = 'step temp epair emol etotal press'.split(' ');
const multi = 'etotal ke temp pe ebond eangle edihed eimp evdwl ecoul elong press'.split(' ');
const yaml = 'step temp ke pe ebond eangle edihed eimp evdwl ecoul elong press'.split(' ');
const energies = new Set('pe ke etotal enthalpy ecouple econserve evdwl ecoul epair ebond eangle edihed eimp emol elong etail'.split(' '));
const lengths = new Set('lx ly lz xlo xhi ylo yhi zlo zhi xy xz yz cella cellb cellc xlat ylat zlat avecx avecy avecz bvecx bvecy bvecz cvecx cvecy cvecz'.split(' '));
const pressures = new Set('press pxx pyy pzz pxy pxz pyz'.split(' '));
const counts = new Set('step elapsed elaplong atoms bonds angles dihedrals impropers nbuild ndanger part'.split(' '));
const names = new Map(Object.entries({
    poteng:'pe', kineng:'ke', toteng:'etotal', volume:'vol', cpuleft:'cpuremain', e_vdwl:'evdwl', e_coul:'ecoul',
    e_pair:'epair', e_bond:'ebond', e_angle:'eangle', e_dihed:'edihed', e_impro:'eimp',
    e_mol:'emol', e_long:'elong', e_tail:'etail', e_couple:'ecouple', e_conserve:'econserve',
}));
for (const key of [...counts,...energies,...lengths,...pressures,'dt','time','temp','vol','density','cpu','cpuuse','spcpu','tpcpu','timeremain','cpuremain','fmax','fnorm','cellalpha','cellbeta','cellgamma']) names.set(key,key);

// Length, time, energy, pressure, density mass/length basis.
const systems = {
    real:['Å','fs','kcal/mol','atm','g/cm'], metal:['Å','ps','eV','bar','g/cm'],
    si:['m','s','J','Pa','kg/m'], cgs:['cm','s','erg','Ba','g/cm'],
    electron:['Bohr','fs','Hartree','Pa','u/Bohr'],
    micro:['µm','µs','pg·µm²/µs²','pg/(µm·µs²)','pg/µm'],
    nano:['nm','ns','ag·nm²/ns²','ag/(nm·ns²)','ag/nm'],
    lj:['σ','τ','ε','reduced LJ pressure','reduced LJ density'],
};
export function thermoColumnUnit(key, unitStyle, normalization=null, dimension=null) {
    if (counts.has(key)) return key === 'step' || key === 'elapsed' || key === 'elaplong' ? 'step' : 'count';
    if (['cpu','cpuremain','timeremain'].includes(key)) return 's';
    if (['cellalpha','cellbeta','cellgamma'].includes(key)) return '°';
    if (!Object.hasOwn(systems,unitStyle)) return null;
    const [length,time,energy,pressure,density] = systems[unitStyle];
    const exponent = dimension === 2 ? '²' : dimension === 3 ? '³' : '^dim';
    if (key === 'time' || key === 'dt') return time;
    if (key === 'temp') return unitStyle === 'lj' ? 'ε/kB' : 'K';
    if (energies.has(key)) return normalization === 'per-atom' ? energy+'/atom' : energy;
    if (pressures.has(key)) return pressure;
    if (lengths.has(key)) return length;
    if (key === 'vol') return length+exponent;
    if (key === 'density') return unitStyle === 'lj' ? density : density+exponent;
    if (key === 'fnorm' || key === 'fmax') return energy+'/'+length;
    return null;
}

const numeric = /^[+-]?(?:(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?|\.?inf(?:inity)?|\.?nan)$/i;
const valueToken = token => numeric.test(token) || /^\*+$/.test(token);
const warning = /^WARNING(?:\s+on\s+proc\s+\d+)?\s*:/i;
const error = /^ERROR(?:\s+on\s+proc\s+\d+)?\s*:/i;
const startsNewRun = (prior,step,time) => prior && (
    Number.isSafeInteger(step) && Number.isSafeInteger(prior.step) && step<=prior.step ||
    Number.isFinite(time) && Number.isFinite(prior.time) && time<prior.time);
// Missing readings are gaps, not a clock reset. Keep evidence outside the
// exported rows so a prior value never fills a gap or leaks into another run.
function rememberClocks(recent,step,time) {
    if (Number.isSafeInteger(step)) recent.step=step;
    if (Number.isFinite(time)) recent.time=time;
}
const restartMessage = 'Non-increasing step or reversed simulation time; opened a separate segment.';
function number(token) {
    if (!numeric.test(token)) return null;
    const value = Number(token.replace(/[dD]/,'e'));
    return Number.isFinite(value) ? value : null;
}
function timeTolerance(token,value,style,format) {
    const match=/^[+-]?\d*(?:\.(\d*))?(?:[eEdD]([+-]?\d+))?$/.exec(token);
    if (format) {
        if (format.kind==='f') return .5 * 10 ** -format.digits;
        if (value===0) return 0;
        const exponent=format.kind==='e' && match?.[2]!==undefined ? Number(match[2]) : Math.floor(Math.log10(Math.abs(value)));
        return .5 * 10 ** (exponent - format.digits + Number(format.kind==='g'));
    }
    const quantum=style==='multi' ? 1e-4 : value===0 ? 0 :
        10 ** (Math.floor(Math.log10(Math.abs(value))) - (style==='yaml' ? 14 : 7));
    // %g can omit trailing zeros. Keep its documented precision unless the
    // printed value contains more precision than the default format.
    const printed=match && (match[1] !== undefined || match[2] !== undefined) ?
        10 ** (Number(match[2] ?? 0) - (match[1]?.length ?? 0)) : Infinity;
    return Math.min(quantum,printed) / 2;
}
function canonical(name) {
    return names.get(name.toLowerCase()) ?? name;
}
const customField = /^(?:[cfv]_.+|[id]2?_.+)$/;
const fieldToken = /^[^\s="',#:]+$/;
const escapePattern = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function printedFormats(template) {
    return [...template.matchAll(/%%|%[-+ #0]*\d*(?:\.(\d+))?(?:hh|ll|[hljztL])?([diouxXeEfFgGaA])/g)]
        .filter(match=>match[2]).map(match=>{
            const kind=match[2].toLowerCase(), digits=Number(match[1] ?? 6);
            return {index:match.index,text:match[0],spec:['e','f','g'].includes(kind) && digits<=308 ?
                {kind,digits:kind==='g' ? Math.max(1,digits) : digits} : null};
        });
}
function printedLayout(template) {
    if (!template || template.length>4096) return null;
    const fields=printedFormats(template);
    if (!fields.length || fields.length>256) return null;
    const literal=text=>escapePattern(text.replace(/%%/g,'%')).replace(/\s+/g,'\\s+');
    const value='([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eEdD][+-]?\\d+)?|[+-]?\\.?(?:nan|inf(?:inity)?)|\\*+)';
    let pattern='', from=0;
    for (const f of fields) {
        if (from && f.index===from) return null;
        pattern+=literal(template.slice(from,f.index))+'\\s*'+value;
        from=f.index+f.text.length;
    }
    pattern+=literal(template.slice(from));
    return new RegExp('^'+pattern.replace(/^\\s\+|\\s\+$/g,'')+'$','i');
}
function columnSelector(selector,index,count,key) {
    if (selector===key) return true;
    if (/^-?\d+$/.test(selector)) return index===(+selector>0 ? +selector-1 : count+ +selector);
    const range=/^(\d*)\*(\d*)$/.exec(selector);
    return !!range && index+1 >= Number(range[1] || 1) && index+1 <= Number(range[2] || count);
}
function commandTokens(line) {
    return [...line.matchAll(/"([^"]*)"|'([^']*)'|([^\s#]+)|(#.*$)/g)]
        .filter(match=>!match[4]).map(match=>match[1] ?? match[2] ?? match[3]);
}
function freshContext() {
    return {kind:'unknown',units:null,norm:null,defaults:true,dimension:null,fields:null,aliases:[],formats:[],floatFormat:null,
        lineFormat:null,running:false};
}
// A restart log can be read on its own. Only accept a complete native
// "info system" block, never an echoed command or a pair of free-form lines.
const infoRule=/^Info(?:-Info){5,}$/;
function systemInfo(ctx,s,line) {
    const block=ctx.info;
    if (infoRule.test(s)) {
        if (block?.system && block.units && block.dimension && line-block.start<=128) {
            ctx.units=block.units;
            ctx.dimension=block.dimension;
        }
        ctx.info=block ? null : {start:line};
        return true;
    }
    if (!block) return false;
    if (line-block.start<=128) {
        if (!block.printed && /^Printed on\s+./.test(s)) {block.printed=true; return true;}
        if (block.printed && !block.system && s==='System information:') {block.system=true; return true;}
        if (block.system) {
            const units=/^Units\s*=\s*(\w+)$/.exec(s);
            const dimensions=/^Dimensions\s*=\s*([23])$/.exec(s);
            if (units && !block.units && Object.hasOwn(systems,units[1])) {block.units=units[1]; return true;}
            if (dimensions && !block.dimension) {block.dimension=Number(dimensions[1]); return true;}
            if (!/^(Units|Dimensions)\b/.test(s) &&
                (/^(?:[A-Z]|[xyz]lo,)[^=]*=/.test(s) || /^Atoms (with|without) /.test(s))) return true;
        }
    }
    // A truncated block may end right before a new command or table.
    ctx.info=null;
    return false;
}
function namedHeader(line,ctx) {
    const aliases=ctx.aliases.map(row=>row.alias).filter(alias=>/\s/.test(alias)).sort((a,b)=>b.length-a.length);
    if (!aliases.length) return line.split(/\s+/);
    const fields=[];
    let rest=line;
    while (rest) {
        const match=aliases.find(alias=>rest.startsWith(alias) && (rest.length===alias.length || /\s/.test(rest[alias.length])));
        const field=match || rest.split(/\s+/,1)[0];
        fields.push(field);
        rest=rest.slice(field.length).trimStart();
    }
    return fields;
}
function columnsFor(raw,ctx,projected=false) {
    const lineFormats=ctx.lineFormat ? printedFormats(ctx.lineFormat) : null;
    const columns = raw.map((name,i) => {
        let key = canonical(name);
        const declared = ctx.fields?.[i];
        const renamed = ctx.aliases.findLast(rule=>columnSelector(rule.selector,i,raw.length,declared));
        if (declared && renamed?.alias === name) key = declared;
        // Named selectors work without seeing the thermo_style declaration.
        let unverifiedLabel=false;
        if (!declared) {
            const matches = ctx.aliases.filter(rule=>names.has(rule.selector) && rule.alias === name);
            if (matches.length === 1) key = matches[0].selector;
            // A numbered or custom colname can mask any quantity as Step,
            // Time, Temp etc. Resolve before coercing steps or splitting runs.
            unverifiedLabel=matches.length>1 ||
                ctx.aliases.some(rule=>rule.alias===name && (customField.test(rule.selector) ||
                    // A projected multi body can omit Step and/or CPU at
                    // unknown positions. Its alias indices are not proof.
                    projected && /^[-*\d]/.test(rule.selector) ||
                    columnSelector(rule.selector,i,raw.length,null)));
        }
        const format=ctx.formats.findLast(rule=>columnSelector(rule.selector,i,raw.length,declared ?? key))?.spec
            ?? ctx.floatFormat ?? (lineFormats?.length===raw.length ? lineFormats[i]?.spec : null);
        // Retain a disputed pressure key for the tensor card's specific
        // "unverified column" explanation. No unit follows from its heading.
        if (unverifiedLabel) return {name,key:pressures.has(key)?key:null,unit:null,unverifiedLabel,
            ...(pressures.has(key) && {unverifiedPressure:true}),...(key==='time' && {ambiguousTime:true}),
            ...(format && {format})};
        return {name,key,unit:thermoColumnUnit(key,ctx.units,normalization(ctx),ctx.dimension),...(format && {format})};
    });
    for (const key of ['step','time']) {
        const matches=columns.filter(column=>column.key===key);
        if (matches.length > 1) for (const column of matches) {
            if(key==='time')column.ambiguousTime=true;
            column.key=null;
            column.unit=null;
        }
    }
    return columns;
}
// A multi-line title already carries Step and CPU. LAMMPS may also
// print them as ordinary pairs in a custom layout. Apply colname rules
// at the ORIGINAL indices, before projecting out any title-only fields.
function multiDeclaration(fields,ctx) {
    if (!ctx.fields?.length) return {};
    const declared=ctx.fields.map((key,i)=>({key,i,
        alias:ctx.aliases.findLast(r=>columnSelector(r.selector,i,ctx.fields.length,key))?.alias}));
    const matches=(field,col)=>col.alias!=null ? col.alias===field : canonical(field)===col.key;
    let partial=false;
    for (const titles of [[],['step','cpu'],['step'],['cpu']]) {
        const body=declared.filter(col=>!titles.includes(col.key));
        if (body.length===fields.length && body.every((col,i)=>matches(fields[i],col))) {
            const raw=ctx.fields.slice();
            body.forEach((col,i)=>{raw[col.i]=fields[i];});
            const columns=columnsFor(raw,ctx);
            return {columns:body.map(col=>columns[col.i])};
        }
        // Built-in layouts can vary, e.g. Volume when the box changes.
        // Only a literal custom declaration proves a proper subset is short.
        if (ctx.custom && fields.length<body.length) {
            let i=0;
            for (const col of body) if (i<fields.length && matches(fields[i],col)) i++;
            if (i===fields.length) partial=true;
        }
    }
    return {partial};
}
function sameFields(a,b) {
    return a.length===b.length && a.every((f,i)=>f===b[i]);
}
function shorterLayout(a,b) {
    if (a.length>=b.length) return false;
    let i=0;
    for (const f of b) if (a[i]===f) i++;
    return i===a.length;
}

function normalization(ctx) {
    return ctx.norm ?? (ctx.defaults && ctx.units ? (ctx.units === 'lj' ? 'per-atom' : 'total') : null);
}
function flowList(content) {
    const inside = /^\[([\s\S]*)\]$/.exec(content)?.[1];
    if (inside === undefined) return null;
    const values = [];
    let rest = inside.trim();
    while (rest) {
        const match = /^(?:'((?:[^']|'')*)'|"((?:[^"\\]|\\.)*)"|([^,]+?))\s*(?:,|$)/.exec(rest);
        if (!match) return null;
        let value = match[1]?.replace(/''/g,"'") ?? match[3]?.trim();
        if (match[2] !== undefined) {
            try { value = JSON.parse('"'+match[2]+'"'); } catch { return null; }
        }
        if (!value) return null;
        values.push(value);
        rest = rest.slice(match[0].length).trim();
    }
    return values.length ? values : null;
}

/** Parse a snapshot. incompleteTail discards a final line without a newline. */
export function parseLammpsThermo(text,{sourceName='',incompleteTail=false}={}) {
    const lines = text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/);
    const tail = incompleteTail && !!lines.at(-1);
    if (tail) lines.pop();
    const parser=createThermoParser(sourceName);
    parser.write(lines,true);
    return parser.end(tail);
}

// Keep the current run, thermo_modify metadata, partially emitted multi-line
// records and one lookahead line between UTF-8 chunks and refreshes.
export function createThermoParser(sourceName='',compact=false,checkpoint={}) {
    const {segments=[],diagnostics=[]}=checkpoint;
    let recent={...checkpoint.recent};
    let {ctx=freshContext(),segment=null,pending=null,opening=[],yamlData=false,yamlStart=null,lastClosed=null,
        summary=null,waitingSummary=null,breakNext=false,rowLayout=null,allowTimeMapping=false,
        candidate=null,lineNumber=0,deferred=null,omitted=0}=checkpoint;
    const warn=(line,message)=>{
        if (!compact || diagnostics.length<4096) diagnostics.push({line,message});
        else {
            if (error.test(message)) diagnostics[4095]={line,message};
            omitted++;
        }
    };

    function start(style,raw,startLine,columns=columnsFor(raw,ctx)) {
        recent={};
        segment = {id:segments.length+1,style,kind:ctx.kind,units:ctx.units,dimension:ctx.dimension,
            ...(ctx.version && {version:ctx.version}),
            ...(ctx.phaseState?.evidence && {stageEvidence:{...ctx.phaseState.evidence}}),
            ...(ctx.oneType && ctx.element && ctx.mass && ctx.pair && ctx.coeff && !ctx.unresolved && {
                element:ctx.element,pair:[ctx.pair,ctx.coeff,ctx.mass].join(';'),timestep:ctx.timestep}),
            normalization:normalization(ctx),normalizationSource:ctx.norm ? 'explicit' : normalization(ctx) ? 'default' : null,
            columns,rows:[],startLine,endLine:startLine,complete:false,summary:[]};
        rowLayout=style==='one' ? printedLayout(ctx.lineFormat) : null;
        allowTimeMapping=!columns.some(column=>column.key==='time');
        return segment;
    }
    function close(complete=false) {
        if (segment || complete) ctx.runRequest=null;
        if (segment?.rows.length) {
            segment.complete = complete;
            segments.push(segment);
            lastClosed = segment;
        }
        segment = null;
        yamlData = false;
        breakNext = false;
        rowLayout=null;
    }
    function skipRecord(line,message) {
        warn(line,message);
        if (segment?.rows.length) breakNext = true;
    }
    function row(tokens,line) {
        const values = tokens.map(number);
        let step=null, time=null, timeRounding=0;
        const bad=[];
        let timeFormatOverrides;
        segment.columns.forEach(({key,name,format},i) => {
            if (key === 'step') {
                if (!Number.isSafeInteger(values[i])) values[i]=null;
                step=values[i];
            }
            if (key === 'time') {
                time=values[i];
                if (time !== null) timeRounding=timeTolerance(tokens[i],time,segment.style,format);
            }
            // Numeric conversion removes fractional zeroes that can establish a tighter time match.
            if (allowTimeMapping && values[i]!==null && /\.\d*0(?:[eEdD][+-]?\d+)?$/.test(tokens[i])) {
                const printed=timeTolerance(tokens[i],values[i],segment.style,format);
                if (printed<timeTolerance(String(values[i]),values[i],segment.style,format))
                    (timeFormatOverrides ??= {})[i]=printed;
            }
            if (values[i] === null) bad.push(name);
        });
        if (bad.length) warn(line,'Missing or invalid numeric value: '+bad.join(', '));
        if (!segment.rows.length && ctx.runRequest) {
            const {steps,upto}=ctx.runRequest;
            const elapsed=values[segment.columns.findIndex(c=>c.key==='elapsed')];
            if (Number.isSafeInteger(step) && (upto || elapsed==null || elapsed===0)) {
                const target=upto ? steps : step+steps;
                if (Number.isSafeInteger(target) && target>step) segment.targetStep=target;
            }
            ctx.runRequest=null;
        }
        if (startsNewRun(recent,step,time)) {
            const previous = segment;
            close();
            start(previous.style,null,line,previous.columns);
            yamlData = previous.style === 'yaml';
            warn(line,restartMessage);
        }
        rememberClocks(recent,step,time);
        const item={values,line,step,time,timeTolerance:timeRounding,...(timeFormatOverrides && {timeFormatOverrides}),
            ...(breakNext && {breakBefore:true})};
        if (compact) appendThermoRow(segment,item);
        else segment.rows.push(item);
        breakNext = false;
        segment.endLine=line;
    }
    function omitMulti(line) {
        // If the initial row was lost, don't shift a relative run target to
        // the first surviving step. An absolute 'upto' target remains known.
        if (!segment && !ctx.runRequest?.upto) ctx.runRequest=null;
        skipRecord(line,'Incomplete or inconsistent multi-line thermo record omitted.');
    }
    function takeMulti({line,step,cpu,pairs,lastLine,columns}) {
        if (!segment) {
            const prefix=[{name:'Step',key:'step',unit:'step'},{name:'CPU',key:'cpu',unit:'s'}];
            start('multi',null,line,[...prefix,...columns.map(c=>c.key==='step' ? {...c,key:null} : c)]);
        }
        row([step,cpu,...pairs.map(pair=>pair[1])],line);
        segment.rows.at(-1).endLine=lastLine;
        segment.endLine=lastLine;
    }
    // Hold at most the first two unconfirmed records. A shorter initial
    // layout is not itself evidence of damage: require two agreeing later
    // records from this run, or an unambiguous declaration.
    function settleMulti() {
        const [first,second,third]=opening;
        if (!first) return;
        if (third && sameFields(second.fields,third.fields) && shorterLayout(first.fields,second.fields)) {
            omitMulti(first.line);
            opening.shift();
        }
        for (const record of opening) {
            if (segment && !sameFields(segment.columns.slice(2).map(c=>c.name),record.fields)) {
                if (third && record===second && shorterLayout(second.fields,first.fields) &&
                    sameFields(first.fields,third.fields)) {
                    omitMulti(record.line);
                    continue;
                }
                warn(record===second && shorterLayout(first.fields,second.fields) ? first.line : record.line,
                    'Unconfirmed multi-line thermo layout change; retained as a separate segment.');
                close();
            }
            takeMulti(record);
        }
        opening=[];
    }
    function flushMulti(nextStep=null,{tail=false,snapshot=false}={}) {
        if (!pending) return;
        const record=pending;
        pending=null;
        const {line,step,pairs}=record;
        const fields=record.fields=pairs.map(pair=>pair[0]);
        const old=segment?.columns.slice(2).map(c=>c.name);
        if (old && sameFields(old,fields)) takeMulti(record);
        else if (!fields.length || old && (tail || shorterLayout(fields,old))) omitMulti(line);
        else {
            // A changed layout is not necessarily a damaged row. Keep a
            // different set of fields separate instead of losing the rest.
            if (old) {
                warn(line,'Unconfirmed multi-line thermo layout change; retained as a separate segment.');
                close();
            }
            const prior=opening.at(-1);
            const {columns,partial}=multiDeclaration(fields,ctx);
            record.columns=columns ?? columnsFor(fields,{...ctx,fields:null},true);
            const time=record.columns.findIndex(c=>c.key==='time');
            if (time>=0) record.time=number(pairs[time][1]);
            if (prior && Number.isFinite(record.time) && Number.isFinite(prior.time) && record.time<prior.time) {
                settleMulti();
                close();
                warn(line,restartMessage);
            }
            if (partial || (tail && !columns && !sameFields(opening.at(-1)?.fields ?? [],fields))) omitMulti(line);
            else if (columns && !opening.length) takeMulti(record);
            else {
                opening.push(record);
                if (opening.length===3 || opening.length===2 && sameFields(opening[0].fields,fields)) settleMulti();
            }
        }
        if (snapshot && opening.length===1)
            warn(opening[0].line,'Unconfirmed single multi-line thermo record; check the printed fields.');
        const restart=nextStep!==null && Number.isSafeInteger(+nextStep) && Number.isSafeInteger(+step) && +nextStep<=+step;
        if (nextStep===null || restart) settleMulti();
        if (restart) {
            close();
            warn(lineNumber,restartMessage);
        }
    }
    function finish(complete=false,failureLine,options) {
        flushMulti(null,options);
        // Only a live table owns this failure. An error during a later setup
        // must not turn a finished run (or the next table) into a failed one.
        if (failureLine && segment?.rows.length) {
            segment.failed=true;
            segment.failureLine=failureLine;
        }
        close(complete);
        yamlStart=null;
    }
    function tryHeader(fields) {
        const aliasNames=new Set(ctx.aliases.map(rule=>rule.alias));
        if (!fields.every(s=>aliasNames.has(s) || fieldToken.test(s) && !numeric.test(s))) return false;
        const known=fields.map(f=>names.has(f.toLowerCase()) || customField.test(f) || aliasNames.has(f));
        const hasStep=fields.some(f=>canonical(f)==='step');
        if (known.every(Boolean) && (ctx.running || (hasStep && fields.length > 1))) return true;
        if (hasStep && known.some((v,i)=>v && canonical(fields[i])!=='step')) return true;
        // An echoed run/setup line supplies context for fully user-named columns.
        return ctx.running && !segment && fields.every(f=>/^[\w.\-[\]]+$/.test(f));
    }
    function acceptHeader({fields,line,header},s,next) {
        const formatter=printedLayout(ctx.lineFormat);
        const first=formatter?.exec(s)?.slice(1) || s.split(/\s+/);
        if (!numeric.test(first[0]) && !(first.every(valueToken) && (first.length===fields.length || first.length>1))) return;
        close();
        const second=next?.trim().split(/\s+/);
        const ambiguous=fields.length>first.length && !ctx.fields && !formatter &&
            first.length===second?.length && first.every(valueToken) && second.every(valueToken);
        if (ambiguous) {
            start('one',Array.from({length:first.length},(_,n)=>'Column '+(n+1)),line);
            segment.rawHeader=header;
            warn(line,'Column names could not be separated safely. Confirm step and time columns from the original header.');
        } else start('one',fields,line);
    }
    function write(lines,final=false) {
      const first=deferred==null ? 0 : -1;
      const past=deferred;
      deferred=final ? null : lines.at(-1) ?? deferred;
      for (let i=first;i<lines.length-Number(!final);i++) {
        const line=++lineNumber, s=(i===-1 ? past : lines[i]).trim();
        if (!s || s.startsWith('#')) continue;
        if (warning.test(s) || error.test(s)) {
            ctx.info=null;
            warn(line,s);
            if (error.test(s)) { candidate=null; finish(false,line); ctx.running=false; ctx.runRequest=null; }
            continue;
        }
        if (candidate) {acceptHeader(candidate,s,lines[i+1]);candidate=null;}
        if (/^LAMMPS\s*\(/.test(s) || /^clear\s*(?:#.*)?$/.test(s)) {
            finish(); ctx=freshContext(); ctx.phaseState={fixes:{},epoch:0,origin:line,evidence:null};
            lastClosed=null; summary=null; waitingSummary=null;
            ctx.version=/^LAMMPS\s*\(([\w .+-]{1,64})\)/.exec(s)?.[1];
            continue;
        }
        if ((ctx.info || s.startsWith('Info-Info-')) && systemInfo(ctx,s,line)) continue;
        if (/^Loop time of\s/i.test(s)) {
            finish(true); ctx.running=false;
            if(ctx.phaseState)ctx.phaseState.evidence=null;
            continue;
        }
        if (/^Minimization stats:/.test(s)) {
            finish(true); summary=lastClosed; waitingSummary=null;
            if (summary) summary.kind='minimize';
            continue;
        }
        if (summary) {
            const match=/^(Stopping criterion|Energy initial, next-to-last, final|Force two-norm initial, final|Force max component initial, final|Final line search alpha, max atom move|Iterations, force evaluations)\s*=\s*(.*)$/i.exec(s);
            if (match) {
                const detail={name:match[1],value:match[2],line};
                if (detail.value) summary.summary.push(detail);
                waitingSummary=detail.value ? null : detail;
                continue;
            }
            if (waitingSummary && s.split(/\s+/).every(v=>numeric.test(v))) {
                waitingSummary.value=s;
                summary.summary.push(waitingSummary); waitingSummary=null; continue;
            }
            summary=null; waitingSummary=null;
        }

        const tokens=s.startsWith('thermo_modify ') || s.startsWith('thermo_modify\t') ? commandTokens(s) : s.replace(/\s+#.*$/,'').split(/\s+/);
        const [cmd,arg]=tokens;
        phaseCommand(ctx,tokens,line);
        // Only attach comparison metadata for an explicitly identified
        // one-type model with numeric parameters. Never store paths, quoted
        // input, variable expansions or an inferred element from a mass.
        if(cmd==='create_box')ctx.oneType=arg==='1';
        if(cmd==='labelmap' && arg==='atom')ctx.element=tokens.length===4 && tokens[2]==='1' &&
            /^[A-Z][a-z]?$/.test(tokens[3]) ? tokens[3]:null;
        if(cmd==='mass')ctx.mass=tokens.length===3 && ['1','*'].includes(arg) && numeric.test(tokens[2]) &&
            Number.isFinite(+tokens[2]) && +tokens[2]>0 ? +tokens[2]:null;
        if(cmd==='timestep')ctx.timestep=tokens.length===2 && numeric.test(arg)?+arg:null;
        if(cmd==='pair_style'){
            ctx.coeff=null;
            ctx.pair=arg==='lj/cut' && tokens.length===3 && numeric.test(tokens[2]) &&
                Number.isFinite(+tokens[2]) && +tokens[2]>0 ? 'lj/cut '+tokens[2]:null;
        }
        if(cmd==='pair_coeff')ctx.coeff=[5,6].includes(tokens.length) && tokens.slice(1,3).every(x=>x==='1'||x==='*') &&
            tokens.slice(3).every(x=>x.length<40 && numeric.test(x) && Number.isFinite(+x)) ? tokens.slice(3).join(' '):null;
        if(['read_restart','read_data','pair_modify','include','jump','if','run_style','change_box','set','reset_timestep',
            'kspace_style','bond_style','angle_style','dihedral_style','improper_style'].includes(cmd))ctx.unresolved=true;
        if (cmd==='units' || /^Unit style\s*:/i.test(s)) {
            finish();
            const unit=cmd==='units' ? (tokens.length===2 ? arg : null) : s.slice(s.indexOf(':')+1).trim();
            ctx.units=Object.hasOwn(systems,unit) ? unit : null;
            continue;
        }
        if (cmd==='dimension') {
            finish();
            ctx.dimension=tokens.length===2 && (arg==='2' || arg==='3') ? Number(arg) : null;
            continue;
        }
        if (cmd==='thermo_style') {
            finish();
            ctx.fields=arg==='custom' && tokens.slice(2).every(f=>!/[\x24*]/.test(f)) ? tokens.slice(2)
                : ({one,multi,yaml})[arg] ?? null;
            ctx.custom=arg==='custom' && ctx.fields?.every(f=>names.get(f)===f || customField.test(f));
            ctx.norm=null; ctx.defaults=true; ctx.aliases=[];ctx.formats=[];ctx.floatFormat=null;ctx.lineFormat=null;
            continue;
        }
        if (cmd==='thermo_modify') {
            finish();
            for (let n=1;n<tokens.length;n++) {
                if (tokens[n]==='norm') {
                    const setting=tokens[++n];
                    ctx.norm=setting==='yes' ? 'per-atom' : setting==='no' ? 'total' : null;
                    if (!ctx.norm) ctx.defaults=false;
                } else if (tokens[n]==='colname') {
                    const selector=tokens[++n];
                    if (selector==='default') { ctx.aliases=[]; continue; }
                    if (selector==='auto') continue;
                    const alias=tokens[++n];
                    if (!selector || !alias) break;
                    ctx.aliases.push({selector,alias});
                } else if (tokens[n]==='format') {
                    const selector=tokens[++n];
                    if (selector==='none') { ctx.formats=[];ctx.floatFormat=null;ctx.lineFormat=null;continue; }
                    const template=tokens[++n];
                    if (!selector || !template) break;
                    const spec=printedFormats(template)[0]?.spec;
                    if (selector==='line') ctx.lineFormat=template;
                    else if (selector==='float') ctx.floatFormat=spec;
                    else if (selector!=='int') ctx.formats.push({selector,spec});
                }
            }
            continue;
        }
        if (cmd==='reset_timestep' || cmd==='read_restart') {
            finish(); ctx.running=false;
            if (cmd==='read_restart') {ctx.units=null; ctx.dimension=null;}
            continue;
        }
        if (['run','rerun','minimize'].includes(cmd) || /^Setting up .* (?:run|minimization)\b/i.test(s)) {
            finish(); ctx.running=true;
            if (['run','rerun','minimize'].includes(cmd)) ctx.runRequest=cmd==='run' && /^\d+$/.test(arg) && Number.isSafeInteger(+arg) &&
                !tokens.includes('every') ? {steps:+arg,upto:tokens.includes('upto')} : null;
            ctx.kind=cmd==='minimize' || / minimization\b/i.test(s) ? 'minimize'
                : cmd==='rerun' || /rerun/i.test(s) ? 'unknown' : 'md';
            continue;
        }
        if (s==='---') {finish(); yamlStart=line; continue;}
        if (/^keywords:\s*\[/.test(s)) {
            const raw=flowList(s.slice(s.indexOf(':')+1).trim());
            close();
            if (raw) start('yaml',raw,yamlStart ?? line);
            else warn(line,'Invalid compact YAML thermo header.');
            continue;
        }
        if (s==='data:' && segment?.style==='yaml') {yamlData=true; continue;}
        if (s==='...') {finish(true); ctx.running=false; continue;}
        if (segment?.style==='yaml') {
            if (/^-\s*\[/.test(s) && yamlData) {
                const values=flowList(s.slice(1).trim());
                if (values?.length === segment.columns.length) row(values,line);
                else skipRecord(line,'Incomplete or mismatched YAML thermo row omitted.');
            }
            continue;
        }

        const m=/^-{2,}\s*Step\s+([+-]?\d+)\s+-+\s+CPU\s*=\s*(\S+)\s+\(sec\)\s*-+$/i.exec(s);
        if (m) {
            flushMulti(m[1]);
            if (segment && segment.style!=='multi') close();
            pending={line,step:m[1],cpu:m[2],pairs:[],lastLine:line};
            continue;
        }
        if (pending) {
            const pairs=[...s.matchAll(/([^=]+?)\s*=\s*([^\s=]+)(?:\s+|$)/g)];
            if (pairs.length && pairs.map(pair=>pair[0]).join('')===s &&
                pairs.every(pair=>valueToken(pair[2]))) {
                pending.pairs.push(...pairs.map(p=>[p[1],p[2]])); pending.lastLine=line; continue;
            }
            flushMulti(null,{tail:true});
        }
        const layoutValues=rowLayout?.exec(s)?.slice(1);
        if (segment?.style==='one' && (layoutValues || numeric.test(tokens[0]) || tokens.every(valueToken))) {
            const values=layoutValues || tokens;
            if (values.length===segment.columns.length) row(values,line);
            else skipRecord(line,'Incomplete or mismatched thermo row omitted.');
            continue;
        }
        const fields=namedHeader(s,ctx);
        if (tryHeader(fields)) candidate={fields,line,header:s};
      }
    }
    function end(tail) {
        write([],true);
        finish(false,undefined,{tail,snapshot:true});
        if (omitted) diagnostics.push({line:lineNumber,message:omitted+' additional diagnostics omitted.'});
        if (tail) diagnostics.push({line:lineNumber+1,message:'Final line is still incomplete and was omitted.'});
        return {sourceName,segments,diagnostics};
    }
    function fork() {
        // The next minimization summary can update the last closed run.
        const closed=lastClosed && {...lastClosed,summary:lastClosed.summary.slice()};
        const copy=segments.slice();
        if (closed) copy[copy.length-1]=closed;
        const active=segment && {...segment,rows:segment.rows.fork?.() ?? segment.rows.slice()};
        return createThermoParser(sourceName,compact,{
            segments:copy,diagnostics:diagnostics.slice(),ctx:structuredClone(ctx),segment:active,pending:structuredClone(pending),opening:structuredClone(opening),
            yamlData,yamlStart,lastClosed:closed,summary:summary && closed,waitingSummary:structuredClone(waitingSummary),
            breakNext,rowLayout,allowTimeMapping,candidate,lineNumber,deferred,omitted,recent
        });
    }
    return {write,end,fork};
}

export function lammpsThermoRunKey(segment) {
    const identity=[segment.startLine,segment.columns.map(column=>column.name),segment.rows[0]?.values];
    // An old, unpartitioned dump association cannot identify either side of a restart.
    if (segment.splitByMapping) identity.push(segment.mappingSource.startLine,
        segment.columns.findIndex(c=>c.key==='step'),segment.columns.findIndex(c=>c.key==='time'));
    return JSON.stringify(identity);
}

export function mapLammpsThermoSegment(segment,mapping) {
    if (!mapping) return segment;
    const units=segment.units || mapping.units || null;
    const columns=segment.columns.map((column,i)=>{
        const key=mapping.step===i ? 'step' : mapping.time===i ? 'time' : column.key;
        const inferred=thermoColumnUnit(key,units,segment.normalization,segment.dimension);
        if (key===column.key) return {...column,unit:column.unverifiedLabel || column.unverifiedPressure ? null : column.unit || inferred};
        const {unverifiedPressure,unverifiedLabel,ambiguousTime,...source}=column;
        return {...source,key,unit:inferred};
    });
    const apply=row=>{
        const time=mapping.time>=0 ? row.values[mapping.time] : row.time;
        return {...row,step:mapping.step>=0 ? row.values[mapping.step] : row.step,time,
            timeTolerance:mapping.time>=0 && Number.isFinite(time)
                ? row.timeFormatOverrides?.[mapping.time] ?? timeTolerance(String(time),time,segment.style,columns[mapping.time]?.format)
                : row.timeTolerance};
    };
    return {...segment,units,columns,rows:segment.rows.view?.(apply) ?? segment.rows.map(apply)};
}

// Column choices belong to the source table. Selections, exports and trajectory
// links belong to individual runs, including those revealed only by the choices.
export function mappedLammpsThermoReport(report,mappings) {
    if (!report || !mappings?.size) return report;
    const segments=[], diagnostics=[...report.diagnostics];
    for (const source of report.segments) {
        const mapping=mappings.get(lammpsThermoRunKey(source));
        if (!mapping) {
            const id=segments.length+1;
            segments.push(source.id===id ? source : {...source,id});
            continue;
        }
        const mapped=mapLammpsThermoSegment(source,mapping);
        const {failed,failureLine,...table}=mapped;
        let start=0,recent={};
        for (let i=0;i<=mapped.rows.length;i++) {
            const next=mapped.rows.at(i);
            if (next) {
                const split=startsNewRun(recent,next.step,next.time);
                if (split) recent={};
                rememberClocks(recent,next.step,next.time);
                if (!split) continue;
            }
            const splitByMapping=start>0 || !!next;
            const rows=splitByMapping ? mapped.rows.slice(start,i) : mapped.rows;
            segments.push({...table,id:segments.length+1,mappingSource:source,splitByMapping,rows,
                ...(!next && failed && {failed,failureLine}),
                startLine:start ? rows[0].line : source.startLine,
                endLine:rows.at(-1).endLine ?? rows.at(-1).line,
                ...(splitByMapping && source.targetStep && {targetStep:undefined}),
                complete:!next && source.complete,summary:next ? [] : source.summary});
            if (next) diagnostics.push({line:next.line,message:restartMessage,mappedRestart:true});
            start=i;
        }
    }
    return {...report,segments,diagnostics};
}

export function lammpsReviewEvidence(report,index) {
    const {segments,diagnostics}=report;
    const run=segments[index],previous=segments[index-1];
    if (!run) return {diagnostics};
    const end=segments[index+1]?.startLine ?? Infinity;
    const unassignedFailureLines=new Set(diagnostics.filter(d=>error.test(d.message)).map(d=>d.line));
    if (unassignedFailureLines.size) for (const item of segments) {
        unassignedFailureLines.delete(item.failureLine);
        if (!unassignedFailureLines.size) break;
    }
    return {run,previous,unassignedFailureLines:[...unassignedFailureLines],
        diagnostics:diagnostics.filter(d=>!error.test(d.message) && d.line>=(index ? run.startLine : 0) && d.line<end)};
}

function flat(value) {return String(value).replace(/[\t\r\n]/g,' ');}
export function exportLammpsDat(segment,columnIndices,{sourceName='',rowIndices}={}) {
    const indices=columnIndices ?? segment.columns.map((_,i)=>i);
    if (!indices.length || indices.some(i=>!Number.isInteger(i) || i<0 || i>=segment.columns.length)) throw new RangeError('Select valid thermo columns.');
    const out=['# LAMMPS thermo'+(sourceName?' from '+flat(sourceName):''),
        '# segment = '+segment.id+'; kind = '+segment.kind+'; unit style = '+(segment.units ?? 'unknown')+
        '; extensive normalization = '+(segment.normalization ?? 'unknown')+(segment.normalizationSource ? ' ('+segment.normalizationSource+')' : ''),
        '# columns: record_index\tsource_line\t'+indices.map(i=>flat(segment.columns[i].name)).join('\t'),
        '# units: index\tline\t'+indices.map(i=>flat(segment.columns[i].unit ?? 'unknown')).join('\t')];
    for (const i of rowIndices ?? segment.rows.keys()) {
        if (!Number.isInteger(i) || i<0 || i>=segment.rows.length) throw new RangeError('Invalid thermo row.');
        const row=segment.rows[i];
        out.push([i+1,row.line,...indices.map(n=>row.values[n] ?? 'NaN')].join('\t'));
    }
    return out.join('\n')+'\n';
}
