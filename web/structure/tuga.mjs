// Tuga-FF v1, conservative graph and line-graph transformer (De Breuck et al.).
// Equations follow https://github.com/ppdebreuck/tuga-ff (MIT), version 0.2.7.
// Distances and their derivatives use Cartesian Å, including images.
import {Tape,grad,matrix,sigmoid,zeros} from './potential-tape.mjs';

const clipped=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function sizeError(){
  throw Object.assign(Error('近邻或夹角太多，请改用更小的晶胞或轻量势。未截断近邻。'),
    {english:'Too many neighbors or triplets. Use a smaller cell or a lightweight potential. No neighbors were truncated.'});
}
// All three checkpoints use unit-width C4 envelopes. Evaluate the smaller tail to
// avoid cancellation near the outer radius and the log-prior threshold.
function cutoff(r,rc){
  const x=clipped(r-rc+1,0,1),t=Math.min(x,1-x);
  const tail=t**5*(126+t*(-420+t*(540+t*(-315+70*t))));
  return [x<.5?1-tail:tail,-630*(x*(1-x))**4];
}
function geometry(w,z,shell,warnings){
  const rc=w('element_bond_cutoffs'),tc=w('element_triplet_cutoffs');
  const edges=[],src=[],dst=[],left=[],right=[];
  for(let i=0;i<z.length;i++){
    const legs=[],start=edges.length;
    for(const e of shell(i)){
      const radius=.5*(rc[z[i]]+rc[z[e.j]]);
      if(e.r>radius)continue;
      const [s,ds]=cutoff(e.r,radius),[leg,dl]=cutoff(e.r,tc[z[i]]);
      if(e.r<=tc[z[i]])legs.push(edges.length);
      edges.push({...e,i,s,ds,leg,dl,dx:0,dy:0,dz:0,dr:0});
      src.push(i);
      dst.push(e.j);
    }
    if(start===edges.length)warnings.add('isolated');
    if(edges.length-start>150||legs.length>50)sizeError();
    for(const a of legs)for(const b of legs)if(a!==b){left.push(a);right.push(b);}
    // Estimate activation memory before allocating wide projection matrices.
    if(4*edges.length+left.length+2*z.length>7600)sizeError();
  }
  const count=edges.length,num=left.length;
  const bond=matrix(count,1),legPair=matrix(num,1);
  const radial=matrix(count,64),angular=matrix(num,96);
  const freq=w('edge_rbf.freq'),scale=w('edge_rbf.norm')[0];
  const center=w('angle_rbf.offset'),sigma2=w('angle_rbf.sigma2');
  const cosine=new Float64Array(num);
  for(let row=0;row<count;row++){
    const {r,s}=edges[row];
    bond.v[row]=s;
    for(let j=0;j<64;j++)radial.v[row*64+j]=scale*Math.sin(freq[j]*r)/r;
  }
  for(let row=0;row<num;row++){
    const a=edges[left[row]],b=edges[right[row]];
    legPair.v[row]=a.leg*b.leg;
    const cos=cosine[row]=clipped((a.x*b.x+a.y*b.y+a.z*b.z)/(a.r*b.r),-1,1);
    for(let j=0;j<96;j++){
      const d=cos-center[j];
      angular.v[row*96+j]=Math.exp(-.5*d*d/sigma2[j]);
    }
  }
  function backward(gradient){
    const ga=grad(angular),gb=grad(bond),gp=grad(legPair),gr=grad(radial);
    for(let row=0;row<num;row++){
      const a=edges[left[row]],b=edges[right[row]],cos=cosine[row];
      a.dr+=gp[row]*a.dl*b.leg;
      b.dr+=gp[row]*b.dl*a.leg;
      let dc=0;
      for(let j=0;j<96;j++){
        const k=row*96+j;
        dc+=ga[k]*angular.v[k]*(center[j]-cos)/sigma2[j];
      }
      const coeff=dc/(a.r*b.r);
      a.dx+=b.x*coeff;a.dy+=b.y*coeff;a.dz+=b.z*coeff;a.dr-=dc*cos/a.r;
      b.dx+=a.x*coeff;b.dy+=a.y*coeff;b.dz+=a.z*coeff;b.dr-=dc*cos/b.r;
    }
    for(let row=0;row<count;row++){
      const e=edges[row],{r}=e;
      let dr=e.dr+gb[row]*e.ds;
      for(let j=0;j<64;j++){
        const k=row*64+j;
        dr+=gr[k]*(scale*freq[j]*Math.cos(freq[j]*r)-radial.v[k])/r;
      }
      gradient(e.i,e,e.dx+dr*e.x/r,e.dy+dr*e.y/r,e.dz+dr*e.z/r);
    }
  }
  return {atom:{src,dst,support:bond,basis:radial},line:{src:left,dst:right,support:legPair,basis:angular},backward};
}

