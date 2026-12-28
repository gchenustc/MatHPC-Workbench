import {atIndex,auditLines,datTable,finite,integer,real,requireAudit,words} from './output-audit.mjs';
import {printedRadius,withinPrint} from './reported-cutoff.mjs';

const startProgram=/\bPROGRAM STARTED AT\b/i,endProgram=/\bPROGRAM ENDED AT\b/i;
const energy=/^\s*ENERGY\|\s+Total FORCE_EVAL\b/i;
const mdStep=/^\s*MD\|\s+Step number\s+(\d+)/i;
const mdInit=/^\s*MD_INI\|\s+MD initialization/i;
const optStep=/^\s*(?:Informations at step\s*=\s*|OPT\|\s*Step number\s+)(\d+)/i;
const optStart=/^\s*OPTIMIZATION STEP\s*[:=]?\s*(\d+)/i;
const scfStart=/^\s*(?:SCF WAVEFUNCTION OPTIMIZATION|Step\s+Update method\s+Time\s+Convergence)/i;
const population=/^\s*(Mulliken Population Analysis|Hirshfeld(?:-I)? Charges)\s*$/i;
const bsseHeader=/\bBSSE CALCULATION\s+FRAGMENT CONF:\s*([01]+)\s+FRAGMENT SUBCONF:\s*([01]+)/i;
const hasSignal=s=>energy.test(s)||scfStart.test(s)||population.test(s)||
    /SCF run (?:NOT converged|converged in|failed)|Leaving inner SCF loop after reaching/i.test(s);

function launches(lines){
    const ranges=[];
    let start=0,global=false;
    for(let i=0;i<lines.length;i++){
        const s=lines[i],runType=/^\s*GLOBAL\|\s*Run type\s+/i.test(s);
        if(startProgram.test(s)||global&&runType){
            if(start<i)ranges.push([start,i]);
            start=i;global=false;
        }
        if(runType)global=true;
        if(endProgram.test(s)){
            ranges.push([start,i+1]);start=i+1;global=false;
        }
    }
    if(start<lines.length)ranges.push([start,lines.length]);
    return ranges;
}

