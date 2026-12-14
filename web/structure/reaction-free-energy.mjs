// Computational hydrogen electrode (CHE), Nørskov et al., JPCB 108 (2004)
// 17886, doi:10.1021/jp047349j. Each proton/electron consumed in a reduction
// contributes +U_RHE in eV. No transition-state or kinetic inference.
import {adsorptionCaseName} from './adsorption-energy.mjs';

const kB=1.380649e-23/1.602176634e-19;
const Jmol=1.602176634e-19*6.02214076e23;
const tolerance=1e-9;
export const reactionLabels=Object.freeze({slab:'*',co2:'CO₂(g)',h2:'H₂(g)',co2star:'*CO₂',
    cooh:'*COOH',costar:'*CO',water:'H₂O',co:'CO(g)',cho:'*CHO'});
const formulas={slab:{},co2:{C:1,O:2},h2:{H:2},co2star:{C:1,O:2},cooh:{C:1,O:2,H:1},
    costar:{C:1,O:1},water:{H:2,O:1},co:{C:1,O:1},cho:{C:1,H:1,O:1}};
const surface=new Set(['slab','co2star','cooh','costar','cho']);
const own=(obj,key)=>Object.hasOwn(obj,key);
const finite=Number.isFinite;
function check(condition,code,field) {
    if(!condition)throw Object.assign(new Error(code),{field});
}
function fields(value,allowed,label) {
    check(value && typeof value==='object' && !Array.isArray(value) &&
        Object.getPrototypeOf(value)===Object.prototype &&
        Object.keys(value).every(k=>allowed.includes(k)), 'schema',label);
}
function scalar(raw,lo,hi,key) {
    check(finite(raw) && raw>=lo && raw<=hi,'number',key);
    return raw;
}
export function reactionSpecies(path,adsorbedCO2) {
    check(['co','cho','bound'].includes(path) && typeof adsorbedCO2==='boolean','path');
    return ['slab','co2','h2',...(adsorbedCO2?['co2star']:[]),'cooh','costar','water',
        ...(path==='bound'?[]:[path])];
}
function linkedEnergy(rows,index,key,energyKey) {
    check(Array.isArray(rows) && Number.isSafeInteger(index) && index>=0 && index<rows.length,'case',key);
    const row=rows[index], data=row?.phaseData;
    check(row?.engine==='VASP' && ['static','relaxation'].includes(row.mode) &&
        row.ended===true && row.scf==='converged' && (row.mode!=='relaxation'||row.optimization==='converged') &&
        !row.failed && !row.error && !row.pending && !row.partial && !row.conflictingHeader && row.count>0 &&
        !row.outside?.length && !row.unpaired && !(data?.targetSource==='PSTRESS' && data.target),'case',key);
    const value=data?.energies?.[energyKey];
    check(energyKey!=='electronic' && finite(value),'caseEnergy',key);
    const counts=new Map();
    let total=0;
    check(Array.isArray(data.species) && data.species.length>0,'composition',key);
    for(const site of data.species) {
        const {element,first,last,count=last-first+1}=site??{};
        check(['Cu','C','O','H'].includes(element) && Number.isSafeInteger(count) && count>0,'composition',key);
        counts.set(element,(counts.get(element)??0)+count);
        total+=count;
    }
    check(total===row.atoms,'composition',key);
    for(const e of ['C','O','H'])
        check((counts.get(e)??0)===(formulas[key][e]??0),'composition',key);
    check(counts.has('Cu')===surface.has(key),'composition',key);
    const source=adsorptionCaseName(row)+' #'+(row.segment??'?')+' · step '+(row.step??'?')+
        (data.sourceLine ? ' · L'+data.sourceLine : '');
    return {row,key,index,source,value,cu:counts.get('Cu')};
}
function compareLinked(records) {
    const shared={},slabs={},titles=new Map();
    function corroborate(obj,key,value,site) {
        if(value===undefined || value===null || value==='')return;
        if(own(obj,key))check(obj[key]===value,'mismatch',site+'.'+key);
        obj[key]=value;
    }
    for(const {row,key,cu} of records) {
        const d=row.phaseData;
        for(const [name,value] of Object.entries({ENCUT:row.cutoff,XC:d.method,noncollinear:d.noncollinear}))
            corroborate(shared,name,value,key);
        const tags=d.potentials?.split(/\s+\/\s+/);
        if(tags?.length===d.species.length) for(const [i,t] of tags.entries()) {
            const element=d.species[i].element;
            if(titles.has(element))check(titles.get(element)===t,'mismatch',key+'.TITEL');
            titles.set(element,t);
        }
        if(cu) {
            for(const [name,value] of Object.entries({Cu:cu,mesh:d.mesh,spin:d.spin}))
                corroborate(slabs,name,value,key);
            if(finite(d.volume)) {
                if(finite(slabs.volume))check(Math.abs(slabs.volume-d.volume)<=Math.max(.001,d.volume*1e-6),'mismatch',key+'.volume');
                slabs.volume=d.volume;
            }
        }
    }
}

