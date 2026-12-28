// DPA3 inference for fixed, verified checkpoints. Equations follow the
// DeePMD-kit PyTorch DPA3 descriptor, RepFlowLayer and energy fitting net.
// https://github.com/deepmodeling/deepmd-kit/tree/v3.2.0b0/deepmd/pt/model
import {Tape,grad,matrix,sigmoid,zeros} from './potential-tape.mjs';

const angularScale=(1-1e-6)/Math.sqrt(Math.PI);
const edgeNorm=120,angleNorm=30; // dynamic selection: 1200/10 and 300/10
const f=Math.fround;

function tooDense(){
  throw Object.assign(Error('DPA 近邻或角度过多，请检查晶胞或减小体系。'),
    {english:'Too many DPA neighbors or angles. Check the cell or use a smaller structure.'});
}

// Retain directed periodic images and all ordered (ij,ik) pairs including
// j=k. Sort by length before indexing, as in the dynamic neighbor list.
function graph(n,shell){
  const edges=[],owner=[],target=[],groups=[];
  let count=0;
  for(let i=0;i<n;i++){
    const list=shell(i).filter(e=>e.r<6).sort((a,b)=>a.r-b.r);
    const start=edges.length;
    let short=0;
    for(const e of list){
      edges.push(e);owner.push(i);target.push(e.j);
      if(e.r<4)short++;
    }
    count+=short*short;
    // Bound memory before constructing the quadratic angular representation.
    if(list.length>1200||short>300||edges.length>24000||count+edges.length*2>90000)tooDense();
    groups.push([start,short]);
  }
  const left=new Int32Array(count),right=new Int32Array(count),center=new Int32Array(count);
  let p=0;
  for(const [start,length] of groups){
    for(let j=start;j<start+length;j++)for(let k=start;k<start+length;k++){
      left[p]=j;right[p]=k;center[p]=owner[j];p++;
    }
  }
  return {n,edges,owner:Int32Array.from(owner),target:Int32Array.from(target),left,right,center};
}

function taper(r,start,end,exponential){
  if(exponential){
    const c=20/start,b=Math.exp(c*(r-start)),v=Math.exp(-b);
    return [v,-c*b*v];
  }
  if(r<=start)return [1,0];
  if(r>=end)return [0,0];
  const x=(r-start)/(end-start);
  return [1+x**3*(-10+x*(15-6*x)),-30*x*x*(x-1)**2/(end-start)];
}

// Geometry has four independent paths to the loss: initial edge/angle
// features, weighted reductions and rotational invariants. The coordinates
// supplied to gradient() are image-relative, including for periodic stress.
function geometry(g,{radialStart,angularStart,exponential,distanceInput,std}){
  const {edges,owner,left,right}=g,m=edges.length,q=left.length;
  const radial=matrix(m,1),angular=matrix(q,1),sw=matrix(m,1),aw=matrix(q,1),h=matrix(m,3);
  const dRadial=zeros(m),dsw=zeros(m),short=zeros(m),dshort=zeros(m),coef=zeros(m),dcoef=zeros(m);
  for(let j=0;j<m;j++){
    const {x,y,z,r}=edges[j];
    const [u,du]=taper(r,radialStart,6,exponential),[w,dw]=taper(r,angularStart,4,exponential);
    sw.v[j]=u;dsw[j]=du;short[j]=w;dshort[j]=dw;
    radial.v[j]=distanceInput?r:u/(std*r);
    dRadial[j]=distanceInput?1:(du-u/r)/(std*r);
    // One switch is in the normalized environment vector, another in
    // the projected feature. Both precede the Gram contraction.
    const scale=1/(std*r*r*Math.sqrt(edgeNorm));
    coef[j]=scale*u*u;
    dcoef[j]=2*scale*u*(du-u/r);
    h.v[3*j]=coef[j]*x;h.v[3*j+1]=coef[j]*y;h.v[3*j+2]=coef[j]*z;
  }
  for(let a=0;a<q;a++){
    const j=left[a],k=right[a],v=edges[j],w=edges[k];
    angular.v[a]=(v.x*w.x+v.y*w.y+v.z*w.z)*angularScale/((v.r+1e-6)*(w.r+1e-6));
    aw.v[a]=short[j]*short[k];
  }
  function backward(gradient){
    const vector=new Float64Array(3*m),length=new Float64Array(m);
    for(let a=0;a<q;a++){
      const j=left[a],k=right[a],v=edges[j],w=edges[k];
      const dc=angular.g?.[a]??0,dw=aw.g?.[a]??0;
      const dot=dc*angularScale/((v.r+1e-6)*(w.r+1e-6));
      length[j]+=dw*short[k]*dshort[j]-dc*angular.v[a]/(v.r+1e-6);
      length[k]+=dw*short[j]*dshort[k]-dc*angular.v[a]/(w.r+1e-6);
      vector[3*j]+=dot*w.x;vector[3*j+1]+=dot*w.y;vector[3*j+2]+=dot*w.z;
      vector[3*k]+=dot*v.x;vector[3*k+1]+=dot*v.y;vector[3*k+2]+=dot*v.z;
    }
    for(let j=0;j<m;j++){
      const e=edges[j],p=3*j,{x,y,z,r}=e;
      const a=h.g[p],b=h.g[p+1],c=h.g[p+2];
      const dr=(length[j]+radial.g[j]*dRadial[j]+sw.g[j]*dsw[j]+(a*x+b*y+c*z)*dcoef[j])/r;
      gradient(owner[j],e,vector[p]+a*coef[j]+x*dr,vector[p+1]+b*coef[j]+y*dr,vector[p+2]+c*coef[j]+z*dr);
    }
  }
  return {...g,radial,angular,sw,aw,h,backward};
}

