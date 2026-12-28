const GPaPerEVAngstrom3=160.2176634;
const kinds=new Set(['birch','vinet']);

function fail(zh,en){throw Object.assign(new Error(zh),{english:en});}
function finite(x){return typeof x==='number'&&Number.isFinite(x);}
function modelParameters(p){
  if(!p||!finite(p.v0)||p.v0<=0||!finite(p.e0)||!finite(p.b0)||p.b0<=0||!finite(p.bPrime))
    fail('状态方程参数无效；V₀ 和 B₀ 须为正有限数。','Invalid EOS parameters; V0 and B0 must be positive finite values.');
}
function kindCheck(kind){
  if(!kinds.has(kind))fail('状态方程类型须为 birch 或 vinet。','EOS kind must be birch or vinet.');
}

function valueAt(volume,p,kind){
  const {v0,e0,b0,bPrime}=p;
  const b=b0/GPaPerEVAngstrom3;
  if(kind==='birch'){
    const eta=(v0/volume)**(2/3)-1;
    const f=eta/2;
    const energy=e0+9*v0*b/16*(bPrime*eta**3+(6-4*(1+eta))*eta**2);
    const pressure=3*b0*f*(1+2*f)**2.5*(1+1.5*(bPrime-4)*f);
    return {energy,pressure};
  }
  const x=(volume/v0)**(1/3),t=bPrime-1,y=x-1;
  const exp=Math.exp(-1.5*t*y);
  let energyShape;
  if(Math.abs(t)<1e-5){
    // Limit of the standard Vinet energy expression as B' -> 1.
    energyShape=4.5*y*y;
  }else{
    energyShape=2*(2-(2+3*t*y)*exp)/(t*t);
  }
  const energy=e0+b*v0*energyShape;
  const pressure=3*b0*(1-x)/(x*x)*Math.exp(1.5*t*(1-x));
  return {energy,pressure};
}

export function eosValue(volume,parameters,kind='birch'){
  kindCheck(kind);modelParameters(parameters);
  if(!finite(volume)||volume<=0)fail('体积须为正有限数。','Volume must be a positive finite value.');
  const result=valueAt(volume,parameters,kind);
  if(!finite(result.energy)||!finite(result.pressure))
    fail('状态方程在该体积处数值不稳定。','EOS is numerically unstable at this volume.');
  return result;
}

function solve(a,b){
  const n=b.length,m=a.map((r,i)=>[...r,b[i]]);
  for(let k=0;k<n;k++){
    let pivot=k;
    for(let i=k+1;i<n;i++)if(Math.abs(m[i][k])>Math.abs(m[pivot][k]))pivot=i;
    if(Math.abs(m[pivot][k])<1e-14)return null;
    [m[k],m[pivot]]=[m[pivot],m[k]];
    const d=m[k][k];for(let j=k;j<=n;j++)m[k][j]/=d;
    for(let i=0;i<n;i++)if(i!==k){const q=m[i][k];for(let j=k;j<=n;j++)m[i][j]-=q*m[k][j];}
  }
  return m.map(r=>r[n]);
}
function prediction(q,scales,volume,kind){
  const p={v0:q[0]*scales.v,e0:q[1]*scales.e,b0:100*Math.exp(q[2]),bPrime:q[3]};
  return valueAt(volume,p,kind).energy/scales.e;
}
function residuals(q,volumes,energies,scales,kind){
  return volumes.map((v,i)=>prediction(q,scales,v,kind)-energies[i]/scales.e);
}
function norm2(x){return x.reduce((s,v)=>s+v*v,0);}
function fitError(zh,en){return fail(zh,en);}

