import {number,fail,count,lines} from './spectra-core.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {norm,dot,sub} from './visual/bonds.mjs';
import {pathData,reciprocal} from './material-kpath.mjs';
import {det3,latticeMapping,shortestVectors,times} from './lattice-geometry.mjs';
import {square,makeHermitian,diagonalize,meshPoints,grid3,product} from './lattice-math.mjs';
import {fitForces,readForceSets,readForceConstants,forceSymmetry} from './harmonic-forces.mjs';

export function harmonicModel(geometry,text,options={}){
    const fit=options.input==='sets'?fitForces(geometry,readForceSets(text,geometry),options):{fc:readForceConstants(text,geometry)};
    const corrected=forceSymmetry(geometry,fit.fc,options.asr);
    const model=dynamicalModel(geometry,corrected.fc);
    model.diagnostics={...fit.diagnostics,...corrected.diagnostics};
    return model;
}
export function dynamicalModel(geometry,fc){
    const {primitive,supercell,factor=15.633302}=geometry;
    const {reps,mapped,S}=latticeMapping(geometry);
    const trans=coordinateTransform(supercell.cell),n=primitive.points.length,N=mapped.length;
    if(fc.length!==n||fc.some(f=>f.length!==N*9))fail('forceCount');
    const entries=[];
    for(const [i,a] of reps.entries())for(const [b,j] of mapped.entries()){
        const values=fc[i].subarray(9*b,9*(b+1));
        if(!values.some(v=>v!==0))continue;
        const v=shortestVectors(supercell.points[a].frac,supercell.points[b].frac,supercell.cell,S,trans);
        const w=1/(v.length*Math.sqrt(primitive.points[i].mass*primitive.points[j].mass));
        entries.push({i:i*3,j:j*3,v,values,w});
    }
    return {fc,geometry,entries,n:3*n,factor};
}
export function readBorn(text,n){
    const rows=[...lines(text,4096)].map(r=>r.s.split('#')[0].trim()).filter(Boolean);
    if(rows.length===n+2){
        const factor=rows.shift();
        if(/^[0-9+.-]/.test(factor)&&Math.abs(number(factor)-14.39965)>.1)fail('unit','BORN');
    }
    if(rows.length!==n+1)fail('bornCount',n);
    const [dielectric,...charges]=rows.map((r,i)=>{
        const v=r.split(/\s+/).map(x=>number(x,i+1));
        if(v.length!==9||v.some(x=>Math.abs(x)>100000))fail('bornCount',n);
        return [v.slice(0,3),v.slice(3,6),v.slice(6,9)];
    });
    if(dielectric.some((r,i)=>r.some((x,j)=>Math.abs(x-dielectric[j][i])>1e-4))||
        !(dielectric[0][0]>0&&dielectric[0][0]*dielectric[1][1]>dielectric[0][1]**2&&det3(dielectric)>0))fail('bornEps');
    let sum=0;
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)
        sum=Math.max(sum,Math.abs(charges.reduce((s,z)=>s+z[i][j],0)));
    return {charges,dielectric,sum};
}
function addLongWave(matrix,geometry,direction,born){
    const {primitive:{cell,points}}=geometry;
    const k=times(direction,reciprocal(cell));
    if(norm(k)<1e-10)fail('direction');
    const v=4*Math.PI*14.3996454784255/(Math.abs(det3(cell))*dot(k,times(k,born.dielectric)));
    const z=born.charges.flatMap((a,i)=>times(k,a).map(x=>x/Math.sqrt(points[i].mass)));
    for(let i=0;i<matrix.n;i++)for(let j=0;j<matrix.n;j++)matrix.re[i*matrix.n+j]+=v*z[i]*z[j];
}
export function phononAt(model,q,{vectors=true,born,direction,solve=diagonalize}={}){
    const {n,entries,factor}=model;
    if(q.length!==3||!q.every(Number.isFinite))fail('direction');
    const dm=square(n);
    for(const {i,j,v,values,w} of entries){
        let c=0,s=0;
        for(const d of v){
            const angle=2*Math.PI*dot(q,d);
            c+=Math.cos(angle);s+=Math.sin(angle);
        }
        c*=w;s*=w;
        for(let x=0;x<3;x++){
            const off=(i+x)*n+j;
            for(let y=0;y<3;y++){
                const phi=values[3*x+y];
                dm.re[off+y]+=c*phi;dm.im[off+y]+=s*phi;
            }
        }
    }
    if(born&&norm(q)<1e-10)addLongWave(dm,model.geometry,direction,born);
    const {worst}=makeHermitian(dm);
    const {values,eigen}=solve(dm,vectors);
    const modes=Array.from(values,(v,i)=>({frequency:Math.sign(v)*Math.sqrt(Math.abs(v))*factor,...(eigen?{vector:eigen[i]}:{})}));
    return {q,modes,worst};
}
export function guardMesh(model,points,vectors=true){
    if(!Number.isSafeInteger(points)||points<1||points>60000||model.n**3*points>1.1e9||
        points*model.entries.length>65000000||model.n*points>1000000||vectors&&model.n**2*points>5500000)fail('matrixSize');
}
export function harmonicPath(model,path,{born,samples=path.samples,vectors=true,solve}={},progress=()=>{}){
    const primitive=model.geometry.primitive,{segments}=pathData(path,primitive.cell);
    count(samples,'',2,1001);
    const points=segments.length*samples;
    guardMesh(model,points,vectors);
    const qs=[],gaps=[],ticks=[];
    const tick=(value,label)=>{
        if(!label)return;
        const prev=ticks.at(-1);
        if(prev&&Math.abs(prev.value-value)<1e-9){if(label!==prev.label)prev.label+='|'+label;}
        else ticks.push({value,label});
    };
    for(const pathSeg of segments){
        const {i,a,b,offset,length}=pathSeg;
        if(i)gaps.push(qs.length);
        const direction=sub(b.k,a.k);
        for(let j=0;j<samples;j++){
            const t=j/(samples-1),q=a.k.map((x,d)=>x+t*direction[d]),x=(offset+length*t)/(2*Math.PI);
            if(j===0)tick(x,a.label);
            if(j===samples-1)tick(x,b.label);
            const item=phononAt(model,q,{vectors,born,direction,solve});
            qs.push({...item,x,segment:i+1,distance:x});
            if(qs.length%8===0)progress(qs.length/points);
        }
    }
    return {kind:'band',qs,natom:primitive.points.length,structure:primitive,reciprocal:reciprocal(primitive.cell).map(v=>v.map(x=>x/(2*Math.PI))),
        ticks,gaps,vectors,massScaled:false,source:'MatHPC',complete:true};
}
export function harmonicMesh(model,options,progress=()=>{}){
    const mesh=grid3(options.mesh),points=product(mesh),vectors=Boolean(options.projected);
    guardMesh(model,Math.min(points,Math.ceil(points/2)+4),vectors);
    const qs=[];
    let evaluated=0;
    for(const {q,weight} of meshPoints(mesh,true)){
        const item=phononAt(model,q,{vectors,solve:options.solve});
        qs.push({...item,weight,x:qs.length+1,segment:0});
        evaluated+=weight;
        if(qs.length%16===0)progress(evaluated/points);
    }
    const structure=model.geometry.primitive;
    return {kind:'mesh',mesh,qs,natom:structure.points.length,structure,ticks:[],gaps:[],vectors,massScaled:false,source:'MatHPC',complete:true};
}
