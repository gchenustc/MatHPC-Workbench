// Geometric template matching with a one-to-one assignment and Horn
// least-squares rotation. No topological PTM or chemical-order inference.
import {A,avg,budget,check,controls,det,dot3,field,frameFields,fromHistory,history,mul,spec,sum,times} from './potential-transport-common.mjs';
import {cross,norm,sub} from './periodic-distance.mjs';
import {neighborTable,orientationalOrder,classifyShell} from './local-order.mjs';
import {symmetricEigen} from './potential-spectrum.mjs';
import {requireBulk} from './potential-study.mjs';

const phase=spec('局域相与晶粒','Local phases and grains',
  '按截断内 12 或 14 近邻做几何模板匹配。1 面心、2 六方、3 体心，0 未识别。相同原型按取向连通。熵为双体指纹，非绝对熵。检查冷热振动及截断敏感性。',
  'Geometric templates use 12 or 14 sites within cutoff. 1 FCC, 2 HCP, 3 BCC, 0 unmatched. Grains connect like orientations. Pair entropy is a fingerprint. Check temperature and cutoff sensitivity.',
  [field('cutoff','壳层截断 (Å)','Shell cutoff (Å)',3.2,.1,20),
    field('rms','归一化 RMSD 上限','Normalized RMSD limit',.12,.001,.2),
    field('angle','晶粒邻接容差 (°)','Grain alignment tolerance (°)',10,1,20),
    field('width','熵展宽 (Å)','Entropy kernel width (Å)',.15,.01,2,{more:true}),...frameFields]);