// E, ZPE, dH (enthalpy above ZPE), extra are eV per indicated entity.
// S is positive absolute entropy in the selected units, or +TS in eV.
// An already summed G_corr cannot be combined with individual terms here.
export function calculateReactionFreeEnergy(input,{rows=[]}={}) {
    fields(input,['path','adsorbedCO2','temperatureK','pH','potentialV','scale','waterPhase','energyKey',
        'energyUnit','entropyUnit','species','confirmed','demo'],'input');
    const {path,adsorbedCO2,temperatureK:T,pH,potentialV,scale,waterPhase,energyKey,energyUnit,entropyUnit,species}=input;
    const keys=reactionSpecies(path,adsorbedCO2);
    check(energyUnit==='eV' && ['eV/K','J/mol/K','TS_eV'].includes(entropyUnit),'units');
    check(['sigma0','noEntropy','electronic'].includes(energyKey),'electronic');
    check(['liquid','gas'].includes(waterPhase),'water');
    check(['RHE','SHE'].includes(scale),'scale');
    scalar(T,1,5000,'temperatureK');scalar(pH,-5,20,'pH');scalar(potentialV,-10,10,'potentialV');
    fields(species,keys,'species');
    check(!own(input,'demo') || typeof input.demo==='boolean','schema','demo');
    const shift=kB*T*Math.LN10*pH;
    const U_RHE=scale==='RHE'?potentialV:potentialV+shift;
    const U_SHE=scale==='SHE'?potentialV:potentialV-shift;
    const state={},linked=[];
    for(const key of keys) {
        const raw=species[key];
        fields(raw,['E','ZPE','dH','S','extra','caseIndex'],key);
        let E=raw.E,source='manual';
        if(own(raw,'caseIndex')) {
            check(!own(raw,'E'),'duplicate',key);
            const link=linkedEnergy(rows,raw.caseIndex,key,energyKey);
            linked.push(link);E=link.value;source='case '+(raw.caseIndex+1)+': '+link.source;
        }
        scalar(E,-1e9,1e9,key+'.E');
        const ZPE=scalar(raw.ZPE,0,1e6,key+'.ZPE');
        const dH=scalar(raw.dH,-1e6,1e6,key+'.dH');
        const S=scalar(raw.S,0,1e8,key+'.S');
        const extra=scalar(raw.extra,-1e6,1e6,key+'.extra');
        const TS=entropyUnit==='TS_eV'?S:T*S/(entropyUnit==='J/mol/K'?Jmol:1);
        const G=E+ZPE+dH-TS+extra;
        check(finite(G),'number',key);
        state[key]={key,E,ZPE,dH,S,TS,extra,G,source};
    }
    compareLinked(linked);
    check(input.confirmed===true,'review');
    const water=waterPhase==='liquid'?'H₂O(l)':'H₂O(g)';
    const g=key=>state[key].G;
    const initial=g('slab')+g('co2'),half=g('h2')/2;
    const levels=[{label:'* + CO₂(g)',n:0,g0:0,g:0}],steps=[];
    function add(label,absolute,n) {
        const previous=levels.at(-1),g0=absolute-initial-n*half;
        const value=g0+n*U_RHE, dn=n-previous.n,delta0=g0-previous.g0;
        levels.push({label,n,g0,g:value});
        steps.push({number:steps.length+1,from:previous.label,to:label,electrons:dn,
            delta0,delta:delta0+dn*U_RHE});
    }
    if(adsorbedCO2)add('*CO₂',g('co2star'),0);
    add('*COOH',g('cooh'),1);
    add('*CO + '+water,g('costar')+g('water'),2);
    if(path==='co')add('* + CO(g) + '+water,g('slab')+g('co')+g('water'),2);
    if(path==='cho')add('*CHO + '+water,g('cho')+g('water'),3);
    const pcet=steps.filter(s=>s.electrons>0);
    const limitingRHE=Math.min(...pcet.map(s=>-s.delta0/s.electrons));
    const limitingSteps=pcet.filter(s=>Math.abs(limitingRHE+s.delta0/s.electrons)<=tolerance).map(s=>s.number);
    const chemicalUphill=steps.filter(s=>s.electrons===0 && s.delta>tolerance).map(s=>s.number);
    const parameters={path,adsorbedCO2,T,pH,potentialV,scale,U_RHE,U_SHE,waterPhase,energyKey,energyUnit,entropyUnit,
        demo:input.demo===true};
    return {parameters,state,levels,steps,limitingSteps,limitingRHE,limitingSHE:limitingRHE-shift,chemicalUphill};
}
export function reactionExample() {
    // Deliberately artificial inputs. The UI fills these ONLY after a user click.
    const species={};
    for(const [key,E] of Object.entries({slab:-20,co2:-22,h2:-6,cooh:-44.4,costar:-34.3,water:-14,co:-14.1}))
        species[key]={E,ZPE:.10,dH:.05,S:.15,extra:0};
    return {path:'co',adsorbedCO2:false,temperatureK:298.15,pH:7,potentialV:-.4,scale:'RHE',waterPhase:'liquid',
        energyKey:'sigma0',energyUnit:'eV',entropyUnit:'TS_eV',species,demo:true,confirmed:false};
}
const clean=value=>String(value).replace(/[\u0000-\u001f\u007f]/g,' ');
const fmt=n=>String(+n.toPrecision(12));
export function reactionFreeEnergyDat(result) {
    const {parameters:p,state,levels,steps,limitingRHE,limitingSHE,limitingSteps,chemicalUphill}=result;
    return [
        '# MatHPC | Cu CO2RR, CHE | '+(p.demo?'SYNTHETIC EXAMPLE OR DERIVATIVE, NOT CALCULATION DATA':'User inputs'),
        '# CHE reference: Norskov et al., J. Phys. Chem. B 108 (2004), DOI:10.1021/jp047349j.',
        '# 1 bar gases, a(H2O(l))=1 if selected. H2(g)/2 reference. Same bare Cu slab in all surface states.',
        '# G=E+ZPE+dH-TS+extra; dH excludes ZPE; E excludes ZPE and entropy. Every correction supplied manually.',
        '# E in eV per cell (slab) or molecule; TS is a positive product. No automatic phase or solvent correction.',
        '# Electron consumption positive: deltaG(U)=deltaG(0 RHE)+dn*U_RHE; U_RHE=U_SHE+kB*T*ln(10)*pH in eV/V units.',
        '# '+Object.entries(p).map(([k,v])=>k+'='+(typeof v==='number'?fmt(v):v)).join(' '),
        '# PCET_only_UL_RHE_V='+fmt(limitingRHE)+' UL_SHE_V='+fmt(limitingSHE)+' limiting_steps='+limitingSteps.join(','),
        '# uphill_non_electronic_steps='+(chemicalUphill.join(',')||'none')+'; no activation energy, kinetics or selectivity inferred.',
        '# species\tE_eV\tZPE_eV\tdH_eV\tS_input\tTS_eV\textra_eV\tG_eV\tE_source',
        ...Object.values(state).map(r=>[r.key,...[r.E,r.ZPE,r.dH,r.S,r.TS,r.extra,r.G].map(fmt),clean(r.source)].join('\t')),
        '', '# level\tstate\telectrons_total\tG_rel_0RHE_eV\tG_rel_U_eV',
        ...levels.map((r,i)=>[i,r.label,r.n,fmt(r.g0),fmt(r.g)].join('\t')),
        '', '# step\tfrom\tto\tn_electrons\tdG_0RHE_eV\tdG_U_eV',
        ...steps.map(s=>[s.number,s.from,s.to,s.electrons,fmt(s.delta0),fmt(s.delta)].join('\t'))
    ].join('\n')+'\n';
}

