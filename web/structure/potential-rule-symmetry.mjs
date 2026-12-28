// Project the displacement field and the cell deformation onto the invariant
// subspace of the input crystal. Symmetry equivalents include translations.
import {latticeOf,symmetryMaps,times} from './lattice-geometry.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {dot,sub} from './periodic-distance.mjs';
import {geometryError} from './potential-rule-math.mjs';

const identity=[[1,0,0],[0,1,0],[0,0,1]];
const mul=(m,v)=>m.map(row=>dot(row,v));
function complement(projector){
  const basis=[];
  for(const v of projector){
    for(let pass=0;pass<2;pass++)for(const row of basis){
      const projection=dot(row,v);
      for(let i=0;i<v.length;i++)v[i]-=projection*row[i];
    }
    const n=Math.sqrt(dot(v,v));
    if(n>1e-7)basis.push(v.map(x=>x/n));
  }
  return basis;
}
const matrix=n=>Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>+(i===j)));
export function crystalSymmetry(frame){
  if(!frame.cell||!frame.pbc?.every(Boolean))geometryError('保持晶体对称性需要三轴周期。','Preserving crystal symmetry requires full periodicity.');
  const n=frame.atoms.length;
  if(n>128)geometryError('对称性预检支持最多 128 个原子。','Symmetry checks support up to 128 atoms.');
  const crystal=latticeOf(frame),map=symmetryMaps(crystal);
  const ops=frame.atoms.flatMap((_,j)=>map(0,j));
  if(ops.length<2)geometryError('未识别到可保持的非平凡晶体对称操作。','No nontrivial crystal symmetry was found.');
  const atoms=matrix(3*n),strains=matrix(9);
  for(const {map,cart} of ops){
    for(let i=0;i<n;i++)for(let k=0;k<3;k++)for(let l=0;l<3;l++)
      atoms[3*map[i]+l][3*i+k]-=cart[k][l]/ops.length;
    // Reynolds average of F in row-vector convention, R^t F R.
    for(let k=0;k<3;k++)for(let l=0;l<3;l++)for(let a=0;a<3;a++)for(let b=0;b<3;b++)
      strains[3*k+l][3*a+b]-=cart[a][k]*cart[b][l]/ops.length;
  }
  const atomRows=complement(atoms),cellRows=complement(strains);
  const axes=identity.map(x=>coordinateTransform(frame.cell).toFractional(x));
  return {count:ops.length,apply(f,{bases,metric,base},constrain){
    const F=axes.map(v=>times(v,f.cell)),u=f.atoms.map((a,i)=>
      sub(sub(a.position,f.origin),times(crystal.points[i].frac,f.cell)));
    for(const row of atomRows){
      const g=row.slice();
      for(const S of bases)g.push(dot(row,u.flatMap(v=>mul(S,v)))/metric);
      constrain(g,dot(row,u.flat()));
    }
    if(!bases.length)return;
    const changes=bases.map(S=>F.flatMap(v=>mul(S,v)));
    for(const row of cellRows){
      const g=Array(base).fill(0).concat(changes.map(d=>dot(row,d)/metric));
      constrain(g,dot(row,F.flat()));
    }
  }};
}