export const catalogue={localPhases:phase};
export function settings(v,extra){
  const s=history(v,controls(phase,v),extra.packet);
  s.payload.rows.forEach(r=>requireBulk(r.frame));
  budget(s.payload.rows.length*s.payload.rows[0].frame.atoms.length<=9000&&s.cutoff/s.width<400);
  return s;
}
const unit=v=>mul(v,1/norm(v));
const mat=f=>A.map(i=>A.map(j=>f(i,j)));
const rotate=(R,v)=>R.map(row=>dot3(row,v));
const dist=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
function normalize(shell){
  const scale=1/Math.sqrt(avg(shell.map(v=>dot3(v,v))));
  return shell.map(v=>mul(v,scale));
}
function plane(a,b){
  const u=unit(a),w=unit(cross(a,b));
  return [u,cross(w,u),w];
}
function horn(u,v){
  const [[xx,xy,xz],[yx,yy,yz],[zx,zy,zz]]=mat((i,j)=>sum(u.map((x,k)=>x[i]*v[k][j])));
  const [a,b,c,d]=symmetricEigen([
    [xx+yy+zz,yz-zy,zx-xz,xy-yx],[yz-zy,xx-yy-zz,xy+yx,zx+xz],
    [zx-xz,xy+yx,yy-xx-zz,yz+zy],[xy-yx,zx+xz,yz+zy,zz-xx-yy]]).vectors[3];
  return [[1-2*(c*c+d*d),2*(b*c-a*d),2*(b*d+a*c)],
    [2*(b*c+a*d),1-2*(d*d+b*b),2*(c*d-a*b)],[2*(b*d-a*c),2*(c*d+a*b),1-2*(b*b+c*c)]];
}
function prototypes(){
  const fcc=[],bcc=[],hcp=times(6,k=>[Math.cos(k*Math.PI/3),Math.sin(k*Math.PI/3),0]);
  for(const s of [-1,1]){
    for(const t of [-1,1]){
      fcc.push([s,t,0],[s,0,t],[0,s,t]);
      for(const u of [-1,1])bcc.push([s,t,u]);
    }
    for(const i of A){
      const a=Math.PI*(.5+2*i)/3;
      hcp.push([Math.cos(a)/Math.sqrt(3),Math.sin(a)/Math.sqrt(3),s*Math.sqrt(2/3)]);
    }
  }
  for(const i of A)for(const j of [-2,2])bcc.push(A.map(k=>i===k?j:0));
  return [fcc,hcp,bcc].map(normalize);
}
const shapes=prototypes();
function assign(u,v){
  const used=new Set(),order=[];
  for(const a of u){
    let min=Infinity,j;
    for(let i=0;i<v.length;i++){
      const d=dist(a,v[i]);
      if(d<min){min=d;j=i;}
    }
    if(used.has(j))return null;
    used.add(j);order.push(j);
  }
  return order;
}
function match(shell,limit){
  let best=null;
  const measured=normalize(shell.map(a=>[a.x,a.y,a.z]));
  for(const [p,u] of shapes.entries()){
    if(u.length!==measured.length)continue;
    const base=plane(u[0],u[1]),cos=dot3(unit(u[0]),unit(u[1]));
    const seen=new Set();
    for(const a of measured)for(const b of measured){
      if(a===b||Math.abs(dot3(unit(a),unit(b))-cos)>.32||norm(cross(a,b))<.01)continue;
      const q=plane(a,b);
      const R=mat((i,j)=>q[0][i]*base[0][j]+q[1][i]*base[1][j]+q[2][i]*base[2][j]);
      const order=assign(u.map(v=>rotate(R,v)),measured);
      if(!order||seen.has(order.join()))continue;
      seen.add(order.join());
      const matrix=horn(u,order.map(i=>measured[i]));
      const rms=Math.sqrt(avg(u.map((v,i)=>dist(rotate(matrix,v),measured[order[i]]))));
      if(!best||rms<best.rms)best={matrix,rms,type:rms<=limit?p+1:0};
      if(rms<1e-10)return best;
    }
  }
  return best??{type:0,rms:null};
}
// Two HCP sublattices share the same grain axis despite a 60° stagger.
function aligned(a,b,angle){
  if(a.type!==b.type||!a.type)return false;
  const p=shapes[a.type-1],v=p.map(x=>rotate(b.matrix,unit(x)));
  const cos=Math.cos(angle*Math.PI/180);
  return [1,...a.type===2?[-1]:[]].some(sign=>p.every(x=>{
    const y=rotate(a.matrix,mul(unit(x),sign));
    return v.some(z=>dot3(z,y)>=cos);
  }));
}
// Piaggi and Parrinello, arXiv:1707.09892, Gaussian shell density.
function entropy(shell,rho,rc,width){
  const steps=Math.max(60,Math.ceil(4*rc/width)),dr=rc/steps;
  let integral=0;
  for(let k=0;k<steps;k++){
    const r=(k+.5)*dr;
    let g=0;
    for(const a of shell)g+=Math.exp(-.5*((a.r-r)/width)**2);
    g/=4*Math.PI*rho*r*r*Math.sqrt(2*Math.PI)*width;
    integral+=r*r*(g?g*Math.log(g)-g+1:1);
  }
  return -2*Math.PI*rho*dr*integral;
}
export function run(s,options){
  const api=fromHistory(s,options);
  const sites=api.table('phase_sites',['frame','atom','neighbors','cna','q4','q6','pair_entropy_kB','phase','rmsd','grain',
    'R11','R12','R13','R21','R22','R23','R31','R32','R33']);
  const fractions=api.table('phase_fractions',['frame','time_fs','unknown','fcc','hcp','bcc','grains','largest','largest_phase','changed_atoms']);
  const grains=api.table('phase_grains',['frame','grain','phase','atoms','seed_atom']);
  let before;
  api.rows.forEach(({frame:f,timeFs},frame)=>{
    check(options);
    const table=neighborTable(f,s.cutoff,f.pbc),rho=f.atoms.length/Math.abs(det(f.cell));
    const atoms=f.atoms.map((_,i)=>{
      const shell=table.shell(i),q=orientationalOrder(shell);
      const fit=[12,14].includes(shell.length)?match(shell,s.rms):{type:0,rms:null};
      return {...fit,shell,q:q.map(x=>Number.isFinite(x)?x:null),cna:classifyShell(shell,s.cutoff),
        entropy:entropy(shell,rho,s.cutoff,s.width),grain:0};
    });
    let count=0,max=0,major=0,changed=0;
    const pct=[0,0,0,0];
    atoms.forEach((atom,i)=>{
      pct[atom.type]++;
      if(before&&before[i]!==atom.type)changed++;
      if(!atom.type||atom.grain)return;
      const todo=[atom];
      atom.grain=++count;
      for(const x of todo)for(const {j} of x.shell)if(!atoms[j].grain&&aligned(x,atoms[j],s.angle)){
        atoms[j].grain=count;todo.push(atoms[j]);
      }
      grains.push([frame,count,atom.type,todo.length,i+1]);
      if(todo.length>max){max=todo.length;major=atom.type;}
    });
    atoms.forEach((a,i)=>sites.push([frame,i+1,a.shell.length,a.cna,...a.q,a.entropy,a.type,a.rms,a.grain,...(a.type?a.matrix.flat():Array(9).fill(null))]));
    fractions.push([frame,timeFs??null,...mul(pct,1/atoms.length),count,max,major,before?changed:null]);
    before=atoms.map(a=>a.type);
    options.progress?.({fraction:(frame+1)/api.rows.length});
  });
  return api.finish();
}
