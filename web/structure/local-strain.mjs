import {distanceBox} from './trajectory-kernel.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {nearestImageSolver,sub} from './visual/bonds.mjs';
import {hasHistory} from './local-order.mjs';

const invalid=message=>{throw Error(message);};
const det=m=>m[0]*(m[4]*m[8]-m[5]*m[7])-m[1]*(m[3]*m[8]-m[5]*m[6])+m[2]*(m[3]*m[7]-m[4]*m[6]);
const axes=[0,1,2];
const vector=({x,y,z})=>[x,y,z];
const matVector=(A,v)=>axes.map(i=>A[i*3]*v[0]+A[i*3+1]*v[1]+A[i*3+2]*v[2]);
const tensorFields=['exx','eyy','ezz','exy','exz','eyz'];
export const strainFields=['shear','hydro','volume','d2',...tensorFields];

function symmetricInverse(m){
    const [a,b,c,,d,e,,,f]=m;
    const scale=Math.max(a,d,f);
    const inv=[d*f-e*e,c*e-b*f,b*e-c*d,0,a*f-c*c,b*c-a*e,0,0,a*d-b*b];
    inv[3]=inv[1];inv[6]=inv[2];inv[7]=inv[5];
    const determinant=a*inv[0]+b*inv[1]+c*inv[2];
    if(!Number.isFinite(determinant) || !(determinant>1e-12*scale**3))return;
    return inv.map(x=>x/determinant);
}

// Least-squares F over the same reference neighbors. Empty/rank-deficient
// neighborhoods have no 3D strain. D²min is the sum, not the per-bond mean.
export function fitStrain(reference,current){
    if(reference.length<3 || reference.length!==current.length)return;
    const normal=Array(9).fill(0),product=Array(9).fill(0);
    for(let i=0;i<reference.length;i++){
        const v=reference[i],w=current[i];
        for(let a=0;a<3;a++)for(let b=0;b<3;b++){
            normal[a*3+b]+=v[a]*v[b];product[a*3+b]+=w[a]*v[b];
        }
    }
    const inverse=symmetricInverse(normal);
    if(!inverse)return;
    const f=Array(9);
    for(let a=0;a<3;a++)for(let b=0;b<3;b++){
        f[a*3+b]=product[a*3]*inverse[b]+product[a*3+1]*inverse[3+b]+product[a*3+2]*inverse[6+b];
    }
    const jac=det(f);
    if(!Number.isFinite(jac) || !(jac>1e-10*Math.max(1,...f.map(Math.abs))**3))return;
    const green=(i,j)=>(f[i]*f[j]+f[i+3]*f[j+3]+f[i+6]*f[j+6]-Number(i===j))/2;
    const exx=green(0,0),eyy=green(1,1),ezz=green(2,2),exy=green(0,1),exz=green(0,2),eyz=green(1,2);
    const shear=Math.sqrt(exy**2+exz**2+eyz**2+((exx-eyy)**2+(eyy-ezz)**2+(ezz-exx)**2)/6);
    let d2=0;
    for(let i=0;i<reference.length;i++){
        const v=matVector(f,reference[i]),w=current[i];
        d2+=(v[0]-w[0])**2+(v[1]-w[1])**2+(v[2]-w[2])**2;
    }
    if(!Number.isFinite(d2+shear))return;
    return {shear,hydro:(exx+eyy+ezz)/3,volume:jac-1,d2,exx,eyy,ezz,exy,exz,eyz};
}

// Target order is allowed to differ. A row-number fallback must be explicit.
export function trackMap(reference,frame,assumeOrder){
    const n=reference.atoms.length;
    if(n!==frame.atoms.length)invalid('原子数发生变化，无法逐原子比较。');
    const byId=reference.explicitIds && frame.explicitIds;
    if(!byId && !assumeOrder)invalid('没有可匹配的显式原子 ID。若原子数和顺序始终一致，请勾选确认。');
    function uniqueIndex(atoms){
        const ids=new Map();
        atoms.forEach(({id},i)=>{
            if(id==null || String(id).trim()==='' || ids.has(String(id)))invalid('原子 ID 重复或缺失，无法匹配轨迹。');
            ids.set(String(id),i);
        });
        return ids;
    }
    const ids=byId && uniqueIndex(frame.atoms);
    if(byId)uniqueIndex(reference.atoms);
    const toCurrent=new Int32Array(n);
    for(let i=0;i<n;i++){
        const atom=reference.atoms[i],j=byId?ids.get(String(atom.id)):i;
        const other=frame.atoms[j];
        if(!other || atom.element!==other.element || (atom.type!=null || other.type!=null) && String(atom.type)!==String(other.type))
            invalid('原子 ID、元素或类型发生变化，请检查帧对应关系。');
        toCurrent[i]=j;
    }
    return toCurrent;
}

export function deformationMode(reference,frame,axes,mode='auto'){
    if(!['auto','mic','file'].includes(mode))invalid('未知的坐标模式。');
    if(!axes.some(Boolean))return 'open';
    if(mode==='auto')return hasHistory(reference) && hasHistory(frame)?'file':'mic';
    if(mode==='file' && (!hasHistory(reference) || !hasHistory(frame)))
        invalid('所选范围内有帧缺少解缠坐标或镜像标志。');
    return mode;
}
// In a well-conditioned skew cell, any nonzero lattice translation has
// length >= the smallest plane spacing (1 / largest reciprocal row norm).
// Below 1/4 that spacing, the untranslated residual is uniquely shortest.
// Use a wide margin and let the general solver handle all other cases.
function interiorRadiusSquared(frame,to){
    const scale=Math.max(...frame.cell.flat().map(Math.abs));
    const reach=Math.max(...to.fractionalReach(1));
    if(!(scale>=1e-90 && scale<=1e90 && reach>0 && reach*scale<=8))return 0;
    return (.25/reach)**2;
}

