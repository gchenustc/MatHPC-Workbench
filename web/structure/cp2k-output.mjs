import {collectCondition,printRadius} from './cp2k-lab-evidence.mjs';
import {createVelocityFramer} from './cp2k-velocity.mjs';
import {printedRadius} from './reported-cutoff.mjs';
import {scanLines} from './md-stream.mjs';
import {createCp2kPdbFramer,pdbTrajectoryHeader,readCp2kPdbFrame} from './cp2k-pdb.mjs';
import {coordinateTransform} from './geometry-edit.mjs';

const numberPattern='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[EeDd][+-]?\\d+)?';
const real=new RegExp('^'+numberPattern+'$');
const number=value=>real.test(value ?? '') ? Number(value.replace(/[dD]/,'e')) : NaN;
const finite=Number.isFinite;
// Total energies from 9.1 and newer builds share the Hartree scale.
const forceEvalEnergy=/^ENERGY\|\s+Total FORCE_EVAL\s*\(\s*([^\s)][^)]*)\)\s+energy\s+\[(?:a\.u\.|hartree)\](?:\s*:\s*|\s+)(\S+)\s*$/i;
const compactEnergy=/^ENERGY\|\s+(?:E|total)\s+\[(?:a\.u\.|hartree)\](?:\s*:\s*|\s+)(\S+)$/i;
export const cp2kClose=(a,b,tolerance)=>finite(a) && finite(b) && Math.abs(a-b)<=tolerance;
const parts=line=>line.trim().split(/\s+/);
const xyzComment=new RegExp('^i\\s*=\\s*(\\d+)\\s*,\\s*(?:time\\s*=\\s*('+numberPattern+')\\s*,\\s*)?E\\s*=\\s*('+numberPattern+')\\s*$','i');
const standaloneUnits={
  force:'Ha/bohr',mulliken:'μB',hirshfeld:'μB'
};
const optFields=new Map([
  ['Total Energy','potential'],['Real energy change','energyChange'],['Max. step size','maxDisplacement'],
  ['RMS step size','rmsDisplacement'],['Max. gradient','maxGradient'],['RMS gradient','rmsGradient'],
  ['Conv. limit for step size','maxDisplacementLimit'],['Conv. limit for RMS step','rmsDisplacementLimit'],
  ['Conv. limit for gradients','maxGradientLimit'],['Conv. limit for RMS grad.','rmsGradientLimit'],
  ['Internal Pressure [bar]','pressure'],['Pressure Deviation [bar]','pressureDeviation'],
  ['Pressure Tolerance [bar]','pressureTolerance'],['Used time','cpu']
]);
const optColumns=new Map([
  ['Total energy [hartree]','potential'],['Effective energy change [hartree]','energyChange'],
  ['Used time [s]','cpu'],['Internal pressure [bar]','pressure'],['Pressure deviation [bar]','pressureDeviation'],
  ['Pressure tolerance [bar]','pressureTolerance'],
  ...[['Maximum step size','maxDisplacement'],['RMS step size','rmsDisplacement'],
    ['Maximum gradient','maxGradient'],['RMS gradient','rmsGradient']].flatMap(([field,key])=>[
      [field,key],['Convergence limit for '+field.replace(/^Maximum/,'maximum'),key+'Limit']
    ])
]);
const mdFields=new Map([
  ['Potential energy [hartree]','potential'],['Kinetic energy [hartree]','kinetic'],
  ['Conserved quantity [hartree]','conserved'],['Temperature [K]','temperature'],['Pressure [bar]','pressure'],
  ['Energy drift per atom [K]','reportedDrift'],['CPU time per MD step [s]','cpu'],['Cell volume [ang^3]','volume']
]);
const tensorKeys=['sxx','sxy','sxz','syx','syy','syz','szx','szy','szz'];
const cellVector=new RegExp('^CELL\\|\\s*Vector ([abc])\\s*\\[angstrom\\]:\\s*('+numberPattern+')\\s+('+numberPattern+
  ')\\s+('+numberPattern+')\\s+\\|[abc]\\|\\s*=\\s*('+numberPattern+')','i');

function assign(target,key,value) {
  if (finite(value)) target[key]=value;
}
function finishValues(row) {
  if (finite(row.potential) && finite(row.kinetic)) row.mechanical=row.potential+row.kinetic;
  return row;
}
const scfHeader=/^Step\s+Update method\s+Time\s+Convergence\s+Total energy\s+Change\b/i;
function scfIteration(line) {
  const fields=parts(line);
  if (fields.length<7 || !/^\d+$/.test(fields[0]) || !/[A-Za-z]/.test(fields[1])) return;
  const [seconds,residual,energy,change]=fields.slice(-4).map(number);
  if (![seconds,residual,energy,change].every(finite) || seconds<0 || residual<0) return;
  return {iteration:Number(fields[0]),method:fields.slice(1,-4).join(' '),seconds,residual,energy,change};
}
function recordHeader(meta,key,value,radius) {
  if (Object.hasOwn(meta,key) && meta[key]!==value) meta.conflictingHeader=true;
  if (value==null || typeof value==='number' && (!finite(value) || value<=0)) {meta.conflictingHeader=true;return;}
  meta[key]=value;
  if (radius!=null) meta[key+'Radius']=Math.min(radius,meta[key+'Radius'] ?? Infinity);
}
// Keep references, never paths. A request is not proof of a read, and a
// timing entry is not proof of a usable wavefunction or of SCF convergence.
function wavefunctionTracker() {
  let evidence,warning,timing=false;
  return function observe(line,lineNumber,start,end) {
    const ref=()=>start==null ? {line:lineNumber} : {line:lineNumber,start,end};
    if (warning) {
      const part=line.length<=1024 && /^\*{3}\s+(.+?)\s+\*{3}$/.exec(line);
      if (!part || /^WARNING\b/i.test(part[1]) || lineNumber-warning.line>64 ||
          warning.text.length+part[1].length>8192) warning=undefined;
      else {
        warning.text+=' '+part[1];
        if (/^User requested to restart the wavefunction\b/i.test(warning.text) &&
            /\bCalculation continues using ATOMIC GUESS\.?$/i.test(warning.text)) {
          const {text,...first}=warning;
          evidence={...evidence,fallbacks:(evidence?.fallbacks??0)+1,
            fallback:evidence?.fallback ?? {...first,...(end!=null && {end}),lastLine:lineNumber}};
          warning=undefined;
          return evidence;
        }
      }
    }
    if (line[0]==='*' && line.length<=1024) {
      const header=/^\*{3}\s+WARNING in qs_initial_guess\.F:\d+\s*::\s*(User requested to restart\b.+?)\s+\*{3}$/i.exec(line);
      if (header) warning={...ref(),text:header[1]};
    }
    if (line[0]==='S' && /^SCF PARAMETERS\s+Density guess:\s+RESTART$/i.test(line) && !evidence?.requested)
      return evidence={...evidence,requested:ref()};
    if (line[0]==='S' && /^SUBROUTINE\s+CALLS\s+ASD\s+SELF TIME\s+TOTAL TIME$/i.test(line)) timing=true;
    else if (timing) {
      if (/^MAXIMUM\s+AVERAGE\s+MAXIMUM\s+AVERAGE\s+MAXIMUM$/.test(line)) return;
      const [label,count,...values]=parts(line),calls=Number(count);
      if (!/^\d+$/.test(count) || !Number.isSafeInteger(calls) || values.length!==5 ||
          !values.every(v=>{const n=number(v);return finite(n) && n>=0;})) timing=false;
      else if (label==='read_mo_set_from_restart' && calls>0 && !evidence?.read) {
        timing=false;
        return evidence={...evidence,read:{...ref(),calls}};
      }
    }
  };
}

