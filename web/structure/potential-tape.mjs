// Reverse mode for the small, fixed set of row operations in the bundled
// energy networks. Differentiate inputs only, never the model parameters.
export const zeros=n=>new Float32Array(n);
export const sigmoid=x=>1/(1+Math.exp(-x));
export const grad=x=>x.g??=zeros(x.v.length);
export function matrix(n,d,v=zeros(n*d),fixed=false){
  if(v.length!==n*d)throw new Error('Invalid potential matrix shape');
  return {n,d,v,g:null,fixed};
}
export class Tape {
  constructor(engine,record=true){
    this.engine=engine;
    this.record=record;
    this.steps=[];
  }
  track(out,back){
    if(this.record&&!out.fixed)this.steps.push(()=>{
      if(out.g){back(out.g);out.g=null;}
    });
    return out;
  }
  backward(){
    while(this.steps.length)this.steps.pop()();
  }
  // For large graphs, keep only block boundaries during the forward pass.
  // Replay one block at a time to bound the lifetime of wide projections.
  block(run,checkpoint){
    if(!checkpoint||!this.record)return run(this);
    const out=run(new Tape(this.engine,false));
    this.steps.push(()=>{
      const t=new Tape(this.engine),replay=run(t);
      for(let i=0;i<out.length;i++)replay[i].g=out[i].g;
      t.backward();
    });
    return out;
  }
  linear(a,key){
    const w=this.engine.arrays[key+'.weight'],b=this.engine.arrays[key+'.bias']?.data;
    if(!w||w.shape[1]!==a.d)throw new Error('Invalid linear map '+key);
    const d=w.shape[0],out=matrix(a.n,d);
    out.fixed=a.fixed;
    this.engine.mul(a.v,w,out.v);
    if(b)for(let i=0;i<out.v.length;i+=d)for(let j=0;j<d;j++)out.v[i+j]+=b[j];
    return this.track(out,g=>{
      const local=zeros(a.v.length);
      this.engine.mul(g,w,local,true);
      if(!a.g)a.g=local;
      else for(let i=0;i<local.length;i++)a.g[i]+=local[i];
    });
  }
  norm(a,key,eps=1e-6){
    const w=this.engine.tensor(key+'.weight'),out=matrix(a.n,a.d),inv=zeros(a.n);
    out.fixed=a.fixed;
    const {n,d,v}=a;
    for(let i=0;i<n;i++){
      const off=i*d;
      let sum=0;
      for(let j=off;j<off+d;j++)sum+=v[j]*v[j];
      const r=inv[i]=1/Math.sqrt(sum/d+eps);
      for(let j=0;j<d;j++)out.v[off+j]=v[off+j]*w[j]*r;
    }
    return this.track(out,g=>{
      const da=grad(a);
      for(let i=0;i<n;i++){
        const off=i*d,r=inv[i];
        let dot=0;
        for(let j=off;j<off+d;j++)dot+=g[j]*out.v[j];
        dot*=r/d;
        for(let j=0;j<d;j++)da[off+j]+=r*(g[off+j]*w[j]-dot*v[off+j]);
      }
    });
  }
  add(...args){
    const [a]=args,out=matrix(a.n,a.d);
    out.fixed=args.every(x=>x.fixed);
    for(const b of args){
      if(b.n!==a.n||b.d!==a.d)throw new Error('Mismatched residual');
      for(let i=0;i<b.v.length;i++)out.v[i]+=b.v[i];
    }
    return this.track(out,g=>{
      for(const b of args)if(!b.fixed){
        const db=grad(b);
        for(let i=0;i<g.length;i++)db[i]+=g[i];
      }
    });
  }
  silu(a,swiglu=false){
    const {n,d,v}=a,k=swiglu?d/2:d,out=matrix(n,k);
    out.fixed=a.fixed;
    for(let i=0;i<n;i++)for(let j=0;j<k;j++){
      const idx=i*d+j,x=v[idx];
      out.v[i*k+j]=x*sigmoid(x)*(swiglu?v[idx+k]:1);
    }
    return this.track(out,g=>{
      const da=grad(a);
      for(let i=0;i<n;i++)for(let j=0;j<k;j++){
        const idx=i*d+j,x=v[idx],s=sigmoid(x),p=g[i*k+j];
        da[idx]+=p*s*(1+x*(1-s))*(swiglu?v[idx+k]:1);
        if(swiglu)da[idx+k]+=p*x*s;
      }
    });
  }
  slice(a,start,d){
    const out=matrix(a.n,d);
    out.fixed=a.fixed;
    for(let i=0;i<a.n;i++){
      const p=i*a.d+start;
      out.v.set(a.v.subarray(p,p+d),i*d);
    }
    return this.track(out,g=>{
      const da=grad(a);
      for(let i=0;i<a.n;i++)for(let j=0;j<d;j++)da[i*a.d+start+j]+=g[i*d+j];
    });
  }
}
