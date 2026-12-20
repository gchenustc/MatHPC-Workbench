// Independent NEP4 inference for one pinned numerical model. Definitions:
// https://gpumd.org/potentials/nep.html and https://doi.org/10.1038/s43588-026-01009-6
// Each site is evaluated from all directed periodic neighbors. Use Cartesian
// symmetric tensors instead of complex harmonics to compute angular invariants.
const atoms=89, neurons=80, features=35, group=neurons*(features+2), bias=atoms*group;
const shells=5, types=atoms*atoms, poly=9, coefficients=bias+1, scales=coefficients+2*shells*poly*types;
const fingerprint='aaf00fcc46e4ca41d8f80d6aea0cb58b7c7908516f7fb2b8b91e4ac71d9cc2f0';
export const modelName='NEP89 · 20250409';
export const supported='H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Ac Th Pa U Np Pu'.split(' ');
const atomicNumber=type=>type+(type<83?1:6);
let cached;
async function loadData(){
  const {elements,packed}=await import('./nep89-weights.mjs');
  const data=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(packed):Uint8Array.from(atob(packed),c=>c.charCodeAt(0));
  const n=scales+features;
  if(elements!==supported.join(' ')||data.byteLength!==n*4)throw Error('Invalid NEP89 model layout');
  const hash=await crypto.subtle.digest('SHA-256',data);
  if([...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('')!==fingerprint)throw Error('NEP89 model checksum failed');
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength),w=new Float64Array(n);
  for(let i=0;i<n;i++){
    const item=view.getUint32(i*4,true),flags=Math.floor(item/90000000);
    const digits=10000000+item%90000000;
    w[i]=(flags%2?-1:1)*Number(digits+'e'+(Math.floor(flags/2)-25));
  }
  return w;
}
export function loadNEP89(){
  cached??=loadData().catch(e=>{cached=null;throw e;});
  return cached;
}

// Coefficients are strided by the ordered pair of element types. Transpose
// only the pairs used by this frame for a compact, cache-friendly inner loop.
function radial(w,r,angular,out,offset){
  const scale=angular?1/5:1/6,u=r*scale;
  const x=2*(u-1)**2-1,dx=4*(u-1)*scale;
  const fc=.25*(1+Math.cos(Math.PI*u)),df=-.25*Math.PI*scale*Math.sin(Math.PI*u);
  let prev=1,cur=x,dprev=0,dcur=dx;
  const start=angular?45:0;
  for(let k=0;k<poly;k++){
    const val=(prev+1)*fc,deriv=dprev*fc+(prev+1)*df;
    for(let n=0;n<shells;n++){
      const c=w[start+poly*n+k];
      out[offset+n]+=c*val;
      out[offset+shells+n]+=c*deriv;
    }
    const next=2*x*cur-prev,dnext=2*(dx*cur+x*dcur)-dprev;
    prev=cur;cur=next;dprev=dcur;dcur=dnext;
  }
}

// Store monomials x^a y^b z^c of the unit vector up to degree 4. We need
// only 35 independent components. Their multiplicities recover full tensor
// contractions. A derivative ∂x is a times a monomial of degree one less.
const rank=[],multi=[],parent=[],axis=[],lower=[],degree=[];
for(let l=0;l<=4;l++)for(let a=l;a>=0;a--)for(let b=l-a;b>=0;b--){
  const powers=[a,b,l-a-b],fact=[1,1,2,6,24],i=rank.length;
  rank.push(l);multi.push(fact[l]/powers.reduce((v,k)=>v*fact[k],1));
  const d=powers.findIndex(x=>x>0);
  for(let j=0;j<3;j++){
    degree[3*i+j]=powers[j];
    lower[3*i+j]=powers[j]?degree.findIndex((_,p)=>p%3===0&&
      powers.every((v,k)=>degree[p+k]===v-Number(k===j)))/3:0;
  }
  axis.push(d);parent.push(lower[3*i+d]);
}
const legendre=[[0],[0,1],[-.5,0,1.5],[0,-1.5,0,2.5],[.375,0,-3.75,0,4.375]];
const proj=legendre.map((p,l)=>rank.map((r,i)=>(p[r]??0)*multi[i]*(2*l+1)/(4*Math.PI)));
const cubic=-Math.sqrt(2/35)*(5/(4*Math.PI))**1.5*4.5,quartic=7/15;

