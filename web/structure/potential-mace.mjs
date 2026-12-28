// ScaleShiftMACE inference for the four pinned two-interaction checkpoints.
// Use component-major features [real spherical component, 128 channels].
// All coordinate derivatives below refer to the directed displacement j-i.
import {maceIndex,maceOffsets} from './potential-mace-index.mjs';
import {readModelFile} from './potential-files.mjs';

const C=128, Z=89, F=Float64Array, gain=1.679176792398942;
const dimensions=[1,3,5,7], degree=[0,1,1,1,2,2,2,2,2,3,3,3,3,3,3,3];
const prefix=(l,d)=>'products.'+l+'.symmetric_contractions.contractions.'+d+'.';
function invalid(){throw Error('Unsupported MACE checkpoint layout');}

// The scalar U3 angular tensor already contains normalized three-j symbols.
// Reuse those same real-basis coefficients in the harmonics and the rank-1
// tensor products. This avoids a convention-dependent table of Wigner signs.
function angularBasis(u){
  function symbols(b,l,path){
    const terms=[];
    let norm=0;
    for(let a=1;a<=3;a++)for(let j=b*b;j<(b+1)**2;j++)for(let k=l*l;k<(l+1)**2;k++){
      const t=u[((a*16+j)*16+k)*23+path];
      norm+=t*t;
      if(t)terms.push({a,j,k,t});
    }
    if(Math.abs(norm-1)>1e-10)invalid();
    return terms;
  }
  const up2=symbols(1,2,11),up3=symbols(2,3,18);
  const harmonics=[];
  for(const {a,j,k,t} of [...up2,...up3]){
    const l=degree[k];
    harmonics.push({a,j,k,f:t*(2*l+1)/Math.sqrt(3*l)});
  }
  return {harmonics,up2,up3,down1:symbols(2,1,6),down2:symbols(3,2,12)};
}
function direction(h,{x,y,z,r}){
  const ylm=new F(16);
  ylm[0]=1;
  ylm[1]=Math.sqrt(3)*x/r;
  ylm[2]=Math.sqrt(3)*y/r;
  ylm[3]=Math.sqrt(3)*z/r;
  for(const {a,j,k,f} of h)ylm[k]+=f*ylm[a]*ylm[j];
  return ylm;
}
function project(h,ylm,g,dr,i,edge,gradient){
  for(let n=h.length-1;n>=0;n--){
    const {a,j,k,f}=h[n];
    g[a]+=g[k]*f*ylm[j];
    g[j]+=g[k]*f*ylm[a];
  }
  const {x,y,z,r}=edge,scale=Math.sqrt(3)/r;
  const normal=(dr-scale*(x*g[1]+y*g[2]+z*g[3])/r)/r;
  gradient(i,edge,scale*g[1]+normal*x,scale*g[2]+normal*y,scale*g[3]+normal*z);
}

// Paths in the fitted tensor-product order. Slots of a given degree share
// one linear projection and normalize by its total input multiplicity.
function paths(basis,vector){
  const slots=[],terms=[];
  let rows=0;
  function add(l,couplings){
    const path=slots.length;
    slots.push({l,start:rows*C,weight:path*C*C});
    for(const {a,j,k,t} of couplings)terms.push({
      source:C*a,harmonic:j,target:C*(rows+k-l*l),radial:C*path,f:t*Math.sqrt(dimensions[l])
    });
    rows+=dimensions[l];
  }
  for(let l=0;l<=3;l++){
    add(l,Array.from({length:dimensions[l]},(_,i)=>({a:0,j:l*l+i,k:l*l+i,t:1/Math.sqrt(dimensions[l])})));
    if(!vector)continue;
    if(l===0)add(0,[1,2,3].map(a=>({a,j:a,k:0,t:1/Math.sqrt(3)})));
    if(l===1){
      add(1,[1,2,3].map(a=>({a,j:0,k:a,t:1/Math.sqrt(3)})));
      add(1,basis.down1);
    }
    if(l===2){add(2,basis.up2);add(2,basis.down2);}
    if(l===3)add(3,basis.up3);
  }
  for(const slot of slots)slot.scale=1/Math.sqrt(C*slots.filter(s=>s.l===slot.l).length);
  return {slots,terms,size:C*rows};
}

