import {participationBasis,contributionSummary} from './phonon-participation.mjs';
import {atomSpec,datFile} from './spectra-core.mjs';

const bad=(issue,subject)=>{throw Object.assign(Error(issue),{issue,subject});};
export function segmentBounds(data,qi){
    if(data?.kind!=='band'||data.massScaled)bad('branchPath');
    if(!data.vectors)bad('noVectors');
    const {qs}=data;
    if(!qs[qi])bad('path');
    const gaps=new Set(data.gaps);
    // Never step across equal abscissas, even when two labels are identical.
    const joined=i=>!gaps.has(i)&&qs[i].segment===qs[i-1].segment&&qs[i].x>qs[i-1].x+1e-12;
    let first=qi,last=qi;
    while(first&&joined(first))first--;
    while(last<qs.length-1&&joined(last+1))last++;
    if(first===last)bad('branchShort');
    return {first,last,segment:qs[qi].segment};
}
export function branchSites(data,{filter='all',element='',atoms=''}={}){
    if(filter==='all')return null;
    if(filter==='element'){
        const ids=data.structure?.points.flatMap((p,k)=>p.element===element?[k]:[]);
        if(!ids?.length)bad('branchGroup');
        return ids;
    }
    if(filter==='sites'){
        try{
            const ids=atomSpec(atoms,data.natom);
            if(ids.size)return [...ids].sort((a,b)=>a-b);
        }catch(e){if(e.problem!=='sites')throw e;}
    }
    bad('branchGroup');
}

// The input is a complex dynamical eigenvector in the file's common
// convention. The squared Hermitian overlap is invariant under global phases.
export function overlapPower(a,b){
    if(!a||!b||a.length!==b.length||a.length%2)bad('vector');
    let na=0,nb=0,re=0,im=0;
    for(let i=0;i<a.length;i+=2){
        const x=a[i],y=a[i+1],s=b[i],t=b[i+1];
        re+=x*s+y*t;im+=x*t-y*s;
        na+=x*x+y*y;nb+=s*s+t*t;
    }
    const p=(re*re+im*im)/(na*nb);
    if(!(Number.isFinite(p)&&p>=0&&p<=1+1e-7))bad('vector');
    return Math.min(1,p);
}
function gap(q,mi,scale){
    let min=Infinity;
    for(let i=0;i<q.modes.length;i++)if(i!==mi)
        min=Math.min(min,Math.abs(q.modes[i].frequency-q.modes[mi].frequency)*scale);
    return min;
}
function match(ref,q){
    let score=-1,runner=-1,best=-1,second=-1,total=0;
    for(let j=0;j<q.modes.length;j++){
        const v=overlapPower(ref,q.modes[j].vector);
        total+=v;
        if(v>score+1e-13){
            runner=score;second=best;
            score=v;best=j;
        }else if(v>runner){runner=v;second=j;}
    }
    return {score,runner,best,second,total};
}

// Single seeded branch, grown independently on either side. This is a
// local similarity estimate, not a one-to-one fit of all bands.
export async function traceBranch(data,qi,mi,options={},signal,progress){
    signal?.throwIfAborted();
    const {scale=1,basis='motion',tolerance=.0001,cutoff=.7,margin=.1}=options;
    const {first,last,segment}=segmentBounds(data,qi);
    if(!(scale>0&&Number.isFinite(scale)&&Number.isFinite(tolerance)&&tolerance>=0&&
        cutoff>=0&&cutoff<=1&&margin>=0&&margin<=1&&Number.isFinite(cutoff)&&Number.isFinite(margin)))bad('branchOptions');
    const {qs,natom}=data;
    if(!qs[qi].modes[mi])bad('bands');
    const sites=branchSites(data,options),model=participationBasis(data,basis);
    const temp=new Float64Array(3*natom),rows=Array(last-first+1);
    const store=(i,j,prev,edge)=>{
        const q=qs[i],mode=q.modes[j];
        if(q.modes.length!==3*natom||!Number.isFinite(mode.frequency)||!q.q.every(Number.isFinite))bad('bands',i+1);
        const summary=contributionSummary(mode.vector,model,sites,temp);
        const separation=gap(q,j,scale),flags=[];
        if(separation<=tolerance)flags.push('degenerate');
        if(edge){
            if(prev.separation<=tolerance)flags.push('from_degenerate');
            if(edge.score<cutoff)flags.push('low');
            if(edge.score-edge.runner<=margin+1e-12)flags.push('tie');
            if(!edge.reciprocal)flags.push('reverse');
            if(edge.inconsistent)flags.push('basis');
        }
        return rows[i-first]={qi:i,mi:j,q:q.q,x:q.x,thz:mode.frequency*scale,separation,...summary,flags,
            uncertain:!!prev?.uncertain||flags.length>0,edge};
    };
    let done=1,now=Date.now();
    const seed=store(qi,mi);
    for(const step of [1,-1]){
        let prev=seed;
        for(let i=qi+step;i>=first&&i<=last;i+=step){
            signal?.throwIfAborted();
            const current=qs[i],old=qs[prev.qi];
            const f=match(old.modes[prev.mi].vector,current);
            if(f.best<0)bad('bands',i+1);
            const rev=match(current.modes[f.best].vector,old);
            const edge={...f,reverseBest:rev.best,reverseLead:rev.score-rev.runner,reverseTotal:rev.total,qi:prev.qi,mi:prev.mi,reciprocal:rev.best===prev.mi&&rev.score-rev.runner>1e-12,
                inconsistent:Math.abs(f.total-1)>.02||Math.abs(rev.total-1)>.02};
            prev=store(i,f.best,prev,edge);
            done++;
            // Yield without duplicating the potentially huge eigenvector table.
            if(Date.now()-now>=14){
                progress?.(done/rows.length);
                await new Promise(resolve=>setTimeout(resolve,0));now=Date.now();
            }
        }
    }
    signal?.throwIfAborted();
    const weak=rows.reduce((w,r)=>r.edge&&(!w||r.edge.score<w.edge.score)?r:w,null);
    const peak=rows.reduce((p,r)=>r.share>p.share?r:p);
    return {rows,seed,first,last,segment,weak,peak,basis,scale,tolerance,cutoff,margin,sites,natom,
        flagged:rows.filter(r=>r.flags.length).length,uncertain:rows.filter(r=>r.uncertain).length};
}