function atoms(t,z){
  const w=t.engine.tensor,phys=w('atom_embedding.phys_features'),emb=w('atom_embedding.learned_embedding.weight');
  const input=matrix(z.length,226);
  input.fixed=true;
  for(let i=0;i<z.length;i++){
    const id=z[i];
    input.v.set(phys.subarray(id*98,id*98+98),i*226);
    input.v.set(emb.subarray(id*128,id*128+128),i*226+98);
  }
  const out=mlp(t,input,'atom_embedding.proj',3);
  const scale=w('atom_embedding.norm.weight'),bias=w('atom_embedding.norm.bias');
  for(let i=0;i<out.n;i++){
    const row=out.v.subarray(i*512,i*512+512);
    let mu=0,variance=0;
    for(let j=0;j<512;j++)mu+=row[j];
    mu/=512;
    for(let j=0;j<512;j++)variance+=(row[j]-mu)**2;
    const inv=1/Math.sqrt(variance/512+1e-5);
    for(let j=0;j<512;j++)row[j]=(row[j]-mu)*inv*scale[j]+bias[j];
  }
  return out;
}
function mlp(t,a,name,layers=2){
  let y=t.linear(a,name+'.0');
  for(let l=1;l<layers;l++)y=t.linear(t.silu(y),name+'.'+(l*2));
  return y;
}
// Row-wise support times optional vector scale and sigmoid message gate.
function modulate(t,x,s,scale=null,gate=null){
  const {n,d,v}=x,out=matrix(n,d);
  for(let i=0;i<n;i++){
    const f=s.v[i]*(gate?2*sigmoid(gate.v[i]):1);
    for(let j=0;j<d;j++)out.v[i*d+j]=f*v[i*d+j]*(scale?scale[j]:1);
  }
  return t.track(out,g=>{
    const dx=grad(x),ds=grad(s),dg=gate&&grad(gate);
    for(let i=0;i<n;i++){
      const h=gate?sigmoid(gate.v[i]):.5,f=2*h*s.v[i];
      let sum=0;
      for(let j=0;j<d;j++){
        const k=i*d+j,a=g[k]*(scale?scale[j]:1);
        dx[k]+=f*a;
        sum+=v[k]*a;
      }
      ds[i]+=2*h*sum;
      if(gate)dg[i]+=sum*f*(1-h);
    }
  });
}
function pair(t,x,{src,dst},product){
  const {v,d}=x,out=matrix(src.length,d);
  out.fixed=x.fixed;
  for(let i=0;i<src.length;i++){
    const a=src[i]*d,b=dst[i]*d;
    for(let j=0;j<d;j++)out.v[i*d+j]=product?v[a+j]*v[b+j]:(v[a+j]+v[b+j])*Math.SQRT1_2;
  }
  return t.track(out,g=>{
    const dx=grad(x);
    for(let i=0;i<src.length;i++){
      const a=src[i]*d,b=dst[i]*d;
      for(let j=0;j<d;j++){
        const p=g[i*d+j];
        dx[a+j]+=p*(product?v[b+j]:Math.SQRT1_2);
        dx[b+j]+=p*(product?v[a+j]:Math.SQRT1_2);
      }
    }
  });
}
function adapt(t,x,target,pairs,p,norm){
  const u=p+'update.',lin=(a,name)=>t.linear(a,u+name);
  const s=lin(t.silu(lin(t.norm(x,u+'source_norm'),'source_in')),'source_out');
  const projection=lin(t.norm(target,u+'target_norm'),'target_proj');
  const fused=t.add(lin(projection,'target_gate'),lin(pair(t,s,pairs,false),'sum_gate'),
    lin(pair(t,s,pairs,true),'product_gate'));
  const context=t.norm(lin(t.silu(fused,true),'context_out'),u+'context_norm');
  const msg=modulate(t,lin(context,'message_out'),pairs.support,t.engine.tensor(p+'scale'),lin(context,'message_gate'));
  return t.norm(t.add(target,msg),p+norm);
}

