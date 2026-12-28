// Independent inference and Cartesian derivatives for CHGNet 0.3.0 (MPtrj).
// Deng et al., https://doi.org/10.1038/s42256-023-00716-3
// Reference implementation and Modified BSD terms
// https://github.com/CederGroupHub/chgnet/tree/v0.4.2
import {Tape,grad,matrix,sigmoid,zeros} from './potential-tape.mjs';

const width=64, basisSize=31, angleOrder=15, angularScale=Math.fround(1-1e-6);
function fail(zh,english){throw Object.assign(Error(zh),{english});}

// The shared shell contains both orientations of every image pair. Each
// undirected bond owns a single feature vector and one vector derivative.
// Both ends can be the same site in the unit cell. In that case the two
// orientations still participate separately in ordered angles.
function graph(n,shell){
  const bonds=[],src=[],dst=[],bond=[],near=Array.from({length:n},()=>[]);
  let count=0;
  for(let i=0;i<n;i++){
    const edges=shell(i).filter(e=>e.r<6);
    if(!edges.length)fail('CHGNet 需要每个原子在 6 Å 内有近邻，请检查孤立原子和周期边界。',
      'CHGNet requires a neighbor within 6 Å for each site. Check isolated atoms and periodicity.');
    count+=edges.length;
    for(const e of edges){
      const {j,x,y,z,r}=e;
      if(j<i||j===i&&(x||y||z)<0)continue;
      if(bonds.length>=16384)fail('CHGNet 的近邻过多，请缩小结构。','Too many bonds for CHGNet. Use a smaller structure.');
      const k=bonds.length;
      bonds.push({i,e,x:x/r,y:y/r,z:z/r});
      src.push(i,j);dst.push(j,i);bond.push(k,k);
      if(r<3){
        near[i].push({k,sign:1});
        near[j].push({k,sign:-1});
      }
    }
  }
  if(count!==src.length)fail('CHGNet 的周期近邻不成对，请核对晶胞。','Unpaired CHGNet neighbors. Check the cell.');
  const left=[],right=[],center=[],sign=[];
  for(let i=0;i<n;i++){
    const list=near[i];
    if(left.length+list.length*(list.length-1)>49152)
      fail('CHGNet 的键角过多，请缩小结构。','Too many bond angles for CHGNet. Use a smaller structure.');
    for(const a of list)for(const b of list)if(a!==b){
      left.push(a.k);right.push(b.k);center.push(i);sign.push(a.sign*b.sign);
    }
  }
  return {bonds,src,dst,bond,left,right,center,sign};
}

function radial(bonds,frequency,cutoff){
  const values=matrix(bonds.length,basisSize),dr=zeros(values.v.length);
  const norm=Math.sqrt(2/cutoff);
  for(let i=0;i<bonds.length;i++){
    const r=bonds[i].e.r,u=r/cutoff;
    if(u>=1)continue;
    // Envelope polynomial p=8 and its radial derivative.
    const env=1+u**8*(-45+u*(80-36*u)),denv=-360*u**7*(1-u)**2/cutoff;
    for(let j=0;j<basisSize;j++){
      const k=i*basisSize+j,f=frequency[j]/cutoff,s=norm*Math.sin(f*r)/r;
      values.v[k]=env*s;
      dr[k]=denv*s+env*(norm*f*Math.cos(f*r)-s)/r;
    }
  }
  return {values,dr};
}

