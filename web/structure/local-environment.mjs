import {requireIdentityMode} from './trajectory-continuity.mjs';
import {environments,neighborTable,siteOrder,boundaryAxes} from './local-order.mjs';
import {trackMap,localStrain,strainFields,deformationMode} from './local-strain.mjs';

const invalid=message=>{throw Error(message);};
const orderKey=['cn','q4','q6'];
const perSite=['type',...orderKey,'refType','change','refCn','deltaQ6','neighbors',...strainFields];
const common=['frame','step','atoms','ordered','other','FCC','HCP','BCC','ICO','cn','q4','q6'];
const cols=[...common,'changePct','switchCount','lost','gained','transitionPct','valid','shear','hydro','volume','d2','maxShear','maxD2','mode'];
const family=v=>Number.isFinite(v)?v.toPrecision(11):'NaN';
const plain=v=>String(v??'').replace(/[\t\r\n]/g,' ');
const siteCode=(before,after)=>before===after?0:!before?2:!after?3:1;
const part=(cb,a,b)=>v=>cb?.(a+v*(b-a));
export const cleanConfig=config=>({
    cutoff:config.cutoff,strainCutoff:config.strainCutoff??config.cutoff,boundary:config.boundary??'frame',
    mode:config.mode??'auto',assumeOrder:!!config.assumeOrder,compare:!!config.compare,reference:config.reference??0
});
export function compactFrame(frame){
    const {atoms,cell,units,sourceUnits,pbc,pbcKnown,explicitIds,lammps,coordinateKind,step}=frame;
    return {cell,units,sourceUnits,pbc,pbcKnown,explicitIds,lammps,coordinateKind,step,
        atoms:atoms.map(({position,unwrappedPosition,id,element,type})=>({position,unwrappedPosition,id,element,type}))};
}
function aggregates(fields,step,index,mode){
    const {type,q4,q6,cn,change,shear,d2,hydro,volume}=fields;
    const n=type.length;
    const totals={frame:index+1,step,atoms:n,mode,valid:0,ordered:0,cn:0,q4:0,q6:0,shear:0,d2:0,hydro:0,volume:0,
        maxShear:0,maxD2:0,lost:0,gained:0,switchCount:0};
    for(const key of environments)totals[key]=0;
    for(let i=0;i<n;i++){
        totals[environments[type[i]]]++;
        totals.cn+=cn[i];
        if(Number.isFinite(q4[i])){
            totals.ordered++;totals.q4+=q4[i];totals.q6+=q6[i];
        }
        if(change){
            if(change[i]===1)totals.switchCount++;
            else if(change[i]===2)totals.gained++;
            else if(change[i]===3)totals.lost++;
        }
        if(Number.isFinite(shear?.[i])){
            totals.valid++;totals.shear+=shear[i];totals.d2+=d2[i];
            totals.hydro+=hydro[i];totals.volume+=volume[i];
            totals.maxShear=Math.max(totals.maxShear,shear[i]);totals.maxD2=Math.max(totals.maxD2,d2[i]);
        }
    }
    totals.cn/=n;
    for(const key of ['q4','q6'])totals[key]/=totals.ordered;
    for(const key of ['shear','d2','hydro','volume'])totals[key]/=totals.valid;
    if(!totals.valid)totals.maxShear=totals.maxD2=NaN;
    totals.changePct=change?(totals.gained+totals.lost+totals.switchCount)*100/n:NaN;
    return totals;
}

export function checkEnvironmentFrame(reference,frame,axes,boundary){
    requireIdentityMode(reference.explicitIds,frame);
    if(frame.units!==reference.units || frame.units!=='angstrom' && frame.sourceUnits!==reference.sourceUnits)
        invalid('参与比较的帧使用不同长度单位。');
    if(boundaryAxes(frame,boundary).some((flag,i)=>flag!==axes[i]))invalid('参与比较的帧周期边界不一致。');
}

