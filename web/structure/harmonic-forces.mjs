// Harmonic force constants in eV / Å². The first Cartesian index is the
// displacement direction; the second is the negative force response.
import {lines,count,number,fail} from './spectra-core.mjs';
import {symmetryMaps,latticeMapping,lookupSite,plus,times,det3} from './lattice-geometry.mjs';
import {sub,norm,cross,dot} from './visual/bonds.mjs';

function reader(source){
    const next=lines(source,4096);
    return {
        take(width,integers=false,limit=2048){
            const row=next.next().value;
            if(!row)fail('truncated');
            const cells=row.s.split(/\s+/);
            if(width&&cells.length!==width)fail('width',row.line);
            return cells.map(v=>integers?count(v,row.line,1,limit):number(v,row.line));
        },
        finish(){if(!next.next().done)fail('trailing');}
    };
}
export function readForceSets(text,geom){
    const r=reader(text);
    const [n]=r.take(1,true),[m]=r.take(1,true,20000);
    if(n!==geom.supercell.points.length||m*n>2500000)fail('displacements');
    if(geom.disp?.length&&m!==geom.disp.length)fail('displacements');
    const records=[];
    for(let d=0;d<m;d++){
        const atom=r.take(1,true,n)[0]-1,v=r.take(3),ref=geom.disp?.[d];
        if(norm(v)<1e-8||norm(v)>2||ref&&(atom!==ref.atom||norm(sub(ref.v,v))>2e-7))fail('displacements',d+1);
        const forces=Array.from({length:n},()=>r.take(3));
        if(forces.some(f=>norm(f)>1e7))fail('numeric',d+1);
        records.push({atom,v,forces});
    }
    r.finish();return records;
}
export function writeForceSets(records){
    const n=records[0]?.forces?.length;
    if(!n||records.some(r=>r.forces.length!==n))fail('displacements');
    const rows=[n,records.length];
    for(const {atom,v,forces} of records)rows.push('',atom+1,v.join(' '),...forces.map(f=>f.join(' ')));
    return rows.join('\n')+'\n';
}
export function readForceConstants(text,geom){
    const {reps,mapped}=latticeMapping(geom);
    const n=reps.length,N=mapped.length,r=reader(text),shape=r.take(0,true);
    if(shape.length>2||![n,N].includes(shape[0])||(shape[1]??shape[0])!==N||shape[0]*N>1200000)fail('forceCount');
    const result=Array.from({length:n},()=>new Float64Array(9*N));
    const seen=new Set(),used=new Set(),keep=new Map(reps.map((v,i)=>[v,i]));
    for(let i=0;i<shape[0];i++){
        let id;
        for(let j=0;j<N;j++){
            const [index,b]=r.take(2,true,N),a=index-1;
            if(b!==j+1||j&&id!==a||!j&&seen.has(a))fail('forceCount',i+1);
            id=a;seen.add(a);
            const compact=shape[0]!==N;
            if(compact&&mapped[a]!==i)fail('superMap',a+1);
            const dest=compact?i:keep.get(a);
            if(dest!==undefined&&a!==reps[dest])fail('superMap',a+1);
            for(let t=0;t<3;t++){
                const values=r.take(3);
                if(values.some(v=>Math.abs(v)>1e9))fail('numeric',i+1);
                if(dest!==undefined){result[dest].set(values,9*j+t*3);used.add(dest);}
            }
        }
    }
    r.finish();
    if(used.size!==n)fail('forceCount');
    return result;
}
export function writeForceConstants(geom,fc){
    const {reps,mapped}=latticeMapping(geom);
    const out=[fc.length+' '+mapped.length];
    for(const [i,a] of fc.entries())for(let j=0;j<mapped.length;j++){
        out.push((reps[i]+1)+' '+(j+1));
        for(let r=0;r<3;r++){
            const k=9*j+r*3;
            out.push([a[k],a[k+1],a[k+2]].map(v=>v.toPrecision(15)).join(' '));
        }
    }
    return out.join('\n')+'\n';
}

