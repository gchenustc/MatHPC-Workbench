// Rings are shortest-path cycles in the lifted periodic graph. Match
// their ordered site IDs and image shifts without guessing across wrapping.
import {A,avg,budget,check,controls,ensure,field,frameFields,fromHistory,history,int,mul,spec,sum,times} from './potential-transport-common.mjs';
import {shortestRings} from './network-rings.mjs';
import {periodicGraph,components} from './network-graph.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {add,dot,sub} from './periodic-distance.mjs';
import {requireBulk} from './potential-study.mjs';
import {symmetricEigen} from './potential-spectrum.mjs';

const rings=spec('周期网络与环压实','Periodic networks and ring compaction',
  '比较两组成键距离。按原子及镜像匹配最短环，每种尺寸最多展示 256 个。追踪需连续展开坐标，重新折回可能中断匹配。回转半径扣除晶胞仿射变化。贯通按晶轴分量计。',
  'Compare two bond cutoffs. Match shortest rings by site and image, displaying up to 256 per size. Track unwrapped atoms continuously as rewrapping can break matches. Compare radii against affine strain. Winding flags mark lattice components.',
  [field('cutoff','短截断 (Å)','Short cutoff (Å)',1.7,.01,20),
    field('cutoff2','长截断 (Å)','Long cutoff (Å)',1.85,.01,20),
    int('maxRing','最大环尺寸','Largest ring',8,3,12),...frameFields]);
export const catalogue={networkRings:rings};
export function settings(v,extra){
  const s=history(v,controls(rings,v),extra.packet);
  ensure(s.cutoff2>s.cutoff,'长截断须大于短截断。','Use two increasing cutoffs.');
  for(const {frame} of s.payload.rows)requireBulk(frame);
  budget(s.payload.rows.length<=1000&&s.payload.rows.length*s.payload.rows[0].frame.atoms.length<=16000);
  return s;
}
function shape(points){
  const c=A.map(i=>avg(points.map(p=>p[i])));
  const R=A.map(i=>A.map(j=>avg(points.map(p=>(p[i]-c[i])*(p[j]-c[j])))));
  const values=symmetricEigen(R).values;
  const rg=Math.sqrt(sum(values));
  return {rg,thickness:Math.sqrt(Math.max(0,values[0]))};
}
function winding(g,c){
  const flags=c.clusters.map(()=>[0,0,0]);
  for(const {i,j,shift} of g.edges){
    const delta=sub(add(c.offsets[i],shift),c.offsets[j]);
    delta.forEach((x,k)=>{if(x)flags[c.group[i]][k]=1;});
  }
  return flags;
}
export function run(s,options){
  const api=fromHistory(s,options),frames=api.rows.length,n=api.f.atoms.length;
  const totals=api.table('networks',['frame','cutoff_A','edges','mean_length_A','mean_coordination','rank','max_cluster','atoms_spanning','cutoff_sensitive']);
  const clusters=api.table('network_clusters',['frame','cutoff_A','seed_atom','atoms','rank','winds_a','winds_b','winds_c']);
  const counts=api.table('ring_counts',['frame','cutoff_A','size','count','displayed']);
  const size=api.table('ring_shape',['frame','cutoff_A','size','ring','rg_A','thickness_A','first_frame','affine_rg_A','nonaffine_delta_A']);
  const members=api.table('ring_vertices',['frame','cutoff_A','ring','order','atom','ia','ib','ic']);
  const life=api.table('coordination_life',['frame','cutoff_A','atom','coordination','first_frame','frames','span_fs','censored']);
  let cost=0;
  for(const [pass,cutoff] of [s.cutoff,s.cutoff2].entries()){
    let prior=new Map(),lastId=0;
    const histories=times(n,()=>({}));
    api.rows.forEach(({frame:f},frame)=>{
      check(options);
      const g=periodicGraph(f,{uniform:cutoff}),c=components(g),flags=winding(g,c);
      const rank=Math.max(...c.clusters.map(x=>x.rank));
      const result=[frame,cutoff,g.edges.length,g.edges.length?avg(g.edges.map(q=>q.length)):null,2*g.edges.length/n,rank,c.stats.largest,c.stats.netAtoms,0];
      if(pass){
        const a=totals[frame];
        result[8]=a[8]=Number(a[2]!==result[2]||a[5]!==rank);
      }
      totals.push(result);
      c.clusters.forEach((r,i)=>clusters.push([frame,cutoff,r.start+1,r.size,r.rank,...flags[i]]));
      c.cn.forEach((cn,i)=>{
        const h=histories[i];
        const close=end=>{
          const left=api.rows[h.first].timeFs,right=api.rows[end].timeFs;
          life.push([end,cutoff,i+1,h.cn,h.first,end-h.first+1,
            left!=null&&right!=null?right-left:null,Number(!h.first||end===frames-1)]);
        };
        if(cn!==h.cn){
          if(h.cn!=null)close(frame-1);
          h.first=frame;h.cn=cn;
        }
        if(frame===frames-1)close(frame);
      });
      const list=shortestRings(g,s.maxRing,{detail:true,budget:Math.max(50000,Math.floor(36000000/frames))});
      ensure(!list.limited,'完整环计数超限，请减小成键距离、帧数或最大环尺寸。','Ring count exceeds budget. Reduce cutoff, frames or maximum ring size.');
      const current=new Map(),to=coordinateTransform(f.cell,f.origin);
      for(let k=3;k<=s.maxRing;k++){
        counts.push([frame,cutoff,k,list.counts[k],list.examples[k].length]);
        for(const ring of list.examples[k]){
          budget((cost+=k)<105000);
          const key=JSON.stringify(ring);
          const fractional=ring.map(({i,s})=>add(to.toFractional(f.atoms[i].position),s));
          const base=prior.get(key)??{id:++lastId,first:frame,fractional};
          current.set(key,base);
          const actual=shape(fractional.map(q=>to.toCartesian(q)));
          const expected=shape(base.fractional.map(q=>to.toCartesian(q)));
          size.push([frame,cutoff,k,base.id,actual.rg,actual.thickness,base.first,expected.rg,actual.rg-expected.rg]);
          ring.forEach(({i,s},j)=>members.push([frame,cutoff,base.id,j+1,i+1,...s]));
        }
      }
      prior=current;
      options.progress?.({fraction:(pass+(frame+1)/frames)/2});
    });
  }
  return api.finish();
}
