import {directionElastic} from './elastic-tensor.mjs';
import {datFile,fail} from './spectra-core.mjs';

export const fields3D=['E','beta','Gmin','Gmax','numin','numax'];
const names=['E_GPa','beta_TPa^-1','G_min_GPa','G_max_GPa','nu_min','nu_max'];
export const divisions=[12,24,40];
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3]);
const scale=(v,t)=>v.map(x=>x*t);
const unit=v=>{
    const d=Math.hypot(...v);
    if(v.length!==3||!(d>0&&Number.isFinite(d)))fail('elasticVector');
    return v.map(x=>x/d);
};

// For fixed load n, 1/G and nu are real quadratic forms on n-perp.
// Three evaluations determine the two symmetric 2 by 2 matrices exactly.
// Their eigenvectors are transverse directions, not crystal indices.
function extrema(a,c,mid,u,v){
    const d=.5*(a-c),b=mid-.5*(a+c),radius=Math.hypot(d,b);
    const theta=radius<=64*Number.EPSILON*Math.max(Math.abs(a),Math.abs(c),Math.abs(mid))?0:.5*Math.atan2(b,d);
    const cos=Math.cos(theta),sin=Math.sin(theta);
    return [u.map((x,i)=>cos*v[i]-sin*x),u.map((x,i)=>cos*x+sin*v[i])];
}
export function transverseEnvelope(S,axis){
    if(!S)fail('elasticScale');
    const n=unit(Array.from(axis));
    const k=n.map(Math.abs).indexOf(Math.min(...n.map(Math.abs)));
    const u=unit(n.map((x,i)=>Number(i===k)-n[k]*x)),v=cross(n,u);
    const a=directionElastic(S,n,u),c=directionElastic(S,n,v);
    const mid=directionElastic(S,n,scale(u.map((x,i)=>x+v[i]),Math.SQRT1_2));
    const [gMax,gMin]=extrema(1/a.G,1/c.G,1/mid.G,u,v);
    const [nuMin,nuMax]=extrema(a.nu,c.nu,mid.nu,u,v);
    const directions={Gmin:gMin,Gmax:gMax,numin:nuMin,numax:nuMax};
    const r={n,E:a.E,beta:a.beta,directions};
    for(const [key,m] of Object.entries(directions)){
        r[key]=directionElastic(S,n,m)[key[0]==='G'?'G':'nu'];
        if(!Number.isFinite(r[key]))fail('elasticScale');
    }
    // When both eigenvalues coincide, rounding may change their order.
    for(const [lo,hi] of [['Gmin','Gmax'],['numin','numax']])if(r[lo]>r[hi]){
        [r[lo],r[hi]]=[r[hi],r[lo]];
        [directions[lo],directions[hi]]=[directions[hi],directions[lo]];
    }
    return r;
}

