import {enthalpy,intervals} from './equation-state.mjs';
const finite=Number.isFinite;
const hartree=27.211386245988;
const gcd=(a,b)=>b?gcd(b,a%b):a;
export function composition(species){
    if(!species?.length)return '';
    const counts=new Map();
    for(const {element:e,first,last,count=last-first+1} of species){
        if(!/^[A-Z][a-z]?$/.test(e||'') || e==='X' || !Number.isSafeInteger(count) || count<=0)return '';
        counts.set(e,(counts.get(e)||0)+count);
    }
    const div=[...counts.values()].reduce(gcd);
    return [...counts].sort(([a],[b])=>a.localeCompare(b,'en')).map(([s,n])=>s+(n===div?'':n/div)).join('');
}

// Keep only the final record. Never carry a previous volume into a variable-cell calculation.
// In particular the "enthalpy is TOTEN" line is not an input to E + PV.
export function phaseEvidence(engine,run,last){
    if(!last)return;
    if(engine==='VASP'){
        const {data:d}=last,s=run.settings;
        const target=finite(s.PSTRESS)?s.PSTRESS:last.pulay;
        const species=run.species||[];
        return {volume:d.volume??(run.kind==='static'?run.headerVolume:undefined),
            energies:{toten:d.toten,sigma0:d.sigma0,noEntropy:d.noEntropy},
            pressure:finite(d.pressure)?d.pressure/10:undefined,target:finite(target)?target/10:undefined,
            targetSource:finite(s.PSTRESS)?'PSTRESS':'Pulay',species,formula:composition(species),
            method:run.functional,potentials:run.potentials?.join(' / '),spin:s.ISPIN,noncollinear:s.noncollinear,
            sigma:s.SIGMA,smear:s.ISMEAR,mesh:run.kmesh?.join('×'),ediff:s.EDIFF,
            sourceLine:last.refs?.energy?.line,positions:last.tables?.force,cell:last.geometryCell??(run.kind==='static'?run.headerCell:undefined)};
    }
    if(engine==='CP2K'){
        return {volume:last.volume,energies:{potential:finite(last.potential)?last.potential*hartree:undefined},
            pressure:finite(last.pressure)?last.pressure/1e4:undefined,
            target:finite(last.targetPressure)?last.targetPressure/1e4:undefined,targetSource:'CP2K',
            method:last.method,sourceLine:last.logRef?.line??last.evalRef?.line,formula:''};
    }
}

export function defaultPressure(s){
    if(finite(s?.target) && (s.target!==0 || !finite(s?.pressure)))return 'target';
    return finite(s?.pressure)?'pressure':'';
}
function compositionOf(input){
    if(!input)return '';
    const parts=[...input.matchAll(/([A-Z][a-z]?)([1-9]\d*)?/g)];
    if(!parts.length||parts.map(p=>p[0]).join('')!==input)return input;
    const reduced=composition(parts.map(([,element,n])=>({element,count:n?Number(n):1})));
    return reduced||input;
}

