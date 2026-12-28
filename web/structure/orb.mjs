// Conservative Orb-v3 MPA / OMat and OrbMol. Independent forward and
// derivative calculations for the fixed graphs in orb-models 0.5.5.
// https://github.com/orbital-materials/orb-models (Apache-2.0).
import {Tape,grad,matrix,sigmoid,zeros} from './potential-tape.mjs';

// Component-normalized real spherical harmonics in the checkpoint order.
// Polynomial terms store coefficient and exponents of x,y,z. Differentiate
// on the unit sphere by projecting the Cartesian derivative in geometry().
const q=Math.sqrt;
const polynomials=[
  [[1,0,0,0]],[[q(3),1,0,0]],[[q(3),0,1,0]],[[q(3),0,0,1]],
  [[q(15),1,0,1]],[[q(15),1,1,0]],
  [[q(5),0,2,0],[-q(5)/2,2,0,0],[-q(5)/2,0,0,2]],
  [[q(15),0,1,1]],[[q(15)/2,0,0,2],[-q(15)/2,2,0,0]],
  [[3*q(35/8),1,0,2],[-q(35/8),3,0,0]],[[q(105),1,1,1]],
  [[4*q(21/8),1,2,0],[-q(21/8),3,0,0],[-q(21/8),1,0,2]],
  [[q(7),0,3,0],[-3*q(7)/2,2,1,0],[-3*q(7)/2,0,1,2]],
  [[4*q(21/8),0,2,1],[-q(21/8),2,0,1],[-q(21/8),0,0,3]],
  [[q(105)/2,0,1,2],[-q(105)/2,2,1,0]],
  [[q(35/8),0,0,3],[-3*q(35/8),2,0,1]]
];
function harmonics(x,y,z){
  const powers=a=>[1,a,a*a,a*a*a],xx=powers(x),yy=powers(y),zz=powers(z);
  const values=new Float64Array(64);
  polynomials.forEach((terms,l)=>{
    for(const [c,i,j,k] of terms){
      values[l]+=c*xx[i]*yy[j]*zz[k];
      if(i)values[16+l]+=i*c*xx[i-1]*yy[j]*zz[k];
      if(j)values[32+l]+=j*c*xx[i]*yy[j-1]*zz[k];
      if(k)values[48+l]+=k*c*xx[i]*yy[j]*zz[k-1];
    }
  });
  return values;
}
const strengths=[.1818,.5099,.2802,.02817],exponents=[3.2,.9423,.4028,.2016];
function repulsion(r,zi,zj,radii,n){
  // This specific release uses the one-hot index + 1 in its ZBL branch
  // and a mean over sites after summing directed pairs at half weight.
  const a=zi+1,b=zj+1,R=radii[a]+radii[b],u=r/R;
  if(r>=R)return [0,0];
  const inv=(a**.3+b**.3)/(.4543*.529);
  let phi=0,dphi=0;
  for(let l=0;l<4;l++){
    const k=exponents[l]*inv,f=strengths[l]*Math.exp(-r*k);
    phi+=f;dphi-=f*k;
  }
  const env=1+u**6*(-28+u*(48-21*u)),denv=-168*u**5*(1-u)**2/R;
  const c=.5*14.3996*a*b/(r*n);
  return [c*phi*env,c*((dphi-phi/r)*env+phi*denv)];
}
function geometry(w,z,shell,warnings){
  const bonds=[],src=[],dst=[],n=z.length;
  for(let i=0;i<n;i++){
    const start=bonds.length;
    const near=shell(i).filter(b=>b.r<6);
    // The pretrained configuration uses up to 120 nearest neighbors. Avoid
    // cutting a degenerate shell in an arbitrary, ordering-dependent way.
    if(near.length>120){
      near.sort((a,b)=>a.r-b.r);
      if(near[120].r-near[119].r<1e-5)throw Object.assign(Error('第 120 个近邻处存在等距原子，Orb 无法唯一选择。请换势。'),
        {english:'Ambiguous tie at the 120th neighbor. Choose a different potential.'});
      near.length=120;warnings.add('orb_limit');
    }
    for(const bond of near){
      src.push(i);dst.push(bond.j);bonds.push(bond);
    }
    if(start===bonds.length)warnings.add('isolated');
    if(bonds.length+n>3000)throw Object.assign(
      Error('当前晶胞近邻过多。请换成更小的晶胞或轻量势。'),
      {english:'Too many neighbors. Choose a smaller cell or lightweight model.'});
  }
  const m=bonds.length,cut=matrix(m,1),features=matrix(m,128),harm=[],dr=new Float64Array(m);
  const k=w('rbf_transform.bessel_weights'),pre=w('rbf_transform.prefactor')[0],radii=w('zbl.radii');
  let energy=0;
  bonds.forEach(({r,x,y,z:v},i)=>{
    const u=r/6;
    cut.v[i]=1+u**4*(-15+u*(24-10*u));
    const h=harm[i]=harmonics(x/r,y/r,v/r);
    const [p,d]=repulsion(r,z[src[i]],z[dst[i]],radii,n);
    energy+=p;dr[i]=d;
    for(let j=0;j<8;j++){
      const b=cut.v[i]*pre*Math.sin(k[j]*r)/r;
      for(let l=0;l<16;l++)features.v[i*128+j*16+l]=b*h[l];
    }
  });
  function backward(gradient){
    bonds.forEach((edge,i)=>{
      const {r}=edge,x=edge.x/r,y=edge.y/r,v=edge.z/r,h=harm[i],u=r/6;
      let gx=0,gy=0,gz=0,gcut=cut.g?.[i]??0,gr=dr[i];
      for(let j=0;j<8;j++){
        const b=pre*Math.sin(k[j]*r)/r,db=(pre*k[j]*Math.cos(k[j]*r)-b)/r;
        let gb=0;
        for(let l=0;l<16;l++){
          const g=features.g[i*128+j*16+l],a=g*cut.v[i]*b;
          gb+=g*h[l];gx+=a*h[16+l];gy+=a*h[32+l];gz+=a*h[48+l];
        }
        gcut+=gb*b;gr+=gb*cut.v[i]*db;
      }
      gr+=gcut*(-10*u**3*(1-u)**2)-(gx*x+gy*y+gz*v)/r;
      gradient(src[i],edge,gx/r+gr*x,gy/r+gr*y,gz/r+gr*v);
    });
  }
  return {features,cut,src,dst,energy,backward};
}