function geometry(t,g){
  const {bonds,left,right,sign}=g;
  const ag=radial(bonds,t.engine.tensor('bond_basis_expansion.rbf_expansion_ag.frequencies'),6);
  const bg=radial(bonds,t.engine.tensor('bond_basis_expansion.rbf_expansion_bg.frequencies'),3);
  const angles=matrix(left.length,basisSize),cosine=new Float64Array(left.length);
  const frequencies=t.engine.tensor('angle_basis_expansion.fourier_expansion.frequencies');
  const unit=1/Math.sqrt(Math.PI);
  for(let i=0;i<left.length;i++){
    const a=bonds[left[i]],b=bonds[right[i]],offset=i*basisSize;
    const c=cosine[i]=a.x*b.x+a.y*b.y+a.z*b.z;
    const theta=Math.acos(angularScale*sign[i]*c);
    angles.v[offset]=unit*Math.SQRT1_2;
    for(let j=0;j<angleOrder;j++){
      const x=frequencies[j]*theta;
      angles.v[offset+j+1]=unit*Math.sin(x);
      angles.v[offset+j+1+angleOrder]=unit*Math.cos(x);
    }
  }
  function backward(gradient){
    const d=new Float64Array(3*bonds.length);
    for(let i=0;i<bonds.length;i++){
      const a=bonds[i];
      let dr=0;
      for(let j=0;j<basisSize;j++){
        const k=i*basisSize+j;
        dr+=ag.values.g[k]*ag.dr[k];
        if(bg.values.g)dr+=bg.values.g[k]*bg.dr[k];
      }
      d[3*i]=dr*a.x;d[3*i+1]=dr*a.y;d[3*i+2]=dr*a.z;
    }
    for(let i=0;i<left.length;i++){
      let dt=0;
      for(let j=0;j<angleOrder;j++){
        const k=i*basisSize+j+1;
        dt+=frequencies[j]*(angles.g[k]*angles.v[k+angleOrder]-angles.g[k+angleOrder]*angles.v[k]);
      }
      const c=cosine[i],s=sign[i]*angularScale,dc=-s*dt/Math.sqrt(1-(s*c)**2);
      const a=bonds[left[i]],b=bonds[right[i]],p=3*left[i],q=3*right[i];
      // Project the derivative onto the tangent planes of both unit vectors.
      const da=dc/a.e.r,db=dc/b.e.r;
      d[p]+=da*(b.x-c*a.x);d[p+1]+=da*(b.y-c*a.y);d[p+2]+=da*(b.z-c*a.z);
      d[q]+=db*(a.x-c*b.x);d[q+1]+=db*(a.y-c*b.y);d[q+2]+=db*(a.z-c*b.z);
    }
    bonds.forEach(({i,e},k)=>gradient(i,e,d[3*k],d[3*k+1],d[3*k+2]));
  }
  return {ag:ag.values,bg:bg.values,angles,backward};
}

function layerNorm(t,x,name){
  const weight=t.engine.tensor(name+'.weight'),bias=t.engine.tensor(name+'.bias');
  const out=matrix(x.n,width),inv=zeros(x.n),normalized=zeros(x.v.length);
  for(let i=0;i<x.n;i++){
    const p=i*width;
    let mean=0,variance=0;
    for(let j=0;j<width;j++)mean+=x.v[p+j];
    mean/=width;
    for(let j=0;j<width;j++)variance+=(x.v[p+j]-mean)**2;
    inv[i]=1/Math.sqrt(variance/width+1e-5);
    for(let j=0;j<width;j++){
      normalized[p+j]=(x.v[p+j]-mean)*inv[i];
      out.v[p+j]=normalized[p+j]*weight[j]+bias[j];
    }
  }
  return t.track(out,g=>{
    const dx=grad(x);
    for(let i=0;i<x.n;i++){
      const p=i*width;
      let sum=0,dot=0;
      for(let j=0;j<width;j++){
        const v=g[p+j]*weight[j];
        sum+=v;dot+=v*normalized[p+j];
      }
      for(let j=0;j<width;j++)
        dx[p+j]+=inv[i]*(g[p+j]*weight[j]-(sum+dot*normalized[p+j])/width);
    }
  });
}

// Each column contributes a full width row, either from an indexed node
// or from the angle at the same row of the line graph.
function gather(t,columns,start,n){
  const out=matrix(n,width*columns.length);
  for(let i=0;i<n;i++)for(let c=0;c<columns.length;c++){
    const [a,index]=columns[c],p=width*(index?index[start+i]:start+i);
    out.v.set(a.v.subarray(p,p+width),i*out.d+c*width);
  }
  return t.track(out,g=>{
    for(let c=0;c<columns.length;c++){
      const [a,index]=columns[c];
      if(a.fixed)continue;
      const da=grad(a);
      for(let i=0;i<n;i++){
        const p=width*(index?index[start+i]:start+i),q=i*out.d+c*width;
        for(let j=0;j<width;j++)da[p+j]+=g[q+j];
      }
    }
  });
}

function gated(t,input,name,hidden){
  function branch(kind,norm){
    const p=name+'.mlp_'+kind+'.layers.';
    const y=hidden?t.linear(t.silu(t.linear(input,p+'0')),p+'3'):t.linear(input,p+'1');
    return layerNorm(t,y,name+'.bn'+norm);
  }
  const a=branch('core',1),b=branch('gate',2),out=matrix(input.n,width);
  for(let i=0;i<out.v.length;i++)out.v[i]=a.v[i]*sigmoid(a.v[i])*sigmoid(b.v[i]);
  return t.track(out,g=>{
    const da=grad(a),db=grad(b);
    for(let i=0;i<g.length;i++){
      const u=sigmoid(a.v[i]),v=sigmoid(b.v[i]);
      da[i]+=g[i]*u*(1+a.v[i]*(1-u))*v;
      db[i]+=g[i]*out.v[i]*(1-v);
    }
  });
}