export function fitEOS(volumes,energies,kind='birch'){
  kindCheck(kind);
  if(!Array.isArray(volumes)||!Array.isArray(energies)||volumes.length!==energies.length||volumes.length<4)
    fitError('至少需要 4 组等长的体积和能量数据。','At least four paired volume and energy points are required.');
  if(!volumes.every(v=>finite(v)&&v>0)||!energies.every(finite))
    fitError('体积和能量须为有限数，且体积须大于零。','Volumes and energies must be finite, with volumes greater than zero.');
  const pairs=volumes.map((v,i)=>[v,energies[i]]).sort((a,b)=>a[0]-b[0]);
  const vs=pairs.map(x=>x[0]),es=pairs.map(x=>x[1]);
  const spanV=vs.at(-1)-vs[0],spanE=Math.max(...es)-Math.min(...es);
  if(spanV<=0||vs.some((v,i)=>i&&v-vs[i-1]<=Math.max(v,vs[i-1])*1e-10))
    fitError('体积数据含重复点或范围不足。','Volume data contain duplicate points or have insufficient range.');
  const minAt=es.indexOf(Math.min(...es));
  if(minAt===0||minAt===es.length-1)
    fitError('能量在采样区间内没有被两侧体积包围的最低点，拒绝外推拟合。','The sampled volumes do not bracket an energy minimum; extrapolative fitting is rejected.');
  let rising=false,falling=false;
  for(let i=1;i<es.length;i++){
    if(es[i]>es[i-1])rising=true;
    if(es[i]<es[i-1])falling=true;
  }
  if(!rising||!falling)
    fitError('能量随体积单调变化，无法确定平衡体积。','Energy is monotonic with volume; equilibrium volume cannot be determined.');

  const vScale=vs.reduce((s,v)=>s+v,0)/vs.length,eScale=Math.max(spanE,1e-3);
  const k=minAt,lo=Math.max(0,k-1),hi=Math.min(vs.length-1,k+1);
  let b0=100;
  if(hi-lo===2){
    const x0=vs[lo]-vs[k],x1=vs[k]-vs[lo],x2=vs[hi]-vs[k];
    const s0=(es[lo]-es[k])/x0,s2=(es[hi]-es[k])/x2;
    const curvature=2*(s2-s0)/(x2-x0);
    if(curvature>0)b0=Math.max(.01,Math.min(1e5,GPaPerEVAngstrom3*vs[k]*curvature));
  }
  let q=[vs[k]/vScale,es[k]/eScale,Math.log(b0/100),4],lambda=1e-3;
  let rs=residuals(q,vs,es,{v:vScale,e:eScale},kind),cost=norm2(rs),converged=false;
  for(let iter=0;iter<250;iter++){
    const jac=Array.from({length:rs.length},()=>Array(4));
    for(let j=0;j<4;j++){
      const h=1e-5*Math.max(1,Math.abs(q[j])),plus=q.slice(),minus=q.slice();plus[j]+=h;minus[j]-=h;
      const rp=residuals(plus,vs,es,{v:vScale,e:eScale},kind),rm=residuals(minus,vs,es,{v:vScale,e:eScale},kind);
      for(let i=0;i<rs.length;i++)jac[i][j]=(rp[i]-rm[i])/(2*h);
    }
    const normal=Array.from({length:4},()=>Array(4).fill(0)),gradient=Array(4).fill(0);
    for(let i=0;i<rs.length;i++)for(let a=0;a<4;a++){
      gradient[a]-=jac[i][a]*rs[i];
      for(let b=0;b<4;b++)normal[a][b]+=jac[i][a]*jac[i][b];
    }
    for(let j=0;j<4;j++)normal[j][j]+=lambda*Math.max(normal[j][j],1e-8);
    const delta=solve(normal,gradient);
    if(!delta){lambda*=10;if(lambda>1e14)break;continue;}
    const candidate=q.map((x,i)=>x+delta[i]);
    candidate[0]=Math.max(.75*vs[0]/vScale,Math.min(1.25*vs.at(-1)/vScale,candidate[0]));
    candidate[2]=Math.max(Math.log(1e-4/100),Math.min(Math.log(1e6/100),candidate[2]));
    candidate[3]=Math.max(-20,Math.min(30,candidate[3]));
    const next=residuals(candidate,vs,es,{v:vScale,e:eScale},kind),nextCost=norm2(next);
    if(Number.isFinite(nextCost)&&nextCost<cost){
      const improvement=cost-nextCost;q=candidate;rs=next;cost=nextCost;lambda=Math.max(1e-12,lambda/3);
      if(improvement<1e-14*Math.max(1,cost)||Math.hypot(...delta)<1e-9){converged=true;break;}
    }else{lambda*=10;if(lambda>1e14)break;}
  }
  const params={v0:q[0]*vScale,e0:q[1]*eScale,b0:100*Math.exp(q[2]),bPrime:q[3]};
  const rmse=Math.sqrt(cost/vs.length)*eScale;
  if(!converged&&!(cost<1e-16))fitError('状态方程拟合未收敛；数据可能病态或不适合该模型。','EOS fit did not converge; data may be ill-conditioned or unsuitable for this model.');
  if(!(params.v0>vs[0]&&params.v0<vs.at(-1)))
    fitError('拟合平衡体积落在采样区间之外，拒绝外推。','Fitted equilibrium volume lies outside the sampled interval; extrapolation is rejected.');
  if(!finite(params.b0)||params.b0<=1e-4||params.b0>=1e6||!finite(params.bPrime)||params.bPrime<=-20||params.bPrime>=30)
    fitError('拟合得到非物理或不稳定的体积模量参数。','Fit produced nonphysical or unstable bulk-modulus parameters.');
  if(!finite(rmse)||rmse>Math.max(.05,spanE*.25))
    fitError('拟合残差过大，数据与所选状态方程不相符。','Fit residual is too large; data do not agree with the selected EOS.');
  const curve=Array.from({length:101},(_,i)=>{
    const volume=vs[0]+spanV*i/100,result=valueAt(volume,params,kind);
    return [volume,result.energy,result.pressure];
  });
  return {...params,rmse,curve};
}