export function pointFromCase(result,k){
    const {name,folder,label,engine,atoms,phaseData:s,segment}=result;
    const raw=(label&&label!=='.'?label:folder?.split('/').at(-1))||name||'';
    const parts=raw.split('/').filter(Boolean);
    const last=parts.at(-1)||'';
    const phase=last.replace(/(?:^|[\s._-])(?:P|V|vol|press|scale)?[=_-]?[+-]?\d+(?:\.\d+)?(?:GPa|kbar|A3|Å³)?$/i,'').trim() || parts.at(-2)||last;
    const pressureField=defaultPressure(s);
    const faults=[];
    if(result.failed || result.error || !result.count || result.partial || result.pending || result.conflictingHeader)faults.push('incomplete');
    if(!s || !(engine==='VASP'?['static','relaxation']:['GEO_OPT','CELL_OPT','ENERGY','ENERGY_FORCE']).includes(result.mode))
        faults.push('mode');
    if(['unconverged','limit'].includes(result.scf) || ['unconverged','limit'].includes(result.optimization))faults.push('failed');
    if(!finite(s?.volume)||s.volume<=0 || !Number.isSafeInteger(atoms) || atoms<=0)faults.push('missing');
    if(!Object.values(s?.energies||{}).some(finite))faults.push('energy');
    const review=[];
    if(result.scf!=='converged' || !result.ended || result.unpaired || result.optimization && result.optimization!=='converged')review.push('convergence');
    if(!s?.formula)review.push('composition');
    if(s?.target)review.push('pressure');
    return {source:raw+' / '+name+' #'+segment,engine,phase,atoms,formula:s?.formula||'',
        index:k,sourceRow:result,volume:s?.volume,p:pressureField?s[pressureField]:undefined,pressureField,
        review,faults,use:!faults.length,energies:s?.energies||{}};
}
export function pastePoints(text,{basis='atom',energyUnit='eV',pressureUnit='GPa',volumeUnit='A3'}={}){
    const parsed=[];
    const number=s=>s && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][+-]?\d+)?$/.test(s)?Number(s.replace(/[dD]/g,'e')):NaN;
    const energyScale=({eV:1,Ha:hartree,Ry:hartree/2})[energyUnit];
    const pScale=({GPa:1,kbar:.1,bar:.0001})[pressureUnit],vScale=({A3:1,bohr3:.529177210903**3})[volumeUnit];
    if(!['atom','cell'].includes(basis)||![energyScale,pScale,vScale].every(finite))throw Error('units');
    let line=0;
    for(const raw of text.split(/\r?\n/)){
        line++;
        const content=raw.replace(/#.*/,'');
        const value=content.trim();
        if(!value)continue;
        const invalid=detail=>{throw Object.assign(Error('line'),{line,detail});};
        // A tab is a column boundary on the clipboard. In particular, an empty
        // energy cell must not promote the next column (atom count) to energy.
        const tabular=content.includes('\t')&&!/[,;]/.test(content);
        if(!tabular && (/(?:[,;]\s*[,;]|^[,;]|[,;]$)/.test(value)||/\t *\t/.test(content)))invalid('missing');
        const fields=tabular?content.split('\t').map(s=>s.trim()):value.split(/[\t ,;]+/);
        const [phase,p,v,e,n,formula]=fields;
        if(!parsed.length && /^(?:phase|相名|相)$/i.test(phase) && /^(?:(?:p|pressure)(?:$|\b|_)|压力)/i.test(p))continue;
        if(!phase || !v || !e || basis==='cell' && !n)invalid('missing');
        const atoms=basis==='cell'?number(n):1;
        const noPressure=(tabular && p==='') || /^(?:-|na|nan)$/i.test(p);
        const pressure=noPressure?undefined:number(p)*pScale;
        const volume=number(v)*vScale,energy=number(e)*energyScale;
        const extra=basis==='cell'?formula:n;
        if(basis==='atom' && Number.isSafeInteger(number(n)) && number(n)>0)invalid('cellCount');
        if(fields.length>(basis==='cell'?6:5)||phase.length>64||/\s/.test(phase)||extra && !/^[A-Za-z][A-Za-z0-9]{0,79}$/.test(extra) ||
            !Number.isSafeInteger(atoms)||atoms<1||!finite(volume)||!(volume>0)||!finite(energy)||pressure!==undefined && !finite(pressure))
            invalid('value');
        parsed.push({source:'L'+line+' · '+basis+' '+pressureUnit+' '+volumeUnit+' '+energyUnit,phase,p:pressure,
            atoms,volume,energies:{manual:energy},formula:extra||'',engine:'Table',pressureField:'input',faults:[],review:['manual'],use:true});
        if(parsed.length>3000)throw Error('tooMany');
    }
    if(!parsed.length)throw Error('empty');
    return parsed;
}

export function normalized(row,quantity){
    const name=row.engine==='Table'?'manual':row.engine==='CP2K'?'potential':quantity;
    const e=row.energies[name]/row.atoms,v=row.volume/row.atoms;
    return {...row,phase:row.phase.trim(),quantity:name,e,v,h:finite(row.p)?enthalpy(e,row.p,v):undefined};
}
export function assessPoints(rows,{method='measured',quantity='sigma0'}={}){
    const points=rows.filter(r=>r.use).map(r=>normalized(r,quantity));
    const block=new Set(),review=new Set(),methods=new Map();
    const key=(k,v)=>{
        if(v==null || v==='')return;
        if(!methods.has(k))methods.set(k,new Set());
        methods.get(k).add(v);
    };
    if(!points.length)block.add('empty');
    for(const r of points){
        for(const issue of r.faults)block.add(issue);
        for(const flag of r.review)review.add(flag);
        if(!r.phase || r.phase.length>64)block.add('name');
        if(!finite(r.e))block.add('energy');
        if(!(r.v>0 && finite(r.v)))block.add('missing');
        if(method==='measured' && !finite(r.h))block.add('needPressure');
        key('engine',r.engine);key('formula',compositionOf(r.formula));
        if(r.pressureField==='manual' && method==='measured')review.add('manual');
        const src=r.sourceRow,meta=src?.phaseData;
        if(!src)continue;
        key('version',src.version);key('cutoff',src.cutoff);key('relativeCutoff',src.relativeCutoff);
        for(const k of ['mesh','spin','noncollinear','potentials','ediff','method','smear','sigma'])key(k,meta?.[k]);
        if(!src.cutoff || !src.version || !meta?.method || !meta?.potentials || !meta?.mesh)review.add('metadata');
    }
    const mismatches=[];
    for(const [id,set] of methods)if(set.size>1){
        if(id==='engine' || id==='formula')block.add(id);
        else{
            mismatches.push(id);
            if(['method','potentials','noncollinear'].includes(id))block.add('hamiltonian');
            else review.add('different');
        }
    }
    if(quantity==='toten' && points.some(r=>r.engine==='VASP'))review.add('smearing');
    return {points,block:[...block],review:[...review],mismatches};
}