const D=256;
// Concatenate aligned rows or gather their values from edge endpoints.
function triple(t,a,b,c,s=null,d=null){
  const out=matrix(a.n,D*3),paths=[[a,null],[b,s],[c,d]];
  for(const [slot,[input,indices]] of paths.entries()){
    for(let i=0;i<a.n;i++){
      const base=(indices?indices[i]:i)*D;
      out.v.set(input.v.subarray(base,base+D),(i*3+slot)*D);
    }
  }
  return t.track(out,g=>{
    for(const [slot,[input,indices]] of paths.entries()){
      if(input.fixed)continue;
      const sum=grad(input);
      for(let i=0;i<a.n;i++){
        const base=(indices?indices[i]:i)*D,o=(i*3+slot)*D;
        for(let j=0;j<D;j++)sum[base+j]+=g[o+j];
      }
    }
  });
}
function sumEdges(t,n,e,gate,cut,indices){
  const out=matrix(n,D),att=zeros(e.n);
  for(let i=0;i<e.n;i++){
    const f=att[i]=sigmoid(gate.v[i]),a=f*cut.v[i];
    const dest=indices[i]*D,base=i*D;
    for(let j=0;j<D;j++)out.v[dest+j]+=a*e.v[base+j];
  }
  return t.track(out,g=>{
    const dg=grad(gate),dc=grad(cut),de=grad(e);
    for(let i=0;i<e.n;i++){
      const dest=indices[i]*D,base=i*D,a=att[i]*cut.v[i];
      let ds=0;
      for(let j=0;j<D;j++){
        ds+=g[dest+j]*e.v[base+j];
        de[base+j]+=a*g[dest+j];
      }
      dg[i]+=ds*a*(1-att[i]);dc[i]+=ds*att[i];
    }
  });
}
function mlp(t,x,p){
  const prefix=p+'.mlp.NN-';
  const h=t.silu(t.linear(x,prefix+'0')),y=t.silu(t.linear(h,prefix+'1'));
  return t.norm(t.linear(y,prefix+'2'),p+'.layer_norm',2**-23);
}
function condition(w,n,charge,spin){
  const cond=matrix(n,D,zeros(n*D),true);
  const fill=(offset,value,key)=>{
    const weights=w('conditioner.'+key+'_embedding.W');
    for(let i=0;i<64;i++){
      const phase=Math.fround(Math.fround(2*Math.PI*value)*weights[i]);
      cond.v[offset+i]=Math.sin(phase);cond.v[offset+64+i]=Math.cos(phase);
    }
  };
  fill(0,charge,'charge');fill(128,spin,'spin');
  for(let i=1;i<n;i++)cond.v.copyWithin(i*D,0,D);
  return cond;
}
function interaction(t,x,e,g,cond,p){
  if(cond)x=t.add(x,t.linear(cond,p+'_cond_node_proj'));
  const {src,dst,cut}=g;
  const h=mlp(t,triple(t,e,x,x,src,dst),p+'_edge_mlp');
  const sent=sumEdges(t,x.n,h,t.linear(e,p+'_send_attn'),cut,src);
  const received=sumEdges(t,x.n,h,t.linear(e,p+'_receive_attn'),cut,dst);
  const nodes=mlp(t,triple(t,x,received,sent),p+'_node_mlp');
  return [t.add(x,nodes),t.add(e,h)];
}
function pool(t,x){
  const row=matrix(1,D);
  for(let i=0;i<x.v.length;i++)row.v[i%D]+=x.v[i];
  for(let j=0;j<D;j++)row.v[j]/=x.n;
  return t.track(row,g=>{
    const dx=grad(x);
    for(let i=0;i<dx.length;i++)dx[i]+=g[i%D]/x.n;
  });
}

