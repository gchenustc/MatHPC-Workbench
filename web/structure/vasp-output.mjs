import {confirmedScf,ediffSetting,scfChange,vaspFailure,vaspLimit} from './vasp-scf-check.mjs';
import {printedRadius,withinPrint} from './reported-cutoff.mjs';
import {scanLines} from './md-stream.mjs';

const NUM = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eEdD][+-]?\\d+)?';
const tokens = new RegExp(NUM,'g');
const atStart = source => new RegExp('^'+source,'i');
const energy = atStart('free\\s+energy\\s+TOTEN\\s*=\\s*('+NUM+')\\s+eV\\b');
// Never rescue a numeric prefix from a damaged exponent or suffix.
const zeroEnergy = atStart('energy\\s+without\\s+entropy\\s*=\\s*('+NUM+')\\s+energy\\s*\\(\\s*sigma\\s*->\\s*0\\s*\\)\\s*=\\s*('+NUM+')(?=$|\\s)');
const pressure = atStart('external\\s+pressure\\s*=\\s*('+NUM+')\\s+kB\\b');
const electron = atStart('number\\s+of\\s+electron\\s+'+NUM+'\\s+magnetization\\s+(.+)$');
const volume = atStart('volume\\s+of\\s+cell\\s*:\\s*('+NUM+')');
const fermi = atStart('E-fermi\\s*:\\s*('+NUM+')');
const ekin = atStart('kinetic\\s+energy\\s+EKIN\\s*=\\s*('+NUM+')(?=$|\\s)');
const latticeKinetic = atStart('kin\\.\\s+lattice\\s+EKIN_LAT\\s*=\\s*('+NUM+')(?=$|\\s|\\()');
const etotal = atStart('total\\s+energy\\s+ETOTAL\\s*=\\s*('+NUM+')');
const temperature = new RegExp('\\(\\s*temperature\\s+('+NUM+')\\s*K\\s*\\)','i');
const delta = atStart('total\\s+energy-change\\s*\\(2\\.\\s*order\\)\\s*:\\s*('+NUM+')\\s*\\(\\s*('+NUM+')');
const setting = new RegExp('\\b(IBRION|NSW|NIONS|NWRITE|ISIF|ISPIN|LORBIT|NELM|EDIFFG|EDIFF|POTIM|PSTRESS|TEBEG|TEEND|MDALGO|SMASS|NBLOCK|KBLOCK|ENCUT|ISMEAR|SIGMA|NELECT)\\s*=\\s*('+NUM+')(?=$|[\\s;,!#])','g');
// Only settings used for static-run comparisons, not unrelated logging controls.
const comparedSettings=new Set(['NIONS','NSW','IBRION','NELM','EDIFF','ISPIN','ISMEAR','SIGMA','NELECT','ISIF','PSTRESS']);
const mdSettings=new Set(['POTIM','TEBEG','TEEND','MDALGO','SMASS','NBLOCK','KBLOCK']);
const iterator = /^-+\s*Iteration\s+(\d+)\s*\(\s*(\d+)\s*\)/i;
const separator = /^-{4,}$/;
const axisMark = /^magnetization\s*\(\s*([xyz])\s*\)\s*$/i;
const completeTiming = /^General timing and accounting informations?\s+for this job/i;
// Keep normal EDIFF and model error estimates out of termination checks.
const fatalMessage=/VERY BAD NEWS!|^(?:\|\s*)?(?:FATAL ERROR\b|ERROR(?:\s+in\b|\s*:|\s+(?:FEXCF|EDDDAV|EDDRMM|EDDIAG|ZHEGV|ZPOTRF)\s*:)|ZBRENT:\s*fatal error)/i;
const CHUNK = 1024*1024;
const MAX_STEPS = 300_000;
const MAX_IONS = 100_000;

const number = text => Number(text?.replace(/[dD]/g,'E'));
function numbers(line) {
    const values = line.match(tokens)?.map(number);
    return values?.every(Number.isFinite) && !line.replace(tokens,'').trim() ? values : null;
}

