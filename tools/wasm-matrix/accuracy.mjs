// Matrix checks use the original complex matrix, not the rotated scratch copy.
// For a degenerate block, compare VV* rather than basis order or vector phases.
import {gate,fixtures} from './design.mjs';
import {diagonalize} from '../../web/structure/lattice-math.mjs';

export const copy=({n,re,im})=>({n,re:re.slice(),im:im.slice()});
function check(ok,which){if(!ok)throw Error('Numerical check failed: '+which);}
function peak(obj,k,x){
    if(!Number.isFinite(x))throw Error('Non-finite '+k);
    obj[k]=Math.max(obj[k]||0,Math.abs(x));
}
function norms({n,re,im},{values,eigen},errors){
    let sum=0;
    for(let i=0;i<n*n;i++)sum+=re[i]*re[i]+im[i]*im[i];
    const scale=Math.max(1,Math.sqrt(sum));
    for(let a=0;a<n;a++){
        const v=eigen[a];
        let r2=0;
        for(let i=0;i<n;i++){
            let x=-values[a]*v[2*i],y=-values[a]*v[2*i+1];
            for(let j=0;j<n;j++){
                const k=i*n+j;
                x+=re[k]*v[2*j]-im[k]*v[2*j+1];
                y+=re[k]*v[2*j+1]+im[k]*v[2*j];
            }
            r2+=x*x+y*y;
        }
        peak(errors,'residual',Math.sqrt(r2)/scale);
        for(let b=0;b<=a;b++){
            const w=eigen[b];
            let x=a===b?-1:0,y=0;
            for(let i=0;i<2*n;i+=2){
                x+=v[i]*w[i]+v[i+1]*w[i+1];
                y+=v[i]*w[i+1]-v[i+1]*w[i];
            }
            peak(errors,'orthogonal',Math.hypot(x,y));
        }
    }
}
function subspaces(n,ref,w,scale,info){
    for(let a=0,b;a<n;a=b){
        b=a+1;
        while(b<n&&ref.values[b]-ref.values[b-1]<=scale*gate.cluster)b++;
        if(b-a>1)info.degenerate++;
        for(let i=0;i<2*n;i+=2)for(let j=0;j<=i;j+=2){
            let x=0,y=0;
            for(let t=a;t<b;t++){
                const u=ref.eigen[t],v=w.eigen[t];
                x+=u[i]*u[j]+u[i+1]*u[j+1]-v[i]*v[j]-v[i+1]*v[j+1];
                y+=u[i+1]*u[j]-u[i]*u[j+1]-v[i+1]*v[j]+v[i]*v[j+1];
            }
            peak(info.errors,'projector',Math.hypot(x,y));
        }
    }
}
export function checkMatrix(m,wsolve,vectors,info){
    const a=diagonalize(copy(m),vectors),b=wsolve(m,vectors);
    check(b.values.length===m.n&&Boolean(b.eigen)===vectors,'shape');
    info.matrices++;
    const scale=Math.max(1,...a.values.map(Math.abs));
    for(let i=0;i<m.n;i++){
        check(!i||b.values[i]>=b.values[i-1],'order');
        peak(info.errors,'eigen',(a.values[i]-b.values[i])/scale);
        peak(info,'absoluteEigen',a.values[i]-b.values[i]);
    }
    if(vectors){
        info.vectorMatrices++;
        norms(m,a,info.reference);
        norms(m,b,info.errors);
        subspaces(m.n,a,b,scale,info);
    }
    return b;
}
export const newCheck=()=>({matrices:0,vectorMatrices:0,modes:0,degenerate:0,negative:0,signErrors:0,errors:{},reference:{}});
function compare(info,key,a,b,absolute=false){
    check(a.length===b.length,key+' length');
    for(let i=0;i<a.length;i++)peak(info.errors,key,(a[i]-b[i])/(absolute?1:Math.max(1,Math.abs(a[i]))));
}
export function compareProduct(a,b,info,job){
    check(a.data.qs.length===b.data.qs.length&&a.data.qs.length===(job.task==='path'?123:504),'path/mesh cardinality');
    check(a.data.natom*3===fixtures[job.name],'dimension');
    for(const [i,p] of a.data.qs.entries()){
        const q=b.data.qs[i];
        check(p.weight===q.weight&&p.q.every((x,k)=>x===q.q[k])&&p.modes.length===q.modes.length,'q, weight or branch count');
        for(const [j,m] of p.modes.entries()){
            const f=m.frequency,g=q.modes[j].frequency,soft=Math.abs(f)<=gate.outsideZero;
            info.modes++;
            peak(info.errors,soft?'softThz':'thz',f-g);
            if(!soft&&Math.sign(f)!==Math.sign(g))info.signErrors++;
            if(f < -gate.outsideZero)info.negative++;
        }
    }
    if(a.thermal){
        for(const k of ['num_integrated_modes','negative','num_modes'])check(a.thermal.meta[k]===b.thermal.meta[k],k);
        for(const [i,row] of a.thermal.channels.entries())compare(info,'thermo',row.values,b.thermal.channels[i].values);
        compare(info,'dos',a.dos.x,b.dos.x,true);
        for(const [i,row] of a.dos.curves.entries())compare(info,'dos',row,b.dos.curves[i]);
    }
    check(a.archive.length===b.archive.length&&a.archive.every(({name},i)=>name===b.archive[i].name&&b.archive[i].text.length),'exports');
}
export function grade(info){
    const all={...info.errors};
    for(const [k,v] of Object.entries(info.reference))all[k]=Math.max(all[k]??0,v);
    check(info.matrices&&info.vectorMatrices&&info.modes,'no coverage');
    info.failures=Object.keys(all).filter(k=>!(all[k]<=gate[k]));
    if(info.signErrors)info.failures.push('sign');
    return info;
}