// Standard CP2K writes MD| Step number *after* the corresponding FORCE_EVAL.
// Handle explicit step-first excerpts too. Do not manufacture a step number
// for MD_INI, nor borrow a subsequent time for an incomplete evaluation.
export function cp2kRuns(lines){
    const runs=[];
    for(const [start,end] of launches(lines)){
        let firstSignal=end,firstMarker=end,outer=false,expected=null,runType='';
        const markers=[],energies=[],fragments=[],limits=new Map(),starts=[];
        for(let i=start;i<end;i++){
            const s=lines[i];
            let m;
            if(/^\s*Outer loop SCF in use/i.test(s))outer=true;
            if(scfStart.test(s)||/^\s*SCF PARAMETERS\b/.test(s))outer=false;
            if((m=/^\s*max_scf\s*([:=]?)\s*(\d+)\s*$/i.exec(s))&&(!outer||m[1])){
                limits.set(i,{value:integer(m[2],1),line:i+1});
            }
            if((m=/^\s*-?\s*Atoms:\s+(\d+)\s*$/i.exec(s)))expected=integer(m[1],1);
            if((m=/^\s*GLOBAL\|\s*Run type\s+(\S+)/i.exec(s)))runType=m[1];
            if((m=mdStep.exec(s)??optStep.exec(s))||mdInit.test(s)){
                firstMarker=Math.min(firstMarker,i);
                markers.push({index:i,step:m?integer(m[1]):null,initial:!m});
            }
            if((m=optStart.exec(s)))starts.push({index:i,step:integer(m[1])});
            if(bsseHeader.test(s))fragments.push(i);
            const value=energy.test(s);
            if(value)energies.push(i);
            if(hasSignal(s))firstSignal=Math.min(firstSignal,i);
        }
        if(firstSignal===end)continue;
        let limit=null,scan=start;
        const frames=[];
        const frame=(from,to,marker={})=>{
            if(from>=to)return;
            let {index,step=null,initial=false}=marker;
            for(;scan<from;scan++)if(limits.has(scan))limit=limits.get(scan);
            let time=null,signal=false;
            for(let i=from;i<to;i++){
                const s=lines[i];
                if(!signal&&hasSignal(s))signal=true;
                // GEO_OPT typically prints a start marker and a matching
                // OPT| report. The former alone can also identify a cut tail.
                const prefix=optStart.exec(s);
                if(prefix){
                    const n=integer(prefix[1]);
                    requireAudit(n!=null&&(step==null||step===n),'优化步号前后矛盾。','Conflicting optimization steps.',i+1);
                    index??=i;step=n;
                }
                const m=/^\s*MD\|\s+Time \[fs\]\s+(\S+)/i.exec(s);
                if(m)time=real(m[1]);
            }
            if(signal||index!=null)frames.push({from,to,step,time,initial,limit,markerLine:index==null?null:index+1});
        };
        if(markers.length){
            if(firstMarker<firstSignal){
                for(const [j,m] of markers.entries())frame(m.index,markers[j+1]?.index??end,m);
            }else{
                let from=start;
                for(const m of markers){
                    let to=m.index+1;
                    while(to<end&&!mdStep.test(lines[to])&&!optStep.test(lines[to])&&
                        /^\s*(?:MD(?:_INI)?\||OPT\||$)/i.test(lines[to]))to++;
                    frame(from,to,m);from=to;
                }
                frame(from,end);
            }
        }else if(starts.length){
            frame(start,starts[0].index);
            for(const [j,m] of starts.entries())frame(m.index,starts[j+1]?.index??end,m);
        }else if(fragments.length){
            fragments.forEach((pos,j)=>frame(pos,fragments[j+1]??end));
        }else{
            let from=start;
            for(const pos of energies){frame(from,pos+1);from=pos+1;}
            frame(from,end);
        }
        let run,lastStep=null,lastTime=null;
        for(const f of frames){
            if(!run||f.initial||f.step!=null&&lastStep!=null&&f.step<=lastStep||
                f.time!=null&&lastTime!=null&&f.time<lastTime){
                run={frames:[],limits,expected,runType:fragments.length?'BSSE':runType};runs.push(run);
                lastStep=lastTime=null;
            }
            run.frames.push(f);
            if(f.step!=null)lastStep=f.step;
            if(f.time!=null)lastTime=f.time;
        }
    }
    return runs;
}