function kind(settings) {
    if (settings.NSW === 0 || settings.IBRION === -1) return 'static';
    if (settings.IBRION === 0) return 'md';
    if ([1,2,3].includes(settings.IBRION)) return 'relaxation';
    return 'other';
}
const location = (line,start,end) => ({line,start,end});
const runInfo = run => ({id:run.id,version:run.version,settings:run.settings,species:run.species,saxis:run.saxis,
    cutoffRadius:run.cutoffRadius,conflictingHeader:run.conflictingHeader,
    conflictingMdHeader:run.conflictingMdHeader,irregularSteps:run.irregularSteps,
    potentials:run.potentials,functional:run.functional,headerVolume:run.headerVolume,headerLattice:run.headerLattice,
    kind:run.kind,count:run.count,kmesh:run.kmesh,finished:run.finished,ionicConverged:run.ionicConverged,
    partial:run.partial,missingSteps:run.missingSteps,failed:run.failed,failureLine:run.failureLine});

export function cellMetrics(vectors) {
    const [a,b,c] = vectors;
    const lengths = vectors.map(v=>Math.hypot(...v));
    if (lengths.some(value=>!value)) return {};
    const angle = (i,j) => {
        const dot = vectors[i].reduce((sum,n,k)=>sum+n*vectors[j][k],0)/(lengths[i]*lengths[j]);
        return Math.acos(Math.min(1,Math.max(-1,dot)))*180/Math.PI;
    };
    const det = a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]);
    return {a:lengths[0],b:lengths[1],c:lengths[2],alpha:angle(1,2),beta:angle(0,2),gamma:angle(0,1),volume:Math.abs(det)};
}

function buildSpecies(types,counts,nions) {
    if (!counts?.length || counts.some(n=>!Number.isSafeInteger(n) || n<1) ||
        counts.reduce((sum,n)=>sum+n,0)!==nions) return [];
    let start=1;
    return counts.map((count,i)=>{
        const element = types[i] || '';
        const group = {element,first:start,last:start+count-1};
        start += count;
        return group;
    });
}

