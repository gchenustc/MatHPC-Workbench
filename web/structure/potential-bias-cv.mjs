// Collective variables with Cartesian gradients and dCV/dF (cell rows transform
// by right multiplication, fixed fractional positions including periodic images).
import {imagesWithinSolver,nearestImageSolver,sub,dot,cross} from './periodic-distance.mjs';
import {fail} from './potential-study.mjs';
const zero=()=>[0,0,0];
const scale=(x,c)=>x.map(v=>v*c);
function plus(a,b,c=1){for(let k=0;k<3;k++)a[k]+=c*b[k];}
function outer(t,a,b){for(let k=0;k<3;k++)plus(t[k],b,a[k]);}
function empty(f,value=0){return {value,gradient:f.atoms.map(zero),strain:[zero(),zero(),zero()]};}
function edge(out,i,j,d,g){
  if(i!==j){plus(out.gradient[i],g,-1);plus(out.gradient[j],g);}
  outer(out.strain,d,g);
}
function invalid(){
  fail('坐标或周期镜像无效，检查原子重合与邻域半径。','Invalid coordinate or periodic image. Check coincident sites and cutoff.');
}
export function cellVolume(f){return Math.abs(dot(f.cell[0],cross(f.cell[1],f.cell[2])));}
export function relativePosition(f,i){
  const u=zero();
  f.atoms.forEach((a,j)=>{if(j!==i)plus(u,sub(f.atoms[i].position,a.position),1/(f.atoms.length-1));});
  return u;
}
function pairDistance(f,cv){
  const q=empty(f),nearest=nearestImageSolver(f.cell,f.pbc),[i,j,k]=cv.indices;
  function add(a,b,w){
    const image=nearest(sub(f.atoms[b].position,f.atoms[a].position));
    if(!(image?.length>1e-9))invalid();
    q.value+=w*image.length;
    edge(q,a,b,image.delta,scale(image.delta,w/image.length));
  }
  add(i,j,1);
  if(cv.kind==='difference')add(i,k,-1);
  return q;
}
export function centeredPositions(f){
  const center=zero();
  f.atoms.forEach(a=>plus(center,a.position,1/f.atoms.length));
  return f.atoms.map(a=>sub(a.position,center));
}
function band(f,cv){
  const q=empty(f),x=centeredPositions(f),w2=cv.width**2;
  const log=cv.nodes.map(node=>-node.reduce((z,p,i)=>{
    const d=sub(p,x[i]);return z+dot(d,d);
  },0)/(2*w2));
  const max=Math.max(...log),w=log.map(a=>Math.exp(a-max)),sum=w.reduce((z,t)=>z+t,0);
  w.forEach((a,j)=>q.value+=a*j/((w.length-1)*sum));
  w.forEach((a,j)=>cv.nodes[j].forEach((p,i)=>plus(q.gradient[i],p,(j/(w.length-1)-q.value)*a/sum/w2)));
  q.gradient.forEach((g,i)=>outer(q.strain,x[i],g));
  return q;
}
function projection(f,cv){
  // The moving atom is referred to the average position of all others. MD
  // positions are unwrapped, as are reference displacements. Fixed cell only.
  const x=relativePosition(f,cv.i),d=sub(x,cv.ref),q=empty(f);
  let g=cv.direction;
  if(cv.kind==='projection')q.value=dot(g,d);
  else {
    const a=cv.nodes.map(p=>-dot(sub(d,p),sub(d,p))/(2*cv.width**2));
    const max=Math.max(...a),w=a.map(v=>Math.exp(v-max)),sum=w.reduce((t,y)=>t+y,0);
    w.forEach((v,i)=>q.value+=i*v/(w.length-1)/sum);
    g=zero();
    w.forEach((v,i)=>plus(g,cv.nodes[i],(i/(w.length-1)-q.value)*v/sum/cv.width**2));
  }
  q.gradient.forEach((r,i)=>plus(r,g,i===cv.i?1:-1/(f.atoms.length-1)));
  outer(q.strain,x,g);
  return q;
}
// C2 switch. Periodic images, including self images, are needed in primitive cells.
function shell(f,cv){
  const {inner,outer:cut,central,neighbor}=cv,images=imagesWithinSolver(f.cell,f.pbc);
  const groups=[];
  let cap=250000;
  const spend=()=>{if(--cap<0)invalid();};
  for(const [i,a] of f.atoms.entries()){
    if(central&&a.element!==central)continue;
    const edges=[];
    for(const [j,b] of f.atoms.entries()){
      if(neighbor&&b.element!==neighbor)continue;
      images(sub(b.position,a.position),cut,({length:r,delta:d,shift})=>{
        if(i===j&&!shift.some(Boolean))return;
        if(r<1e-9)invalid();
        if(r>=cut)return;
        const u=Math.max(0,(r-inner)/(cut-inner));
        const w=(1-u)**3*(1+3*u+6*u*u),dw=-30*u*u*(1-u)**2/(cut-inner);
        edges.push({j,r,d,u:scale(d,1/r),w,dw});
      },spend);
    }
    groups.push({i,edges});
  }
  if(!groups.length)invalid();
  return groups;
}
function coordination(f,cv){
  const q=empty(f),groups=shell(f,cv),z=1/groups.length;
  for(const {i,edges} of groups)for(const e of edges){
    q.value+=z*e.w;
    edge(q,i,e.j,e.d,scale(e.u,e.dw*z));
  }
  return q;
}
function crystal(f,cv){
  // Mean squared local Steinhardt q4 via the Legendre addition theorem.
  const q=empty(f),groups=shell(f,cv);
  for(const {i,edges} of groups){
    const W=edges.reduce((t,e)=>t+e.w,0);
    if(W<1e-6||edges.length>256)
      fail('局部 q₄² 需要每个中心都有邻居，且每个中心不超过 256 个镜像。','Local q4² requires neighbors at each center, up to 256 images per center.');
    const contributions=edges.map(a=>{
      let val=0;
      const grad=zero();
      for(const b of edges){
        const t=dot(a.u,b.u);
        val+=b.w*(35*t**4-30*t*t+3)/8;
        plus(grad,sub(b.u,scale(a.u,t)),b.w*(140*t**3-60*t)/8/a.r);
      }
      return {val,grad};
    });
    const Q=contributions.reduce((s,v,k)=>s+v.val*edges[k].w,0)/W**2;
    q.value+=Q/groups.length;
    edges.forEach((a,k)=>{
      const {val,grad}=contributions[k],g=scale(grad,a.w);
      plus(g,a.u,a.dw*(val-Q*W));
      edge(q,i,a.j,a.d,scale(g,2/W**2/groups.length));
    });
  }
  return q;
}
export const radialCount=6;
// Radial atom-centered symmetry functions. A training packet selects which
// species to include. These are locally fitted descriptors, not Deep-TICA.
export function descriptors(f,cv){
  const groups=shell(f,cv),avg=Array(radialCount).fill(0);
  for(const group of groups){
    const y=Array(radialCount).fill(0);
    for(const e of group.edges){
      e.derivative=y.map((_,j)=>{
        const width=cv.outer/radialCount,x=e.r/width-j-.5,w=Math.exp(-.5*x*x);
        y[j]+=w*e.w;
        return w*(e.dw-e.w*x/width);
      });
    }
    group.y=y;
    y.forEach((v,j)=>avg[j]+=v/groups.length);
  }
  return {groups,avg};
}
// Li & Schwalbe-Koda, arXiv:2604.05239, local -log sum K. The global
// collective variable used here is its mean over the selected centers.
export function novelty(y,refs,width){
  const log=refs.map(r=>-r.reduce((t,x,k)=>t+(x-y[k])**2,0)/(2*width**2));
  const peak=Math.max(...log),w=log.map(v=>Math.exp(v-peak)),sum=w.reduce((t,v)=>t+v,0);
  return {value:-peak-Math.log(sum),gradient:y.map((x,k)=>w.reduce((t,v,i)=>t+v*(x-refs[i][k]),0)/sum/width**2)};
}
function learned(f,cv){
  const {groups,avg}=descriptors(f,cv),q=empty(f);
  let slope=cv.coeff;
  if(cv.kind==='similarity'){
    const dy=sub(avg,cv.reference),w2=cv.bandwidth**2;
    q.value=Math.exp(-.5*dot(dy,dy)/w2);
    slope=scale(dy,-q.value/w2);
  }
  if(cv.kind==='tica')q.value=dot(sub(avg,cv.mean),cv.coeff);
  for(const {i,edges,y} of groups){
    let g=slope;
    if(cv.kind==='entropy'){
      const h=novelty(y,cv.refs,cv.bandwidth);
      g=h.gradient;q.value+=h.value/groups.length;
    }
    for(const e of edges)edge(q,i,e.j,e.d,scale(e.u,dot(g,e.derivative)/groups.length));
  }
  return q;
}
export function coordinate(f,cv){
  switch(cv.kind){
    case 'distance':case 'difference':return pairDistance(f,cv);
    case 'projection':case 'progress':return projection(f,cv);
    case 'band':return band(f,cv);
    case 'coordination':return coordination(f,cv);
    case 'order':return crystal(f,cv);
    case 'tica':case 'entropy':case 'similarity':return learned(f,cv);
    case 'volume':{
      const q=empty(f,cellVolume(f)/f.atoms.length);
      for(let k=0;k<3;k++)q.strain[k][k]=q.value;
      return q;
    }
    default:invalid();
  }
}
export function derivatives(f,coords,slopes){
  const q=empty(f);
  coords.forEach((cv,k)=>{
    cv.gradient.forEach((v,i)=>plus(q.gradient[i],v,-slopes[k]));
    cv.strain.forEach((v,i)=>plus(q.strain[i],v,slopes[k]));
  });
  return {forces:q.gradient,strain:q.strain};
}
export {cvUnit} from './potential-bias-units.mjs';
