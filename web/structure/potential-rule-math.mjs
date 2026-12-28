import {cross,dot,norm} from './periodic-distance.mjs';

export const geometryError=(zh,en)=>{throw Object.assign(Error(zh),{english:en,code:'constraint-geometry'});};
export const degenerate=()=>geometryError('方向或夹角未定义，请检查重合点、共线点或零向量。','Undefined direction or angle. Check for coincident or collinear sites and zero vectors.');
const scale=(a,k)=>a.map(v=>v*k);
export const unit=v=>{const m=norm(v);if(!(m>1e-9))degenerate();return scale(v,1/m);};
export const wrap=v=>Math.atan2(Math.sin(v),Math.cos(v));
export function internalMeasure(edges){
  if(edges.length===1){
    const d=norm(edges[0]);if(!(d>1e-8))degenerate();return d;
  }
  const [a,b,c]=edges.map(unit),x=cross(a,b);
  if(norm(x)<1e-7)degenerate();
  if(!c)return Math.atan2(norm(x),-dot(a,b));
  const y=unit(cross(b,c));
  return Math.atan2(dot(cross(x,y),b),dot(x,y));
}