// Eight 64-channel heads. Normalize separately at each destination. The
// smooth support appears both as a log prior and on the value path.
function attention(t,qkv,condition,gate,bias,{src,dst,support}){
  const n=qkv.n,m=src.length,out=matrix(n,512),q=qkv.v,c=condition.v;
  const alpha=zeros(m*8),sem=zeros(m*8),top=zeros(n*8).fill(-Infinity),den=zeros(n*8);
  for(let i=0;i<m;i++){
    if(!support.v[i])continue;
    const prior=Math.log(Math.max(1e-12,support.v[i]));
    const vo=i*2048;
    // Linear adjoints do not read the output; keep just tanh(gamma).
    for(let j=vo+512;j<vo+1536;j++)c[j]=Math.tanh(c[j]);
    for(let h=0;h<8;h++){
      const a=dst[i]*1536+h*64,b=src[i]*1536+h*64+512,r=vo+h*64;
      let dot=0;
      for(let j=0;j<64;j++)dot+=q[a+j]*(q[b+j]*(1+c[r+1024+j])+c[r+1536+j]);
      const k=i*8+h,target=dst[i]*8+h;
      sem[k]=dot/8;
      alpha[k]=sem[k]*sigmoid(gate.v[k])+bias.v[k]+prior;
      top[target]=Math.max(top[target],alpha[k]);
    }
  }
  for(let i=0;i<m;i++)if(support.v[i]){
    for(let h=0;h<8;h++){
      const k=i*8+h,target=dst[i]*8+h;
      alpha[k]=Math.exp(alpha[k]-top[target]);
      den[target]+=alpha[k];
    }
  }
  for(let i=0;i<m;i++)if(support.v[i]){
    for(let h=0;h<8;h++){
      const k=i*8+h,a=dst[i]*512+h*64,b=src[i]*1536+h*64+1024,r=i*2048+h*64;
      alpha[k]/=den[dst[i]*8+h];
      const p=alpha[k]*support.v[i];
      for(let j=0;j<64;j++)out.v[a+j]+=p*(q[b+j]+c[r+j])*(1+c[r+512+j]);
    }
  }
  return t.track(out,g=>{
    const dq=grad(qkv),dc=grad(condition),dg=grad(gate),db=grad(bias),ds=grad(support);
    const avg=zeros(n*8);
    for(let i=0;i<n*8;i++){
      let sum=0;
      for(let j=64*i;j<64*i+64;j++)sum+=g[j]*out.v[j];
      avg[i]=sum;
    }
    for(let i=0;i<m;i++){
      const s=support.v[i];
      if(!s)continue;
      for(let h=0;h<8;h++){
        const k=i*8+h,a=dst[i]*512+h*64,b=src[i]*1536+h*64,r=i*2048+h*64;
        const p=alpha[k]*s,Q=dst[i]*1536+h*64;
        let dv=0;
        for(let j=0;j<64;j++){
          const v=q[b+1024+j]+c[r+j],gamma=c[r+512+j],di=g[a+j]*p;
          dv+=g[a+j]*v*(1+gamma);
          dq[b+1024+j]+=di*(1+gamma);
          dc[r+j]+=di*(1+gamma);
          dc[r+512+j]+=di*v*(1-gamma*gamma);
        }
        const dl=alpha[k]*(dv*s-avg[dst[i]*8+h]),factor=sigmoid(gate.v[k]),u=dl*factor/8;
        ds[i]+=alpha[k]*dv+(s>=1e-12?dl/s:0);
        dg[k]+=dl*sem[k]*factor*(1-factor);
        db[k]+=dl;
        for(let j=0;j<64;j++){
          const gamma=c[r+1024+j],key=q[b+512+j],dk=u*q[Q+j];
          dq[Q+j]+=u*(key*(1+gamma)+c[r+1536+j]);
          dq[b+512+j]+=dk*(1+gamma);
          dc[r+1024+j]+=dk*key*(1-gamma*gamma);
          dc[r+1536+j]+=dk;
        }
      }
    }
  });
}
function transform(t,x,context,pairs,p){
  const lin=(a,name)=>t.linear(a,p+name);
  const qkv=lin(t.norm(x,p+'norm1'),'qkv_proj');
  const condition=lin(context,'edge_condition_proj');
  const hidden=t.silu(lin(pairs.basis,'radial_hidden_proj'));
  const gate=lin(t.slice(hidden,0,256),'radial_gate_out');
  const bias=lin(t.slice(hidden,256,256),'radial_bias_out');
  const y=t.add(x,lin(attention(t,qkv,condition,gate,bias,pairs),'out_proj'));
  const ff=lin(t.norm(y,p+'norm2'),'ffn.w13');
  return t.add(y,lin(t.silu(ff,true),'ffn.w2'));
}

export function tugaKernel(engine,z,shell,gradient,progress,warnings){
  const w=engine.tensor,{atom,line,backward}=geometry(w,z,shell,warnings);
  const t=new Tape(engine),checkpoints=4*atom.src.length+line.src.length+2*z.length>900;
  const x=atoms(t,z),e=mlp(t,modulate(t,atom.basis,atom.support),'edge_embedding');
  const a=mlp(t,line.basis,'angle_embedding');
  let state=[x,e,a];
  for(let i=0;i<4;i++){
    const [nodes,edges,angles]=state,p='encoder.layers.'+i+'.';
    state=t.block(block=>{
      const bonds=adapt(block,nodes,edges,atom,p+'node_to_edge_adapter.','edge_norm');
      const triplets=adapt(block,bonds,angles,line,p+'angle_update.','angle_norm');
      const next=transform(block,bonds,triplets,line,p+'line_graph_conv.');
      return [transform(block,nodes,next,atom,p+'atom_graph_conv.'),next,triplets];
    },checkpoints);
    progress((i+1)/10);
    t.steps.push(()=>progress((8-i)/10));
  }
  const head=mlp(t,state[0],'energy_head.node_energy_mlp',3);
  const shift=w('energy_head.species_shift.weight');
  const energies=z.map((id,i)=>head.v[i]+shift[id]);
  grad(head).fill(1);
  t.backward();
  backward(gradient);
  progress(1);
  return {energies,energy:energies.reduce((sum,e)=>sum+e,0)};
}