// q3_l = (2l+1)/(4π) Σ_jk gj gk Pl(uj·uk). For the 4-body invariant,
// Q is the traceless rank-two moment. The 5-body term uses rank one.
function invariants(s,q){
  for(let n=0;n<shells;n++){
    const p=n*35;
    for(let l=1;l<=4;l++){
      let total=0;
      for(let k=0;k<35;k++)total+=proj[l][k]*s[p+k]**2;
      q[l*shells+n]=total;
    }
    // order of rank two is xx,xy,xz,yy,yz,zz.
    const m=s[p]/3,a=s[p+4]-m,b=s[p+5],c=s[p+6],d=s[p+7]-m,e=s[p+8],f=s[p+9]-m;
    q[25+n]=cubic*(a**3+d**3+f**3+3*((a+d)*b*b+(a+f)*c*c+(d+f)*e*e)+6*b*c*e);
    q[30+n]=quartic*q[5+n]**2;
  }
}
function pullback(s,q,dq,ds){
  for(let n=0;n<shells;n++){
    const p=n*35;
    dq[5+n]+=2*quartic*q[5+n]*dq[30+n];
    for(let k=0;k<35;k++){
      let value=0;
      for(let l=1;l<=4;l++)value+=proj[l][k]*dq[5*l+n];
      ds[p+k]=2*s[p+k]*value;
    }
    const m=s[p]/3,a=s[p+4]-m,b=s[p+5],c=s[p+6],d=s[p+7]-m,e=s[p+8],f=s[p+9]-m;
    const v=3*cubic*dq[25+n],xx=a*a+b*b+c*c,yy=d*d+b*b+e*e,zz=f*f+c*c+e*e;
    ds[p]-=v*(xx+yy+zz)/3;
    ds[p+4]+=v*xx;ds[p+5]+=2*v*((a+d)*b+c*e);ds[p+6]+=2*v*((a+f)*c+b*e);
    ds[p+7]+=v*yy;ds[p+8]+=2*v*((d+f)*e+b*c);ds[p+9]+=v*zz;
  }
}
function network(w,type,q,dq){
  const p=type*group;
  let energy=-w[bias];
  for(let i=0;i<neurons;i++){
    const j=p+features*i;
    let z=-w[p+features*neurons+i];
    for(let k=0;k<features;k++)z+=w[j+k]*q[k]*w[scales+k];
    const y=Math.tanh(z),v=w[p+neurons*(features+1)+i],dz=v*(1-y*y);
    energy+=v*y;
    for(let k=0;k<features;k++)dq[k]+=dz*w[j+k];
  }
  for(let k=0;k<features;k++)dq[k]*=w[scales+k];
  return energy;
}

// Universal ZBL repulsion with the model's cosine switch between 1 and 2 Å.
// Half of a pair belongs to this site. The other half is on its neighbor.
const screening=[[.18175,3.1998],[.50986,.94229],[.28022,.4029],[.02817,.20162]];
function nuclear(type,other,r){
  const a=atomicNumber(type),b=atomicNumber(other),k=(a**.23+b**.23)*2.134563;
  const c=14.399645*a*b/(2*r),x=k*r;
  let phi=0,dphi=0;
  for(const [amplitude,decay] of screening){
    const value=amplitude*Math.exp(-decay*x);
    phi+=value;dphi-=k*decay*value;
  }
  const t=Math.max(0,r-1)*Math.PI,fc=(1+Math.cos(t))/2,df=-Math.PI*Math.sin(t)/2;
  return [c*phi*fc,c*(fc*(dphi-phi/r)+df*phi)];
}

export function nep89Kernel(weights,species){
  const weightsByType=new Map();
  const kind=species.map(sym=>supported.indexOf(sym));
  if(kind.includes(-1))throw RangeError('Unsupported NEP89 species');
  const q=new Float64Array(35),dq=new Float64Array(35);
  const s=new Float64Array(175),ds=new Float64Array(175);
  let scratch=new Float64Array(0);
  return (i,shell,gradient)=>{
    q.fill(0);dq.fill(0);s.fill(0);
    const ct=kind[i],len=shell.length*55;
    if(scratch.length<len)scratch=new Float64Array(len);
    else scratch.fill(0,0,len);
    const buf=scratch;
    for(let j=0;j<shell.length;j++){
      const edge=shell[j],r=edge.r,base=j*55,ij=ct*atoms+kind[edge.j];
      let c=weightsByType.get(ij);
      if(!c){
        c=new Float64Array(90);
        for(let k=0;k<90;k++)c[k]=weights[coefficients+ij+types*k];
        weightsByType.set(ij,c);
      }
      radial(c,r,false,buf,base);
      for(let n=0;n<5;n++)q[n]+=buf[base+n];
      if(r>=5)continue;
      radial(c,r,true,buf,base+10);
      const m=base+20;
      buf[m]=1;buf[m+1]=edge.x/r;buf[m+2]=edge.y/r;buf[m+3]=edge.z/r;
      for(let k=4;k<35;k++)buf[m+k]=buf[m+parent[k]]*buf[m+1+axis[k]];
      for(let n=0;n<5;n++){
        const g=buf[base+10+n];
        for(let k=0;k<35;k++)s[35*n+k]+=g*buf[m+k];
      }
    }
    invariants(s,q);
    let energy=network(weights,ct,q,dq);
    pullback(s,q,dq,ds);
    for(let j=0;j<shell.length;j++){
      const edge=shell[j],r=edge.r,b=j*55,m=b+20,x=edge.x/r,y=edge.y/r,z=edge.z/r;
      let dr=0,dx=0,dy=0,dz=0;
      for(let n=0;n<5;n++)dr+=dq[n]*buf[b+5+n];
      if(r<5){
        for(let n=0;n<5;n++){
          let dg=0;
          const g=buf[b+10+n];
          for(let k=0;k<35;k++){
            const v=ds[35*n+k],a=v*g;
            dg+=v*buf[m+k];
            dx+=a*degree[3*k]*buf[m+lower[3*k]];
            dy+=a*degree[3*k+1]*buf[m+lower[3*k+1]];
            dz+=a*degree[3*k+2]*buf[m+lower[3*k+2]];
          }
          dr+=dg*buf[b+15+n];
        }
        // Pull derivatives of the unit direction back to Cartesian space.
        dr-=(x*dx+y*dy+z*dz)/r;
      }
      if(r<2){
        const [e,d]=nuclear(ct,kind[edge.j],r);
        energy+=e;dr+=d;
      }
      gradient(edge,x*dr+dx/r,y*dr+dy/r,z*dr+dz/r);
    }
    return energy;
  };
}
