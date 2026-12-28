import {readPackedFile,readModelFile} from './potential-files.mjs';
// Local MatterSim v1.0.0 1M and 5M inference. The checkpoint, basis coefficients
// and MIT notice are described in THIRD_PARTY_NOTICES.md. All geometry and
// contractions use double precision, including the analytic reverse pass.
import {supported} from './nep89.mjs';

export const matterName='MatterSim · 1M v1.0.0';
const checksum='d065566cebd4df89c333d8b0f8cc9c06378d9aa39644f8e2d4f0ff285427cb2c';
const vec=n=>new Float64Array(n),vectors=(n,d)=>Array.from({length:n},()=>vec(d));
const sigmoid=x=>1/(1+Math.exp(-x));
const angularLimit=1-1e-7;
const normal=Array.from({length:4},(_,l)=>Math.sqrt((2*l+1)/(4*Math.PI)));

// Split the first [source | target | bond] affine map into three maps.
// The first two are applied once per atom, even in a very dense crystal.
function decode(data,U=128,blockCount=3){
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  let offset=0;
  function take(n){
    const v=vec(n);
    for(let i=0;i<n;i++,offset+=4)v[i]=view.getFloat32(offset,true);
    return v;
  }
  function dense(cols,rows,bias=true){
    const weights=take(rows*cols),b=bias?take(rows):null;
    if(cols!==3*U)return {weights,b,rows,cols};
    const parts=[];
    for(let k=0;k<3;k++){
      const w=vec(rows*U);
      for(let r=0;r<rows;r++)w.set(weights.subarray(r*cols+k*U,r*cols+k*U+U),r*U);
      parts.push({weights:w,b:k===0?b:null,rows,cols:U});
    }
    return parts;
  }
  function gate(dims,bias=true){
    const branch=()=>dims.slice(1).map((rows,i)=>dense(dims[i],rows,bias));
    return [branch(),branch()];
  }
  const radial={dn:take(4),en:take(4),fn:take(4),a:take(4),b:take(4),rc:take(1)[0],
    factor:take(1)[0],coef:take(76)};
  const scale=take(95),shift=take(95);
  const embedding=dense(95,U,false).weights,encoder=dense(4,U,false);
  const message=()=>({filter:dense(4,U,false),mlp:gate([3*U,U,U])});
  const blocks=Array.from({length:blockCount},()=>({
    mask:dense(U,16),angle:gate([16,U],false),edge:message(),node:message()
  }));
  const head=gate([U,U,U,1]);
  if(offset!==data.byteLength||radial.rc!==5)throw Error('Invalid MatterSim layout');
  return {units:U,radial,embedding,scale,shift,encoder,blocks,head};
}