export function orbKernel(engine,z,shell,gradient,progress,warnings,{charge=0,multiplicity=1}={}){
  const w=engine.tensor,t=new Tape(engine),n=z.length,g=geometry(w,z,shell,warnings);
  const h=matrix(n,D,zeros(n*D),true),emb=w('atom_emb.embeddings.weight');
  for(let i=0;i<n;i++)h.v.set(emb.subarray(z[i]*D,(z[i]+1)*D),i*D);
  const cond=engine.arrays['conditioner.spin_embedding.W']?condition(w,n,charge,multiplicity):null;
  let state=[mlp(t,h,'_encoder._node_fn'),mlp(t,g.features,'_encoder._edge_fn')];
  for(let i=0;i<5;i++){
    const [x,e]=state;
    state=t.block(b=>interaction(b,x,e,g,cond,'gnn_stacks.'+i+'.'),e.n+n>650);
    progress((i+1)/12);t.steps.push(()=>progress((11-i)/12));
  }
  const pooled=pool(t,state[0]);
  const out=t.linear(t.silu(t.linear(pooled,'heads.energy.mlp.NN-0')),'heads.energy.mlp.NN-1');
  const scale=Math.sqrt(w('heads.energy.normalizer.bn.running_var')[0]),mean=w('heads.energy.normalizer.bn.running_mean')[0];
  const ref=w('heads.energy.reference.linear.weight');
  const energy=n*(out.v[0]*scale+mean)+z.reduce((a,v)=>a+ref[v],0)+g.energy;
  grad(out)[0]=n*scale;
  t.backward();
  g.backward(gradient);
  progress(1);
  // The nonlinear energy head applies to the pooled graph. It does not
  // define separate site energies to color or write to an XYZ column.
  return {energy,energies:null};
}
