import {fail,number} from './spectra-core.mjs';
import {energyBins,gaussianGrid,product} from './lattice-math.mjs';
import {jmolPerEv} from './thermal-results.mjs';
import {phononFactor} from './phonon-data.mjs';

const h=phononFactor.meV/1000,kB=8.617333262145179e-5;
const R=kB*jmolPerEv;
export function meshStats(data){
    if(data.kind!=='mesh'||!data.mesh||!data.complete||!data.qs?.length||!data.natom)fail('fullMesh');
    if(data.mesh.length!==3||data.mesh.some(m=>!Number.isSafeInteger(m)||m<1))fail('fullMesh');
    const count=product(data.mesh),modes=3*data.natom;
    if(!Number.isSafeInteger(count))fail('fullMesh');
    // Symmetry-reduced Monkhorst-Pack and Gamma grids may share a fractional
    // shift. Test differences from the first point, including periodic aliases.
    const seen=new Set(),origin=data.qs[0].q;
    const weighted=data.qs.some(p=>p.weight!=null);
    let total=0,min=Infinity,max=-Infinity,negative=0;
    for(const item of data.qs){
        if(item.q?.length!==3)fail('meshSites');
        const slot=data.mesh.map((m,i)=>{
            const u=(item.q[i]-origin[i])*m;
            if(!Number.isFinite(u)||Math.abs(u-Math.round(u))>Math.min(.002,1e-6*(1+m)))fail('meshSites');
            return (Math.round(u)%m+m)%m;
        }).join();
        if(seen.has(slot))fail('meshSites');
        seen.add(slot);
        const w=weighted?item.weight:1;
        if(!Number.isSafeInteger(w)||w<=0||item.modes.length!==modes)fail('fullMesh');
        total+=w;
        for(const m of item.modes){
            const f=m.frequency;
            if(!Number.isFinite(f))fail('numeric');
            if(f<-.1)negative+=w;
            min=Math.min(min,f);max=Math.max(max,f);
        }
    }
    if(total!==count)fail('fullMesh',total+' / '+count);
    return {total,modes,min,max,negative};
}
export function harmonicThermal(data,{low=0,high=1000,step=10,cutoff=.01}={},progress=()=>{}){
    low=number(low);high=number(high);step=number(step);cutoff=number(cutoff);
    const stats=meshStats(data),n=Math.floor((high-low)/step+1e-9)+1;
    if(low<0||high>1e6||high<low||step<=0||n<1||n>10001||cutoff<0||cutoff>1e6)fail('temperature');
    if(n*stats.modes*data.qs.length>9e7)fail('matrixSize');
    const t=Float64Array.from({length:n},(_,i)=>low+i*step);
    const levels=[],weights=[];
    let zpe=0,kept=0;
    for(const item of data.qs){
        const w=item.weight??1;
        for(const {frequency:f} of item.modes){
            if(f<=cutoff)continue;
            kept+=w;
            const e=h*f;
            zpe+=e*.5*w/stats.total;
            levels.push(e);weights.push(w/stats.total);
        }
    }
    if(!kept)fail('noModes');
    const F=new Float64Array(n),S=new Float64Array(n),Cv=new Float64Array(n),U=new Float64Array(n);
    for(let i=0;i<n;i++){
        const T=t[i],kt=kB*T;
        let logSum=0,bose=0,heat=0;
        if(T>0)for(let j=0;j<levels.length;j++){
            const x=levels[j]/kt,w=weights[j];
            if(x>730)continue;
            const occ=Math.exp(-x),den=-Math.expm1(-x);
            logSum+=w*Math.log(den);bose+=w*x*occ/den;
            heat+=w*x*x*occ/(den*den);
        }
        F[i]=(zpe+kt*logSum)*jmolPerEv/1000;
        S[i]=(bose-logSum)*R;
        Cv[i]=heat*R;
        U[i]=(zpe+kt*bose)*jmolPerEv/1000;
        if(i%8===0)progress(i/n);
    }
    const units={temperature:'K',free_energy:'kJ/mol',energy:'kJ/mol',entropy:'J/(mol K)',heat_capacity:'J/(mol K)'};
    const meta={natom:data.natom,num_modes:stats.total*stats.modes,num_integrated_modes:kept,zero_point_energy:zpe*jmolPerEv/1000,
        cutoff_frequency:cutoff,negative:stats.negative,minimum:stats.min,mesh:data.mesh};
    const channels=[['F','free_energy',F],['S','entropy',S],['Cv','heat_capacity',Cv],['U','energy',U]]
        .map(([id,key,values])=>({id,key,unit:units[key],values}));
    const warnings=kept<meta.num_modes?['excluded']:[];
    if(stats.negative)warnings.push('unstable');
    return {type:'thermal',T:t,meta,channels,units,maxResidual:0,warnings,
        provenance:'MatHPC harmonic | mesh '+data.mesh.join('x')+' | min '+stats.min+' THz | omitted f <= '+cutoff+' THz | modes below -0.1 THz = '+stats.negative};
}
export function vibrationalDos(data,{width=.15,projected=false}={}){
    const {total,modes,min,max}=meshStats(data);
    width=number(width);
    if(width<1e-5||width>1e4)fail('broadening');
    // Site-resolved weights cannot be reconstructed from symmetry-reduced
    // meshes without their star rotations (time reversal alone is harmless).
    if(projected&&(!data.vectors||data.massScaled||data.qs.length<total&&data.source!=='MatHPC'))fail('projectedMesh');
    const x=energyBins(min-5*width,max+5*width,width/5),acc=gaussianGrid(x,width);
    const size=projected?data.natom+1:1;
    if(x.length*size>3e6||data.qs.length*modes*size>8e6)fail('matrixSize');
    const curves=Array.from({length:size},()=>new Float64Array(x.length));
    for(const item of data.qs){
        const w=(item.weight??1)/total;
        for(const {frequency,vector} of item.modes){
            acc(frequency,curves[0],w);
            if(!projected)continue;
            if(!vector||vector.length!==data.natom*6)fail('projectedMesh');
            let sum=0;
            for(let i=0;i<data.natom;i++){
                let p=0;
                for(let j=0;j<6;j++)p+=vector[6*i+j]**2;
                acc(frequency,curves[i+1],w*p);sum+=p;
            }
            if(Math.abs(sum-1)>1e-4)fail('projectedMesh');
        }
    }
    return {x:Array.from(x),curves,labels:['Total',...Array.from({length:size-1},(_,i)=>(data.structure?.points[i].element||'site')+' #'+(i+1))],
        width,mesh:data.mesh,integral:modes};
}
export function thermalYaml(data){
    const {T,channels,meta}=data,rows=['# MatHPC Workbench | harmonic thermal properties','unit:','  temperature: K',
        '  free_energy: kJ/mol','  entropy: J/K/mol','  heat_capacity: J/K/mol'];
    for(const key of ['natom','cutoff_frequency','num_modes','num_integrated_modes','zero_point_energy'])rows.push(key+': '+meta[key]);
    rows.push('thermal_properties:');
    for(let i=0;i<T.length;i++){
        rows.push('- temperature: '+T[i]);
        for(const c of channels)rows.push('  '+c.key+': '+c.values[i]);
    }
    return rows.join('\n')+'\n';
}