// Group the sparse correlation tensors by monomial. Permuting equal input
// factors leaves their product unchanged, including in the reverse pass.
function contraction(table,l,d){
  const groups=new Map(),out=dimensions[d],name=prefix(l,d);
  for(let order=1;order<=3;order++){
    const count=(d?[1,6,51]:[1,4,23])[order-1],width=16**order;
    const u=table(prefix(0,d)+'U_matrix_'+order,out*width*count);
    const w=table(name+(order===3?'weights_max':'weights.'+(2-order)),Z*count*C);
    for(let p=0;p<u.length;p++){
      if(!u[p])continue;
      const row=Math.floor(p/count),dst=d*d+Math.floor(row/width);
      const indices=Array.from({length:order},(_,i)=>(row>>(i*4))&15).sort((a,b)=>a-b);
      const key=[dst,...indices].join(',');
      if(!groups.has(key))groups.set(key,{dst:C*dst,indices:indices.map(v=>C*v),parts:[]});
      groups.get(key).parts.push({w,count,channel:p%count,t:u[p]});
    }
  }
  return Array.from(groups.values());
}
function specialize(groups,z){
  return groups.map(({dst,indices,parts})=>{
    const coeff=new F(C);
    for(const {w,count,channel,t} of parts){
      const pos=(z*count+channel)*C;
      for(let c=0;c<C;c++)coeff[c]+=t*w[pos+c];
    }
    const [a,b,c]=indices;
    return {dst,a,b,c,coeff};
  });
}
function product(terms,x,width,g){
  const out=new F(g?x.length:width);
  for(const {dst,a,b,c,coeff} of terms){
    for(let k=0;k<C;k++){
      const u=x[a+k],v=b===undefined?1:x[b+k],w=c===undefined?1:x[c+k];
      if(!g)out[dst+k]+=coeff[k]*u*v*w;
      else{
        const factor=coeff[k]*g[dst+k];
        out[a+k]+=factor*v*w;
        if(b!==undefined)out[b+k]+=factor*u*w;
        if(c!==undefined)out[c+k]+=factor*u*v;
      }
    }
  }
  return out;
}

function decode(raw,id){
  const index=Object.keys(maceIndex).indexOf(id),density=id!=='macemp';
  if(index<0||raw.byteLength!==maceIndex[id].bytes)invalid();
  function table(name,count=1){
    const offset=maceOffsets[name]?.[index];
    if(!Number.isInteger(offset)||offset<0||offset%8||offset+count*8>raw.byteLength)invalid();
    return new F(raw,offset,count);
  }
  const basis=angularBasis(table(prefix(0,0)+'U_matrix_3',4096*23));
  const vector=id==='macempa'||id==='macematpes';
  const layers=[0,1].map(l=>{
    const name='interactions.'+l+'.',selector=!l&&density;
    const path=paths(basis,!!l&&vector),width=C*path.slots.length;
    const groups=contraction(table,l,0);
    if(vector&&!l)groups.push(...contraction(table,l,1));
    return {
      path,groups,selector,
      up:table(name+'linear_up.weight',C*C*(l&&vector?2:1)),
      skip:table(name+'skip_tp.weight',Z*C*C*(selector?4:1)),
      project:table(name+'linear.weight',C*width),
      radial:[10*64,64*64,64*64,64*width].map((size,k)=>table(name+'conv_tp_weights.layer'+k+'.weight',size)),
      density:density?table(name+'density_fn.layer0.weight',10):null,
      linear:table('products.'+l+'.linear.weight',C*C*(!l&&vector?2:1))
    };
  });
  const transform='radial_embedding.distance_transform.',repulse='pair_repulsion_fn.';
  return {
    layers,harmonics:basis.harmonics,
    embedding:table('node_embedding.linear.weight',Z*C),base:table('atomic_energies_fn.atomic_energies',Z),
    bessel:table('radial_embedding.bessel_fn.bessel_weights',10),prefactor:table('radial_embedding.bessel_fn.prefactor')[0],
    transform:density?{p:table(transform+'p')[0],q:table(transform+'q')[0],a:table(transform+'a')[0],
      radii:table(transform+'covalent_radii',119),c:table(repulse+'c',4),
      exponent:table(repulse+'a_exp')[0],length:.529*table(repulse+'a_prefactor')[0]}:null,
    // MP's legacy Python scalar is an IEEE-754 big-endian double.
    norm:density?1:new DataView(raw).getFloat64(71047,false),
    direct:table('readouts.0.linear.weight',C),hidden:table('readouts.1.linear_1.weight',C*16),
    output:table('readouts.1.linear_2.weight',16),scale:table('scale_shift.scale')[0],shift:table('scale_shift.shift')[0]
  };
}
let slot;
export async function loadMace(id,progress){
  if(!Object.hasOwn(maceIndex,id))invalid();
  if(slot?.id!==id){
    const pending=readModelFile(id).then(raw=>decode(raw,id));
    slot={id,pending};
    pending.catch(()=>{if(slot?.pending===pending)slot=null;});
  }
  const model=await slot.pending;
  progress?.(1);
  return model;
}