// Wasm scratch words 0..21 hold the transform, 22..35 the result.
// Inputs start at 36. Invalidate every result word before reusing scratch.
// Every fallback rebuilds from the original shell, never the scratch.
function strainKernel(kernel,reference,frame,axes,from,to,mic,delta,data,metrics){
    if(typeof kernel?.localStrain!=='function' || !(kernel.xyz instanceof Float64Array) ||
        kernel.xyz.length<36+6*120)return;
    const {xyz}=kernel,box=mic && distanceBox(frame.cell,axes);
    const interior=mic && !box?interiorRadiusSquared(frame,to):0;
    xyz.fill(0,0,22);
    if(from){
        // Apply the existing transform to the scaled basis. Dividing each
        // basis vector by the same scale reconstructs its inverse column
        // exactly, without a second matrix inversion or a change of order.
        const scale=Math.max(...reference.cell.flat().map(Math.abs));
        for(let i=0;i<3;i++){
            const v=[0,0,0];v[i]=scale;
            const column=from.toFractional(v);
            for(let j=0;j<3;j++)xyz[j*3+i]=column[j];
            xyz.set(frame.cell[i],9+i*3);
        }
        xyz[18]=scale;
        if(box)xyz.set(box,19);
    }
    let enabled=true;
    return (i,idx,shell)=>{
        const n=shell.length;
        if(!enabled || n>120)return false;
        xyz.fill(NaN,22,36);
        let p=36;
        const center=delta[i];
        for(const {x,y,z,j} of shell){
            xyz[p++]=x;xyz[p++]=y;xyz[p++]=z;
            const v=delta[j],dx=v[0]-center[0],dy=v[1]-center[1],dz=v[2]-center[2];
            if(mic && !box && !(dx*dx+dy*dy+dz*dz<interior)){
                const image=mic([dx,dy,dz]);
                if(!image)invalid('当前晶胞或坐标无法可靠计算周期邻居。');
                xyz[p++]=image.delta[0];xyz[p++]=image.delta[1];xyz[p++]=image.delta[2];
            }else{
                xyz[p++]=dx;xyz[p++]=dy;xyz[p++]=dz;
            }
        }
        try{
            if(kernel.localStrain(n)!==1)return false;
        }catch{
            enabled=false;return false;
        }
        for(let k=22;k<36;k++)if(!Number.isFinite(xyz[k]))return false;
        if(xyz[22]<0 || xyz[25]<0 || !(xyz[33]>0) || !(xyz[35]>=1) ||
            !(xyz[32]>1e-12*xyz[33]**3) || !(xyz[34]>1e-10*xyz[35]**3))return false;
        const shear=Math.sqrt(xyz[22]);
        if(!Number.isFinite(shear+xyz[25]))return false;
        data.shear[idx]=shear;
        for(let k=1;k<strainFields.length;k++)data[strainFields[k]][idx]=xyz[22+k];
        if(metrics)metrics.fits++;
        return true;
    };
}

export function localStrain(reference,frame,axes,neighbors,radius,match,mode,progress,{kernel,metrics}={}){
    const n=match.length;
    const data={neighbors:new Uint16Array(n)};
    for(const name of strainFields)data[name]=new Float64Array(n).fill(NaN);
    const mapped=axes.some(Boolean);
    const from=mapped && coordinateTransform(reference.cell),to=mapped && coordinateTransform(frame.cell);
    const linear=v=>mapped?to.toCartesian(from.toFractional(v)):v;
    const mic=mode==='mic' && nearestImageSolver(frame.cell,axes);
    function point(source,i){
        const atom=source.atoms[i];
        const v=mode==='file' && source.coordinateKind==='image'?atom.unwrappedPosition:atom.position;
        if(v?.length!==3 || !v.every(Number.isFinite))invalid('轨迹中缺少有效的原子坐标。');
        return v;
    }
    // Carry each reference image into the new cell before adding its relative
    // displacement. Wrapping only the residual preserves distinct tied images.
    const delta=Array.from(match,(j,i)=>sub(point(frame,j),linear(point(reference,i))));
    if(metrics)metrics.fits=0;
    const fast=n>=64 && strainKernel(kernel,reference,frame,axes,from,to,mic,delta,data,metrics);
    for(let i=0;i<n;i++){
        if(!(i%250))progress?.(i/n);
        const shell=neighbors.shell(i,radius),idx=match[i];
        data.neighbors[idx]=shell.length;
        if(shell.length<3)continue;
        if(fast && fast(i,idx,shell))continue;
        const ref=shell.map(vector);
        const now=shell.map(({j},k)=>{
            const prediction=linear(ref[k]),diff=sub(delta[j],delta[i]);
            const displacement=mic?mic(diff)?.delta:diff;
            if(!displacement)invalid('当前晶胞或坐标无法可靠计算周期邻居。');
            return prediction.map((x,d)=>x+displacement[d]);
        });
        const fit=fitStrain(ref,now);
        if(fit)for(const key of strainFields)data[key][idx]=fit[key];
    }
    return data;
}
