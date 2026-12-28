// Bracket crossings of the *relaxed* H_B/N_B - H_A/N_A, at fixed external
// pressure. Do not mix the energy origins of different potentials.
import {potentials,pressureFactor} from './energy-calculator.mjs';
import {list} from './potential-finite-t-common.mjs';
import {fail} from './potential-study.mjs';

export function bracketPlan(s){
  s.models=[s.model,s.partner,...(s.third==='none'?[]:[s.third])];
  if(new Set(s.models.map(m=>potentials[m].digest)).size!==s.models.length)
    fail('请使用不同模型文件比较相变压力。','Compare phase brackets using distinct model files.');
  s.grid=list(s.pressures,-1000,1000,24);
  if(s.grid.length<2||s.grid.some((p,i)=>i&&p<=s.grid[i-1]))
    fail('请按递增顺序给出至少两个压力。','Supply at least two pressures in strictly increasing order.');
  return (s.grid.length+(s.grid.length-1)*s.rounds)*s.models.length;
}

// A tie can sit between strict signs. Narrow each outer side in turn, leaving
// the unresolved near-zero band inside the interval. Never cross a failed run.
export async function refineBrackets(s,compute){
  const samples=new Map(),brackets=[];
  async function at(p,round){
    const x=await compute(p);
    const sign=Number.isFinite(x.gap)?(Math.abs(x.gap)<=s.tie?0:Math.sign(x.gap)):null;
    const row={...x,p,round,sign};
    samples.set(p,row);
    return row;
  }
  let last=null,near=[];
  for(const p of s.grid){
    const row=await at(p,0);
    if(row.sign===null){last=null;near=[];continue;}
    if(!row.sign){near.push(row);continue;}
    if(last&&last.sign!==row.sign){
      let left=last,right=row,iterations=0,blocked=false;
      while(right.p-left.p>s.width&&iterations<s.rounds){
        const a=near[0]?.p??right.p,b=near.at(-1)?.p??left.p;
        const mid=a-left.p>=right.p-b?(left.p+a)/2:(b+right.p)/2;
        if(samples.has(mid))break;
        const x=await at(mid,++iterations);
        if(x.sign===null){blocked=true;break;}
        if(!x.sign)near=near.concat(x).sort((a,b)=>a.p-b.p);
        else if(x.sign===left.sign)left=x;
        else right=x;
        near=near.filter(t=>t.p>left.p&&t.p<right.p);
      }
      if(!blocked)brackets.push({left,right,iterations,near:near.length,met:right.p-left.p<=s.width});
    }
    last=row;near=[];
  }
  return {samples:[...samples.values()].sort((a,b)=>a.p-b.p),brackets};
}

export function intersectBrackets(byModel){
  // Opposite orderings in different potentials are different transitions.
  let common=byModel[0].slice();
  for(const intervals of byModel.slice(1)){
    const next=[];
    for(const a of common)for(const b of intervals){
      if(a.left.sign!==b.left.sign)continue;
      const left=a.left.p>=b.left.p?a.left:b.left;
      const right=a.right.p<=b.right.p?a.right:b.right;
      // Both ends have strict, nonzero signs. A shared endpoint alone is
      // excluded as a crossing by the sampled enthalpies themselves.
      if(left.p<right.p)next.push({left,right,met:a.met&&b.met});
    }
    common=next;
  }
  return common;
}

export async function brackets(ctx,frames){
  const {api,s,warn,relax}=ctx;
  const samples=api.table('pressure_gaps',['frame','partner_frame','model_index','target_GPa','delta_H_eV_atom',
    'volume_gap_A3_atom','gap_sign','refinement','converged']);
  const totals=api.table('pressure_phases',['frame','model_index','phase','target_GPa','atoms','energy_eV','volume_A3',
    'enthalpy_eV_atom','residual_eV_A','stress_residual_GPa','converged']);
  const bounds=api.table('pressure_bounds',['frame','upper_frame','model_index','lower_GPa','upper_GPa','width_GPa',
    'lower_gap_eV_atom','upper_gap_eV_atom','refinements','near_ties','width_met']);
  const common=api.table('pressure_overlap',['frame','lower_GPa','upper_GPa','width_GPa','lower_sign','width_met']);
  const byModel=[];
  warn('matPhaseIdentity');
  for(const [index,model] of s.models.entries()){
    async function phase(i,P){
      const f=frames[i],n=f.atoms.length;
      const {r,status,point,ok,stress}=await relax(f,P,model);
      const h=ok?(r.energy+r.volume*P/pressureFactor)/n:null;
      const frame=api.segment([r],[{...point,stage:i+1}],status);
      totals.push([frame,index+1,i+1,P,n,r.energy,r.volume,h,point.residual,stress,+ok]);
      return {frame,h,ok,v:r.volume/n};
    }
    const out=await refineBrackets(s,async p=>{
      const a=await phase(0,p),b=await phase(1,p);
      return {a,b,gap:a.ok&&b.ok?b.h-a.h:null};
    });
    for(const x of out.samples){
      const valid=x.sign!==null;
      samples.push([x.a.frame,x.b.frame,index+1,x.p,x.gap,valid?x.b.v-x.a.v:null,x.sign,x.round,+valid]);
      if(!valid)warn('matPressureGap');
      if(x.sign===0)warn('matNearTie');
    }
    for(const {left,right,iterations,near,met} of out.brackets){
      bounds.push([left.a.frame,right.a.frame,index+1,left.p,right.p,right.p-left.p,left.gap,right.gap,iterations,near,+met]);
      if(!met)warn('matBracketWide');
    }
    if(!out.brackets.length)warn('matNoBracket');
    byModel.push(out.brackets);
  }
  for(const {left,right,met} of intersectBrackets(byModel))
    common.push([left.a.frame,left.p,right.p,right.p-left.p,left.sign,+met]);
  if(!common.length)warn('matNoOverlap');
}