async function readMatter(){
  const {packed}=await readPackedFile('mattersim');
  const data=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(packed):Uint8Array.from(atob(packed),c=>c.charCodeAt(0));
  const hash=await crypto.subtle.digest('SHA-256',data);
  if([...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('')!==checksum)throw Error('MatterSim checksum failed');
  return decode(data);
}
let loaded;
export function loadMatter(){
  loaded??=readMatter().catch(e=>{loaded=null;throw e;});
  return loaded;
}

async function readLarge(){
  // Read the published checkpoint as bytes, never as a Python object.
  const {matter5Index:spec}=await import('./mattersim5-index.mjs');
  const source=await readModelFile('ms5'),out=new Float32Array(spec.floats);
  let start=0;
  for(const part of spec.parts){
    const values=part.length===2?new Float32Array(source,part[0],part[1]):part;
    out.set(values,start);
    start+=values.length;
  }
  const hash=await crypto.subtle.digest('SHA-256',out);
  if(start!==out.length||Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==spec.packedSha256)
    throw Error('MatterSim 5M layout mismatch');
  return decode(out,spec.units,spec.blockCount);
}
let large;
export function loadMatter5(){
  large??=readLarge().catch(e=>{large=null;throw e;});
  return large;
}

function affine(w,x,out){
  const {rows,cols,weights:a,b}=w;
  for(let i=0,at=0;i<rows;i++){
    let p=0,q=0,r=0,s=0;
    for(let j=0;j<cols;j+=4,at+=4){
      p+=a[at]*x[j];q+=a[at+1]*x[j+1];r+=a[at+2]*x[j+2];s+=a[at+3]*x[j+3];
    }
    out[i]=p+q+r+s+(b?b[i]:0);
  }
  return out;
}
function pullAffine(w,d,dx){
  const {rows,cols,weights:a}=w;
  for(let i=0,at=0;i<rows;i++){
    const k=d[i];
    for(let j=0;j<cols;j+=4,at+=4){
      dx[j]+=k*a[at];dx[j+1]+=k*a[at+1];dx[j+2]+=k*a[at+2];dx[j+3]+=k*a[at+3];
    }
  }
}

// Scratch space is reused for each message. Cache the atom projections,
// not a full activation tape per edge. Re-evaluate an edge once on reverse.
function branch(layers,n,last){
  const split=Array.isArray(layers[0])?layers[0]:null;
  const U=layers[0].rows??split?.[0].rows;
  const maps=split?[split[2],...layers.slice(1)]:layers;
  const val=maps.map(w=>vec(w.rows)),der=maps.map(w=>vec(w.rows));
  const proj=split?.slice(0,2).map(w=>({w,value:vectors(n,U),grad:vectors(n,U)}));
  return {
    prepare(nodes){
      if(proj)for(const p of proj)for(let i=0;i<n;i++)affine(p.w,nodes[i],p.value[i]);
    },
    run(x,i,j){
      for(let l=0;l<maps.length;l++){
        const y=affine(maps[l],x,val[l]),slope=der[l];
        if(l===0&&proj){
          const a=proj[0].value[i],b=proj[1].value[j];
          for(let k=0;k<U;k++)y[k]+=a[k]+b[k];
        }
        const act=l===maps.length-1?last:'swish';
        for(let k=0;k<y.length;k++){
          if(act==='linear'){slope[k]=1;continue;}
          const s=sigmoid(y[k]);
          if(act==='sigmoid'){y[k]=s;slope[k]=s*(1-s);}
          else{y[k]*=s;slope[k]=s+y[k]*(1-s);}
        }
        x=y;
      }
      return x;
    },
    pull(d,dx,i,j){
      for(let l=maps.length-1;l>=0;l--){
        const g=der[l];
        for(let k=0;k<g.length;k++)g[k]*=d[k];
        if(l===0&&proj){
          const a=proj[0].grad[i],b=proj[1].grad[j];
          for(let k=0;k<U;k++){a[k]+=g[k];b[k]+=g[k];}
        }
        d=l===0?dx:val[l-1].fill(0);
        pullAffine(maps[l],g,d);
      }
    },
    finish(dn){
      if(proj)for(const p of proj)for(let i=0;i<n;i++)pullAffine(p.w,p.grad[i],dn[i]);
    }
  };
}
function gated([g,s],nodes,linear=false){
  const a=branch(g,nodes.length,linear?'linear':'swish'),b=branch(s,nodes.length,'sigmoid');
  a.prepare(nodes);b.prepare(nodes);
  const y=vec(g.at(-1).rows);
  let u,v;
  return {
    run(x,i,j){
      u=a.run(x,i,j);v=b.run(x,i,j);
      for(let k=0;k<y.length;k++)y[k]=u[k]*v[k];
      return y;
    },
    pull(d,dx,i,j){
      for(let k=0;k<y.length;k++){
        const t=d[k];
        y[k]=t*v[k];v[k]=t*u[k];
      }
      a.pull(y,dx,i,j);b.pull(v,dx,i,j);
    },
    finish(dn){a.finish(dn);b.finish(dn);}
  };
}

// Smooth radial basis with analytic derivative in Å. For the angular part
// the radial argument is r_ik / 5, while both cutoff envelopes end at 4 Å.
function geometry(w,edge,i){
  const {x,y,z,r}=edge,{fn,a,b,dn,en,rc,factor,coef:c}=w;
  const g=vec(4),dg=vec(4);
  for(let k=0;k<4;k++){
    const u=r*a[k],v=r*b[k],s=Math.sin(u)/u+Math.sin(v)/v;
    const q=k?Math.sqrt(en[k]/dn[k-1]):0,norm=1/Math.sqrt(dn[k]);
    g[k]=norm*(fn[k]*s+(k?q*g[k-1]:0));
    dg[k]=norm*(fn[k]*(Math.cos(u)+Math.cos(v)-s)/r+(k?q*dg[k-1]:0));
  }
  const e={i,j:edge.j,edge,r,ux:x/r,uy:y/r,uz:z/r,g,dg,grad:vec(4),basis:vec(16),db:vec(16),fx:0,fy:0,fz:0,dr:0};
  if(r>=4)return e;
  const t=r/4,q=r/rc;
  e.fc=(1-t)**3*(1+3*t+6*t*t);
  e.df=-30*t*t*(1-t)**2/4;
  const radial=vec(16),prime=vec(16);
  // One polynomial term per row of coefficients with alternating sin/cos.
  // The powers include the common denominator q^(l+1).
  for(let k=0;k<4;k++){
    const a=c[k]*q;
    radial[k]=factor*Math.sin(a)/q;
    prime[k]=(factor*c[k]*Math.cos(a)-radial[k])/r;
    let row=1;
    for(let l=1;l<=3;l++)for(let m=0;m<=l;m++,row+=2){
      const phase=c[(row+1)*4+k]*q,cos=(l-m)%2===1;
      const sign=m===0||m===l?1:-1;
      const weight=sign*factor*c[row*4+k]/q**(m+1);
      const trig=cos?Math.cos(phase):Math.sin(phase);
      radial[4*l+k]+=weight*trig;
      prime[4*l+k]+=weight*((cos?-Math.sin(phase):Math.cos(phase))*phase-(m+1)*trig)/r;
    }
  }
  e.radial=radial;e.prime=prime;
  return e;
}

function angles(shell,reverse){
  const p=vec(4),d=vec(4);
  for(const a of shell)for(const b of shell)if(a!==b){
    const dot=a.ux*b.ux+a.uy*b.uy+a.uz*b.uz;
    const x=Math.min(angularLimit,Math.max(-angularLimit,dot)),x2=x*x;
    p[0]=normal[0];p[1]=normal[1]*x;
    p[2]=normal[2]*(3*x2-1)/2;p[3]=normal[3]*(5*x2-3)*x/2;
    if(reverse){
      d[1]=normal[1];d[2]=normal[2]*3*x;d[3]=normal[3]*(15*x2-3)/2;
    }
    let dc=0,weight=0,slope=0;
    for(let k=0;k<16;k++){
      const y=p[k>>2],rad=b.radial[k];
      if(reverse){
        const t=a.db[k];
        dc+=t*d[k>>2]*rad;
        weight+=t*y*rad;
        slope+=t*y*b.prime[k];
      }else a.basis[k]+=y*rad*a.fc*b.fc;
    }
    if(!reverse)continue;
    a.dr+=weight*a.df*b.fc;
    b.dr+=(weight*b.df+slope*b.fc)*a.fc;
    if(Math.abs(dot)>angularLimit)continue;
    dc*=a.fc*b.fc;
    a.fx+=dc*(b.ux-x*a.ux)/a.r;
    a.fy+=dc*(b.uy-x*a.uy)/a.r;
    a.fz+=dc*(b.uz-x*a.uz)/a.r;
    b.fx+=dc*(a.ux-x*b.ux)/b.r;
    b.fy+=dc*(a.uy-x*b.uy)/b.r;
    b.fz+=dc*(a.uz-x*b.uz)/b.r;
  }
}

function encode(w,e,dEdge){
  const U=w.rows,x=affine(w,e.g,vec(U));
  for(let k=0;k<U;k++){
    const t=sigmoid(x[k]);
    x[k]*=t;
    if(dEdge)dEdge[k]*=t+x[k]*(1-t);
  }
  if(dEdge)pullAffine(w,dEdge,e.grad);
  return x;
}

function block(w,nodes,edges,graph,dn,de,report){
  const reverse=!!dn,n=nodes.length,U=nodes[0].length;
  const next=reverse?dn.map(v=>v.slice()):nodes.map(v=>v.slice()),out=reverse?de:[];
  const masks=nodes.map(x=>{
    const y=affine(w.mask,x,vec(16));
    for(let k=0;k<16;k++)y[k]=sigmoid(y[k]);
    return y;
  });
  const dm=vectors(n,16),tri=gated(w.angle,nodes),edge=gated(w.edge.mlp,nodes),node=gated(w.node.mlp,nodes);
  const angular=vec(16),ef=vec(U),nf=vec(U),first=vec(U),bond=vec(U),ds=vec(16),temp=vec(U);
  for(let index=0;index<graph.length;index++){
    if(!(index%128))report(index/graph.length);
    const e=graph[index],{i,j}=e,x=edges[index],m=masks[i];
    for(let k=0;k<16;k++)angular[k]=e.basis[k]*m[k];
    const pair=tri.run(angular);
    for(let k=0;k<U;k++)first[k]=x[k]+pair[k];
    const ew=edge.run(first,i,j);
    affine(w.edge.filter,e.g,ef);
    for(let k=0;k<U;k++)bond[k]=first[k]+ew[k]*ef[k];
    const nw=node.run(bond,i,j);
    affine(w.node.filter,e.g,nf);
    const target=next[i];
    if(!reverse){
      for(let k=0;k<U;k++)target[k]+=nw[k]*nf[k]*sigmoid(nf[k]);
      out.push(bond.slice());
      continue;
    }
    const dy=de[index];
    for(let k=0;k<U;k++){
      const t=sigmoid(nf[k]),z=nf[k]*t;
      temp[k]=dn[i][k]*z;
      nf[k]=dn[i][k]*nw[k]*(t+z*(1-t));
    }
    pullAffine(w.node.filter,nf,e.grad);
    node.pull(temp,dy,i,j);
    for(let k=0;k<U;k++){
      temp[k]=dy[k]*ef[k];
      ef[k]=dy[k]*ew[k];
    }
    pullAffine(w.edge.filter,ef,e.grad);
    edge.pull(temp,dy,i,j);
    tri.pull(dy,ds.fill(0));
    for(let k=0;k<16;k++){
      e.db[k]+=ds[k]*m[k];
      dm[i][k]+=ds[k]*e.basis[k];
    }
  }
  if(reverse){
    node.finish(next);edge.finish(next);
    for(let i=0;i<n;i++){
      for(let k=0;k<16;k++)dm[i][k]*=masks[i][k]*(1-masks[i][k]);
      pullAffine(w.mask,dm[i],next[i]);
    }
  }
  return [next,out];
}

// Use the same 89 fitted species as NEP89. Although the checkpoint has
// 95 embedding slots, 0 and 84..88 are untrained. Never map to those rows.
export function matterKernel(w,species,getShell,gradient,progress){
  const U=w.units,depth=w.blocks.length;
  const zs=species.map(element=>{
    const t=supported.indexOf(element);
    if(t<0)throw Error('Unsupported MatterSim species');
    return t<83?t+1:t+6;
  });
  const atoms=zs.map(z=>{
    const x=vec(U);
    for(let k=0;k<U;k++)x[k]=w.embedding[k*95+z];
    return x;
  });
  const graph=[],groups=[];
  let triples=0;
  for(let i=0;i<zs.length;i++){
    const shell=getShell(i).filter(e=>e.r<=5);
    const near=shell.filter(e=>e.r<4).length;
    triples+=near*(near-1);
    if((graph.length+shell.length)*U*depth>24000*128*3||triples>2500000)
      throw Object.assign(Error('当前密度下 MatterSim 的近邻或三体组合过多，请用较小晶胞或选 NEP89。'),
        {english:'Too many neighbors or triplets for MatterSim. Use a smaller representative cell or NEP89.'});
    const group=[];
    for(const item of shell){
      const e=geometry(w.radial,item,i);
      graph.push(e);
      if(e.r<4)group.push(e);
    }
    angles(group,false);groups.push(group);
  }
  progress?.(.08);
  const saved=[];
  let nodes=atoms,edges=graph.map(e=>encode(w.encoder,e));
  for(let k=0;k<depth;k++){
    saved.push([nodes,edges]);
    [nodes,edges]=block(w.blocks[k],nodes,edges,graph,null,null,v=>progress?.(.08+.405*(k+v)/depth));
  }
  const head=gated(w.head,nodes,true),site=[],one=vec(1);
  let dn=vectors(nodes.length,U),de=vectors(graph.length,U);
  for(let i=0;i<nodes.length;i++){
    const z=zs[i];
    one[0]=w.scale[z];
    site.push(head.run(nodes[i])[0]*one[0]+w.shift[z]);
    head.pull(one,dn[i]);
  }
  for(let k=depth-1;k>=0;k--){
    const [x,y]=saved.pop();
    [dn,de]=block(w.blocks[k],x,y,graph,dn,de,v=>progress?.(.49+.45*(depth-1-k+v)/depth));
  }
  for(const group of groups)angles(group,true);
  for(let index=0;index<graph.length;index++){
    const e=graph[index];
    encode(w.encoder,e,de[index]);
    for(let k=0;k<4;k++)e.dr+=e.grad[k]*e.dg[k];
    gradient(e.i,e.edge,e.fx+e.dr*e.ux,e.fy+e.dr*e.uy,e.fz+e.dr*e.uz);
  }
  return site;
}