function newRun() {
  return {meta:{files:{}},rows:[],evaluations:[],unmatched:[],bands:[],ended:false,failed:false,optimization:''};
}
// A launch may fail before the version banner or its first energy. Preserve
// that segment only inside an independently verified CP2K log.
function hasRunEvidence(run) {
  return run.meta.version || run.meta.type || run.meta.project || run.rows.length || run.evaluations.length ||
    run.unmatched.length || run.bands.length || run.failed || run.scfReports;
}
function tableType(line) {
  if (/^ATOMIC FORCES\s+in\s+\[a\.u\.\]/i.test(line)) return 'force';
  if (/^FORCES\|\s+Atomic forces \[hartree\/bohr\]$/i.test(line)) return 'force';
  if (/^Mulliken Population Analysis\b/i.test(line)) return 'mulliken';
  if (/^Hirshfeld Charges\b/i.test(line)) return 'hirshfeld';
  if (/^STRESS\|\s+(?:Analytical|Numerical)\s+stress tensor\s+\[(?:GPa|bar)\]/i.test(line)) return 'tensor';
}
const orderLine=/^(\d+)\s+\d+\s+([A-Za-z][A-Za-z0-9_+-]*)\s+\d+\s+/;
function atomicRow(line,kind,spinIndex) {
  const row=parts(line);
  if (kind==='force') {
    if (row[0]==='FORCES|' && row.length===6 && /^\d+$/.test(row[1]) && finite(number(row[5]))) {
      const vector=row.slice(2,5).map(number);
      if (vector.every(finite)) return {id:Number(row[1]),element:'?',vector};
      return;
    }
    if (row.length!==6 || !/^\d+$/.test(row[0]) || !/^\d+$/.test(row[1]) || !/^[a-z][a-z0-9_+-]*$/i.test(row[2])) return;
    const vector=row.slice(3).map(number);
    if (vector.every(finite)) return {id:Number(row[0]),element:row[2],vector};
    return;
  }
  if (spinIndex==null || !/^\d+$/.test(row[0]) || !/^[a-z][a-z0-9_+-]*$/i.test(row[1]) || !/^\d+$/.test(row[2])) return;
  const value=number(row.at(spinIndex));
  if (finite(value)) return {id:Number(row[0]),element:row[1],value};
}
function tableHeader(line,kind) {
  if (!/Spin moment/i.test(line)) return null;
  if (kind==='mulliken' && /Net charge\s+Spin moment/i.test(line)) return -1;
  if (kind==='hirshfeld' && /Spin moment\s+Net charge/i.test(line)) return -2;
  return null;
}
function isAtomicFooter(line,kind) {
  if (kind==='force') return /^(?:SUM OF ATOMIC FORCES\b|FORCES\|\s+Sum\s)/i.test(line);
  if (kind==='mulliken') return /^#?\s*Total charge (?:and spin)?/i.test(line);
  return /^Total Charge\b/i.test(line);
}
function startTable(kind,start) {
  return {kind,start,count:0,maximum:0,squares:0,tensor:[],spin:false,spinIndex:null};
}
function readTableLine(table,line) {
  if (table.kind==='tensor') {
    const fields=parts(line);
    if (!table.tensor.length && /^STRESS\|\s+x\s+y\s+z\s*$/i.test(line))return false;
    if (fields[0]!=='STRESS|' || fields[1]!==['x','y','z'][table.tensor.length] || fields.length!==5) {
      table.invalid=true;return false;
    }
    const values=fields.slice(2).map(number);
    if (values.every(finite)) table.tensor.push(table.bar?values.map(n=>n/1e4):values);
    else table.invalid=true;
    return table.tensor.length===3;
  }
  if (table.kind!=='force' && /Spin moment/i.test(line) && /^#/i.test(line)) {
    table.spinIndex=tableHeader(line,table.kind);table.spin=table.spinIndex!==null;
  }
  if (isAtomicFooter(line,table.kind)) return true;
  if (table.kind!=='force' && !table.spin) return false;
  const atom=atomicRow(line,table.kind,table.spinIndex);
  if (!atom && table.kind==='force' && /^(?:FORCES\|\s+)?\d+\s/.test(line)) table.invalid=true;
  if (!atom) return false;
  if (atom.id!==table.count+1) table.invalid=true;
  table.count++;
  const magnitude=atom.vector ? Math.hypot(...atom.vector) : Math.abs(atom.value);
  table.maximum=Math.max(table.maximum,magnitude);
  table.squares+=magnitude*magnitude;
  return false;
}
function tableData(table,end) {
  if (table.kind==='tensor') return Object.fromEntries(table.tensor.flat().map((n,i)=>[tensorKeys[i],n]));
  if (table.invalid || !table.count) return;
  const key=table.kind, maximum=key==='force' ? 'maxForce' : key+'Max';
  return {[maximum]:table.maximum,...(key==='force' && {rmsForce:Math.sqrt(table.squares/table.count)}),
    refs:{[key]:{kind:key,start:table.start,end,count:table.count,unit:standaloneUnits[key]}}};
}
function appendValues(target,values) {
  const {refs,...fields}=values;
  Object.assign(target,fields);
  if (refs) target.refs={...target.refs,...refs};
}

