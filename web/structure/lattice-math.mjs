// Native small dense Hermitian solver for real-space force constants and
// localized Hamiltonians. Matrices are row-major, eigenvectors are columns.
import {fail,count,number} from './spectra-core.mjs';
export function square(n){return {n,re:new Float64Array(n*n),im:new Float64Array(n*n)};}
export function makeHermitian({n,re,im}){
    let worst=0,peak=0;
    for(let i=0;i<n;i++){
        const ii=i*n+i;
        peak=Math.max(peak,Math.abs(re[ii]));worst=Math.max(worst,Math.abs(im[ii]));
        im[ii]=0;
        for(let j=i+1;j<n;j++){
            const a=i*n+j,b=j*n+i;
            worst=Math.max(worst,Math.hypot(re[a]-re[b],im[a]+im[b]));
            re[a]=re[b]=.5*(re[a]+re[b]);
            im[a]=.5*(im[a]-im[b]);im[b]=-im[a];
            peak=Math.max(peak,Math.hypot(re[a],im[a]));
        }
    }
    if(!Number.isFinite(peak+worst))fail('numeric');
    return {worst,peak};
}
export function diagonalize(matrix,vectors=true){
    const {n,re:a,im:b}=matrix;
    if(!Number.isInteger(n)||n<1||n>384||a.length!==n*n||b.length!==n*n)fail('matrixSize');
    let largest=0;
    for(let i=0;i<a.length;i++)largest=Math.max(largest,Math.abs(a[i]),Math.abs(b[i]));
    if(!Number.isFinite(largest))fail('numeric');
    const v=vectors?square(n):null;
    if(v)for(let i=0;i<n;i++)v.re[i*n+i]=1;
    const tol=1.5e-14*largest;
    let done=false;
    for(let sweep=0;sweep<60;sweep++){
        let steps=0;
        for(let p=0;p<n;p++)for(let q=p+1;q<n;q++){
            const pp=p*n+p,qq=q*n+q,pq=p*n+q;
            const x=a[pq],y=b[pq],r=Math.sqrt(x*x+y*y);
            if(r<=tol)continue;
            const delta=(a[qq]-a[pp])*.5;
            const t=(delta<0?-r:r)/(Math.abs(delta)+Math.hypot(delta,r));
            const c=1/Math.sqrt(1+t*t),u=c*t*x/r,w=c*t*y/r;
            steps++;
            a[pp]-=t*r;a[qq]+=t*r;a[pq]=a[q*n+p]=b[pq]=b[q*n+p]=0;
            for(let k=0;k<n;k++){
                const i=k*n+p,j=k*n+q;
                if(k!==p&&k!==q){
                    const ar=a[i],ai=b[i],br=a[j],bi=b[j];
                    a[i]=c*ar-u*br-w*bi; b[i]=c*ai-u*bi+w*br;
                    a[j]=c*br+u*ar-w*ai; b[j]=c*bi+u*ai+w*ar;
                    a[p*n+k]=a[i];b[p*n+k]=-b[i];
                    a[q*n+k]=a[j];b[q*n+k]=-b[j];
                }
                if(v){
                    const ar=v.re[i],ai=v.im[i],br=v.re[j],bi=v.im[j];
                    v.re[i]=c*ar-u*br-w*bi;v.im[i]=c*ai-u*bi+w*br;
                    v.re[j]=c*br+u*ar-w*ai;v.im[j]=c*bi+u*ai+w*ar;
                }
            }
        }
        if(!steps){done=true;break;}
    }
    if(!done)fail('eigen');
    const order=Array.from({length:n},(_,i)=>i).sort((i,j)=>a[i*n+i]-a[j*n+j]);
    const values=Float64Array.from(order,i=>a[i*n+i]);
    if(!values.every(Number.isFinite))fail('eigen');
    const eigen=vectors?order.map(i=>{
        const c=new Float64Array(2*n);
        for(let j=0;j<n;j++){c[2*j]=v.re[j*n+i];c[2*j+1]=v.im[j*n+i];}
        return c;
    }):null;
    return {values,eigen};
}
export const product=ns=>ns.reduce((p,n)=>p*n,1);
export function grid3(raw,limit=120){
    const values=Array.isArray(raw)?raw:String(raw).trim().split(/[\s,x×]+/i);
    if(values.length!==3)fail('mesh');
    return values.map(s=>count(s,'',1,limit));
}
// Gamma-centred grid. Only a real time-reversal-symmetric model may merge q,-q.
export function* meshPoints(mesh,pair=false){
    const [a,b,c]=mesh;
    for(let k=0;k<c;k++)for(let j=0;j<b;j++)for(let i=0;i<a;i++){
        const id=(k*b+j)*a+i,opposite=(((c-k)%c*b+(b-j)%b)*a+(a-i)%a);
        if(pair&&opposite<id)continue;
        yield {q:[i,j,k].map((v,d)=>(2*v>mesh[d]?v-mesh[d]:v)/mesh[d]),weight:pair&&id!==opposite?2:1};
    }
}
export const linspace=(min,max,n)=>Float64Array.from({length:n},(_,i)=>min+(max-min)*(i/(n-1)));
export function energyBins(min,max,step){
    min=number(min);max=number(max);step=number(step);
    if(!(max>min&&step>0&&max-min>=step)||(max-min)/step>40000)fail('limits');
    return linspace(min,max,Math.ceil((max-min)/step-1e-10)+1);
}
export function gaussianGrid(x,sigma){
    if(!(sigma>0&&Number.isFinite(sigma))||x.length<2)fail('limits');
    const dx=x[1]-x[0];
    if(!(dx>0)||dx>sigma*1.51)fail('broadening');
    const span=7*sigma,coeff=1/(Math.sqrt(2*Math.PI)*sigma);
    return function add(center,y,weight){
        if(!Number.isFinite(center)||!Number.isFinite(weight))fail('numeric');
        if(!weight)return;
        const lo=Math.max(0,Math.ceil((center-span-x[0])/dx));
        const hi=Math.min(x.length-1,Math.floor((center+span-x[0])/dx));
        for(let i=lo;i<=hi;i++){
            const u=(x[i]-center)/sigma;
            y[i]+=weight*coeff*Math.exp(-.5*u*u);
        }
    };
}
// Normal CDF for the fraction already below the left plot boundary.
export function normalCdf(x){
    if(x===0)return .5;
    if(x<=-9)return 0;if(x>=9)return 1;
    const z=Math.abs(x)/Math.SQRT2,t=1/(1+.5*z);
    const p=.5*t*Math.exp(-z*z-1.26551223+t*(1.00002368+t*(.37409196+t*(.09678418+t*(-.18628806+
        t*(.27886807+t*(-1.13520398+t*(1.48851587+t*(-.82215223+t*.17087277)))))))));
    return x<0?p:1-p;
}
export function cumulative(x,y,initial=0){
    const out=new Float64Array(x.length);
    out[0]=initial;
    for(let i=1;i<x.length;i++)out[i]=out[i-1]+.5*(x[i]-x[i-1])*(y[i]+y[i-1]);
    return out;
}
// The end samples must survive clipping even if one is many orders smaller.
export function linearSample(p,q,t){
    if(t===0||p===q)return p;
    if(t===1)return q;
    return (1-t)*p+t*q;
}