function inverse(m,site){
    const [a,b,c]=m,value=det3(m);
    const scale=(a[0]+b[1]+c[2])/3;
    if(!(scale>0&&value>1e-9*scale**3))fail('forceRank',site);
    return [cross(b,c),cross(c,a),cross(a,b)].map(v=>v.map(x=>x/value));
}
export function fitForces(geom,records,{symmetry=true,drift=false}={}){
    const {reps,mapped}=latticeMapping(geom),N=mapped.length;
    const maps=symmetryMaps(geom.supercell,symmetry);
    let peakDrift=0,coverage=Infinity,peakResidual=0;
    const data=records.map(({v,forces,atom})=>{
        if(forces.length!==N)fail('forceCount');
        const mean=[0,1,2].map(k=>forces.reduce((s,f)=>s+f[k],0)/N);
        peakDrift=Math.max(peakDrift,norm(mean));
        return {atom,v,forces:drift?forces.map(f=>sub(f,mean)):forces};
    });
    // Accumulate U^T U and -U^T F after applying the same site permutation
    // and Cartesian rotation to both members of each observation.
    const fc=reps.map((rep,i)=>{
        const u=[[0,0,0],[0,0,0],[0,0,0]],rhs=new Float64Array(9*N);
        let n=0;
        // With point symmetry disabled, different reference sites must
        // stay distinct even if a fractional translation interchanges them.
        for(const d of data)for(const {map,cart} of symmetry||mapped[d.atom]===i?maps(d.atom,rep):[]){
            const v=times(d.v,cart);
            for(let a=0;a<3;a++)for(let b=0;b<3;b++)u[a][b]+=v[a]*v[b];
            for(let j=0;j<N;j++){
                const f=times(d.forces[j],cart),k=9*map[j];
                for(let a=0;a<3;a++)for(let b=0;b<3;b++)rhs[k+3*a+b]-=v[a]*f[b];
            }
            n++;
        }
        coverage=Math.min(n,coverage);
        const inv=inverse(u,i+1),result=new Float64Array(9*N);
        for(let j=0;j<N;j++)for(let a=0;a<3;a++)for(let b=0;b<3;b++)
            for(let c=0;c<3;c++)result[9*j+3*a+b]+=inv[a][c]*rhs[9*j+3*c+b];
        return result;
    });
    for(const d of data){
        const i=mapped[d.atom],op=maps(d.atom,reps[i])[0];
        if(!op)fail('superMap');
        const v=times(d.v,op.cart);
        for(const [j,f] of d.forces.entries()){
            const start=9*op.map[j],force=times(f,op.cart);
            for(let b=0;b<3;b++){
                const error=force[b]+dot(v,[fc[i][start+b],fc[i][start+3+b],fc[i][start+6+b]]);
                peakResidual=Math.max(peakResidual,Math.abs(error));
            }
        }
    }
    return {fc,diagnostics:{peakDrift,coverage,peakResidual,displacements:records.length}};
}
function rowSums(fc){
    return fc.map(row=>{
        const values=new Float64Array(9);
        for(let j=0;j<row.length;j++)values[j%9]+=row[j];
        return values;
    });
}
export function forceSymmetry(geom,fc,enforce=false){
    const {supercell}=geom,{mapped,reps}=latticeMapping(geom),N=mapped.length,n=reps.length;
    const points=supercell.points,find=lookupSite(supercell);
    const maxSum=data=>Math.max(...rowSums(data).map(r=>Math.max(...r.map(Math.abs))));
    const before=maxSum(fc);
    let mismatch=0,after=before;
    const sym=fc.map((a,i)=>{
        const row=new Float64Array(a.length);
        for(let k=0;k<N;k++){
            const j=mapped[k],source=points[reps[i]];
            const image=plus(source.frac,sub(points[reps[j]].frac,points[k].frac));
            const reverse=find(image,source);if(reverse<0)fail('superMap');
            for(let x=0;x<3;x++)for(let y=0;y<3;y++){
                const idx=9*k+3*x+y,b=fc[j][9*reverse+3*y+x];
                row[idx]=.5*(a[idx]+b);
                mismatch=Math.max(mismatch,Math.abs(a[idx]-b));
            }
        }
        return row;
    });
    if(enforce){
        // P Φ P removes uniform translations after symmetrizing Φ.
        const sums=rowSums(sym),avg=Array.from({length:9},(_,m)=>sums.reduce((v,r)=>v+r[m],0)/n);
        for(let i=0;i<n;i++)for(let k=0;k<N;k++)
            for(let x=0;x<3;x++)for(let y=0;y<3;y++){
                const u=3*x+y,v=3*y+x;
                sym[i][9*k+u]-=(sums[i][u]+sums[mapped[k]][v]-avg[u])/N;
            }
        after=maxSum(sym);
    }
    return {fc:enforce?sym:fc,diagnostics:{before,after,mismatch,enforce}};
}