function tableKind(line) {
  if (/^#.*Step\s+Nr\..*Time\s*\[fs\].*Kin\.\s*\[a\.u\.\].*Temp\s*\[K\].*Pot\.\s*\[a\.u\.\].*Cons Qty\s*\[a\.u\.\]/i.test(line)) return 'ener';
  if (/^#.*\bStep\b.*Time\s*\[fs\].*Ax\s*\[Angstrom\].*Cz\s*\[Angstrom\].*Volume\s*\[Angstrom\^3\]/i.test(line)) return 'cell';
  if (/^#.*\bStep\b.*Time\s*\[fs\].*xx\s*\[bar\].*zz\s*\[bar\]/i.test(line)) return 'stress';
}
function latticeFields([ax,ay,az,bx,by,bz,cx,cy,cz,volume]) {
  const vectors=[[ax,ay,az],[bx,by,bz],[cx,cy,cz]], [a,b,c]=vectors.map(v=>Math.hypot(...v));
  function angle(u,v,l,m) {
    return l*m>0 ? Math.acos(Math.max(-1,Math.min(1,u.reduce((sum,n,i)=>sum+n*v[i],0)/(l*m))))*180/Math.PI : undefined;
  }
  return {a,b,c,alpha:angle(vectors[1],vectors[2],b,c),beta:angle(vectors[0],vectors[2],a,c),
    gamma:angle(vectors[0],vectors[1],a,b),volume,cellVectors:vectors};
}

export function createCp2kIndexer({format='auto',forceUnit='unknown',velocityUnit='unknown'}={}) {
  let kind, run=newRun(), evaluation, evaluations=[], row, block, blockOwner, scf, pendingSpin, cell, firstVectors, initial=false, segment, xyz, xyzCount;
  const runs=[];
  const velocity=format==='velocity-xyz' ? createVelocityFramer(runs,velocityUnit,number) : null;
  let pdb=false,unfinishedTail=false;
  const pdbLine=createCp2kPdbFramer((frame,restarted)=>{
    if (!segment || restarted) {segment={rows:[]};runs.push(segment);}
    segment.rows.push(frame);
  });
  let recognized=false, cursor=0, trailingCr=false, physicalLine=0;
  let scfTables=[], scfTable, band, observeGuess=wavefunctionTracker();
  let order,orderRef;
  function addEvaluation(values={}) {
    const next={ordinal:run.evaluations.length+1,...values};
    run.evaluations.push(next);evaluations.push(next);
    return next;
  }
  function addUnmatched(values) { run.unmatched.push({ordinal:run.unmatched.length+1,...values}); }
  function discardPendingSummary() {
    if (!row) return;
    run.meta.incompleteSummaries=(run.meta.incompleteSummaries ?? 0)+1;
    row=undefined;evaluations=[];evaluation=undefined;
  }
  function flushRow(end) {
    if (!row) return;
    if (!Object.keys(row).some(key=>!['step','type','logRef'].includes(key))) { row=undefined; return; }
    const possible=evaluations.length===1 ? evaluations[0] : undefined;
    if (possible && cp2kClose(row.potential,possible.potential,1e-8)) {
      const {ordinal,potential,...fields}=possible;
      appendValues(row,fields);
    }
    if (finite(row.pressure) && finite(row.pressureDeviation)) row.targetPressure=row.pressure-row.pressureDeviation;
    if (row.type==='md') assign(row,'targetPressure',run.meta.targetPressure);
    if(row.logRef && end!=null)row.logRef.end=end;
    run.rows.push(finishValues(row));row=undefined;evaluations=[];evaluation=undefined;
  }
  function flushRun() {
    discardPendingSummary();
    if (pendingSpin) addUnmatched(pendingSpin);
    pendingSpin=undefined;block=undefined;blockOwner=undefined;scf=undefined;scfTables=[];scfTable=undefined;band=undefined;evaluation=undefined;evaluations=[];initial=false;cell=firstVectors=undefined;
    if (hasRunEvidence(run)) runs.push(run);
    order=orderRef=undefined;
    run=newRun();observeGuess=wavefunctionTracker();
  }
  function logLine(line,at,end,lineNumber,raw) {
    if (/\bPROGRAM STARTED AT\b/.test(line)) {
      flushRun();run.started=line.split('PROGRAM STARTED AT').at(-1).trim();
      return;
    }
    if (kind==='log' && !run.ended) {
      const evidence=observeGuess(line,lineNumber,at,end);
      if (evidence) run.meta.wavefunction=evidence;
    }
    const timing=/^CP2K\s+\d+\s+[\d.]+\s+[\d.]+\s+[\d.]+\s+[\d.]+\s+(\d+(?:\.\d+)?)$/.exec(line);
    if (timing) {run.meta.wallSeconds=Number(timing[1]);return;}
    let match=/^CP2K\|\s*version string:\s*CP2K version\s+(\S+)/i.exec(line);
    if (match) {
      if (run.meta.version || run.failed || run.ended || run.scfReports || run.rows.length || run.evaluations.length) flushRun();
      run.meta.version=match[1];recognized=true;return;
    }
    match=/^GLOBAL\|\s*(Run type|Project name|(?:Global )?Print level)\s+(.+)$/i.exec(line);
    if (match) {
      const key={'run type':'type','project name':'project','print level':'printLevel','global print level':'printLevel'}[match[1].toLowerCase()];
      recordHeader(run.meta,key,match[2].trim());return;
    }
    if (line.startsWith('QS|')) {
      // Do not take the per-level or adjusted FFT grid for the user's CUTOFF.
      match=/^QS\|\s+(Relative\s+)?density cutoff\s+\[(a\.u\.|hartree|Ry)\]\s*:?\s+(\S+)$/i.exec(line);
      if (match) {
        const scale=match[2].toLowerCase()==='ry' ? 1 : 2;
        recordHeader(run.meta,match[1]?'relativeCutoff':'cutoff',number(match[3])*scale,printedRadius(match[3],scale));
        return;
      }
    }
    match=/^-\s+Atoms:\s*(\d+)$/.exec(line);
    if (match) {recordHeader(run.meta,'atoms',Number(match[1]));return;}
    match=/^BAND TYPE\s*=\s*(\S+)$/i.exec(line);
    if (match) {band={method:match[1]};return;}
    if (band) {
      match=/^(STEP NUMBER|NUMBER OF NEB REPLICA|DISTANCES REP|ENERGIES \[au\])\s*=\s*(.+)$/i.exec(line);
      if (match) {
        const value=parts(match[2]).map(number);
        if (match[1]==='STEP NUMBER') band.iteration=value[0];
        else if (match[1]==='NUMBER OF NEB REPLICA') band.count=value[0];
        else if (match[1]==='DISTANCES REP') band.distances=value;
        else band.energies=value;
      }
      if (/^\*{12,}$/.test(line)) {
        if (Number.isSafeInteger(band.iteration) && band.count>=2 && band.energies?.length===band.count &&
            band.distances?.length===band.count-1 && band.energies.every(finite) && band.distances.every(n=>finite(n) && n>=0))
          run.bands.push(band);
        band=undefined;
      }
    }
    match=/^MD_PAR\|\s*Number of time steps\s+(\d+)\s*$/i.exec(line);
    if (match && Number.isSafeInteger(Number(match[1]))) {run.meta.mdSteps=Number(match[1]);return;}
    match=/^MD_PAR\|\s*(Coordinates|Energies|Forces|Velocities|Cell|Stress)\s+(\d+)\s+(.+)$/i.exec(line);
    if (match) {
      const key=match[1].toLowerCase();
      run.meta.files[key]=match[3].trim();
      (run.meta.outputStride ??= {})[key]=Number(match[2]);
      return;
    }
    match=/^MD_PAR\|\s*(Ensemble type|Time step \[fs\])\s+(.+)$/i.exec(line);
    if (match) {
      if (match[1].toLowerCase()==='ensemble type') run.meta.ensemble=match[2].trim();
      else assign(run.meta,'timestep',number(match[2]));
      return;
    }
    match=/^(?:MD_PAR|CELL_OPT)\|\s*(?:Pressure|External pressure)\s+\[bar\]\s+(\S+)$/i.exec(line);
    if (match) { assign(run.meta,'targetPressure',number(match[1]));return; }
    if (line.startsWith('CELL|')) {
      const volume=/^CELL\|\s*Volume \[angstrom\^3\]:\s*(\S+)/i.exec(line);
      if (volume) { cell={};firstVectors=undefined;assign(cell,'volume',number(volume[1]));return; }
      const vector=cellVector.exec(line);
      const angle=/^CELL\|\s*Angle\s+\([abc],[abc]\),\s*(alpha|beta|gamma)\s+\[degree\]:\s*(\S+)/i.exec(line);
      if (vector) {
        const axis=vector[1].toLowerCase();
        cell ??= {};assign(cell,axis,number(vector[5]));
        if (run.meta.type==='CELL_OPT' || (!run.meta.initialCell && !run.rows.length)) {
          if (axis==='a') firstVectors=[];
          if (firstVectors?.length==='abc'.indexOf(axis)) firstVectors.push(vector.slice(2,5).map(number));
          if (firstVectors?.length===3) {
            try {
              coordinateTransform(firstVectors);
              if(!run.rows.length) run.meta.initialCell??=firstVectors;
              // CELL| vectors have lower precision than .cell. Keep these for
              // matching, not for replacing a measured box in the workbench.
              if(['CELL_OPT','GEO_OPT'].includes(run.meta.type))cell.reportedCell=firstVectors;
            }
            catch (_) { /* An incomplete or degenerate box cannot serve as a reference. */ }
            firstVectors=undefined;
          }
        }
        return;
      }
      if (cell && angle) {const [,key,value]=angle;assign(cell,key.toLowerCase(),number(value));return;}
    }
    // Newer force tables omit symbols. Keep just a byte range for a complete
    // coordinate order in this run and resolve labels on demand.
    if (/^Atom\s+Kind\s+Element\s+X\s+Y\s+Z\b/.test(line) && run.meta.atoms>0) {
      order={count:0,elements:new Map()};orderRef=undefined;return;
    }
    if (order && line) {
      const atom=orderLine.exec(line);
      if (!atom || +atom[1]!==order.count+1) order=undefined;
      else {
        order.start??=at;
        // Only a complete, sequential element column is evidence of
        // composition. Retain counts, never a second atom table or kind names.
        const symbol=atom[2];
        if(!/^[A-Z][a-z]?$/.test(symbol) || order.elements?.size>118)order.elements=null;
        if(order.elements)order.elements.set(symbol,(order.elements.get(symbol)||0)+1);
        if (++order.count===run.meta.atoms) {
          orderRef={count:order.count,start:order.start,end};
          const species=order.elements && [...order.elements].sort().map(([element,count])=>({element,count}));
          if(run.meta.species && JSON.stringify(run.meta.species)!==JSON.stringify(species))run.meta.conflictingHeader=true;
          run.meta.species=species;
          order=undefined;
        }
        return;
      }
    }
    const next=tableType(line);
    if (next) {
      block=startTable(next,at);
      if (next==='force' && line.startsWith('FORCES|')) block.modern=true;
      if (next==='tensor') block.bar=/\[bar\]/i.test(line);
      blockOwner=next==='mulliken' || next==='hirshfeld' ? (pendingSpin ??= {}) : evaluation;
      return;
    }
    if (block) {
      if (readTableLine(block,line)) {
        const data=tableData(block,end);
        if (data?.refs?.force) {
          if (run.meta.atoms && block.count!==run.meta.atoms) {block=blockOwner=undefined;return;}
          if (block.modern && orderRef && orderRef.count===block.count) data.refs.force.order=orderRef;
        }
        if (data) {
          if (blockOwner && !Object.keys(data.refs ?? data).some(key=>key in (data.refs ? blockOwner.refs ?? {} : blockOwner)))
            appendValues(blockOwner,data);
          else addUnmatched(data);
        }
        block=undefined;blockOwner=undefined;return;
      }
      if (block.invalid || line && !/^(?:#|FORCES\||STRESS\||\d+\s|SUM |Total)/i.test(line)) block=undefined;
    }
    if (/^SCF WAVEFUNCTION OPTIMIZATION\b/i.test(line)) {
      if (pendingSpin) addUnmatched(pendingSpin);
      pendingSpin=undefined;scf=undefined;scfTables=[];scfTable=undefined;evaluation=undefined;
    }
    if (scfHeader.test(line)) {scfTable={start:at,count:0};return;}
    if (scfTable) {
      if (scfIteration(line)) {
        scfTable.end=end;scfTable.count++;return;
      }
      if (line && !/^-+$/.test(line)) {
        if (scfTable.count && scfTables.length<128) scfTables.push(scfTable);
        scfTable=undefined;
      }
    }
    if (/^MD_INI\|\s+MD initialization\b/i.test(line)) {
      run.initial={};initial=true;evaluations=[];evaluation=undefined;
      return;
    }
    match=/\bSCF run (NOT converged|converged in\s+(\d+)\s+steps?\b)/i.exec(line);
    if (match) {
      scf={scfOK:match[2]!==undefined,...(match[2] && {scfSteps:Number(match[2])})};
      run.scfReports=(run.scfReports ?? 0)+1;
      if (!scf.scfOK) run.scfFailures=(run.scfFailures ?? 0)+1;
      return;
    }
    match=forceEvalEnergy.exec(line);
    if (match) {
      discardPendingSummary();
      evaluation=addEvaluation({...(/^CELL_OPT|^GEO_OPT|^ENERGY/.test(run.meta.type ?? '') ? cell : {}),...scf,method:match[1].trim(),lineOffset:at,evalRef:{start:at,end:at+new TextEncoder().encode(raw).length,line:lineNumber},
        ...(scfTables.length && {scfTrace:scfTables})});
      if (run.meta.type==='CELL_OPT')cell=firstVectors=undefined;
      if (pendingSpin) appendValues(evaluation,pendingSpin);
      pendingSpin=undefined;
      assign(evaluation,'potential',number(match[2]));scf=undefined;scfTables=[];scfTable=undefined;return;
    }
    match=/^(?:-+\s+Informations at step\s*=|OPT\|\s+Step number)\s*(\d+)/i.exec(line);
    if (match) { discardPendingSummary();row={logRef:{start:at,end,line:lineNumber},step:Number(match[1]),type:'optimization'};return; }
    match=/^MD\|\s+Step number\s+(\d+)/i.exec(line);
    if (match) { discardPendingSummary();row={logRef:{start:at,end,line:lineNumber},step:Number(match[1]),type:'md'};return; }
    match=/^(MD(?:_INI)?)\|\s+(.+?)\s{2,}(.+)$/i.exec(line);
    if (match) {
      if (match[1]==='MD_INI') {
        if (!initial) {run.initial={};initial=true;}
        const key=mdFields.get(match[2]);
        if (key) assign(run.initial,key,number(parts(match[3])[0]));
      } else if (row?.type==='md') {
        const field=match[2];
        if (field==='Time [fs]') {
          const token=parts(match[3])[0];
          assign(row,'time',number(token));(row.logPrint ??= {}).time=token;
        }
        if (field==='Cell lengths [ang]' || field==='Cell angles [deg]') {
          const keys=field.startsWith('Cell lengths') ? ['a','b','c'] : ['alpha','beta','gamma'];
          parts(match[3]).slice(0,3).forEach((item,i)=>assign(row,keys[i],number(item)));
        }
        const key=mdFields.get(field);
        if (key) {
          const [value,average]=parts(match[3]);
          assign(row,key,number(value));assign(row,key+'Average',number(average));
          if (key==='potential') (row.logPrint ??= {}).potential=value;
        }
      }
    }
    if (row?.type==='md' && /^MD\|\s+\*+/.test(line)) {flushRow(at);return;}
    if (row?.type==='optimization') {
      if (line.startsWith('OPT|')) {
        if (/^OPT\|\s+\*{6,}$/.test(line)) {flushRow(at);return;}
        match=/^OPT\|\s+(.+?)\s+(\S+)$/.exec(line);
        const key=match && optColumns.get(match[1]);
        if (key)assign(row,key,number(match[2]));
        return;
      }
      match=/^([^=]+?)\s+=\s*(\S+)/.exec(line);
      const key=match && optFields.get(match[1].trim());
      if (key) assign(row,key,number(match[2]));
      if (/^-{12,}$/.test(line)) {flushRow(at);return;}
    }
    if (/MAXIMUM NUMBER OF OPTIMIZATION STEPS REACHED/i.test(line)) run.optimization='limit';
    if (/GEOMETRY OPTIMIZATION COMPLETED|CELL OPTIMIZATION COMPLETED/i.test(line)) run.optimization='converged';
    if (/^[\s*|!]*ABORT[\s*|!]*$|\[ABORT\]/.test(line)) {
      run.failed=true;
      run.failureLine??=lineNumber;
    }
    if (/\bPROGRAM ENDED AT\b/.test(line)) {discardPendingSummary();run.ended=true;run.meta.completed=true;}
  }

  function fileRow(type,line,at,end,lineNumber) {
    const detected=tableKind(line);
    if (detected===type) { segment=undefined;return; }
    if (!line || line.startsWith('#')) return;
    const tokens=parts(line),fields=tokens.map(number), [step,time,...values]=fields;
    const columns=type==='ener' ? 7 : type==='cell' ? 12 : 11;
    if (fields.length!==columns || !Number.isSafeInteger(step) || !finite(time) || type!=='ener' && !values.every(finite)) return;
    if (!segment || step<=segment.rows.at(-1)?.step || time<segment.rows.at(-1)?.time) {
      segment={rows:[]};runs.push(segment);
    }
    const valuesByType=type==='ener' ? Object.fromEntries(['kinetic','temperature','potential','conserved','cpu']
      .flatMap((key,i)=>finite(values[i]) ? [[key,values[i]]] : [])) :
      type==='cell' ? latticeFields(values) : Object.fromEntries(values.map((n,i)=>[tensorKeys[i],n/1e4]));
    segment.rows.push(finishValues({step,time,...valuesByType,...(type==='ener' && {
      enerPrint:{time:tokens[1],potential:tokens[4]},enerRef:{start:at,end,line:lineNumber}
    })}));
  }
  // Position and force XYZ may omit the time on individual frames. Only
  // complete frames can advance this clock or begin a new run.
  let lastXyzTime;
  function xyzLine(line,at,end) {
    if (!xyz && /^\d+$/.test(line)) {
      const count=Number(line);
      if (count>0 && count<=100_000) {
        xyz={count,start:at,index:xyzCount ?? 0,atoms:0,max:0,squares:0};
        xyzCount=(xyzCount ?? 0)+1;
      }
      return;
    }
    if (!xyz) return;
    if (!xyz.comment) {
      const match=xyzComment.exec(line);
      if (!match) {xyz=undefined;return;}
      xyz.comment=true;xyz.step=Number(match[1]);xyz.time=number(match[2]);xyz.energy=number(match[3]);
      return;
    }
    const [element,...fields]=parts(line), vector=fields.map(number);
    if (!element || vector.length!==3 || !vector.every(finite)) {xyz=undefined;return;}
    xyz.atoms++;
    if (format==='force-xyz') {
      const absolute=Math.hypot(...vector);
      xyz.max=Math.max(xyz.max,absolute);xyz.squares+=absolute*absolute;
    }
    if (xyz.atoms!==xyz.count) return;
    if (!segment || xyz.step<=segment.rows.at(-1)?.step || (finite(xyz.time) && xyz.time<lastXyzTime)) {
      segment={rows:[]};runs.push(segment);
      lastXyzTime=undefined;
    }
    if (finite(xyz.time)) lastXyzTime=xyz.time;
    const current={step:xyz.step,time:finite(xyz.time) ? xyz.time : undefined,atomCount:xyz.count};
    if (format==='force-xyz') Object.assign(current,{maxForce:xyz.max,rmsForce:Math.sqrt(xyz.squares/xyz.count),trajectoryEnergy:xyz.energy,
      refs:{force:{kind:'force-xyz',start:xyz.start,end,count:xyz.count,unit:forceUnit}}});
    else Object.assign(current,{trajectoryIndex:xyz.index,trajectoryEnergy:xyz.energy,
      trajectoryRef:{kind:'trajectory',start:xyz.start,end,count:xyz.count}});
    segment.rows.push(current);xyz=undefined;
  }

  function accept(raw,at,end,lineNumber) {
    const line=raw.trim();
    if (velocity) {
      kind='velocity-xyz';
      return velocity.accept(line,at,end,lineNumber);
    }
    if (!kind) {
      kind=tableKind(line);
      if (!kind && /^(?:force-xyz|trajectory)$/.test(format) && /^\d+$/.test(line)) kind=format;
      if (!kind && ['auto','trajectory'].includes(format) && pdbTrajectoryHeader(line)) {
        kind='trajectory';pdb=true;
      }
      if (!kind && /^(?:\*.*PROGRAM STARTED AT|CP2K\||GLOBAL\|)/.test(line)) kind='log';
      if (!kind && tableType(line)) kind='blocks';
    }
    if (kind==='log' || kind==='blocks') logLine(line,at,end,lineNumber,raw);
    else if (pdb) pdbLine(raw,at,end,lineNumber);
    else if (kind==='force-xyz' || kind==='trajectory') xyzLine(line,at,end);
    else if (kind) fileRow(kind,line,at,end,lineNumber);
  }
  function result(strict) {
    let visible=runs.slice();
    if (kind==='log') {
      if (hasRunEvidence(run))
        visible.push({...run,meta:{...run.meta,...(row && {incompleteSummaries:(run.meta.incompleteSummaries ?? 0)+1})},
          unmatched:pendingSpin ? [...run.unmatched,{ordinal:run.unmatched.length+1,...pendingSpin}] : run.unmatched});
      if (!recognized && !visible.some(part=>part.meta.type && (part.rows.length || part.evaluations.length))) {
        if (strict) throw Error('未找到可验证的 CP2K 运行头或计算记录。');
        return;
      }
      visible=visible.map(part=>{
        const type=part.meta.type || (part.rows.some(item=>item.type==='md') ? 'MD' : undefined);
        return {...part,meta:{...part.meta,type},
          rows:/^ENERGY(?:_FORCE)?$/i.test(type ?? '') && part.evaluations.length===1 ? [{...part.evaluations[0]}] : part.rows};
      });
    } else if (kind==='blocks') {
      const rows=pendingSpin ? [...run.unmatched,{ordinal:run.unmatched.length+1,...pendingSpin}] : run.unmatched;
      if (rows.length) visible.push({rows});
    }
    if (!kind || !visible.length) {
      if (strict && velocity) throw Error(velocity.error);
      if (strict) throw Error(pdb ? 'PDB 中没有以 END 或 ENDMDL 结束的完整坐标帧。' :
        '未找到完整的 CP2K 主日志或可识别的数据表。');
      return;
    }
    return {kind,runs:visible,...(velocity && velocity.summary(unfinishedTail)),forceUnit:kind==='force-xyz' ? forceUnit : undefined,
      ...(kind==='trajectory' && {trajectoryFormat:pdb ? 'pdb' : 'xyz'})};
  }
  return {get offset(){return cursor;},async scan({size,read,progress,report}) {
    if (size<cursor) throw Error('CP2K 文件已截短，请重新索引。');
    if (trailingCr && size>cursor) {
      if ((await read(cursor,1))[0]===10) cursor++;
      trailingCr=false;
    }
    const start=cursor;
    let lastByte, lastReport=-Infinity;
    await scanLines(size-start,async (offset,length)=>{
      const bytes=await read(start+offset,length);
      lastByte=bytes.at(-1);return bytes;
    },(raw,at,end,line,terminated)=>{
      unfinishedTail=!terminated && Boolean(raw.trim());
      if (!terminated) return;
      cursor=start+end;
      trailingCr=cursor===size && lastByte===13;
      accept(raw,start+at,cursor,++physicalLine);
    },(loaded,total)=>{
      progress?.(start+loaded,start+total);
      if (report && Date.now()-lastReport>750) {
        const snapshot=result(false);
        if (snapshot) {lastReport=Date.now();report(snapshot);}
      }
    });
    const data=result(true);
    return structuredClone(data);
  }};
}

export async function parseCp2k({format,forceUnit,velocityUnit,...source}) {
  return createCp2kIndexer({format,forceUnit,velocityUnit}).scan(source);
}

export async function readCp2kAtoms(read,ref,atomId,{all=false,orderCache}={}) {
  if (ref.kind==='pdb-trajectory') {
    const {atoms}=await readCp2kPdbFrame(read,ref);
    const selected=atomId ? atoms.filter(atom=>atom.id===atomId) : all ? atoms : atoms.slice(0,100);
    return selected.map(({id,element,position})=>({id,element,vector:position}));
  }
  const output=[];
  let lineNumber=0, spinIndex=null;
  const size=ref.end-ref.start;
  await scanLines(size,(offset,length)=>read(ref.start+offset,length),raw=>{
    const line=raw.trim();lineNumber++;
    let atom;
    if (ref.kind==='force-xyz' || ref.kind==='trajectory' || ref.kind==='velocity-xyz') {
      if (lineNumber<3) return;
      const [element,...values]=parts(line);
      const vector=values.map(number);
      if (vector.length===3 && vector.every(finite)) atom={id:lineNumber-2,element,vector};
    } else {
      if (/Spin moment/i.test(line) && line.startsWith('#')) spinIndex=tableHeader(line,ref.kind);
      atom=atomicRow(line,ref.kind,spinIndex);
    }
    if (atom && (atomId ? atom.id===atomId : all || output.length<100)) output.push(atom);
  });
  if (ref.kind==='force' && ref.order && output.length && output[0].element==='?') {
    const {start,end,count}=ref.order;
    if (count===ref.count && start>=0 && end>start && end<=ref.start) {
      const cacheKey=orderCache && atomId ? [start,end,atomId].join(':') : undefined;
      if(cacheKey && orderCache.has(cacheKey)) {output[0].element=orderCache.get(cacheKey);return output;}
      const wanted=new Map(output.map(atom=>[atom.id,atom]));
      await scanLines(end-start,(offset,length)=>read(start+offset,length),raw=>{
        const match=orderLine.exec(raw.trim()),atom=match && wanted.get(+match[1]);
        if (atom) atom.element=match[2];
      });
      if(cacheKey && output[0].element!=='?')orderCache.set(cacheKey,output[0].element);
    }
  }
  return output;
}

export async function readCp2kGeometry(read,ref) {
  if (ref.kind==='velocity-xyz') throw Error('速度不是坐标。');
  if (ref.kind==='pdb-trajectory') return readCp2kPdbFrame(read,ref);
  const positions=await readCp2kAtoms(read,ref,undefined,{all:true});
  if (positions.length!==ref.count) throw Error('坐标记录不完整。');
  return {atoms:positions.map(({id,element,vector})=>({id,element,position:vector}))};
}

export async function readCp2kScf(read,refs) {
  const rows=[];
  for (const [cycle,ref] of refs.entries()) {
    await scanLines(ref.end-ref.start,(at,length)=>read(ref.start+at,length),raw=>{
      const item=scfIteration(raw.trim());
      if (item && rows.length<10000) rows.push({cycle:cycle+1,...item});
    });
  }
  return rows;
}

// Bounded single-job snapshots for input design. Share table formats with
// the streaming result reader. A partial table never inherits the last one.
export function cp2kProbeTables(text,{trialEvidence}={}) {
  const curves=[],energies=[],tables={},cell=[],geometry=[];
  let curve,table,atoms=[],positions=false,reports=0,failures=0,launches=0,banners=0,ends=0,seconds,peak,expected,runType,project;
  let aborted=false,optimized=false,steps=[],scfSeconds=0,lineNo=0;
  const md={},grid={},resolution={},conditions={},observeGuess=wavefunctionTracker();
  let wavefunction;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line=raw.trim();
    lineNo++;
    let m;
    if(!energies.length&&line)collectCondition(conditions,line);
    if (!ends) wavefunction=observeGuess(line,lineNo)??wavefunction;
    // The start line can be missing at a concatenation boundary. A second
    // version banner, or a launch after a banner, is still a new run.
    if (/^CP2K\|\s*version string:\s*CP2K version\s+\S+/i.test(line)) banners++;
    if (/PROGRAM STARTED AT/i.test(line)) launches=Math.max(launches,banners,ends)+1;
    if (/PROGRAM ENDED AT/i.test(line)) ends++;
    if (/\bABORT\b|Abnormal termination|CPASSERT failed/i.test(line)) aborted=true;
    if (/GEOMETRY OPTIMIZATION COMPLETED/i.test(line)) optimized=true;
    // A short trial must check earlier declarations as well as the final
    // summary. Other readers do not need to keep this per-line evidence.
    if ((m=/^GLOBAL\|\s+Run type(?:\s+(.+))?$/i.exec(line))) {
      runType=m[1]?.toUpperCase();
      trialEvidence?.push({key:'task',value:runType,line:lineNo});
    }
    if ((m=/^GLOBAL\|\s+Project name(?:\s+(.+))?$/i.exec(line))) {
      project=m[1];
      trialEvidence?.push({key:'project',value:project,line:lineNo});
    }
    if ((m=/^MD\|\s+Step number(?:\s+(.*))?$/i.exec(line))) {
      const step=/^\d+$/.test(m[1])?Number(m[1]):NaN;
      if (Number.isSafeInteger(step)) steps.push(step);
      trialEvidence?.push({key:'step',value:step,line:lineNo});
    }
    if ((m=/^MD\|\s+Time \[fs\](?:\s+(.*))?$/i.exec(line))) {
      md.time=number(m[1]);
      trialEvidence?.push({key:'time',value:md.time,token:m[1],line:lineNo});
    }
    if ((m=/^MD_PAR\|\s+Ensemble type\s+(\S+)/i.exec(line))) md.ensemble=m[1].toUpperCase();
    if ((m=/^MD_PAR\|\s+Time step \[fs\](?:\s+(.*))?$/i.exec(line))) {
      md.dt=number(m[1]);
      trialEvidence?.push({key:'timestep',value:md.dt,token:m[1],line:lineNo});
    }
    if ((m=/^MD_PAR\|\s+Temperature \[K\]\s+(\S+)/i.exec(line))) md.temperature=number(m[1]);
    if ((m=/^MD_PAR\|\s+Number of time steps(?:\s+(.*))?$/i.exec(line))) {
      md.count=number(m[1]);
      trialEvidence?.push({key:'step-count',value:md.count,line:lineNo});
    }
    if ((m=/^MD_PAR\|\s+Print MD information every\s+(\d+)\s+step/i.exec(line))) md.printEvery=+m[1];
    // CP2K prints the two density cutoffs in Hartree, normally to 0.1 Ha.
    if ((m=/^QS\|\s+(Relative )?density cutoff \[a\.u\.\]:\s+(\S+)/i.exec(line))) {
      const key=m[1]?'relative':'cutoff',ry=2*number(m[2]);
      if (Object.hasOwn(grid,key) && grid[key]!==ry) grid.conflict=true;
      grid[key]=ry;resolution[key]=printRadius(m[2]);
    }
    if ((m=/^-?\s*Atoms:\s+(\d+)$/i.exec(line))) expected=+m[1];
    if ((m=/^CELL\|\s+Vector\s+([abc])\s+\[angstrom\]:\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(line))) {
      if (m[1]==='a') cell.length=0;
      cell.push(m.slice(2).map(number));
    }
    if (/^MODULE QUICKSTEP:\s+ATOMIC COORDINATES IN ANGSTROM/i.test(line)) {positions=true;geometry.length=0;continue;}
    if (positions) {
      if (orderLine.test(line)) {
        const fields=parts(line);
        geometry.push({id:+fields[0],kind:+fields[1],element:fields[2],position:fields.slice(4,7).map(number)});
      } else if (geometry.length || /^(SCF|ENERGY|STEP|FORCES|[A-Z]+\|)/i.test(line)) positions=false;
    }
    if (scfHeader.test(line)) {
      curve={line:lineNo,rows:[],converged:null};curves.push(curve);
    } else if ((m=/\bSCF run\s+(NOT\s+)?converged(?:\s+in\s+(\d+))?/i.exec(line))) {
      reports++;
      if (m[1]) failures++;
      if (curve) {curve.converged=!m[1];curve.count=+m[2];curve=null;}
    } else if (curve) {
      const row=scfIteration(line);
      if (row) {curve.rows.push({...row,line:lineNo});scfSeconds+=row.seconds;}
    }
    if (/^ENERGY\|/i.test(line)) {
      // Keep a malformed total in the sequence. Dropping it would certify
      // a truncated series from the remaining valid steps.
      const total=forceEvalEnergy.exec(line);
      if (total) energies.push(number(total[2]));
      else if (/^ENERGY\|\s+(?:Total FORCE_EVAL\b|(?:E|total)\s+\[)/i.test(line))
        energies.push(number(compactEnergy.exec(line)?.[1]));
    }
    if ((m=/^MEMORY\|\s+Estimated peak process memory \[MiB\]\s+(\S+)/i.exec(line))) peak=number(m[1]);
    if (/^CP2K\s+1\s+[\d.]+\s+/.test(line)) seconds=number(parts(line).at(-1));
    const kind=tableType(line);
    if (kind) {
      table=startTable(kind,lineNo);table.bar=/\[bar\]/i.test(line);atoms=[];delete tables[kind];continue;
    }
    if (table && line) {
      const atom=table.kind==='tensor'?null:atomicRow(line,table.kind,table.spinIndex);
      if (atom) atoms.push(atom);
      if (readTableLine(table,line)) {
        if (!table.invalid && (table.kind==='tensor' || atoms.length && (!expected || atoms.length===expected)))
          tables[table.kind]=table.kind==='tensor'?table.tensor:atoms;
        table=null;
      } else if (table.invalid || lineNo-table.start>atoms.length+20) table=null;
    }
  }
  const oneRun=launches<=1 && banners<=1 && ends<=1;
  const finished=ends===1 && oneRun && !aborted;
  const converged=!!reports && !failures && !curves.some(c=>c.converged===false) && !curve;
  const ok=finished && converged && energies.length>0 && energies.every(finite);
  const single=ok && energies.length===1 && (!runType || ['ENERGY','ENERGY_FORCE'].includes(runType));
  const valid=geometry.length>0 && (!expected || geometry.length===expected) &&
    geometry.every((a,i)=>a.id===i+1 && a.position.length===3 && a.position.every(finite)) && cell.length===3 && cell.flat().every(finite);
  return {project,runType,md,grid,conditions,resolution,curves,energies,
    ...(wavefunction && oneRun && {wavefunction}),energy:energies.at(-1),seconds,scfSeconds,peak,steps,optimized,
    residual:curves.at(-1)?.rows.at(-1)?.residual,finished,converged,ok,single,failures,aborted,
    geometry:valid?geometry:[],cell,forces:tables.force??[],stress:tables.tensor,mulliken:tables.mulliken,hirshfeld:tables.hirshfeld};
}