// Shared by streamed bonds and complete curves. Reuse the result object in
// the inner loop. Compute both spans directly so the smaller lobe survives.
export function linearAreas(w,p,q,out){
    if(p>=0&&q>=0||p<=0&&q<=0){
        const area=w*(p+(q-p)*.5);
        out.negative=Math.min(0,area);
        out.positive=Math.max(0,area);
        out.positiveSpan=area>0?w:0;
        return;
    }
    const plus=Math.max(p,q),minus=-Math.min(p,q),scale=Math.max(plus,minus);
    const left=plus/scale,right=minus/scale;
    const span=w*(left/(left+right));
    out.positiveSpan=span;
    out.positive=.5*span*plus;
    out.negative=-.5*w*(right/(left+right))*minus;
}

// Integrate clipped linear segments. The optional callback receives only
// positive trapezoids (triangles at zero crossings), in increasing X order.
export function windowIntegral(x,y,lo,hi,positiveSegment){
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>=hi||x.length<2||x.length!==y.length||lo<x[0]-1e-9||hi>x.at(-1)+1e-9)fail('limits');
    let positive=0,negative=0,m1=0,m2=0;
    const part={};
    for(let i=1;i<x.length;i++){
        const a=x[i-1],b=x[i];
        if(b<=lo||a>=hi)continue;
        const l=Math.max(lo,a),r=Math.min(hi,b),p=y[i-1],q=y[i];
        if(!(r>l)||!Number.isFinite(b-a)||!Number.isFinite(p)||!Number.isFinite(q))fail('numeric',i);
        const w=r-l,left=linearSample(p,q,(l-a)/(b-a)),right=linearSample(p,q,(r-a)/(b-a));
        linearAreas(w,left,right,part);
        positive+=part.positive;negative+=part.negative;
        if(positiveSegment&&part.positive>0){
            positiveSegment(left<0?r-part.positiveSpan:l,part.positiveSpan,Math.max(0,left),Math.max(0,right),part.positive);
        }
        const area=part.positive+part.negative;
        const local=w*(w*(left/6+right/3));
        m1+=l*area+local;
        m2+=l*(l*area+2*local)+w*(w*(w*(left/12+right/4)));
    }
    if(!Number.isFinite(positive)||!Number.isFinite(negative))fail('numeric');
    const area=positive+negative;
    return {area,negative,positive,m1,m2,center:Math.abs(area)>1e-13*Math.max(positive,-negative)?m1/area:null};
}