export function createEnvironment(reference,settings,progress,{kernel}={}){
    const config=cleanConfig(settings);
    const {cutoff,strainCutoff,boundary,compare,assumeOrder}=config;
    if(!(cutoff>0 && Number.isFinite(cutoff) && (!compare || strainCutoff>0 && Number.isFinite(strainCutoff))))
        invalid('近邻截断距离必须大于零。');
    const axes=boundaryAxes(reference,boundary),n=reference.atoms.length;
    const baseMetrics={},shared={kernel,metrics:baseMetrics};
    const base=neighborTable(reference,compare?Math.max(cutoff,strainCutoff):cutoff,axes,part(progress,0,.64),120,shared);
    const initial=siteOrder(n,base,cutoff,part(progress,.64,1),shared);
    progress?.(1);
    let previous;
    return function evaluate(source,index,{details=true,advance=true,reset=false,notify,metrics}={}){
        const frame=source??reference,same=frame===reference;
        if(!same && !compare)invalid('单帧模式只分析当前结构。');
        checkEnvironmentFrame(reference,frame,axes,boundary);
        const match=same?Int32Array.from({length:n},(_,i)=>i):trackMap(reference,frame,assumeOrder);
        if(same && metrics)Object.assign(metrics,baseMetrics);
        const ctx={kernel,metrics};
        const fields=same?{...initial}:siteOrder(n,neighborTable(frame,cutoff,axes,part(notify,0,.26),120,ctx),
            cutoff,part(notify,.26,.52),ctx);
        let mode='single',stepChanges=0;
        if(compare){
            mode=deformationMode(reference,frame,axes,config.mode);
            Object.assign(fields,localStrain(reference,frame,axes,base,strainCutoff,match,mode,part(notify,.52,.99),ctx));
            fields.change=new Uint8Array(n);fields.refType=new Uint8Array(n);
            fields.refCn=new Uint16Array(n);fields.deltaQ6=new Float64Array(n);
            const tracked=new Uint8Array(n);
            for(let i=0;i<n;i++){
                const j=match[i];
                tracked[i]=fields.type[j];
                fields.refType[j]=initial.type[i];
                fields.refCn[j]=initial.cn[i];
                fields.change[j]=siteCode(initial.type[i],fields.type[j]);
                fields.deltaQ6[j]=fields.q6[j]-initial.q6[i];
                if(!reset && previous && previous[i]!==tracked[i])stepChanges++;
            }
            if(reset || !previous)stepChanges=NaN;
            if(advance)previous=tracked;
        }
        const stats=aggregates(fields,frame.step,index,mode);
        if(compare)stats.transitionPct=stepChanges*100/n;
        notify?.(1);
        // Do not transfer a buffer that remains part of the reference.
        const out={stats,axes,unit:frame.units==='angstrom'?'Å':frame.sourceUnits || 'native'};
        if(details){
            out.fields=same?{...fields,...Object.fromEntries(Object.entries(initial).map(([k,v])=>[k,v.slice()]))}:fields;
            out.sites=frame.atoms.map(({element,id,type},i)=>({element,id:id??i+1,type}));
        }
        return out;
    };
}
export const candidates=(rows,threshold)=>rows.filter(row=>row.transitionPct>0 && row.transitionPct>=threshold);
function metadata(config,result){
    const boundary=result.axes.map(a=>a?'P':'F').join('');
    return ['# MatHPC | Conventional CNA | 0 other 1 FCC 2 HCP 3 BCC 4 ICO | Q4,Q6 equal-weight all neighbors within cutoff',
        '# boundary '+boundary+' | unit '+plain(result.unit)+' | CNA cutoff '+config.cutoff,
        ...(config.compare?[
            '# reference frame '+(config.reference+1)+' | strain cutoff '+(config.strainCutoff??config.cutoff)+' | matching '+(config.assumeOrder?'IDs or confirmed row order':'IDs'),
            '# change 0 same 1 template switch 2 gained match 3 lost match | transitionPct vs previous sample | changePct vs reference',
            '# Green-Lagrange E | shear von Mises invariant | hydro trace(E)/3 | volume det(F)-1 | d2 sum squared nonaffine residuals (length^2)',
            '# mode mic wraps bond displacement relative to affine cell motion | file uses unwrapped positions | open no PBC | NaN unavailable'
        ]:[])];
}
export function localSiteTable(config,result){
    const {stats,fields,sites}=result,keys=perSite.filter(k=>fields[k]);
    const rows=[...metadata(config,result),'# frame '+stats.frame+' | step '+(stats.step??'NaN')+' | mode '+stats.mode,
        '# row\tid\telement\tatom_type\t'+keys.join('\t')];
    for(let i=0;i<sites.length;i++){
        const site=sites[i];
        rows.push([i+1,plain(site.id),plain(site.element||'X'),plain(site.type??'NA'),
            ...keys.map(k=>Number.isInteger(fields[k][i])?fields[k][i]:family(fields[k][i]))].join('\t'));
    }
    return rows.join('\n')+'\n';
}
export function localSeriesTable(config,result,rows){
    const split=rows.some(r=>r.breakBefore);
    const keys=split?[...cols,'segment']:config.compare?cols:common;
    return [...metadata(config,result),'# Atom counts per template. Averages ignore invalid sites. ordered = sites with valid Q4/Q6. valid = sites with valid strain.',
        ...(split?['# segment = sampled run | blank line = run break | no adjacent comparison across runs | reference unchanged']:[]),
        '# '+keys.join('\t'),...rows.map(row=>(row.breakBefore?'\n':'')+keys.map(k=>{
            if(k==='mode')return row.mode;
            if(k==='segment')return row.segment??1;
            return Number.isInteger(row[k])?row[k]:family(row[k]);
        }).join('\t'))].join('\n')+'\n';
}