// A projected cube includes every Cartesian axis, face diagonal, and body
// diagonal. Weld face boundaries to avoid seams and duplicate samples.
export function directionGrid(steps){
    if(!divisions.includes(steps))fail('limits');
    const points=[],triangles=[],coarse=[],index=new Map(),d=steps/2;
    function add(dir){
        const key=dir.join(',');
        if(!index.has(key)){
            const i=points.length/3;
            // Every second grid line is an exactly nested coarse sphere.
            if(dir.every(x=>x%2===0))coarse.push(i);
            index.set(key,i);points.push(...unit(dir));
        }
        return index.get(key);
    }
    for(let k=0;k<3;k++)for(const sign of [-1,1]){
        const face=[];
        for(let i=-d;i<=d;i++)for(let j=-d;j<=d;j++){
            const n=[];n[k]=sign*d;n[(k+1)%3]=i;n[(k+2)%3]=sign*j;
            const p=add(n),z=face.length;
            if(i>-d&&j>-d)triangles.push(face[z-steps-2],face[z-1],p,face[z-steps-2],p,face[z-steps-1]);
            face.push(p);
        }
    }
    return {steps,coarse,points:new Float64Array(points),triangles:new Uint32Array(triangles)};
}
export function elasticSurface(S,steps=24){
    const {coarse,...grid}=directionGrid(steps),size=grid.points.length/3;
    const values=Object.fromEntries(fields3D.map(k=>[k,new Float64Array(size)]));
    const directions=Object.fromEntries(fields3D.slice(2).map(k=>[k,new Float64Array(size*3)]));
    const bounds=Object.fromEntries(fields3D.map(k=>[k,{lo:0,hi:0}]));
    for(let i=0;i<size;i++){
        const r=transverseEnvelope(S,grid.points.subarray(3*i,3*i+3));
        for(const key of fields3D){
            const col=values[key],p=bounds[key];
            col[i]=r[key];
            if(col[i]<col[p.lo])p.lo=i;
            if(col[i]>col[p.hi])p.hi=i;
            if(directions[key])directions[key].set(r.directions[key],3*i);
        }
    }
    const check={size:coarse.length};
    for(const key of fields3D){
        const col=values[key];
        let lo=Infinity,hi=-Infinity;
        for(const i of coarse){lo=Math.min(lo,col[i]);hi=Math.max(hi,col[i]);}
        check[key]={lo,hi,deltaLo:col[bounds[key].lo]-lo,deltaHi:col[bounds[key].hi]-hi};
    }
    return {...grid,size,bounds,values,directions,check};
}

const xyz=(array,i)=>[array[3*i],array[3*i+1],array[3*i+2]];
export function surfaceDat(source,block,mesh,type,selected){
    const {size,points,bounds,steps,values,directions}=mesh;
    const notes=['MatHPC Workbench | '+source,
        'Run '+block.run+' | '+block.kind+' | line '+block.line+' | 3D bulk, zero initial stress only',
        'Cartesian unit vectors n (load) and m (transverse). G and nu extrema solve separate transverse quadratic forms.',
        'Projected cube, '+steps+' subdivisions per edge, '+size+' directions. Equal directions are not weighted for angular averaging.',
        'Minima and maxima over n are sampled, not guaranteed global. For repeated transverse eigenvalues m is a representative.',
        'Engineering strain. Symmetric stiffness in GPa, XX YY ZZ YZ XZ XY.'];
    const axes=['nx','ny','nz'];
    if(type==='sampling'){
        const {check}=mesh;
        return datFile([...notes,
            'Nested grid comparison. Deltas are current minus coarse. Small changes do not provide an error bound.'],
            ['metric','coarse_count','sample_count','coarse_min','sample_min','delta_min','coarse_max','sample_max','delta_max'],
            fields3D.map((k,j)=>{
                const c=check[k];
                return [names[j],check.size,size,c.lo,values[k][bounds[k].lo],c.deltaLo,c.hi,values[k][bounds[k].hi],c.deltaHi];
            }));
    }
    if(type==='extrema'){
        const rows=[];
        for(const [j,k] of fields3D.entries())for(const side of ['lo','hi']){
            const i=bounds[k][side];
            rows.push([names[j],side==='lo'?'min':'max',values[k][i],...xyz(points,i),...(directions[k]?xyz(directions[k],i):[null,null,null])]);
        }
        return datFile([...notes,'m is not applicable to E or beta.'],['metric','sampled_bound','value',...axes,'mx','my','mz'],rows);
    }
    const keys=fields3D.slice(2);
    const labels=[...axes,...names,...keys.flatMap(k=>['x','y','z'].map(x=>k+'_m'+x))];
    if(type==='direction'){
        if(!selected)fail('elasticVector');
        return datFile([...notes,'Exact evaluation for the selected n, independent of mesh interpolation.'],labels,
            [[...selected.n,...fields3D.map(k=>selected[k]),...keys.flatMap(k=>selected.directions[k])]]);
    }
    if(type!=='surface')fail('limits');
    return datFile(notes,labels,(function*(){
        for(let i=0;i<size;i++)yield [...xyz(points,i),...fields3D.map(k=>values[k][i]),...keys.flatMap(k=>xyz(directions[k],i))];
    })());
}
