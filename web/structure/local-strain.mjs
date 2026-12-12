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
export function localStrain(reference,frame,axes,neighbors,radius,match,mode,progress){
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
    for(let i=0;i<n;i++){
        if(!(i%250))progress?.(i/n);
        const shell=neighbors.shell(i,radius),idx=match[i];
        data.neighbors[idx]=shell.length;
        if(shell.length<3)continue;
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
