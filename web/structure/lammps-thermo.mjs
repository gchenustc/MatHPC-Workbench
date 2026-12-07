// Text thermo, multi-line thermo and LAMMPS' documented compact YAML records.
// Keep file order and source line numbers. Input commands in a log are metadata only.
const one = 'step temp epair emol etotal press'.split(' ');
const multi = 'etotal ke temp pe ebond eangle edihed eimp evdwl ecoul elong press'.split(' ');
const yaml = 'step temp ke pe ebond eangle edihed eimp evdwl ecoul elong press'.split(' ');
const energies = new Set('pe ke etotal enthalpy ecouple econserve evdwl ecoul epair ebond eangle edihed eimp emol elong etail'.split(' '));
const lengths = new Set('lx ly lz xlo xhi ylo yhi zlo zhi xy xz yz cella cellb cellc xlat ylat zlat avecx avecy avecz bvecx bvecy bvecz cvecx cvecy cvecz'.split(' '));
const pressures = new Set('press pxx pyy pzz pxy pxz pyz'.split(' '));
const counts = new Set('step elapsed elaplong atoms bonds angles dihedrals impropers nbuild ndanger part'.split(' '));
const names = new Map(Object.entries({
    poteng:'pe', kineng:'ke', toteng:'etotal', volume:'vol', e_vdwl:'evdwl', e_coul:'ecoul',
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
function number(token) {
    if (!numeric.test(token)) return null;
    const value = Number(token.replace(/[dD]/,'e'));
    return Number.isFinite(value) ? value : null;
}
function timeTolerance(token,value,style) {
    const match=/^[+-]?\d*(?:\.(\d*))?(?:[eEdD]([+-]?\d+))?$/.exec(token);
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
function freshContext() {
    return {kind:'unknown',units:null,norm:null,defaults:false,dimension:null,fields:null,aliases:new Map(),running:false};
}
function columnsFor(raw,ctx) {
    const columns = raw.map((name,i) => {
        let key = canonical(name);
        const declared = ctx.fields?.[i];
        const renamed = ctx.aliases.get(i) ?? ctx.aliases.get(declared);
        if (declared && renamed === name) key = declared;
        // Named selectors work without seeing the thermo_style declaration.
        if (!declared) {
            const matches = [...ctx.aliases].filter(([selector,alias]) => typeof selector === 'string' && alias === name);
            if (matches.length === 1) key = matches[0][0];
        }
        return {name,key,unit:thermoColumnUnit(key,ctx.units,normalization(ctx),ctx.dimension)};
    });
    for (const key of ['step','time']) {
        const matches=columns.filter(column=>column.key===key);
        if (matches.length > 1) for (const column of matches) {
            column.key=null;
            column.unit=null;
        }
    }
    return columns;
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
    const segments = [], diagnostics = [];
    const warn = (line,message) => diagnostics.push({line,message});
    const tail = incompleteTail && !!lines.at(-1);
    if (tail) lines.pop();
    let ctx = freshContext(), segment = null, pending = null, yamlData = false;
    let yamlStart = null, lastClosed = null, summary = null, waitingSummary = null, breakNext = false;

    function start(style,raw,startLine,columns=columnsFor(raw,ctx)) {
        segment = {id:segments.length+1,style,kind:ctx.kind,units:ctx.units,dimension:ctx.dimension,
            normalization:normalization(ctx),columns,rows:[],startLine,endLine:startLine,complete:false,summary:[]};
        return segment;
    }
    function close(complete=false) {
        if (segment?.rows.length) {
            segment.complete = complete;
            segments.push(segment);
            lastClosed = segment;
        }
        segment = null;
        yamlData = false;
        breakNext = false;
    }
    function skipRecord(line,message) {
        warn(line,message);
        if (segment?.rows.length) breakNext = true;
    }
    function row(tokens,line) {
        const values = tokens.map(number);
        let step=null, time=null, timeRounding=0;
        const bad=[];
        segment.columns.forEach(({key,name},i) => {
            if (key === 'step') {
                if (!Number.isSafeInteger(values[i])) values[i]=null;
                step=values[i];
            }
            if (key === 'time') {
                time=values[i];
                if (time !== null) timeRounding=timeTolerance(tokens[i],time,segment.style);
            }
            if (values[i] === null) bad.push(name);
        });
        if (bad.length) warn(line,'Missing or invalid numeric value: '+bad.join(', '));
        const prior=segment.rows.at(-1);
        if (prior && ((step !== null && prior.step !== null && step <= prior.step) ||
                (time !== null && prior.time !== null && time < prior.time))) {
            const previous = segment;
            close();
            start(previous.style,null,line,previous.columns);
            yamlData = previous.style === 'yaml';
            warn(line,'Non-increasing step or reversed simulation time; opened a separate segment.');
        }
        segment.rows.push({values,line,step,time,timeTolerance:timeRounding,...(breakNext && {breakBefore:true})});
        breakNext = false;
        segment.endLine=line;
    }
    function flushMulti(eof=false) {
        if (!pending) return;
        const {line,step,cpu,pairs,lastLine}=pending;
        pending=null;
        const fields=pairs.map(pair=>pair[0]);
        const old=segment?.columns.slice(2).map(c=>c.name);
        if (!fields.length || (old && (old.length!==fields.length || old.some((n,i)=>n!==fields[i]))) ||
            (eof && !old && (!ctx.fields || ctx.fields.length!==fields.length))) {
            skipRecord(line,'Incomplete or inconsistent multi-line thermo record omitted.');
            return;
        }
        if (!segment) {
            const prefix=[{name:'Step',key:'step',unit:'step'},{name:'CPU',key:'cpu',unit:'s'}];
            const columns=columnsFor(fields,ctx).map(column=>column.key==='step' ? {...column,key:null} : column);
            start('multi',null,line,[...prefix,...columns]);
        }
        row([step,cpu,...pairs.map(pair=>pair[1])],line);
        segment.rows.at(-1).endLine=lastLine;
        segment.endLine=lastLine;
    }
    function finish(complete=false) {
        flushMulti(!complete);
        close(complete);
        yamlStart=null;
    }
    function tryHeader(fields) {
        if (!fields.every(s=>fieldToken.test(s) && !numeric.test(s))) return false;
        const known=fields.map(f=>names.has(f.toLowerCase()) || customField.test(f));
        const hasStep=fields.some(f=>canonical(f)==='step');
        if (known.every(Boolean) && (ctx.running || (hasStep && fields.length > 1))) return true;
        if (hasStep && known.some((v,i)=>v && canonical(fields[i])!=='step')) return true;
        // An echoed run/setup line supplies context for fully user-named columns.
        return ctx.running && !segment && fields.every(f=>/^[\w.\-[\]]+$/.test(f));
    }
    for (let i=0;i<lines.length;i++) {
        const line=i+1, s=lines[i].trim();
        if (!s || s.startsWith('#')) continue;
        if (/^(?:WARNING|ERROR)(?:\s+on\s+proc\s+\d+)?\s*:/i.test(s)) {
            warn(line,s);
            if (/^ERROR/i.test(s)) { finish(); ctx.running=false; }
            continue;
        }
        if (/^LAMMPS\s*\(/.test(s) || /^clear\s*(?:#.*)?$/.test(s)) {
            finish(); ctx=freshContext(); lastClosed=null; summary=null; waitingSummary=null;
            continue;
        }
        if (/^Loop time of\s/i.test(s)) {
            finish(true); ctx.running=false; continue;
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

        const tokens=s.replace(/\s+#.*$/,'').split(/\s+/);
        const [cmd,arg]=tokens;
        if (cmd==='units' || /^Unit style\s*:/i.test(s)) {
            finish();
            const unit=cmd==='units' ? arg : s.split(':')[1]?.trim();
            ctx.units=Object.hasOwn(systems,unit) ? unit : null;
            continue;
        }
        if (cmd==='dimension') { finish(); ctx.dimension=arg==='2' ? 2 : arg==='3' ? 3 : null; continue; }
        if (cmd==='thermo_style') {
            finish();
            ctx.fields=arg==='custom' && tokens.slice(2).every(f=>!/[\x24*]/.test(f)) ? tokens.slice(2)
                : ({one,multi,yaml})[arg] ?? null;
            ctx.norm=null; ctx.defaults=true; ctx.aliases.clear();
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
                    if (selector==='default') { ctx.aliases.clear(); continue; }
                    const alias=tokens[++n];
                    if (!selector || !alias) break;
                    const pos=Number(selector);
                    ctx.aliases.set(Number.isInteger(pos) ? pos>0 ? pos-1 : ctx.fields?.length+pos : selector,alias);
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
            flushMulti();
            if (segment && segment.style!=='multi') close();
            pending={line,step:m[1],cpu:m[2],pairs:[],lastLine:line};
            continue;
        }
        if (pending) {
            const pairs=[...s.matchAll(/([^\s=]+)\s*=\s*([^\s=]+)/g)];
            if (pairs.length && s.replace(/([^\s=]+)\s*=\s*([^\s=]+)/g,'').trim()==='') {
                pending.pairs.push(...pairs.map(p=>[p[1],p[2]])); pending.lastLine=line; continue;
            }
            flushMulti(true);
        }
        if (segment?.style==='one' && (numeric.test(tokens[0]) || tokens.every(t=>numeric.test(t) || /^\*+$/.test(t)))) {
            if (tokens.length===segment.columns.length) row(tokens,line);
            else skipRecord(line,'Incomplete or mismatched thermo row omitted.');
            continue;
        }
        if (tryHeader(tokens)) {
            // A nearby numeric row distinguishes headers from ordinary log messages.
            let j=i+1;
            while (j<lines.length && (!lines[j].trim() || /^\s*(?:#|WARNING\s*:)/i.test(lines[j]))) j++;
            if (j<lines.length && numeric.test(lines[j].trim().split(/\s+/,1)[0])) {
                close(); start('one',tokens,line);
            }
        }
    }
    finish();
    if (tail) warn(lines.length+1,'Final line is still incomplete and was omitted.');
    return {sourceName,segments,diagnostics};
}

function flat(value) {return String(value).replace(/[\t\r\n]/g,' ');}
export function exportLammpsDat(segment,columnIndices,{sourceName='',rowIndices}={}) {
    const indices=columnIndices ?? segment.columns.map((_,i)=>i);
    if (!indices.length || indices.some(i=>!Number.isInteger(i) || i<0 || i>=segment.columns.length)) throw new RangeError('Select valid thermo columns.');
    const out=['# LAMMPS thermo'+(sourceName?' from '+flat(sourceName):''),
        '# segment = '+segment.id+'; kind = '+segment.kind+'; unit style = '+(segment.units ?? 'unknown')+
        '; extensive normalization = '+(segment.normalization ?? 'unknown'),
        '# columns: record_index\tsource_line\t'+indices.map(i=>flat(segment.columns[i].name)).join('\t'),
        '# units: index\tline\t'+indices.map(i=>flat(segment.columns[i].unit ?? 'unknown')).join('\t')];
    for (const i of rowIndices ?? segment.rows.keys()) {
        if (!Number.isInteger(i) || i<0 || i>=segment.rows.length) throw new RangeError('Invalid thermo row.');
        const row=segment.rows[i];
        out.push([i+1,row.line,...indices.map(n=>row.values[n] ?? 'NaN')].join('\t'));
    }
    return out.join('\n')+'\n';
}
