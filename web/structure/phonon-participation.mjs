// Contributions are measured in a single primitive cell, independent of the
// animation phase, its arbitrary scale and the number of displayed replicas.
import {datFile} from './spectra-core.mjs';

const bad=issue=>{throw Object.assign(new Error(issue),{issue});};
export function participationBasis(data,basis='motion'){
    if(!data?.vectors)bad('noVectors');
    if(!['motion','eigen'].includes(basis))bad('vector');
    const {natom:n,massScaled,structure}=data;
    const masses=structure?.points.map(p=>p.mass);
    const valid=masses?.length===n&&masses.every(v=>Number.isFinite(v)&&v>0);
    const needMass=(basis==='motion')!==!!massScaled;
    if(needMass&&!valid)bad(structure?'mass':'noGeometry');
    const factors=Float64Array.from({length:n},(_,k)=>!needMass?1:massScaled?masses[k]:1/masses[k]);
    return {n,basis,factors,masses:valid?masses:null};
}

function weights(vector,{n,factors},acc=new Float64Array(n*3)){
    if(!vector||vector.length!==n*6)bad('vector');
    for(let i=0;i<n;i++)for(let d=0;d<3;d++){
        const j=3*i+d,x=vector[j*2],y=vector[j*2+1];
        acc[j]+=(x*x+y*y)*factors[i];
    }
    return acc;
}
function summarize(w){
    let sum=0,max=-1,site=0;
    const axes=[0,0,0];
    for(let j=0;j<w.length;j+=3){
        const v=w[j]+w[j+1]+w[j+2];
        if(v>max){max=v;site=j/3;}
        sum+=v;axes[0]+=w[j];axes[1]+=w[j+1];axes[2]+=w[j+2];
    }
    if(!Number.isFinite(sum)||!(sum>0))bad('vector');
    let ipr=0;
    for(let j=0;j<w.length;j+=3)ipr+=((w[j]+w[j+1]+w[j+2])/sum)**2;
    const n=w.length/3;
    const effective=Math.max(1,Math.min(n,1/ipr));
    return {sum,axes:axes.map(x=>x/sum),site,peak:max/sum,ipr,pr:effective/n,effective};
}
// One reusable scratch buffer keeps a path scan independent of animation images.
export function contributionSummary(vector,model,sites,temp){
    const w=weights(vector,model,temp.fill(0)),summary=summarize(w);
    const axes=[0,0,0];
    if(sites)for(const k of sites)for(let d=0;d<3;d++)axes[d]+=w[3*k+d]/summary.sum;
    return {...summary,selectedAxes:sites?axes:summary.axes,share:sites?axes[0]+axes[1]+axes[2]:1};
}
export function qParticipation(data,qi,basis){
    const model=participationBasis(data,basis),temp=new Float64Array(3*model.n);
    return data.qs[qi].modes.map(({vector})=>summarize(weights(vector,model,temp.fill(0))));
}

// Sorted, disjoint sets with a bounded frequency span. This avoids chaining
// a sequence of slightly different modes into a single large subspace.
export function modeGroup(q,mi,tolerance,scale=1){
    if(!q?.modes[mi])bad('bands');
    if(tolerance==null)return [mi];
    if(!Number.isFinite(tolerance)||tolerance<0||!Number.isFinite(scale)||!(scale>0))bad('degenerate');
    const order=q.modes.map((m,j)=>({f:m.frequency*scale,j})).sort((a,b)=>a.f-b.f);
    let group=[],first;
    for(const {f,j} of order){
        if(!group.length||f-first>tolerance){
            if(group.includes(mi))break;
            group=[];first=f;
        }
        group.push(j);
    }
    return group.sort((a,b)=>a-b);
}

// Orthogonalize in the dynamical-matrix metric, then sum the diagonal of
// the projector. Dividing each mode by its displacement norm before adding
// would make the answer depend on the basis in a degenerate space.
function projectedWeights(data,q,indices,model){
    if(indices.length===1)return weights(q.modes[indices[0]].vector,model);
    if(indices.length>64||indices.length**2*model.n>2e6)bad('groupLimit');
    if(data.massScaled&&!model.masses)bad('mass');
    const orthogonal=[],out=new Float64Array(3*model.n);
    for(const j of indices){
        const v=Float64Array.from(q.modes[j].vector);
        if(v.length!==2*out.length)bad('vector');
        let norm=0;
        for(let k=0;k<v.length;k++){
            if(data.massScaled)v[k]*=Math.sqrt(model.masses[Math.floor(k/6)]);
            norm+=v[k]*v[k];
        }
        if(!(norm>0&&Number.isFinite(norm)))bad('vector');
        norm=Math.sqrt(norm);
        for(let k=0;k<v.length;k++)v[k]/=norm;
        for(const u of orthogonal){
            let re=0,im=0;
            for(let k=0;k<v.length;k+=2){
                re+=u[k]*v[k]+u[k+1]*v[k+1];im+=u[k]*v[k+1]-u[k+1]*v[k];
            }
            // VASP text is rounded. Reject genuinely inconsistent vectors.
            if(Math.hypot(re,im)>.005)bad('nonorthogonal');
            for(let k=0;k<v.length;k+=2){
                v[k]-=u[k]*re-u[k+1]*im;v[k+1]-=u[k]*im+u[k+1]*re;
            }
        }
        norm=Math.sqrt(v.reduce((s,x)=>s+x*x,0));
        for(let k=0;k<v.length;k++)v[k]/=norm;
        orthogonal.push(v);
        for(let k=0;k<out.length;k++){
            const power=v[2*k]**2+v[2*k+1]**2;
            out[k]+=model.basis==='motion'?power/model.masses[Math.floor(k/3)]:power;
        }
    }
    return out;
}