// SiLU with a value- and slope-matched tanh continuation.
function activate(t,x,threshold){
  const s=sigmoid(threshold),v=threshold*s,k=s*(1+threshold*(1-s));
  const y=matrix(x.n,x.d,undefined,x.fixed);
  for(let i=0;i<x.v.length;i++){
    const a=x.v[i];
    y.v[i]=a<threshold?a*sigmoid(a):v+Math.tanh(k*(a-threshold));
  }
  return t.track(y,dy=>{
    const dx=grad(x);
    for(let i=0;i<dy.length;i++){
      const a=x.v[i],b=a<threshold?sigmoid(a):Math.tanh(k*(a-threshold));
      dx[i]+=dy[i]*(a<threshold?b*(1+a*(1-b)):k*(1-b*b));
    }
  });
}

// PyTorch stores these matrices in [in,out] order. Apply submatrices
// first, then gather only the needed rows (no wide per-triplet inputs).
function project(t,key,rows,parts){
  const w=t.engine.arrays[key+'.matrix'],bias=t.engine.arrays[key+'.bias']?.data;
  const d=w.shape[1],y=matrix(rows,d,undefined,parts.every(([x])=>x.fixed));
  if(bias)for(let i=0;i<rows;i++)y.v.set(bias,i*d);
  for(const [x,offset,index] of parts){
    const sub={shape:[x.d,d],data:w.data.subarray(offset*d,(offset+x.d)*d)};
    const product=zeros(x.n*d);
    t.engine.mul(x.v,sub,product,true);
    if(index)for(let i=0;i<rows;i++){
      const a=i*d,b=index[i]*d;
      for(let j=0;j<d;j++)y.v[a+j]+=product[b+j];
    }
    else for(let j=0;j<product.length;j++)y.v[j]+=product[j];
  }
  return t.track(y,dy=>{
    for(const [x,offset,index] of parts)if(!x.fixed){
      const sub={shape:[x.d,d],data:w.data.subarray(offset*d,(offset+x.d)*d)};
      const sum=index?zeros(x.n*d):dy;
      if(index)for(let i=0;i<rows;i++){
        const a=i*d,b=index[i]*d;
        for(let j=0;j<d;j++)sum[b+j]+=dy[a+j];
      }
      const dx=zeros(x.v.length);
      t.engine.mul(sum,sub,dx);
      if(!x.g)x.g=dx;
      else for(let i=0;i<dx.length;i++)x.g[i]+=dx[i];
    }
  });
}

function linear(t,x,key){
  return project(t,key,x.n,[[x,0]]);
}

