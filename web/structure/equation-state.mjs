// eV per Å³ → GPa. Volumes and energies throughout the model are per atom.
export const pressureFactor=160.2176634;
export const enthalpy=(energy,p,v)=>energy+p*v/pressureFactor;
const fail=code=>{throw Object.assign(Error(code),{code});};
const finite=Number.isFinite;

// The third-order Birch–Murnaghan energy is a cubic polynomial in V^(-2/3).
// Use centered strain and subtract the baseline energy before a QR solve.
// This stays linear even when the zero-pressure volume is outside the data.
function cubic(x,y){
    const q=[],r=[],b=[],c=[];
    const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
    for(let j=0;j<4;j++){
        const v=Float64Array.from(x,t=>t**j);
        r[j]=[];
        for(let round=0;round<2;round++)for(let k=0;k<j;k++){
            const t=dot(v,q[k]);
            r[k][j]=(r[k][j]||0)+t;
            for(let i=0;i<v.length;i++)v[i]-=q[k][i]*t;
        }
        const norm=r[j][j]=Math.sqrt(dot(v,v));
        if(!(norm>1e-10*Math.sqrt(x.length)))fail('singular');
        q.push(v.map(t=>t/norm));b.push(dot(q[j],y));
    }
    for(let j=3;j>=0;j--){
        let value=b[j];
        for(let k=j+1;k<4;k++)value-=r[j][k]*c[k];
        c[j]=value/r[j][j];
        if(!finite(c[j]))fail('singular');
    }
    return c;
}
function root(f,lo,hi){
    let a=f(lo),b=f(hi);
    if(a===0)return lo;
    if(b===0)return hi;
    if(!finite(a) || !finite(b) || Math.sign(a)===Math.sign(b))return;
    for(let k=0;k<60;k++){
        const m=(lo+hi)*.5,t=f(m);
        if(t===0 || m===lo || m===hi)return m;
        if(Math.sign(t)===Math.sign(a)){lo=m;a=t;}else hi=m;
    }
    return (lo+hi)*.5;
}
export function fitBirchMurnaghan(rows){
    if(rows.length<5)fail('fewVolumes');
    const ordered=rows.slice().sort((a,b)=>a.v-b.v);
    for(let i=0;i<ordered.length;i++){
        const {v,e}=ordered[i];
        if(!finite(v)||v<=0||!finite(e))fail('badVolume');
        if(i && v-ordered[i-1].v<=1e-9*v)fail('equalVolumes');
    }
    const xmin=ordered[0].v,xmax=ordered.at(-1).v;
    const ref=Math.sqrt(xmin*xmax),base=ordered[0].e;
    const scale=(ref/xmin)**(2/3)-1;
    if(!(scale>1e-6) || !finite(scale))fail('singular');
    const z=v=>((ref/v)**(2/3)-1)/scale;
    const [a,b,c,d]=cubic(ordered.map(r=>z(r.v)),ordered.map(r=>r.e-base));
    const energy=v=>{const t=z(v);return base+(((d*t+c)*t+b)*t+a);};
    const f1=t=>b+t*(2*c+3*d*t);
    const f2=t=>2*c+6*d*t;
    const dz=v=>-2*(ref/v)**(2/3)/(3*v*scale);
    const pressure=v=>-pressureFactor*f1(z(v))*dz(v);
    // Sign of E''(V) is the sign of this quadratic; check its minimum.
    const curvature=t=>2*(1+scale*t)*f2(t)+5*scale*f1(t);
    const vertex=-(12*d+14*scale*c)/(54*d*scale);
    const checks=[z(xmax),z(xmin)];
    if(checks[0]<vertex && vertex<checks[1])checks.push(vertex);
    if(checks.some(t=>!(curvature(t)>0)))fail('unstableFit');
    const pmin=pressure(xmax),pmax=pressure(xmin);
    if(![pmin,pmax].every(finite) || !(pmax>pmin))fail('unstableFit');
    const residuals=ordered.map(r=>({...r,fit:energy(r.v),fittedPressure:pressure(r.v),residual:energy(r.v)-r.e}));
    const rms=Math.sqrt(residuals.reduce((s,r)=>s+r.residual**2,0)/ordered.length);
    if(!finite(rms))fail('singular');
    const volume=p=>p<pmin || p>pmax?undefined:root(v=>pressure(v)-p,xmin,xmax);
    const state=p=>{
        const v=volume(p);
        if(v==null)return;
        const e=energy(v);
        return {p,v,e,h:enthalpy(e,p,v)};
    };
    const v0=volume(0);
    const eq=v0==null?null:{v0,e0:energy(v0),b0:pressureFactor*v0*f2(z(v0))*dz(v0)**2,
        derivative:4-v0*6*d*dz(v0)/f2(z(v0))};
    return {xmin,xmax,pmin,pmax,eq,rms,residuals,energy,pressure,state};
}