function envelope(r,max){
  if(r>=max)return [0,0];
  const x=r/max;
  return [1-x**5*(21-x*(35-15*x)),-105*x**4*(1-x)**2/max];
}
// Ten Bessel features with a fifth-order envelope. The density models use
// an Agnesi-transformed argument but both cutoff radii use the true distance.
function radialInput(model,r,zi,zj){
  let s=r,ds=1,pair=0,dPair=0;
  if(model.transform){
    const {p,q,a,radii,c,exponent,length}=model.transform;
    const radius=radii[zi]+radii[zj],v=2*r/radius,h=v**(q-p);
    s=1/(1+a*v**q/(1+h));
    ds=-s*(1-s)*(q+p*h)/((1+h)*r);
    if(r<radius){
      const inv=(zi**exponent+zj**exponent)/length;
      let phi=0,slope=0;
      const decay=[3.2,.9423,.4028,.2016];
      for(let i=0;i<4;i++){
        const alpha=decay[i]*inv,part=c[i]*Math.exp(-alpha*r);
        phi+=part;slope-=alpha*part;
      }
      // One half of each ZBL pair is assigned to each endpoint.
      const [f,df]=envelope(r,radius),scale=.5*14.3996*zi*zj/r;
      pair=scale*f*phi;
      dPair=scale*(f*(slope-phi/r)+df*phi);
    }
  }
  const [f,df]=envelope(r,6),x=new F(10),dx=new F(10);
  for(let k=0;k<10;k++){
    const w=model.bessel[k],b=Math.sin(w*s)/s;
    x[k]=model.prefactor*f*b;
    dx[k]=model.prefactor*(df*b+f*ds*(w*Math.cos(w*s)-b)/s);
  }
  return {x,dx,pair,dPair};
}
// The radial network only depends on one scalar distance. Propagate a
// tangent alongside each value so the adjoint needs no per-edge MLP tape.
function radialLayer(x,dx,w,activation){
  const n=w.length/x.length,scale=1/Math.sqrt(x.length);
  const y=new F(n),dy=new F(n);
  for(let i=0;i<x.length;i++){
    const a=x[i]*scale,b=dx[i]*scale;
    for(let k=0;k<n;k++){
      const v=w[i*n+k];
      y[k]+=a*v;dy[k]+=b*v;
    }
  }
  if(activation)for(let k=0;k<n;k++){
    const v=y[k],sig=1/(1+Math.exp(-v));
    y[k]=gain*v*sig;
    dy[k]*=gain*sig*(1+v*(1-sig));
  }
  return [y,dy];
}
function radial(layer,input){
  let {x,dx}=input;
  let rho=0,drho=0;
  if(layer.density){
    const [d,dd]=radialLayer(x,dx,layer.density,false);
    rho=Math.tanh(d[0]*d[0]);
    drho=2*d[0]*dd[0]*(1-rho*rho);
  }
  for(let k=0;k<4;k++)[x,dx]=radialLayer(x,dx,layer.radial[k],k<3);
  return {x,dx,rho,drho};
}