export function phaseChart(result,view){
    const curves=[];
    const xUnit=view==='ev'?'Å³/atom':'GPa';
    const unit={ev:'eV/atom',h:'eV/atom',delta:'meV/atom',v:'Å³/atom'}[view];
    result.keys.forEach((name,j)=>{
        const model=result.models.get(name),rows=result.grouped.get(name).slice().sort((a,b)=>a.v-b.v);
        const add=(items,y,kind,x='p')=>{
            const series={label:name,key:name,x:items.map(r=>r[x]),y:items.map(y),xUnit,unit,kind,index:j};
            curves.push(series);
        };
        if(view==='ev'){
            if(model?.energy)add(intervals(model.xmin,model.xmax,150).map(v=>({v})),s=>model.energy(s.v),'fit','v');
            add(rows,s=>s.e,'measure','v');
        }else{
            add(result.grid,s=>s.states[j][view],result.method);
        }
    });
    return curves;
}
const cell=x=>typeof x==='number'?finite(x)?String(+x.toPrecision(13)):'NaN':String(x??'').replace(/[\t\n\r]/g,' ');
export function phaseDat(result,assessment){
    const lines=['# Static enthalpy H = E + P V / 160.2176634. All values per atom. No finite-temperature, phonon or zero-point terms.',
        '# method='+result.method+' reference='+cell(result.ref)+' review='+assessment.review.join(',')+' differences='+assessment.mismatches.join(','),
        '# source\tphase\tformula\tquantity\tP_GPa\tP_source\tV_A3\tE_eV\tH_eV\tN\tSCF\tionic\tcutoff\tk_mesh\tline\tsource_signature'];
    const put=(...fields)=>lines.push(fields.map(cell).join('\t'));
    for(const r of assessment.points){
        const s=r.sourceRow,d=s?.phaseData;
        put(r.source,r.phase,r.formula||'?',r.quantity,r.p??NaN,r.pressureField||'-',r.v,r.e,r.h??NaN,r.atoms,
            s?.scf||'-',s?.optimization||'-',s?.cutoff??NaN,d?.mesh||'-',d?.sourceLine??NaN,s?.signature||'-');
    }
    if(result.method==='eos'){
        lines.push('\n# phase\tV0_A3\tE0_eV\tB0_GPa\tBprime\tRMSE_meV');
        for(const [phase,{eq,rms}] of result.models)put(phase,eq?.v0??NaN,eq?.e0??NaN,eq?.b0??NaN,eq?.derivative??NaN,rms*1000);
        lines.push('\n# phase\tV_A3\tE_measured_eV\tE_fit_eV\tresidual_meV\tP_fit_GPa');
        for(const [phase,{residuals}] of result.models)for(const r of residuals)put(phase,r.v,r.e,r.fit,1000*r.residual,r.fittedPressure);
    }
    if(result.grid.length){
        lines.push('\n# P_GPa\t'+result.keys.flatMap(k=>['H_eV_','dH_meV_','V_A3_'].map(t=>t+cell(k))).join('\t'));
        for(const r of result.grid)put(r.p,...r.states.flatMap(s=>[s.h,s.delta,s.v]));
        lines.push('\n# lower_P_phase\thigher_P_phase\tcandidate_GPa\tdeltaV_A3\tlowest_pair');
        for(const c of result.crossings)put(c.before,c.after,c.p,c.deltaV,+c.stable);
    }
    return lines.join('\n')+'\n';
}