// Only controlled chemical labels and numeric quantities are included. In
// particular no local filenames, user-provided labels or external SVG assets.
export function reactionFreeEnergySvg({levels,parameters:p},{english=false}={}) {
    const lang=(zh,en)=>english?en:zh;
    const values=levels.flatMap(l=>[l.g,l.g0]),lo=Math.min(...values),hi=Math.max(...values);
    const pad=Math.max(.14,(hi-lo)*.18),min=lo-pad,max=hi+pad;
    const W=960,H=454,left=94,right=938,top=92,bottom=364;
    const width=(right-left)/levels.length,half=width*.31;
    const x=i=>left+width*(i+.5), y=v=>top+(max-v)/(max-min)*(bottom-top);
    const number=n=>String(+(Math.abs(n)<1e-9?0:n).toPrecision(4));
    const lines=[];
    const text=(x,y,value,size=14,color='#294058',anchor='middle',weight=400)=>{
        const label=String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
        lines.push('<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'">'+label+'</text>');
    };
    const line=(a,b,c,d,color,size,dashed=false)=>lines.push('<line x1="'+a+'" y1="'+b+'" x2="'+c+'" y2="'+d+'" stroke="'+color+
        '" stroke-width="'+size+'"'+(dashed?' stroke-dasharray="5 5"':'')+'/>');
    const teal='#007a70',gray='#6b7d92';
    text(28,32,lang('CO₂RR 反应自由能','CO₂RR reaction free energy')+(p.demo?lang(' · 合成示例',' · Synthetic example'):''),22,'#112e47','start',650);
    text(932,30,'T = '+number(p.T)+' K    pH = '+number(p.pH)+'    U = '+number(p.potentialV)+' V vs '+p.scale,15,'#31465b','end');
    text(28,66,lang('相对自由能 (eV)','Relative G (eV)'),15,'#31465b','start');
    line(566,61,602,61,gray,3,true);text(611,66,'0 V vs RHE',15,gray,'start');
    line(748,61,784,61,teal,4);text(793,66,number(p.U_RHE)+' V vs RHE',15,teal,'start',600);
    for(let i=0;i<=5;i++) {
        const v=min+(max-min)*i/5;
        line(left,y(v),right,y(v),'#dce4ea',1);
        text(left-10,y(v)+5,number(v),13,gray,'end');
    }
    line(left,top,left,bottom,'#93a4b5',1);
    line(left,y(0),right,y(0),'#a5b4c1',1,true);
    for(const key of ['g0','g']) {
        const color=key==='g'?teal:gray;
        for(const [i,s] of levels.entries()) {
            const a=x(i)-half,b=x(i)+half,h=y(s[key]);
            if(i)line(x(i-1)+half,y(levels[i-1][key]),a,h,color,1.6,true);
            line(a,h,b,h,color,key==='g'?4:3,key==='g0');
            if(key==='g') {
                text(x(i),h-10,number(s.g),15,teal,'middle',650);
                text(x(i),390,s.label,15,'#112e47','middle',600);
                text(x(i),411,'n = '+s.n,13,gray);
            }
        }
    }
    text(480,441,lang('n 为累计消耗的质子–电子对数；虚线连接态，不代表反应势垒。','n counts consumed H⁺/e⁻ pairs. Dashed connectors are not kinetic barriers.'),14,gray);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+
        '" role="img" aria-label="CO2RR CHE"><rect width="100%" height="100%" rx="10" fill="#fff"/><g font-family="Segoe UI, Microsoft YaHei, sans-serif">'+
        lines.join('')+'</g></svg>';
}