// A channel matrix is indexed [input, output]. For a one-hot species
// selection the middle dimension is a stride, never a dense 89-vector.
function block(x,src,y,dst,w,pos,scale,adjoint,stride=C){
  for(let j=0;j<C;j++){
    const row=pos+j*stride;
    if(adjoint){
      let value=0;
      for(let k=0;k<C;k++)value+=y[dst+k]*w[row+k];
      x[src+j]+=scale*value;
    }else{
      const value=scale*x[src+j];
      for(let k=0;k<C;k++)y[dst+k]+=value*w[row+k];
    }
  }
}
function linear(w,v,adjoint=false){
  const out=new F(v.length);
  for(let m=0;m<v.length/C;m++){
    const pos=degree[m]*C*C;
    block(adjoint?out:v,m*C,adjoint?v:out,m*C,w,pos,1/Math.sqrt(C),adjoint);
  }
  return out;
}
function skip(layer,z,x,y,adjoint=false){
  const count=layer.selector?16:1;
  for(let m=0;m<count;m++)block(x,m*C,y,m*C,layer.skip,(degree[m]*C*Z+z)*C,1/Math.sqrt(C*Z),adjoint,Z*C);
}
function combine(layer,z,norm,v,adjoint=false){
  let message=new F(16*C);
  const raw=adjoint?new F(layer.path.size):v;
  if(adjoint){
    if(layer.selector)skip(layer,z,message,v,true);
    else message=v;
  }
  for(const {l,start,weight,scale} of layer.path.slots){
    for(let m=0;m<dimensions[l];m++){
      block(raw,start+m*C,message,(l*l+m)*C,layer.project,weight,scale/norm,adjoint);
    }
  }
  if(adjoint)return raw;
  if(!layer.selector)return message;
  const out=new F(message.length);
  skip(layer,z,message,out);
  return out;
}

function scatter(layer,out,src,ylm,w){
  for(const {source,harmonic,target,radial,f} of layer.path.terms){
    const a=f*ylm[harmonic];
    for(let c=0;c<C;c++)out[target+c]+=src[source+c]*a*w.x[radial+c];
  }
}
function gather(layer,g,src,dsrc,ylm,w,dnorm,dPair){
  const angular=new F(16);
  let dr=dnorm*w.drho+dPair;
  for(const {source,harmonic,target,radial,f} of layer.path.terms){
    const a=f*ylm[harmonic];
    let dy=0,slope=0;
    for(let c=0;c<C;c++){
      const s=src[source+c],grad=g[target+c],v=w.x[radial+c];
      dy+=grad*s*v;
      slope+=grad*s*w.dx[radial+c];
      if(dsrc)dsrc[source+c]+=grad*a*v;
    }
    dr+=a*slope;
    angular[harmonic]+=f*dy;
  }
  return {angular,dr};
}

function readout(model,x,grad){
  let e=0;
  const scale=1/Math.sqrt(C);
  for(let k=0;k<16;k++){
    let v=0;
    for(let j=0;j<C;j++)v+=x[j]*model.hidden[j*16+k];
    v*=scale;
    const sig=1/(1+Math.exp(-v)),out=gain*model.output[k]/4;
    e+=out*v*sig;
    const g=model.scale*out*sig*(1+v*(1-sig))*scale;
    for(let j=0;j<C;j++)grad[j]+=g*model.hidden[j*16+k];
  }
  return e;
}
function dot(x,y){
  let sum=0;
  for(let i=0;i<x.length;i++)sum+=x[i]*y[i];
  return sum;
}