function residual(t,x,update,key){
  const weight=t.engine.tensor(key),y=matrix(x.n,x.d,undefined,x.fixed&&update.fixed);
  for(let i=0;i<x.v.length;i++)y.v[i]=x.v[i]+f(update.v[i]*weight[i%x.d]);
  return t.track(y,dy=>{
    if(!x.fixed){
      const dx=grad(x);
      for(let i=0;i<dy.length;i++)dx[i]+=dy[i];
    }
    if(!update.fixed){
      const du=grad(update);
      for(let i=0;i<dy.length;i++)du[i]+=dy[i]*weight[i%x.d];
    }
  });
}

function reduce(t,x,weight,index,n,norm){
  const {d,v}=x,y=matrix(n,d);
  for(let i=0;i<index.length;i++){
    const a=i*d,b=index[i]*d,w=weight.v[i];
    for(let j=0;j<d;j++)y.v[b+j]+=f(w*v[a+j]);
  }
  for(let i=0;i<y.v.length;i++)y.v[i]/=norm;
  return t.track(y,dy=>{
    const dx=grad(x),dw=grad(weight);
    for(let i=0;i<index.length;i++){
      const a=i*d,b=index[i]*d,w=weight.v[i];
      let sum=0;
      for(let j=0;j<d;j++){
        const g=dy[b+j]/norm;
        dx[a+j]+=g*w;sum+=g*v[a+j];
      }
      dw[i]+=sum;
    }
  });
}

// For each site aggregate direction ⊗ invariant feature. Contract its first
// four channels against all channels; the first four enter both factors.
function symmetry(t,{owner,target,n,h},x,neighbor=false){
  const {d,v}=x,r=zeros(n*3*d),y=matrix(n,4*d);
  for(let i=0;i<owner.length;i++){
    const a=(neighbor?target[i]:i)*d,b=owner[i]*3*d;
    for(let k=0;k<3;k++){
      const c=b+k*d,w=h.v[3*i+k];
      for(let j=0;j<d;j++)r[c+j]+=v[a+j]*w;
    }
  }
  for(let i=0;i<n;i++)for(let k=0;k<4;k++){
    const a=(4*i+k)*d,b=3*i*d;
    for(let j=0;j<d;j++)
      y.v[a+j]=(r[b+k]*r[b+j]+r[b+d+k]*r[b+d+j]+r[b+2*d+k]*r[b+2*d+j])/3;
  }
  return t.track(y,dy=>{
    const dr=zeros(r.length),dh=grad(h),dx=x.fixed?null:grad(x);
    for(let i=0;i<n;i++)for(let k=0;k<4;k++)for(let axis=0;axis<3;axis++){
      const a=(4*i+k)*d,b=(3*i+axis)*d;
      let sum=0;
      for(let j=0;j<d;j++){
        const g=dy[a+j]/3;
        dr[b+j]+=g*r[b+k];sum+=g*r[b+j];
      }
      dr[b+k]+=sum;
    }
    for(let i=0;i<owner.length;i++){
      const a=(neighbor?target[i]:i)*d,b=owner[i]*3*d;
      for(let k=0;k<3;k++){
        const c=b+k*d,w=h.v[3*i+k];
        let sum=0;
        for(let j=0;j<d;j++){
          if(dx)dx[a+j]+=dr[c+j]*w;
          sum+=dr[c+j]*v[a+j];
        }
        dh[3*i+k]+=sum;
      }
    }
  });
}

function layer(t,g,[node,edge,angle],i,{sequential,threshold}){
  const base='layers.'+i+'.',act=x=>activate(t,x,threshold);
  const {owner,target,center,right,left,n,sw,aw}=g;
  const edgeMessage=(x,key)=>act(project(t,base+key,x.n,[
    [node,0,owner],[x,256],[node,128,target]
  ]));
  const edgeSelf=residual(t,edge,edgeMessage(edge,'edge_self_linear'),base+'e_residual.0');
  const smallNode=t.slice(node,0,32),smallEdge=t.slice(sequential?edgeSelf:edge,0,32);
  const angleMessage=(x,key)=>act(project(t,base+key,x.n,[
    [smallNode,32,center],[smallEdge,64,right],[smallEdge,96,left],[x,0]
  ]));
  const newAngle=residual(t,angle,angleMessage(angle,'angle_self_linear'),base+'a_residual.0');
  const angles=angleMessage(sequential?newAngle:angle,'edge_angle_linear1');
  const pooled=reduce(t,angles,aw,left,edge.n,Math.sqrt(angleNorm));
  const newEdge=residual(t,edgeSelf,act(linear(t,pooled,base+'edge_angle_linear2')),base+'e_residual.1');

  // The 3.2 head uses parallel updates. In 3.3 each stage sees the previous
  // stage's new state, including the edge input of both node messages.
  const input=sequential?newEdge:edge;
  const self=act(linear(t,node,base+'node_self_mlp'));
  const sym=act(project(t,base+'node_sym_linear',n,[
    [symmetry(t,g,input),0],[symmetry(t,g,node,true),256]
  ]));
  const msg=reduce(t,edgeMessage(input,'node_edge_linear'),sw,owner,n,edgeNorm);
  let next=residual(t,node,self,base+'n_residual.0');
  next=residual(t,next,sym,base+'n_residual.1');
  next=residual(t,next,msg,base+'n_residual.2');
  return [next,newEdge,newAngle];
}