export function modeParticipation(data,qi,mi,{basis='motion',tolerance,scale=1}={}){
    const model=participationBasis(data,basis),q=data.qs[qi],indices=modeGroup(q,mi,tolerance,scale);
    const w=projectedWeights(data,q,indices,model),summary=summarize(w),groups=new Map();
    const sites=Array.from({length:model.n},(_,i)=>{
        const element=data.structure?.points[i].element;
        const axes=[0,1,2].map(d=>w[3*i+d]/summary.sum),weight=axes[0]+axes[1]+axes[2];
        if(element){
            if(!groups.has(element))groups.set(element,{element,indices:[],axes:[0,0,0],weight:0});
            const g=groups.get(element);g.indices.push(i);g.weight+=weight;
            for(let d=0;d<3;d++)g.axes[d]+=axes[d];
        }
        return {element,i,axes,indices:[i],weight,iprShare:weight*weight};
    });
    return {...summary,qi,mi,sites,elements:[...groups.values()],indices,basis,tolerance,scale};
}

function notes(data,basis){
    return ['Per cell | '+data.source+' '+data.kind+' | N = '+data.natom+' | input '+(data.massScaled?'displacement':'dynamical eigenvector'),
        'Normalized site weights w from '+(basis==='motion'?'|e|^2 / mass':'|e|^2')+' | e = dynamical eigenvector | x,y,z are fractions of total power',
        'IPR = sum w^2 | PR = 1/(N*IPR) | N_eff = 1/IPR | no q multiplicity or animation scaling'];
}
export function contributionsDat(data,r,element=false){
    const q=data.qs[r.qi];
    const meta=[...notes(data,r.basis),'q '+(r.qi+1)+' = '+q.q.join(' ')+' | selected mode '+(r.mi+1)+
        ' | tolerance (THz) '+(r.tolerance??'off')];
    // Bound each comment separately so the DAT sanitizer cannot truncate a
    // long list of precise frequencies from a high-multiplicity subspace.
    for(let i=0;i<r.indices.length;i+=12){
        const ids=r.indices.slice(i,i+12);
        meta.push('Group modes '+ids.map(j=>j+1).join(','),
            'Frequencies (THz) '+ids.map(j=>q.modes[j].frequency*r.scale).join(','));
    }
    meta.push('PR '+r.pr+' | IPR '+r.ipr+' | N_eff '+r.effective+' | IPR_site = w_i^2');
    if(r.indices.length>1)meta.push('Subspace weights from orthonormal modes at the same q. Animation shows one mode only.');
    if(element){
        if(!r.elements.length)bad('noGeometry');
        return datFile(meta,['element','count','weight','x','y','z'],
            r.elements.map(g=>[g.element,g.indices.length,g.weight,...g.axes]));
    }
    return datFile(meta,['site','element','weight','x','y','z','IPR_site'],
        r.sites.map(a=>[a.i+1,a.element||'-',a.weight,...a.axes,a.iprShare]));
}

// Bound export allocation and yield between chunks for close/cancel. Only
// one q point is summarized at once, even with a large mesh.
export async function participationDat(data,basis,scale=1,signal,progress){
    const model=participationBasis(data,basis);
    const rows=[...notes(data,basis).map(s=>'# '+s),
        '# Individual modes, including degenerate partners separately. Largest site breaks exact ties by lowest index.',
        '# iq\tsegment\tpath_or_index\tqx\tqy\tqz\tweight\tmode\tTHz\tPR\tIPR\tN_eff\ttop_site\ttop_weight\tx\ty\tz'];
    let length=0,last=Date.now();
    const temp=new Float64Array(3*model.n);
    for(const [i,q] of data.qs.entries()){
        signal?.throwIfAborted();
        for(const [j,mode] of q.modes.entries()){
            const r=summarize(weights(mode.vector,model,temp.fill(0)));
            const line=[i+1,q.segment,q.x,...q.q,q.weight??'NaN',j+1,mode.frequency*scale,
                r.pr,r.ipr,r.effective,r.site+1,r.peak,...r.axes].join('\t');
            if((length+=line.length+1)>28*1024*1024)bad('limit');
            rows.push(line);
        }
        if(Date.now()-last>=22){
            progress?.((i+1)/data.qs.length);
            await new Promise(resolve=>setTimeout(resolve,0));last=Date.now();
        }
    }
    signal?.throwIfAborted();
    return rows.join('\n')+'\n';
}
