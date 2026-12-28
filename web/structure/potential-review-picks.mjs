import {coordinateTransform} from './geometry-edit.mjs';

// Geometry only. Do not infer equivalence from agreement in energy, cell volume,
// radial distances or a structural descriptor: those can conflate distinct sites.
const tol=1e-5;
const minus=(a,b)=>a.map((x,k)=>x-b[k]);
const small=v=>Math.hypot(...v)<=tol;

function prepare({atoms,pbc,cell}){
  const convert=pbc.some(Boolean)?coordinateTransform(cell):null;
  const sites=atoms.map(a=>({species:a.element,r:convert?convert.toFractional(a.position):a.position}));
  const counts=new Map();
  for(const a of sites)counts.set(a.species,(counts.get(a.species)??0)+1);
  const anchor=sites.reduce((a,b)=>counts.get(a.species)<=counts.get(b.species)?a:b);
  // Lower bound on the change of mean phase under any translation. Only
  // used to skip impossible matches. Every positive match checks positions.
  const phase=pbc.map((periodic,k)=>{
    if(!periodic){
      let lo=Infinity,hi=-Infinity;
      for(const a of sites){lo=Math.min(lo,a.r[k]);hi=Math.max(hi,a.r[k]);}
      return hi-lo;
    }
    let x=0,y=0;
    for(const a of sites){
      const t=2*Math.PI*a.r[k];x+=Math.cos(t);y+=Math.sin(t);
    }
    return Math.hypot(x,y)/sites.length;
  });
  return {sites,anchor,cell,convert,pbc,phase,reach:convert?.fractionalReach(tol)};
}
function equivalent(a,b){
  if(a.sites.length!==b.sites.length||a.pbc.some((v,k)=>v!==b.pbc[k])||!!a.cell!==!!b.cell)return false;
  if(a.cell&&!a.cell.every((v,k)=>small(minus(v,b.cell[k]))))return false;
  if(a.phase.some((p,k)=>Math.abs(p-b.phase[k])>2*Math.PI*(a.reach?.[k]??tol)+1e-10))return false;
  const close=(x,y,d)=>{
    if(x.species!==y.species)return false;
    const diff=minus(minus(x.r,y.r),d);
    if(!a.convert)return small(diff);
    for(let i=0;i<3;i++)if(a.pbc[i])diff[i]-=Math.round(diff[i]);
    return small(a.convert.toCartesian(diff));
  };
  const offset=minus(a.sites[0].r,b.sites[0].r);
  if(a.sites.every((x,k)=>close(x,b.sites[k],offset)))return true;
  // For small cells also try permutations. Restrict this work on large
  // systems, which use trajectory order only. Ambiguity keeps both frames.
  if(a.sites.length>96)return false;
  for(const other of b.sites){
    if(a.anchor.species!==other.species)continue;
    const d=minus(a.anchor.r,other.r),used=new Set();
    if(a.sites.every(x=>{
      const k=b.sites.findIndex((y,j)=>!used.has(j)&&close(x,y,d));
      if(k<0)return false;
      used.add(k);return true;
    }))return true;
  }
  return false;
}

export const pickColumns=['frame','input_index','source_frame','source_step','source_time_fs',
  'rank','site','spread_eV_A','spot_check','pick_order'];
const finite=x=>Number.isFinite(x)?x:null;
export function budgetReview(rows,rank,s,api,notes){
  const {reviewBudget:budget,frameGap:gap,segment}=s;
  const start=s.payload.segments[segment-1].start;
  const picked=api.table('review_pick',pickColumns);
  const audit=api.table('review_audit',['frame','input_index','source_frame','pick_order',
    'duplicate_of_source','near_source','budget_full']);
  const accepted=[],rejections=new Map(),cache=new Map();
  const get=i=>{
    if(!cache.has(i))cache.set(i,prepare(rows[i].frame));
    return cache.get(i);
  };
  function attempt(r,spot=false){
    const [i,ordinal]=r,source=start+ordinal;
    if(rejections.has(i)||accepted.some(a=>a[0]===i))return;
    if(accepted.length>=budget){rejections.set(i,[null,null,1]);return;}
    for(const a of accepted){
      if(r[3]===a[3]&&equivalent(get(i),get(a[0]))){
        rejections.set(i,[start+a[1],null,0]);return;
      }
    }
    const near=accepted.find(a=>Math.abs(ordinal-a[1])<gap);
    if(near){rejections.set(i,[null,start+near[1],0]);return;}
    const {step,timeFs}=s.payload.rows[source-1];
    accepted.push(r);
    picked.push([i,ordinal,source,finite(step),finite(timeFs),r[5],r[6],r[7],+spot]);
    return true;
  }
  attempt(rank[0]);
  if(s.spotCheck==='one'&&budget>1){
    for(let i=rank.length-1;i>0;i--){
      if(rank[i][7]<rank[0][7]&&attempt(rank[i],true))break;
    }
    if(picked.length===1)notes.add('review_no_spot');
  }
  for(const r of rank)attempt(r);
  picked.sort((a,b)=>a[8]-b[8]||a[5]-b[5]).forEach((r,k)=>r.push(k+1));
  for(const [i,ordinal] of rank){
    const chosen=picked.find(p=>p[0]===i);
    audit.push([i,ordinal,start+ordinal,chosen?.[9]??null,...(rejections.get(i)??[null,null,0])]);
  }
  if(picked.length<budget)notes.add('review_short');
}

export function reviewXyz(packet){
  return packet.tables.review_pick.rows.map(([i,ordinal,source,step,time,rank,site,,spot,order])=>{
    const {cell,pbc,origin,atoms}=packet.rows[i].frame;
    const long=atoms.some(a=>+a.id>2147483647);
    const tags=['Properties=species:S:1:pos:R:3:id:I:1'+(long?':source_id:S:1':''),
      'pbc="'+pbc.map(b=>b?'T':'F').join(' ')+'"','length_units=angstrom',
      'source_segment='+packet.settings.segment,'input_index='+ordinal,'source_frame='+source,
      'pick_order='+order,'review_rank='+rank,'review_site='+site,'spot_check='+spot];
    if(step!=null)tags.push('source_step='+step);
    if(time!=null)tags.push('source_time_fs='+time);
    if(cell)tags.push('Lattice="'+cell.flat().join(' ')+'"');
    if(origin?.some(x=>x!==0))tags.push('Origin="'+origin.join(' ')+'"');
    return [atoms.length,tags.join(' '),...atoms.map((a,k)=>
      [a.element,...a.position,...(long?[k+1,a.id]:[a.id])].join(' ')),''].join('\n');
  }).join('');
}