export async function parseOutcar({size,read,progress,report,signal,resume}) {
    if (!Number.isSafeInteger(size) || size < 1) throw Error('OUTCAR 文件为空。');
    const base=resume?.checkpoint, start=base?.offset || 0, prefix=base?.count || 0;
    const runs=resume ? resume.runs.slice(0,base.run.id-1).map(row=>({...row})).concat({...base.run}) : [];
    const records=resume ? resume.records.slice(0,prefix) : [];
    let run=runs.at(-1), step, table, lattice, phase, electronic, pending=[], recognized=Boolean(base),checkpoint=base;
    function startRun(version = '') {
        run = {id:runs.length+1,version,settings:{},types:[],species:[],count:0,kind:'other',
            finished:false,ionicConverged:false,partial:false,missingSteps:0};
        runs.push(run);
    }
    function freezeHeader() {
        if (run.headerReady) return;
        run.kind = kind(run.settings);
        run.species = buildSpecies(run.types,run.counts,run.settings.NIONS);
        if (run.counts && run.settings.NIONS!=null && !run.species.length) run.conflictingHeader=true;
        run.headerReady = true;
    }
    function startStep(n,ref) {
        freezeHeader();
        const {incompleteScf,...current}=run;
        checkpoint={offset:ref.start,line:ref.line,count:records.length,run:current};
        step = {run:run.id,step:n,data:{},refs:{step:ref},tables:{},scfCount:0,scfConverged:false,complete:false};
        electronic = undefined;
        phase = 'scf';
    }
    function publish() {
        if (!report) return;
        report({runs:runs.map(runInfo),records:pending},{runs,records});
        pending = [];
    }
    function saveStep(boundary = false) {
        if (!step) return;
        if (table || lattice) step.partial = true;
        table = lattice = null;
        const mdComplete = (run.kind !== 'md' && !step.md) || step.thermoComplete || step.loopComplete;
        const energyComplete = Object.hasOwn(step.data,'toten') && (step.energyPair || step.loopComplete || run.finished || boundary);
        if (energyComplete && (mdComplete || boundary || run.finished && !step.md)) {
            delete run.pendingIonicStep;
            if (step.magTotal?.iter === step.scfCount) {
                const v = step.magTotal.values;
                if (v.length===1 && run.settings.noncollinear !== true) step.data.magTotal = v[0];
                if (v.length===3) {
                    [step.data.magX,step.data.magY,step.data.magZ] = v;
                    step.data.magNorm = Math.hypot(...v);
                }
                step.refs.magnetism ||= step.magTotal.ref;
            }
            if (step.magGroup?.iter === step.scfCount) {
                for (const [key,ref] of Object.entries(step.magGroup.tables)) step.tables[key] = ref;
            }
            step.data.scfCount = step.scfCount || undefined;
            if (step.lastFermi?.sub === step.scfCount) { step.data.fermi = step.lastFermi.value; step.refs.fermi = step.lastFermi.ref; }
            if (electronic?.delta !== undefined) step.data.scfDelta = electronic.delta;
            step.complete = mdComplete && !step.partial;
            step.partial ||= !mdComplete;
            run.partial ||= Boolean(step.partial);
            const previous = records.at(-1);
            if (previous?.run === run.id) run.missingSteps += Math.max(0,step.step-previous.step-1);
            if (records.length >= MAX_STEPS) throw Error('OUTCAR 超过当前可索引的 300,000 个离子步。');
            step.id = records.length;
            records.push(step);
            pending.push({id:step.id,run:step.run,step:step.step,data:step.data,refs:step.refs,
                tables:Object.keys(step.tables),scfConverged:step.scfConverged,partial:step.partial,
                staticPositions:step.staticPositions});
            if (step.step!==run.count+1) run.irregularSteps=true;
            run.count++;
        } else if (step.scfCount || step.md || Object.keys(step.data).length) {
            run.partial = true;
            if (!run.incompleteScf || !run.count) run.incompleteScf = step;
            run.pendingIonicStep={step:step.step,scfCount:step.scfCount};
        }
        step = electronic = undefined;
    }
    function startTable(key,ref) {
        const expected = run.settings.NIONS;
        if (!Number.isSafeInteger(expected) || expected < 1 || expected > MAX_IONS) return;
        table = {key,ref,expected,count:0,max:0,sum:0,atom:1};
    }
    function finishTable(end) {
        const t = table;
        table = null;
        if (t.count !== t.expected) return;
        const ref = {...t.ref,end,count:t.count};
        if (t.key === 'force') {
            step.staticPositions = t.positions;
            step.tables.force = ref;
            step.refs.force = ref;
            step.data.forceMax = t.max;
            step.data.forceRms = Math.sqrt(t.sum/t.count);
            step.data.forceAtom = t.atom;
        } else {
            if (t.key==='mx' || step.magGroup?.iter !== step.scfCount)
                step.magGroup = {iter:step.scfCount,tables:{}};
            step.magGroup.tables[t.key] = ref;
            step.refs.magnetism = ref;
        }
    }
    function tableLine(line,ref) {
        const t = table, values = numbers(line);
        if (values && (t.key==='force' ? values.length===6 : values.length>=5 && values[0]===t.count+1)) {
            if (t.count >= t.expected) { table = null; return false; }
            t.count++;
            if (t.key === 'force') {
                if (t.positions) t.positions.set(values.slice(0,3),3*(t.count-1));
                const force = Math.hypot(...values.slice(3));
                t.sum += force*force;
                if (force>t.max) { t.max=force; t.atom=t.count; }
            }
            return true;
        }
        if (separator.test(line) && !t.count || !t.count && (!line || /^#\s*of ion\b/i.test(line))) return true;
        if (t.count===t.expected && (separator.test(line) || /^tot\s/i.test(line) || t.key!=='force' && !line)) {
            finishTable(ref.end);
            return true;
        }
        step.partial = true;
        table = null;
        return false;
    }
    function feed(raw,start,end,index,terminated) {
        if (!terminated) { if (raw.trim() && run) run.partial = true; return; }
        const line = raw.trim();
        if (!line && !table) return;
        const ref = location(index,start,end);
        const version = /^vasp[.\s]+(\d+\.\d+\.\d+)(?=\.|\s|$)/i.exec(line);
        if (version) {
            if (run?.version || run?.headerReady) { saveStep(false); startRun(version[1]); }
            else if (run) run.version = version[1];
            else startRun(version[1]);
            recognized = true;
            return;
        }
        if (!run) startRun();
        if (!run.failed && fatalMessage.test(line)) {run.failed=true;run.failureLine=index;}
        if (step) step.end = end;
        const match = iterator.exec(line);
        if (match) {
            if (step) step.end = start;
            const n = Number(match[1]), sub = Number(match[2]);
            if (!Number.isSafeInteger(n) || !Number.isSafeInteger(sub) || n < 1 || sub < 1) return;
            recognized = true;
            // A clipped OUTCAR can end after the ionic summary but before LOOP+.
            // A new electronic cycle here must not inherit the previous step's fields.
            if (step && (n < step.step || n===step.step && sub===1 &&
                (step.scfEnd!==undefined || step.loopComplete || run.finished))) {
                if (!step.loopComplete && !run.finished) run.partial = true;
                saveStep(false);
                const previous = run;
                startRun(previous.version);
                run.settings = {...previous.settings};
                run.types = [...previous.types]; run.counts = previous.counts; run.saxis = previous.saxis; run.kmesh=previous.kmesh;
                run.partial = true;
            }
            if (!step || n !== step.step) { saveStep(true); startStep(n,ref); }
            if (table || lattice) { step.partial = true; table = lattice = null; }
            step.end = end;
            step.scfCount = Math.max(sub,step.scfCount);
            // EDIFF certifies the last electronic iteration only. An additional
            // iteration needs its own convergence marker, even in the same step.
            step.scfConverged = false;
            electronic = {iteration:sub,ref};
            phase = 'scf';
            return;
        }
        if (table && tableLine(line,ref)) return;
        if (lattice) {
            const v = numbers(line);
            if (v?.length===6) {
                lattice.rows.push(v.slice(0,3));
                if (lattice.rows.length===3) {
                    const {volume:calculated,...metrics} = cellMetrics(lattice.rows);
                    if(!step){
                        if(calculated>0){run.headerCell={...lattice.ref,end};run.headerLattice=lattice.rows;}
                        lattice=null;
                        return;
                    }
                    if (!Object.hasOwn(step.data,'volume') && Number.isFinite(calculated)) step.data.volume = calculated;
                    Object.assign(step.data,metrics);
                    if (calculated>0) step.geometryCell={...lattice.ref,end};
                    step.refs.cell ||= lattice.ref;
                    lattice = null;
                }
                return;
            }
            lattice = null;
        }
        if (completeTiming.test(line)) { run.finished=true; return; }
        if (/reached required accuracy.*stopping structural energy minimisation/i.test(line)) { run.ionicConverged=true; return; }
        if (!run.headerReady) {
            const title=/^TITEL\s*=\s*(.{1,180})$/i.exec(line);
            if(title && (run.potentials?.length||0)<256)(run.potentials??=[]).push(title[1].trim().replace(/\s+/g,' '));
            const fields=line.split(/[!#]/,1)[0];
            if(/\bEDIFF\s*=/i.test(fields))run.scfTolerance=ediffSetting(fields,run.scfTolerance);
            // LEXCH labels a potential and need not equal an explicit GGA.
            const xc=/^(GGA|LEXCH)\s*=\s*([^\s;,]+)/i.exec(fields);
            if (xc) {
                if (xc[1].toUpperCase()==='GGA') {
                    if (run.gga && run.gga!==xc[2].toUpperCase()) run.conflictingHeader=true;
                    run.gga=xc[2].toUpperCase();
                }
                run.functional=xc[2];
            }
            const initialVolume=volume.exec(line);
            if(!step && /^direct lattice vectors\s+reciprocal lattice/i.test(line)){
                lattice={rows:[],ref};return;
            }
            if(initialVolume)run.headerVolume=number(initialVolume[1]);
            for (const [,key,raw] of fields.matchAll(setting)) {
                const value=number(raw);
                if(key==='ENCUT'){
                    const radius=printedRadius(raw);
                    if(run.settings.ENCUT!=null && !withinPrint(value,run.settings.ENCUT,radius+run.cutoffRadius))
                        run.conflictingHeader=true;
                    run.cutoffRadius=radius;
                }
                if (comparedSettings.has(key) && run.settings[key]!=null && value!==run.settings[key])
                    run.conflictingHeader=true;
                if (mdSettings.has(key) && run.settings[key]!=null && value!==run.settings[key])
                    run.conflictingMdHeader=true;
                run.settings[key]=value;
            }
            // Entire logical tokens only; LDAUTYPE and values such as TRUEISH are not flags.
            for (const [,tag,value] of fields.matchAll(/\b(LNONCOLLINEAR|LSORBIT|LDAU|LHFCALC)\s*=\s*(\.(?:TRUE|FALSE|T|F)\.|TRUE|FALSE|T|F)(?=$|[\s;,])/gi)) {
                const key={LNONCOLLINEAR:'noncollinear',LSORBIT:'soc',LDAU:'ldau',LHFCALC:'hybrid'}[tag.toUpperCase()];
                const enabled=/^\.?T/i.test(value);
                if (run.settings[key]!=null && run.settings[key]!==enabled) run.conflictingHeader=true;
                run.settings[key]=enabled;
            }
            // Older OUTCARs can print both METAGGA=SCAN and METAGGA=F
            // (non-selfconsistent route). The latter cannot erase an active tag.
            for (const [,value] of fields.matchAll(/\bMETAGGA\s*=\s*([^\s;,]+)/gi)) {
                if (/^(?:--|NONE|\.?F(?:ALSE)?\.?)$/i.test(value)) continue;
                const model=value.toUpperCase();
                if (run.settings.metaGga && run.settings.metaGga!==model) run.conflictingHeader=true;
                run.settings.metaGga=model;
            }
            const saxis = /^SAXIS\s*=\s*(.+)/i.exec(line);
            if (saxis) run.saxis = numbers(saxis[1])?.slice(0,3);
            const species = /^VRHFIN\s*=\s*([A-Z][a-z]?)\s*:/i.exec(line);
            if (species) run.types.push(species[1]);
            const counts = /^ions\s+per\s+type\s*=\s*(.*)/i.exec(fields);
            if (counts) {
                const values=numbers(counts[1]);
                if (!values || run.counts && String(run.counts)!==String(values)) run.conflictingHeader=true;
                run.counts=values;
            }
            const mesh = /^generate k-points for:\s*(\d+)\s+(\d+)\s+(\d+)\b/i.exec(line);
            if (mesh) {
                const values=mesh.slice(1).map(Number);
                if (run.kmesh && String(run.kmesh)!==String(values)) run.conflictingHeader=true;
                run.kmesh=values;
            }
        }
        if (/^FREE\s+ENERG(?:IE|Y)\s+OF\s+THE\s+ION-ELECTRON\s+SYSTEM/i.test(line)) {
            if (!step && /^(static)$/.test(kind(run.settings))) startStep(1,ref);
            if (step) { phase = 'ionic'; step.refs.energy = ref; step.scfEnd = start; }
            recognized = true;
            return;
        }
        if (!step) return;
        if (vaspLimit.test(line)||vaspFailure.test(line)) {
            step.scfFailed=true;
            step.scfConverged=false;
            return;
        }
        if (/aborting loop because EDIFF is reached/i.test(line)) {
            step.scfConverged=!step.scfFailed&&confirmedScf(run.scfTolerance??run.settings.EDIFF,run.settings.NELM,electronic?.iteration,electronic?.changes);
            return;
        }
        if (/^LOOP\+\s*:/i.test(line)) {
            step.loopComplete = true;
            const real=/\breal time\s+(\S+)/i.exec(line);
            const seconds=real && number(real[1]);
            if (Number.isFinite(seconds) && seconds>0) step.elapsedSeconds=seconds;
            return;
        }
        if (/^ENERGY OF THE ELECTRON-ION-THERMOSTAT SYSTEM/i.test(line)) {
            phase = 'thermo'; step.md = true; run.kind = 'md'; step.refs.thermo = ref; return;
        }
        if (/^POSITION\s+TOTAL-FORCE\b/i.test(line)) {
            startTable('force',ref);
            // One compact Cartesian witness per static record. Never duplicate
            // the trajectory or send this array repeatedly in the run header.
            if (table && run.kind==='static' && run.count===0 &&
                /^POSITION\s+TOTAL-FORCE\s*\(\s*eV\s*\/\s*(?:Angst(?:rom)?|Å)\s*\)$/i.test(line))
                table.positions=new Float64Array(3*table.expected);
            return;
        }
        const axis = axisMark.exec(line);
        if (axis) { startTable('m'+axis[1].toLowerCase(),ref); return; }
        if (/^direct lattice vectors\s+reciprocal lattice/i.test(line)) { lattice = {rows:[],ref}; return; }
        let saved = pressure.exec(line);
        if (saved) {
            if(run.settings.ISIF!==0){step.data.pressure = number(saved[1]);step.refs.pressure = ref;}
            const bias=/\bPul+ay\s+stress\s*=\s*(\S+)\s*kB\b/i.exec(line);
            if(bias)step.pulay=number(bias[1]);
            return;
        }
        if (/^in kB\s/i.test(line) && run.settings.ISIF >= 2) {
            const v = numbers(line.slice(5));
            if (v?.length===6) {
                ['xx','yy','zz','xy','yz','zx'].forEach((key,i)=>{ step.data['s'+key]=v[i]; });
                step.refs.stress=ref;
            }
            return;
        }
        saved = volume.exec(line);
        if (saved) { step.data.volume=number(saved[1]); step.refs.cell=ref; return; }
        saved = energy.exec(line);
        if (saved) {
            if (phase==='ionic') { step.data.toten=number(saved[1]); step.refs.energy=ref; }
            else if (phase==='scf' && electronic) { electronic.energy=number(saved[1]); electronic.ref=ref; }
            return;
        }
        saved = zeroEnergy.exec(line);
        if (saved && phase==='ionic') {
            step.data.noEntropy=number(saved[1]); step.data.sigma0=number(saved[2]); step.energyPair=true; return;
        }
        saved = electron.exec(line);
        if (saved && (run.settings.ISPIN===2 || run.settings.noncollinear)) {
            const v = numbers(saved[1]);
            if (v?.length===1 || v?.length===3) step.magTotal={values:v,iter:step.scfCount,ref};
            return;
        }
        saved = fermi.exec(line);
        if (saved) {
            step.lastFermi = {value:number(saved[1]),sub:step.scfCount,ref};
            return;
        }
        if (phase==='scf' && electronic && /^total\s+energy-change\b/i.test(line)) {
            electronic.changes=scfChange(line);
            if(electronic.changes)[electronic.delta,electronic.eigenDelta]=electronic.changes;
            return;
        }
        if (phase==='thermo') {
            saved = ekin.exec(line);
            if (saved && Number.isFinite(number(saved[1]))) step.data.ekin = number(saved[1]);
            if (/^kin\.\s+lattice\s+EKIN_LAT\b/i.test(line)) {
                step.refs.ekinLattice = ref;
                const value=number(latticeKinetic.exec(line)?.[1]);
                if (Number.isFinite(value)) step.data.ekinLattice=value;
            }
            saved = temperature.exec(line);
            if (saved) step.data.temperature = number(saved[1]);
            saved = etotal.exec(line);
            if (saved) { step.data.etotal = number(saved[1]); step.thermoComplete=true; }
        }
    }
    await scanLines(size-start,async (offset,length)=>{
        signal?.throwIfAborted();
        return read(start+offset,length);
    },(raw,from,to,number,ended)=>feed(raw,start+from,start+to,(base?.line || 1)+number-1,ended),loaded=>{
        publish(); progress?.(start+loaded,size);
    });
    signal?.throwIfAborted();
    if (!recognized) throw Error('未找到 VASP 版本头或离子步标记。请选择 OUTCAR 文本文件。');
    saveStep();
    publish();
    progress?.(size,size);
    return {runs,records,checkpoint};
}

export function outcarBatch(output,from=0) {
    return {runs:output.runs.map(runInfo),records:output.records.slice(from).map(row=>({
        id:row.id,run:row.run,step:row.step,data:row.data,refs:row.refs,tables:Object.keys(row.tables),
        scfConverged:row.scfConverged,partial:row.partial,staticPositions:row.staticPositions
    }))};
}

function tagged(line,key) {
    const result = new RegExp('(?:^|\\s)'+key+'\\s*=\\s*('+NUM+')(?=\\s|$)').exec(line);
    return result ? number(result[1]) : undefined;
}
export function parseOszicar(text) {
    const segments = [];
    let rows = new Map(), scf = [], previousStep = 0;
    for (const [index,line] of text.split(/\r\n|[\r\n]/).entries()) {
        const iteration = /^\s*[A-Z][A-Z0-9-]*:\s*(\d+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(line);
        if (iteration) {
            const index=Number(iteration[1]);
            if (!Number.isSafeInteger(index) || index<1) continue;
            if (index<=scf.at(-1)?.iteration) scf=[];
            scf.push({iteration:index,energy:number(iteration[2]),delta:number(iteration[3]),eigenDelta:number(iteration[4])});
            continue;
        }
        const match = /^\s*(\d+)\s+(?=(?:F|T)\s*=)/.exec(line);
        if (!match) continue;
        const step = Number(match[1]), energy = tagged(line,'F');
        if (!Number.isFinite(energy) || !Number.isSafeInteger(step) || step<1) {scf=[];continue;}
        if (!segments.length || step <= previousStep) { rows = new Map(); segments.push(rows); }
        previousStep = step;
        const moment=numbers(/\bmag\s*=\s*(.*)$/i.exec(line)?.[1] ?? '');
        rows.set(step,{energy,sigma0:tagged(line,'E0'),temperature:tagged(line,'T'),etotal:tagged(line,'E'),
            ekin:tagged(line,'EK'),...(moment?.length===1 && {magTotal:moment[0]}),
            ...(moment?.length===3 && {magX:moment[0],magY:moment[1],magZ:moment[2],magNorm:Math.hypot(...moment)}),
            scf,line:index+1,text:line.trim()});
        scf = [];
    }
    return segments;
}

const equivalentEnergy = (a,b) => Math.abs(a-b) <= 0.000025 + Math.max(Math.abs(a),Math.abs(b))*1e-8;
export function matchOszicar(output,text) {
    const sections = parseOszicar(text), patches = [];
    const runs = output.runs.filter(run=>run.count);
    let verified=0, conflicts=0, unconfirmed=0;
    if (sections.length !== runs.length) {
        for (const row of output.records) {
            if (!row.supplement && !row.supplementScf && !row.companion) continue;
            delete row.supplement;delete row.supplementScf;delete row.companion;
            patches.push({id:row.id});
        }
        return {patches,verified,conflicts,unconfirmed:output.records.length,
            message:'OSZICAR 与 OUTCAR 的运行段数不同，补充信息未合并。'};
    }
    const sectionsForRun = new Map(runs.map((run,i)=>[run.id,{section:sections[i],md:run.kind==='md',
        variableCell:run.settings?.ISIF>=3,noncollinear:run.settings?.noncollinear}]));
    for (const row of output.records) {
        const matched = sectionsForRun.get(row.run);
        const other = matched?.section.get(row.step);
        if (row.supplement || row.supplementScf || row.companion) {
            delete row.supplement; delete row.supplementScf; delete row.companion;
            if (!other) patches.push({id:row.id});
        }
        if (!other) { unconfirmed++; continue; }
        if (!equivalentEnergy(row.data.toten,other.energy) || Number.isFinite(row.data.sigma0) &&
            Number.isFinite(other.sigma0) && !equivalentEnergy(row.data.sigma0,other.sigma0)) {
            conflicts++;
            row.companion = {line:other.line,text:other.text,conflict:true};
            patches.push({id:row.id,companion:row.companion});
            continue;
        }
        verified++;
        const data = {};
        const disagrees = [];
        const fields=matched.md ? ['temperature','etotal','ekin'] : [];
        if (matched.noncollinear!==false && Number.isFinite(other.magNorm)) fields.push('magX','magY','magZ','magNorm');
        else if (matched.noncollinear!==true) fields.push('magTotal');
        for (const key of fields) {
            if (Number.isFinite(other[key])) {
                const tolerance = key==='temperature' ? .6 : key.startsWith('mag') ? .005 : .00005;
                let value=row.data[key];
                if (key==='ekin') {
                    // OSZICAR EK includes the cell motion in variable-cell MD.
                    // A missing or damaged split cannot establish the ionic part.
                    const lattice=row.data.ekinLattice;
                    if (Number.isFinite(lattice)) {
                        if (!Number.isFinite(value) && lattice!==0) continue;
                        if (Number.isFinite(value)) value+=lattice;
                    } else if (matched.variableCell || row.refs?.ekinLattice) continue;
                    const printed=/(?:^|\s)EK\s*=\s*([+-]?\d*\.\d{5,}[EeDd][+-]?\d+)(?=\s|$)/.exec(other.text);
                    if (printed && withinPrint(value,other[key],printedRadius(printed[1])+1e-6)) continue;
                }
                if (!Number.isFinite(value)) data[key]=other[key];
                else if (Math.abs(value-other[key])>tolerance && !equivalentEnergy(value,other[key])) disagrees.push(key);
            }
        }
        conflicts+=disagrees.length;
        row.companion = {line:other.line,text:other.text,disagrees};
        row.supplement = data;
        row.supplementScf = other.scf;
        patches.push({id:row.id,data,companion:row.companion,supplemented:Object.keys(data)});
    }
    return {patches,verified,conflicts,unconfirmed};
}

export async function readIndexedForceOrMoment(read,ref,key,first=1,last=ref?.count,signal) {
    if (!ref) return [];
    const chosen = [], forceRows=key==='force' || key==='positions';
    let id = 0;
    await scanLines(ref.end-ref.start,(offset,length)=>{
        signal?.throwIfAborted();
        return read(ref.start+offset,length);
    },raw=>{
        const v = numbers(raw.trim());
        if (!v || !(forceRows ? v.length===6 : v.length>=5 && v[0]===id+1)) return;
        id++;
        if (id>=first && id<=last) chosen.push(key==='positions' ? {position:v.slice(0,3),force:v.slice(3)} : forceRows ? v.slice(3) : v.at(-1));
    });
    if (id!==ref.count) throw Error('原子表与索引不一致，请重新读取 OUTCAR。');
    return chosen;
}

export async function readOutcarScf(read,row,signal) {
    const begin = row.refs.step.start, end = row.scfEnd ?? row.end;
    const iterations = [];
    let item;
    if (end > begin) await scanLines(end-begin,(offset,length)=>{
        signal?.throwIfAborted();
        return read(begin+offset,length);
    },(raw,start,stop,index)=>{
        const line = raw.trim(), match = iterator.exec(line);
        if (match && Number(match[1])===row.step) {
            item = {iteration:Number(match[2]),ref:location(row.refs.step.line+index-1,begin+start,begin+stop)};
            iterations.push(item);
        }
        if (!item) return;
        const value = energy.exec(line), changes = delta.exec(line);
        if (value) item.energy=number(value[1]);
        if (changes) { item.delta=number(changes[1]); item.eigenDelta=number(changes[2]); }
    });
    return iterations.some(item=>Number.isFinite(item.energy)) ? {iterations,source:'OUTCAR'}
        : row.supplementScf?.some(item=>Number.isFinite(item.energy)) ? {iterations:row.supplementScf,source:'OSZICAR'}
        : {iterations,source:'OUTCAR'};
}

export async function readIndexedCell(read,ref) {
    if (!ref) return undefined;
    const vectors=[];
    await scanLines(ref.end-ref.start,(offset,length)=>read(ref.start+offset,length),raw=>{
        const row=numbers(raw.trim());
        if (row?.length===6) vectors.push(row.slice(0,3));
    });
    if (vectors.length!==3 || !(cellMetrics(vectors).volume>0))
        throw Error('晶胞与索引不一致，请重新读取 OUTCAR。');
    return vectors;
}

export async function readOutcarExcerpt(read,ref,size) {
    if (!ref) return '';
    const length = Math.min(CHUNK,6144,size-ref.start);
    if (length<=0) return '';
    const bytes = await read(ref.start,length);
    return new TextDecoder().decode(bytes).split(/\r?\n/).slice(0,26)
        .map((line,i)=>String(ref.line+i).padStart(6)+'  '+line).join('\n');
}