// The runner-up is a local comparison at a single q. It must not become
// a new seed, alter any tracked row or change the exported branch.
export function branchAlternative(data,result,row){
    const index=row?.edge?.second;
    const mode=data.qs[row?.qi]?.modes[index];
    if(!mode || !Number.isInteger(index) || index===row.mi)return null;
    const model=participationBasis(data,result.basis);
    const {pr,share}=contributionSummary(mode.vector,model,result.sites,new Float64Array(3*model.n));
    return {qi:row.qi,mi:index,thz:mode.frequency*result.scale,score:row.edge.runner,pr,share};
}

export function branchDat(result,name){
    const {rows,seed,first,last,segment,basis,sites,tolerance,scale,cutoff,margin,natom}=result;
    const notes=['MatHPC Workbench | '+name,
        'Seed q '+(seed.qi+1)+' mode '+(seed.mi+1)+' | segment '+segment+' | q '+(first+1)+' to '+(last+1)+' | THz factor '+scale,
        'Independent sweeps from the seed by normalized squared Hermitian eigenvector overlap. One branch only. Other segments excluded.',
        'Not a unique assignment. Near-degenerate vectors can mix. Source eigenvector convention assumed consistent.',
        'PR, IPR and effective count use all '+natom+' input sites | basis '+(basis==='motion'?'|e|^2/mass':'|e|^2')+
            ' | group fractions refer to total weight. No animation copies.',
        'Flags | degenerate,from_degenerate: nearest gap <= '+tolerance+' THz | low: overlap2 < '+cutoff+' | tie: margin <= '+margin,
        'reverse: not unique mutual best | basis: overlap sum differs from one by > 0.02. review_to_seed includes inherited flags.',
        'lead is best minus runner-up overlap squared. reverse_mode is the best return candidate at from_q. Sums cover all bands at the receiving point.',
        'Indices start at 1. The seed has no incoming edge. Missing values are NaN. x is the displayed path coordinate.'];
    if(!sites)notes.push('Sites all');
    else for(let i=0;i<sites.length;i+=48)notes.push('Sites '+sites.slice(i,i+48).map(k=>k+1).join(','));
    return datFile(notes,['iq','segment','x','qx','qy','qz','mode','THz','PR','IPR','N_eff','top_site','top_weight',
        'total_x','total_y','total_z','group_weight','group_x','group_y','group_z','from_q','from_mode','overlap2','second_mode',
        'second_overlap2','gap_THz','review_to_seed','flags','lead','reverse_mode','reverse_lead','overlap2_sum','reverse_overlap2_sum'],(function*(){
        for(const r of rows){
            const e=r.edge;
            yield [r.qi+1,segment,r.x,...r.q,r.mi+1,r.thz,r.pr,r.ipr,r.effective,r.site+1,r.peak,...r.axes,r.share,...r.selectedAxes,
                e?e.qi+1:null,e?e.mi+1:null,e?.score,e?e.second+1:null,e?.runner,r.separation,+r.uncertain,
                r.flags.join('|')||(r===seed?'seed':r.uncertain?'inherited':'ok'),e?e.score-e.runner:null,
                e?e.reverseBest+1:null,e?.reverseLead,e?.total,e?.reverseTotal];
        }
    })());
}