const eps=1e-10;
function measured(points){
    const rows=points.filter(r=>finite(r.p)).sort((a,b)=>a.p-b.p);
    if(rows.length<2)fail('fewPressures');
    if(rows.some((r,i)=>i && r.p-rows[i-1].p<1e-8))fail('equalPressures');
    function state(p){
        if(p<rows[0].p || p>rows.at(-1).p)return;
        let lo=0,hi=rows.length-1;
        while(lo+1<hi){
            const m=(lo+hi)>>1;
            if(rows[m].p>p)hi=m;else lo=m;
        }
        const a=rows[lo],b=rows[hi],f=(p-a.p)/(b.p-a.p);
        const h=a.h+(b.h-a.h)*f,v=a.v+(b.v-a.v)*f;
        return {p,h,v,e:h-p*v/pressureFactor};
    }
    return {rows,pmin:rows[0].p,pmax:rows.at(-1).p,state};
}
const grid=(lo,hi,n)=>Array.from({length:n+1},(_,i)=>i===n?hi:lo+(hi-lo)*i/n);
const distinct=xs=>[...new Set(xs)].sort((a,b)=>a-b);
// d(H_A - H_B)/dP vanishes when V_A = V_B. For two BM3 fits,
// (P_A - P_B) V^(5/3) is quadratic in V^(-2/3). Partition at those
// shared volumes so two transitions inside one plot bin stay distinct.
function stationaryPressures(a,b,lo,hi){
    const left=Math.max(a.state(hi).v,b.state(hi).v),right=Math.min(a.state(lo).v,b.state(lo).v);
    if(!(right>left))return [];
    const xmin=(left/right)**(2/3),mid=(1+xmin)/2,scale=(1-xmin)/2;
    const vol=t=>Math.max(left,Math.min(right,left/(mid+t*scale)**1.5));
    const y=t=>(a.pressure(vol(t))-b.pressure(vol(t)))/(mid+t*scale)**2.5;
    const low=y(-1),high=y(1),r=y(0),q=(high-low)/2,p=(low+high)/2-r;
    const d=q*q-4*p*r;
    if(!(d>=0))return [];
    const u=-.5*(q+(q<0?-1:1)*Math.sqrt(d));
    const roots=p===0?[-r/q]:u===0?[0]:[u/p,r/u];
    return roots.filter(t=>t>=-1&&t<=1).map(t=>a.pressure(vol(t))).filter(x=>x>lo&&x<hi);
}
function pairCrossings(models,keys,pressures){
    const crossings=[];
    for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++){
        const a=keys[i],b=keys[j];
        const diff=p=>models.get(a).state(p).h-models.get(b).state(p).h;
        let prev;
        for(let k=0;k<pressures.length;k++){
            const p=pressures[k],delta=diff(p);
            if(Math.abs(delta)<=eps)continue;
            if(prev && Math.sign(prev.delta)!==Math.sign(delta) && k-prev.k<=2){
                const pressure=root(diff,prev.p,p);
                if(pressure!=null){
                    const s=models.get(a).state(pressure),t=models.get(b).state(pressure);
                    const winner=Math.min(...keys.map(key=>models.get(key).state(pressure).h));
                    const ab=prev.delta<0;
                    crossings.push({p:pressure,before:ab?a:b,after:ab?b:a,stable:s.h-winner<1e-7,
                        deltaV:ab?t.v-s.v:s.v-t.v,lo:prev.p,hi:p});
                }
            }
            prev={p,k,delta};
        }
    }
    return crossings.sort((a,b)=>a.p-b.p);
}

export function phaseCurves(rows,{method='measured',reference,min,max}={}){
    if(!rows.length)fail('empty');
    const grouped=new Map();
    for(const r of rows){
        if(!r.phase?.trim() || !(r.v>0) || !finite(r.v) || !finite(r.e))fail('badVolume');
        if(!grouped.has(r.phase))grouped.set(r.phase,[]);
        const h=finite(r.p)?enthalpy(r.e,r.p,r.v):undefined;
        grouped.get(r.phase).push({...r,h});
    }
    if(grouped.size>16 || rows.length>3000)fail('tooMany');
    const keys=[...grouped.keys()],ref=grouped.has(reference)?reference:keys[0],models=new Map();
    if(!['measured','eos','ev'].includes(method))fail('method');
    for(const [name,points] of grouped){
        try{
            if(method!=='ev')models.set(name,method==='eos'?fitBirchMurnaghan(points):measured(points));
        }catch(e){e.phase=name;throw e;}
    }
    if(method==='ev')return {keys,ref,method,grouped,models,grid:[],crossings:[]};
    const all=[...models.values()];
    const low=Math.max(...all.map(m=>m.pmin)),high=Math.min(...all.map(m=>m.pmax));
    const lo=Math.max(min??low,low),hi=Math.min(max??high,high);
    if(![lo,hi].every(finite) || hi<=lo)fail('overlap');
    let ps=method==='measured'?distinct([lo,hi,...rows.filter(r=>r.p>=lo && r.p<=hi).map(r=>r.p)]):grid(lo,hi,320);
    if(method==='eos'){
        for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++)
            ps.push(...stationaryPressures(all[i],all[j],lo,hi));
        ps=distinct(ps);
        for(const model of all){
            const compute=model.state,cache=new Map(ps.map(p=>[p,compute(p)]));
            model.state=p=>cache.get(p)??compute(p);
        }
    }
    const crossings=pairCrossings(models,keys,ps);
    const samples=distinct([...ps,...crossings.map(c=>c.p)]).map(p=>{
        const states=keys.map(k=>models.get(k).state(p));
        const base=states[keys.indexOf(ref)].h;
        return {p,states:states.map(s=>({...s,delta:(s.h-base)*1000}))};
    });
    return {keys,ref,method,grouped,models,grid:samples,lo,hi,low,high,crossings};
}
export {grid as intervals};
