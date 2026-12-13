import {number,lines,fail} from './spectra-core.mjs';
import {parseVasp} from './vasp.mjs';
import {det3} from './lattice-geometry.mjs';
import {parseThermal,sameTemperatures,thermalScale,jmolPerEv} from './thermal-results.mjs';

const pressureUnit=160.2176634;
export function qhaSources(names){
    const set=new Set(names),rows=[];
    for(const name of names){
        const s=/^thermal_properties\.ya?ml([.-][+-]?\d+)$/.exec(name);
        if(!s)continue;
        const geometry='POSCAR'+s[1];
        if(!set.has(geometry))fail('volumePair',geometry);
        rows.push({name,geometry});
    }
    if(!set.has('e-v.dat')||rows.length<5||rows.length>160)fail('volumeSeries');
    return rows;
}
export function readVolumeSet(files){
    const names=Object.keys(files),sources=qhaSources(names);
    const points=[];
    for(const {s,line} of lines(files['e-v.dat'])){
        const row=s.replace(/#.*/,'').trim();
        if(!row)continue;
        const fields=row.split(/\s+/);
        if(fields.length!==2)fail('width',line);
        const [v,e]=fields.map(a=>number(a,line));
        if(v<=0||Math.abs(e)>1e10)fail('volume',line);
        points.push({v,e});
    }
    points.sort((a,b)=>a.v-b.v);
    if(points.length!==sources.length||points.some((p,i)=>i&&p.v-points[i-1].v<1e-6))fail('volumeSeries');
    let composition,T;
    const rows=sources.map(({name,geometry})=>{
        const frame=parseVasp(files[geometry]).getFrame(0);
        const formula=frame.atoms.map(a=>a.element).sort().join('-');
        if(frame.atoms.some(a=>!a.element)||composition&&composition!==formula)fail('composition',geometry);
        composition=formula;
        const volume=Math.abs(det3(frame.cell)),thermal=parseThermal(files[name]);
        if(!T)T=thermal.T;
        const raw=thermalScale(thermal,{ev:true}),f=raw.channels.find(c=>c.id==='F')?.values;
        if(raw.meta.natom!==frame.atoms.length||!f||!sameTemperatures(T,raw.T))fail('volumePair',name);
        if(raw.warnings.some(w=>['identity','assumedUnits','negativeCv'].includes(w)))fail('volumePair',name);
        return {geometry,name,volume,f,flags:raw.warnings,frame};
    }).sort((a,b)=>a.volume-b.volume);
    if(T.length<3||T.length>20000)fail('tempGrid');
    const step=T[1]-T[0];
    if(!T.every((v,i)=>Math.abs(v-T[0]-step*i)<1e-6))fail('tempGrid');
    for(const [i,p] of points.entries()){
        const row=rows[i],matches=points.filter(a=>Math.abs(row.volume-a.v)<=.0051+1e-6*row.volume);
        if(matches.length!==1||matches[0]!==p)fail('volumePair',row.geometry);
        row.v=p.v;row.e=p.e;
    }
    return {rows,T,step};
}
// Third-order Birch–Murnaghan is cubic in V^(-2/3). A shifted, scaled
// coordinate and QR avoid a poorly conditioned fit in raw volume units.
function coefficients(z,y){
    const q=[],R=[],a=[],zero=y[Math.floor(z.length/2)];
    for(let i=0;i<4;i++){
        const p=z.map(x=>x**i);R.push([]);
        for(let j=0;j<i;j++){
            R[j][i]=p.reduce((s,x,k)=>s+x*q[j][k],0);
            for(let k=0;k<p.length;k++)p[k]-=q[j][k]*R[j][i];
        }
        const len=Math.hypot(...p);
        if(!(len>1e-7))fail('eos');
        q.push(p.map(x=>x/len));R[i][i]=len;
        a.push(q[i].reduce((s,x,k)=>s+x*(y[k]-zero),0));
    }
    for(let i=3;i>=0;i--){
        for(let j=i+1;j<4;j++)a[i]-=R[i][j]*a[j];
        a[i]/=R[i][i];
    }
    a[0]+=zero;return a;
}
export function equilibrium(volumes,energies,t){
    const n=volumes.length;
    if(n<5||n!==energies.length||volumes.some((v,i)=>!(v>0)||i&&v<=volumes[i-1]||!Number.isFinite(energies[i])))fail('eos');
    const min=Math.min(...energies);
    if(min===energies[0]||min===energies.at(-1))fail('qhaEdge',t+' K');
    const x=volumes.map(v=>v**(-2/3)),center=(x[0]+x.at(-1))/2,scale=(x[0]-x.at(-1))/2;
    const z=x.map(v=>(v-center)/scale),[a,b,c,d]=coefficients(z,energies);
    const f=u=>a+u*(b+u*(c+u*d));
    const discriminant=c*c-3*b*d;
    if(!(discriminant>0))fail('eos',t+' K');
    const r=Math.sqrt(discriminant);
    const u=c>=0?-b/(c+r):(r-c)/(3*d);
    if(!Number.isFinite(u)||Math.abs(u)>=1||!(f(u)<Math.min(f(-1),f(1))))fail('qhaEdge',t+' K');
    const volume=(center+u*scale)**-1.5,g=f(u);
    const du=-2*volume**(-5/3)/(3*scale);
    const bulk=volume*du*du*2*r*pressureUnit;
    const rms=Math.sqrt(z.reduce((sum,x,i)=>sum+(f(x)-energies[i])**2,0)/n);
    return {volume,g,bulk,rms};
}
// Only equilibrium volume and pressure derivative are nonlinear. Project
// out energy and bulk modulus exactly at each damped Gauss-Newton step.
export function vinetMinimum(v,e,t){
    const initial=equilibrium(v,e,t),n=v.length;
    const avg=e.reduce((s,y)=>s+y,0)/n;
    function trial(logV,bp){
        const volume=Math.exp(logV),eta=1.5*(bp-1);
        const basis=v.map(x=>{
            const d=1-Math.cbrt(x/volume),y=d*eta;
            const scaled=Math.abs(y)<.001?d*d*(.5+y*(1/3+y*(1/8+y*(1/30+y/144)))):
                (y*Math.exp(y)-Math.expm1(y))/(eta*eta);
            return 9*volume*scaled;
        });
        const center=basis.reduce((a,b)=>a+b,0)/n;
        let a=0,b=0;
        for(let i=0;i<n;i++){a+=(basis[i]-center)*(e[i]-avg);b+=(basis[i]-center)**2;}
        const slope=a/b,g=avg-center*slope;
        const error=basis.map((val,i)=>g+val*slope-e[i]);
        const sse=error.reduce((s,x)=>s+x*x,0);
        return {volume,g,bulk:slope*pressureUnit,bp,error,sse};
    }
    let x=Math.log(initial.volume),y=4,best=trial(x,y),damp=1e-4,settled=false;
    for(let it=0;it<80;it++){
        const hx=1e-6,hy=1e-4;
        const a1=trial(x+hx,y),a2=trial(x-hx,y),b1=trial(x,y+hy),b2=trial(x,y-hy);
        let xx=0,xy=0,yy=0,u=0,w=0;
        for(let j=0;j<n;j++){
            const dx=(a1.error[j]-a2.error[j])/(2*hx),dy=(b1.error[j]-b2.error[j])/(2*hy);
            xx+=dx*dx;xy+=dx*dy;yy+=dy*dy;
            u+=dx*best.error[j];w+=dy*best.error[j];
        }
        if(xx<1e-24||yy<1e-24)fail('eos',t+' K');
        xx*=1+damp;yy*=1+damp;
        const den=xx*yy-xy*xy;
        const dx=(w*xy-u*yy)/den,dy=(u*xy-w*xx)/den;
        if(Math.abs(dx)<1e-10&&Math.abs(dy)<1e-7){settled=true;break;}
        const next=trial(x+dx,y+dy);
        if(next.sse<best.sse&&next.bulk>0&&Math.abs(next.bp)<100){
            const done=best.sse-next.sse<=Math.max(1e-25,best.sse*1e-13);
            x+=dx;y+=dy;best=next;damp=Math.max(1e-11,damp*.2);
            if(done){settled=true;break;}
        }else damp*=10;
    }
    if(!settled||!(best.bulk>0)||damp>1e9)fail('eos',t+' K');
    if(best.volume<=v[0]||best.volume>=v.at(-1))fail('qhaEdge',t+' K');
    return {volume:best.volume,g:best.g,bulk:best.bulk,rms:Math.sqrt(best.sse/n)};
}
export function solveQha(set,pressure=0,eos='vinet'){
    if(!['vinet','bm3'].includes(eos))fail('eos');
    pressure=number(pressure);
    if(Math.abs(pressure)>1e5)fail('limits');
    const {T,rows,step}=set,volumes=rows.map(row=>row.v);
    const fits=Array.from(T,(t,i)=>(eos==='bm3'?equilibrium:vinetMinimum)(volumes,rows.map(r=>r.f[i]+r.e+r.v*pressure/pressureUnit),t));
    const V=Float64Array.from(fits,r=>r.volume),G=Float64Array.from(fits,r=>r.g);
    // A central derivative has no observation on both sides at either endpoint.
    const alpha=new Float64Array(T.length).fill(NaN),cp=alpha.slice();
    for(let i=1;i<T.length-1;i++){
        alpha[i]=(V[i+1]-V[i-1])/(2*step*V[i]);
        cp[i]=-T[i]*(G[i+1]-2*G[i]+G[i-1])/(step*step)*jmolPerEv;
    }
    const channels=[['V','A^3/cell',V],['G','eV/cell',G],['B','GPa',Float64Array.from(fits,r=>r.bulk)],
        ['alpha_V','1/K',alpha],['Cp','J/(mol K)',cp],['rms','eV/cell',Float64Array.from(fits,r=>r.rms)]]
        .map(([id,unit,values])=>({id,unit,values}));
    const warnings=[];
    if(rows.some(r=>r.flags.includes('excluded')))warnings.push('excluded');
    if(cp.some(v=>v<-.1))warnings.push('negativeCp');
    return {type:'qha',T,channels,warnings,meta:{pressure,eos,volumes:volumes.length,maxRms:Math.max(...channels.at(-1).values)},
        provenance:'MatHPC QHA | '+(eos==='vinet'?'Vinet':'Birch-Murnaghan 3')+' | P='+pressure+' GPa | E+F_vib+PV, eV/cell | alpha and Cp = central differences, endpoints omitted'};
}
