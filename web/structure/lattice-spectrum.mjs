// Gaussian lines are integrated analytically, including the tail that lies
// below the plotting interval. The grid always includes EF exactly.
import {number,fail} from './spectra-core.mjs';
import {normalCdf} from './lattice-math.mjs';

export function spectralGrid({emin=-10,emax=10,delta=.02,sigma=.1}={}){
    const lo=number(emin),hi=number(emax),step=number(delta),width=number(sigma);
    if(!(lo<0&&hi>0&&step>0&&width>0)||Math.max(-lo,hi,width)>100000||step<1e-7)fail('limits');
    if(step>width)fail('broadening');
    const zero=Math.ceil(-lo/step-1e-10),n=zero+Math.ceil(hi/step-1e-10)+1;
    if(n>40001||zero<1||n-zero<2)fail('limits');
    const x=Float64Array.from({length:n},(_,i)=>(i-zero)*step);
    const span=Math.min(n,Math.ceil(18*width/step)+2);
    const g=new Float64Array(span),p=new Float64Array(span);
    let left=0,right=0;
    const c=1/(width*Math.sqrt(2*Math.PI));
    function line(e){
        if(!Number.isFinite(e))fail('numeric');
        left=Math.min(n,Math.max(0,Math.ceil((e-9*width)/step+zero)));
        right=Math.min(n,Math.max(0,Math.floor((e+9*width)/step+zero)+1));
        for(let i=left;i<right;i++){
            const u=(x[i]-e)/width;
            g[i-left]=Math.exp(-u*u/2)*c;p[i-left]=normalCdf(u);
        }
    }
    function channel(){return {y:new Float64Array(n),integral:new Float64Array(n),tail:new Float64Array(n)};}
    function add({y,integral,tail},weight){
        if(!Number.isFinite(weight))fail('numeric');
        if(!weight)return;
        for(let i=left;i<right;i++){
            y[i]+=weight*g[i-left];integral[i]+=weight*p[i-left];
        }
        if(right<n)tail[right]+=weight;
    }
    function finish(ch){
        let offset=0;
        for(let i=0;i<n;i++){
            offset+=ch.tail[i];
            ch.integral[i]+=offset;
            if(!Number.isFinite(ch.integral[i]+ch.y[i]))fail('numeric');
        }
        delete ch.tail;return ch;
    }
    return {line,add,channel,finish,x,width,step,zero,span};
}