// https://manual.cp2k.org/cp2k-2026_2-branch/CP2K_INPUT/FORCE_EVAL/DFT/PRINT/HIRSHFELD.html
// UKS Mulliken and Hirshfeld tables reverse the spin and charge columns.
// Require the printed header. A restricted calculation has no signed spin
// evidence, even when the total charge happens to be zero.
function partition(s){
    const m=population.exec(s);
    if(m)return m[1].split(' ')[0].toLowerCase();
}
function readPopulation(lines,i,end,expected){
    const method=partition(lines[i]);
    const data={method,line:i+1,sites:new Map(),complete:false};
    let spin=false,header=false,charge=0,moment=0,chargeRadius=0,momentRadius=0;
    for(let j=i+1;j<end;j++){
        const s=lines[j].trim();
        if(!s)continue;
        if(/^#?\s*Total charge\b/i.test(s)){
            const tail=s.replace(/^#?\s*Total charge(?:\s+and\s+spin)?\s*/i,'');
            if(tail){
                const totals=words(tail);
                if(!totals.map(real).every(finite))return data;
                const q=totals.at(method==='mulliken'&&spin?-2:-1);
                if(!withinPrint(charge,real(q),chargeRadius+printedRadius(q)))return data;
                if(method==='mulliken'&&spin&&!withinPrint(moment,real(totals.at(-1)),momentRadius+printedRadius(totals.at(-1))))return data;
            }
            data.complete=header&&data.sites.size>0&&(!expected||data.sites.size===expected)&&
                [...data.sites.keys()].every(id=>id<=data.sites.size);
            return data;
        }
        if(/^#\s*Atom\s+Element\s+Kind\b/i.test(s)){
            spin=/Spin moment/i.test(s);
            const valid=spin?(method==='mulliken'?/Net charge\s+Spin moment$/i:/Spin moment\s+Net charge$/i):/Net charge$/i;
            if(!valid.test(s)||header)return data;
            header=true;data.spin=spin;continue;
        }
        const fields=words(s),id=integer(fields[0],1),kind=integer(fields[2],1);
        const n=(method==='mulliken'?5:6)+(spin?2:0);
        if(!header||fields.length!==n||!id||!kind||data.sites.has(id)||!/^[a-z][\w+-]*$/i.test(fields[1])||
            !fields.slice(3).map(real).every(finite))return data;
        const qFirst=method==='mulliken'&&spin;
        const q=fields.at(qFirst?-2:-1),m=fields.at(qFirst?-1:-2);
        if(spin){
            const [a,b]=fields.slice(-4,-2);
            if(!withinPrint(real(a)-real(b),real(m),printedRadius(a)+printedRadius(b)+printedRadius(m)))return data;
            moment+=real(m);momentRadius+=printedRadius(m);
        }
        charge+=real(q);chargeRadius+=printedRadius(q);
        data.sites.set(id,{id,element:fields[1],kind,line:j+1,charge:real(q),spin:spin?real(m):null});
    }
    return data;
}
function populationFrames(lines,run){
    return run.frames.map(f=>{
        const tables=[];
        let failed=false;
        for(let i=f.from;i<f.to;i++){
            if(partition(lines[i]))tables.push(readPopulation(lines,i,f.to,run.expected));
            if(/SCF run NOT converged|SCF run failed/i.test(lines[i]))failed=true;
        }
        return {...f,tables,failed};
    });
}
function groupIds(group,reference){
    if(!group?.trim())return [...reference.sites.keys()];
    const ids=new Set();
    for(const part of group.trim().split(/[\s,，]+/)){
        const m=/^(\d+)(?:[-–](\d+))?$/.exec(part),a=integer(m?.[1],1),b=integer(m?.[2]??a,1);
        requireAudit(a&&b>=a&&b-a+ids.size<50000,'请填写原子编号或范围，如 1,3-5，最多 5 万个。','Use IDs or ranges such as 1,3-5. Maximum 50,000 IDs.');
        for(let id=a;id<=b;id++){
            requireAudit(!ids.has(id),'原子编号重复。','Repeated atom ID.');
            ids.add(id);
        }
    }
    return [...ids];
}
export function chargeOptions(text){
    const lines=auditLines(text);
    return cp2kRuns(lines).map(r=>{
        const methods=new Set();
        for(const frame of r.frames)for(let i=frame.from;i<frame.to;i++){
            const method=partition(lines[i]);
            if(method)methods.add(method);
        }
        return {methods:[...methods],line:r.frames[0].from+1};
    });
}
export function auditCharge(text,{run=0,method,group=''}={}){
    const lines=auditLines(text),runs=cp2kRuns(lines);
    requireAudit(runs.length,'找不到 CP2K 的原子布居记录。','No CP2K populations found.');
    const selected=atIndex(runs,run);
    requireAudit(!/BSSE/i.test(selected.runType),'BSSE 子体系不能用作时间线。','BSSE subsystems cannot form a timeline.');
    const frames=populationFrames(lines,selected);
    const methods=[...new Set(frames.flatMap(f=>f.tables.map(t=>t.method)))];
    method=method||methods[0];
    const tables=frames.map(f=>f.tables.filter(t=>t.method===method));
    const reference=tables.find((list,i)=>list.length===1&&list[0].complete&&!frames[i].failed)?.[0];
    requireAudit(reference,'所选段缺少完整的布居表。请核对分区、原子行、自旋和 Total Charge。','No complete population table in this run. Check the partition, atom rows, spin and Total Charge.',tables.find(t=>t.length)?.[0].line);
    const ids=groupIds(group,reference);
    requireAudit(ids.length&&ids.every(id=>reference.sites.has(id)),'首份完整布居表不含所选编号。','The first complete population table lacks a selected ID.',reference.line);
    const rows=frames.map((frame,i)=>{
        const table=tables[i][0];
        const row={index:i+1,step:frame.step,time:frame.time,initial:frame.initial,
            line:table?.line??frame.markerLine??frame.from+1,markerLine:frame.markerLine,charge:null,spin:null};
        if(frame.failed)return {...row,status:'failed'};
        if(!table)return {...row,status:'missing'};
        if(tables[i].length!==1)return {...row,status:'duplicate'};
        if(!table.complete||table.sites.size!==reference.sites.size)return {...row,status:'incomplete'};
        const sites=ids.map(id=>table.sites.get(id));
        if(sites.some(a=>!a))return {...row,status:'missing'};
        if([...table.sites.values()].some(a=>{
            const ref=reference.sites.get(a.id);
            return a.kind!==ref.kind||a.element!==ref.element;
        }))return {...row,status:'identity'};
        const charge=sites.reduce((s,a)=>s+a.charge,0),spin=table.spin?sites.reduce((s,a)=>s+a.spin,0):null;
        if(!finite(charge)||table.spin&&!finite(spin))return {...row,status:'incomplete'};
        return {...row,status:table.spin?'ok':'noSpin',charge,spin,sites};
    });
    const meta={check:'CP2K populations',run:+run+1,partition:method,ids:ids.join(','),reference_line:reference.line,
        charge:'e',spin:'N_alpha - N_beta',time:'fs, no inferred time or step'};
    const dat=datTable(meta,['evaluation','step','time_fs','charge_e','signed_spin','status','table_line','step_line','atom_lines'],
        rows.map(r=>[r.index,r.step,r.time,r.charge,r.spin,r.status,r.line,r.markerLine,r.sites?.map(a=>a.line).join(',')]));
    return {run:+run,methods,method,rows,ids,sites:ids.map(id=>reference.sites.get(id)),dat};
}

// CONF specifies the basis. SUB_CONF specifies which fragments are real.
// https://manual.cp2k.org/cp2k-2026_2-branch/CP2K_INPUT/FORCE_EVAL/BSSE/CONFIGURATION.html
// The CP2K BSSE driver prints a rounded six-decimal check. Recompute from
// the individual converged energy records, never from its summary alone.
const configurations=new Map([['11/11','AB'],['10/10','A'],['01/01','B'],['11/10','A*'],['11/01','B*']]);
function bsseBlock(lines,from,to){
    const match=bsseHeader.exec(lines[from]),key=match[1]+'/'+match[2],label=configurations.get(key);
    requireAudit(label,'仅支持双片段的 5 种标准构型。','Expected the five standard two-fragment configurations.',from+1);
    const row={key,label,line:from+1};
    let converged=false,failed=false;
    const totals=[],evaluations=[];
    function identity(key,value,line){
        if(key==='multiplicity'&&value===0)return; // CP2K uses 0 for automatic multiplicity.
        requireAudit(Number.isSafeInteger(value)&&(key!=='multiplicity'||value>=1)&&
            (row[key]==null||row[key]===value),
            '构型和 DFT 的电荷或多重度不符。','Configuration and DFT charge or multiplicity differ.',line);
        row[key]=value;
    }
    for(let i=from+1;i<to;i++){
        const s=lines[i].trim();
        let m;
        if((m=/CHARGE\s*=\s*([+-]?\d+)\s+MULTIPLICITY\s*=\s*(\d+)(?:\s|$)/i.exec(s))){
            identity('charge',+m[1],i+1);identity('multiplicity',+m[2],i+1);
        }
        if((m=/^DFT\|\s+(Charge|Multiplicity)\s+([+-]?\d+)\s*$/i.exec(s))){
            identity(m[1].toLowerCase(),+m[2],i+1);
        }
        if(/SCF run NOT converged|\bABORT\b|SCF run failed|outer SCF loop NOT converged/i.test(s))failed=true;
        if(/SCF run converged in\s+[1-9]\d*\s+steps?/i.test(s))converged=true;
        // Outer SCF prints intermediate "Total energy" after each inner limit.
        if(!converged)continue;
        if((m=/^Total energy:\s+(\S+)\s*$/i.exec(s)))totals.push({value:real(m[1]),energyLine:i+1,token:m[1]});
        if(energy.test(s)){
            const t=/\[(?:a\.u\.|hartree)\]\s*:?\s*(\S+)\s*$/i.exec(s);
            evaluations.push({value:real(t?.[1]),energyLine:i+1,token:t?.[1]});
        }
    }
    requireAudit(converged&&!failed,'缺乏收敛证据或有明确失败，请检查 '+label+'。','Missing convergence or explicit failure in '+label+'.',row.line);
    const values=evaluations.length?evaluations:totals;
    requireAudit(values.length===1&&finite(values[0].value),'每个构型须有且仅有一份有效的 Hartree 能量。','Each configuration requires one valid energy in Hartree.',row.line);
    return {...row,...values[0],kind:evaluations.length?'FORCE_EVAL':'SCF'};
}
export function auditBsse(text){
    const lines=auditLines(text),jobs=[];
    for(const [start,end] of launches(lines)){
        const headers=[];
        for(let i=start;i<end;i++)if(bsseHeader.test(lines[i]))headers.push(i);
        if(headers.length)jobs.push({headers,end});
    }
    requireAudit(jobs.length===1,'请选择一次完整的双片段 BSSE 运行。','Select exactly one complete two-fragment BSSE run.');
    const {headers,end}=jobs[0];
    requireAudit(headers.length===5,'需要五组构型，缺项或多项时无法校正。','All five configurations are required, without extra records.',headers[0]+1);
    const map=new Map();
    for(const [j,from] of headers.entries()){
        const row=bsseBlock(lines,from,headers[j+1]??end);
        requireAudit(!map.has(row.label),'有重复的片段构型。','Duplicate fragment configuration.',row.line);
        map.set(row.label,row);
    }
    const rows=[...configurations.values()].map(label=>map.get(label));
    const [ab,a,b,ag,bg]=rows;
    requireAudit(rows.every(r=>r.kind===ab.kind),'构型间能量来源不同。','Energy sources differ across configurations.',ab.line);
    for(const [mono,ghost] of [[a,ag],[b,bg]]){
        for(const k of ['charge','multiplicity']){
            requireAudit(mono[k]===ghost[k],'加幽灵基组前后，单体的电荷或多重度不一致。','Monomer charge or multiplicity differs with ghost basis.',ghost.line);
        }
    }
    requireAudit(!rows.some(r=>r.charge!=null)||rows.every(r=>finite(r.charge))&&ab.charge===a.charge+b.charge,
        '复合物的电荷与两片段总和不符。','Complex charge does not match the fragment sum.',ab.line);
    const raw=ab.value-a.value-b.value,corrected=ab.value-ag.value-bg.value;
    const shift=corrected-raw,cpTotal=ab.value+shift;
    requireAudit([raw,corrected,shift,cpTotal].every(finite),'能量差超出范围。','Energy difference is out of range.');
    const checks=[];
    for(let i=headers[0];i<end;i++){
        const m=/(BSSE-free interaction energy|CP-corrected Total energy):\s+(\S+)/i.exec(lines[i]);
        if(!m)continue;
        const value=/^BSSE/i.test(m[1])?corrected:cpTotal,reported=real(m[2]);
        // Include uncertainty from every printed operand in the outer bound.
        const radius=printedRadius(m[2])+rows.reduce((sum,row)=>sum+printedRadius(row.token),0);
        requireAudit(withinPrint(value,reported,radius),'重算与 CP2K 汇总不符。请检查片段、能量和计算设置。','Recomputed energy differs from the CP2K summary. Check fragments, energies and settings.',i+1);
        checks.push({name:m[1],value,reported,line:i+1});
    }
    const meta={check:'BSSE',units:'Ha',energy_source:ab.kind,ghost:'A* = A in AB basis, B* = B in AB basis',
        raw:'AB - A - B',counterpoise:'AB - A* - B*',raw_Ha:raw,corrected_Ha:corrected,corrected_minus_raw_Ha:shift,
        CP_total_Ha:cpTotal,summary_lines:checks.map(c=>c.line).join(',')||null};
    const dat=datTable(meta,['fragment','CONF','SUB_CONF','energy_Ha','charge_e','multiplicity','configuration_line','energy_line'],
        rows.map(r=>[r.label,...r.key.split('/'),r.value,r.charge,r.multiplicity,r.line,r.energyLine]));
    return {rows,raw,corrected,shift,cpTotal,checks,dat};
}