// Cache exact species-distance repeats (including reverse bonds). For a
// disordered supercell the first interaction is replayed in the adjoint,
// keeping memory bounded independently of the total number of edges.
function edgeReader(model,atomicNumbers,l){
  const cache=new Map();
  return function edges(i,shell){
    const zi=atomicNumbers[i],layer=model.layers[l];
    return shell.map(edge=>{
      const {j,r}=edge,zj=atomicNumbers[j];
      const key=model.transform?Math.min(zi,zj)+'/'+Math.max(zi,zj)+'/'+r:r;
      let weights=cache.get(key);
      if(!weights){
        const input=radialInput(model,r,zi,zj);
        weights={...radial(layer,input),pair:input.pair,dPair:input.dPair};
        if(cache.size<768)cache.set(key,weights);
      }
      return {edge,weights,ylm:direction(model.harmonics,edge)};
    });
  };
}
function interaction(model,l,z,source,up,terms,edges){
  const layer=model.layers[l],raw=new F(layer.path.size);
  let norm=model.norm,pair=0;
  for(const {edge,weights,ylm} of edges){
    norm+=weights.rho;
    pair+=weights.pair;
    scatter(layer,raw,up[edge.j],ylm,weights);
  }
  const message=combine(layer,z,norm,raw);
  const features=linear(layer.linear,product(terms,message,layer.linear.length===C*C?C:4*C));
  if(!layer.selector)skip(layer,z,source,features);
  return {features,message,norm,pair};
}
function adjoint(model,l,i,z,node,up,terms,edges,g,dsrc,dup,gradient){
  const layer=model.layers[l];
  if(dsrc)skip(layer,z,dsrc,g,true);
  const dm=product(terms,node.message,0,linear(layer.linear,g,true));
  const dnorm=-dot(dm,node.message)/node.norm;
  const draw=combine(layer,z,node.norm,dm,true);
  for(const {edge,ylm,weights} of edges){
    const j=edge.j,dPair=l===0?model.scale*weights.dPair:0;
    const {angular,dr}=gather(layer,draw,up[j],dup?.[j],ylm,weights,dnorm,dPair);
    project(model.harmonics,ylm,angular,dr,i,edge,gradient);
  }
}
export function maceKernel(model,atomicNumbers,getShell,gradient,progress){
  const n=atomicNumbers.length;
  const kind=atomicNumbers.map(z=>{
    if(!Number.isInteger(z)||z<1||z>94||(z>83&&z<89))throw RangeError('Unsupported MACE species');
    return z<=83?z-1:z-6;
  });
  const [first,second]=model.layers;
  const byElement=new Map();
  for(const z of new Set(kind)){
    const source=model.embedding.slice(C*z,C*z+C);
    for(let j=0;j<C;j++)source[j]/=Math.sqrt(Z);
    byElement.set(z,{source,up:linear(first.up,source),terms:model.layers.map(layer=>specialize(layer.groups,z))});
  }
  const sites=kind.map(z=>byElement.get(z)),initial=sites.map(v=>v.up);
  const edges0=edgeReader(model,atomicNumbers,0),edges1=edgeReader(model,atomicNumbers,1);
  const nodes=sites.map(({source,terms},i)=>{
    if(i%4===0)progress?.(.25*i/n);
    return interaction(model,0,kind[i],source,initial,terms[0],edges0(i,getShell(i)));
  });
  const up=nodes.map(t=>linear(second.up,t.features));
  const dup=up.map(v=>new F(v.length)),df=up.map(v=>new F(v.length));
  const energies=nodes.map(({features,pair},i)=>{
    if(i%4===0)progress?.(.25+.5*i/n);
    const edges=edges1(i,getShell(i)),terms=sites[i].terms[1],g=new F(C);
    const node=interaction(model,1,kind[i],features,up,terms,edges);
    const value=pair+dot(model.direct,features)/Math.sqrt(C)+readout(model,node.features,g);
    adjoint(model,1,i,kind[i],node,up,terms,edges,g,df[i],dup,gradient);
    return model.base[kind[i]]+model.shift+model.scale*value;
  });
  for(let i=0;i<n;i++){
    if(i%4===0)progress?.(.75+.25*i/n);
    const g=linear(second.up,dup[i],true);
    for(let c=0;c<C;c++)g[c]+=df[i][c]+model.scale*model.direct[c]/Math.sqrt(C);
    adjoint(model,0,i,kind[i],nodes[i],initial,sites[i].terms[0],edges0(i,getShell(i)),g,null,null,gradient);
  }
  progress?.(1);
  return {energies};
}