function embed(t,z,threshold){
  const {tensor,arrays}=t.engine,types=tensor('type_embedding');
  const y=matrix(z.length,128,undefined,true);
  let system;
  if(arrays.chg_embedding){
    // Default charge 0 (lookup shifted by +100) and multiplicity 1.
    const cs=matrix(1,256,undefined,true);
    cs.v.set(tensor('chg_embedding').subarray(12800,12928));
    cs.v.set(tensor('spin_embedding').subarray(128,256),128);
    system=activate(t,linear(t,cs,'mix_cs_mlp'),threshold).v;
  }
  for(let i=0;i<z.length;i++){
    const a=(z[i]-1)*128;
    for(let j=0;j<128;j++)y.v[128*i+j]=types[a+j]+(system?system[j]:0);
  }
  return activate(t,y,threshold);
}

function fit(t,node,threshold){
  const {arrays,tensor}=t.engine,parts=[[node,0]],n=node.n;
  let offset=node.d;
  if(arrays.default_fparam_tensor){
    const defaults=tensor('default_fparam_tensor'),mean=tensor('fparam_avg'),scale=tensor('fparam_inv_std');
    const param=matrix(1,2,undefined,true);
    for(let i=0;i<2;i++)param.v[i]=(defaults[i]-mean[i])*scale[i];
    parts.push([param,offset,new Int32Array(n)]);
    offset+=2;
  }
  if(arrays.case_embd)parts.push([matrix(1,23,tensor('case_embd'),true),offset,new Int32Array(n)]);
  let x=activate(t,project(t,'fit.0',n,parts),threshold);
  for(let i=1;i<3;i++){
    const key='fit.'+i;
    x=residual(t,x,activate(t,linear(t,x,key),threshold),key+'.idt');
  }
  return linear(t,x,'fit.3');
}

export function repflowKernel(engine,z,shell,gradient,progress,config){
  const {layers,threshold}=config,t=new Tape(engine);
  const g=geometry(graph(z.length,shell),config);
  const edge=linear(t,g.radial,'edge_embd');
  let state=[
    embed(t,z,threshold),config.distanceInput?edge:activate(t,edge,threshold),
    linear(t,g.angular,'angle_embd')
  ];
  const width=128*z.length+64*g.edges.length+32*g.left.length;
  const replay=width*layers>1200000;
  const groupSize=width*layers>27000000?4:1;
  for(let i=0;i<layers;i+=groupSize){
    const before=state;
    state=t.block(outer=>{
      let local=before;
      for(let j=i;j<Math.min(i+groupSize,layers);j++){
        const input=local;
        local=outer.block(inner=>layer(inner,g,input,j,config),replay);
      }
      return local;
    },groupSize>1);
    progress?.(.5*Math.min(1,(i+groupSize)/layers));
    t.steps.push(()=>progress?.(.5+.49*(layers-i)/layers));
  }
  const out=fit(t,state[0],threshold),bias=engine.tensor('out_bias');
  const energies=z.map((type,i)=>out.v[i]+bias[type-1]);
  grad(out).fill(1);
  t.backward();
  g.backward(gradient);
  progress?.(1);
  return {energies};
}

export function dpaKernel(engine,z,shell,gradient,progress){
  const sequential=!!engine.arrays.chg_embedding;
  return repflowKernel(engine,z,shell,gradient,progress,{
    layers:sequential?6:24,threshold:3,radialStart:5.3,angularStart:3.5,
    exponential:true,distanceInput:true,sequential,std:0.3
  });
}