// Replay wide projections in small tiles when differentiating large graphs.
// In particular, never materialize an unbounded N_angles × 256 matrix.
function messages(t,columns,name,hidden=true){
  const n=columns[0][1].length,tile=1024,parts=[];
  for(let start=0;start<n;start+=tile){
    const rows=Math.min(tile,n-start);
    const [part]=t.block(q=>[gated(q,gather(q,columns,start,rows),name,hidden)],n>tile);
    parts.push(part);
  }
  if(parts.length===1)return parts[0];
  const out=matrix(n,width);
  parts.forEach((a,i)=>out.v.set(a.v,i*tile*width));
  return t.track(out,g=>parts.forEach((a,i)=>{
    const p=i*tile*width;
    a.g=g.subarray(p,p+a.v.length);
  }));
}

function aggregate(t,msg,count,target,weights,left,right){
  const out=matrix(count,width);
  for(let i=0;i<msg.n;i++){
    const p=target[i]*width,a=left[i]*width,b=right?right[i]*width:0;
    for(let j=0;j<width;j++)
      out.v[p+j]+=msg.v[i*width+j]*weights.v[a+j]*(right?weights.v[b+j]:1);
  }
  return t.track(out,g=>{
    const dm=grad(msg),dw=grad(weights);
    for(let i=0;i<msg.n;i++){
      const p=target[i]*width,a=left[i]*width,b=right?right[i]*width:0;
      for(let j=0;j<width;j++){
        const k=i*width+j,v=g[p+j],u=weights.v[a+j],w=right?weights.v[b+j]:1;
        dm[k]+=v*u*w;
        dw[a+j]+=v*msg.v[k]*w;
        if(right)dw[b+j]+=v*msg.v[k]*u;
      }
    }
  });
}

export function chgnetKernel(engine,z,shell,gradient,progress){
  const t=new Tape(engine),g=graph(z.length,shell),geom=geometry(t,g);
  const {src,dst,bond,left,right,center}=g;
  const embedding=engine.tensor('atom_embedding.embedding.weight');
  let atoms=matrix(z.length,width,undefined,true);
  for(let i=0;i<z.length;i++){
    const p=(z[i]-1)*width;
    atoms.v.set(embedding.subarray(p,p+width),i*width);
  }
  let bonds=t.linear(geom.ag,'bond_embedding');
  let angles=left.length?t.linear(geom.angles,'angle_embedding'):null;
  const wa=t.linear(geom.ag,'bond_weights_ag'),wb=angles?t.linear(geom.bg,'bond_weights_bg'):null;
  let magmoms;
  progress?.(.05);
  for(let layer=0;layer<4;layer++){
    const a='atom_conv_layers.'+layer;
    const m=messages(t,[[atoms,src],[bonds,bond],[atoms,dst]],a+'.twoBody_atom');
    const sum=aggregate(t,m,atoms.n,src,wa,bond);
    atoms=t.add(atoms,t.linear(sum,a+'.mlp_out.layers.1'));
    // Site magnetic moments use the atom features before the final layer.
    if(layer===2)magmoms=Array.from(t.linear(atoms,'site_wise').v,Math.abs);
    if(layer<3&&angles){
      const b='bond_conv_layers.'+layer;
      const update=messages(t,[[bonds,left],[bonds,right],[angles],[atoms,center]],b+'.twoBody_bond');
      const pooled=aggregate(t,update,bonds.n,left,wb,left,right);
      bonds=t.add(bonds,t.linear(pooled,b+'.mlp_out.layers.1'));
      // The third angle update has no path to either readout.
      if(layer<2){
        const delta=messages(t,[[bonds,left],[bonds,right],[angles],[atoms,center]],
          'angle_layers.'+layer+'.twoBody_bond',false);
        angles=t.add(angles,delta);
      }
    }
    progress?.(.15+.1*layer);
  }
  let y=layerNorm(t,atoms,'readout_norm');
  for(const layer of [0,2,4])y=t.silu(t.linear(y,'mlp.layers.'+layer));
  const sites=t.linear(y,'mlp.layers.7'),ref=engine.tensor('composition_model.fc.weight');
  const energies=z.map((number,i)=>sites.v[i]+ref[number-1]);
  // Forces and stresses differentiate the sum over sites, never its mean.
  grad(sites).fill(1);
  t.backward();
  geom.backward(gradient);
  progress?.(1);
  return {energies,magmoms};
}
