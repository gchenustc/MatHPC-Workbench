import {calculatorFrame,pressureFactor} from './energy-calculator.mjs';
import {optimizerSettings,relaxGeometry} from './potential-optimization.mjs';
import {phaseComparison} from './potential-phases.mjs';
import {fitEOS} from './potential-eos.mjs';
import {geometrySpace} from './potential-constraints.mjs';
import {neighborTable} from './local-order.mjs';
import {dot,norm} from './periodic-distance.mjs';
import {baseSettings,choice,checkBudget,fail,formula,linspace,number,progressSlice,rand,requireBulk,species,study} from './potential-study.mjs';

export const pressureTasks={
  batch:['energy','批量单点与排序','Batch ranking','按约分后组成和周期边界分别排序。','Rank within each reduced composition and boundary type.'],
  search:['energy','扰动与再优化','Perturb and relax','原始结构和随机扰动结构分别优化，仅对收敛候选排序。','Relax the original and perturbed structures. Rank converged candidates only.'],
  pressure:['pressure','逐压力优化','Relax at pressures','升压或降压，逐点查看晶格、焓和近邻。','Follow the cell, enthalpy and neighbors as pressure rises or falls.'],
  cycle:['pressure','加压与卸压','Load and unload','由低到高再返回，比较两条路径。','Compress and return along the same pressure grid.'],
  phases:['pressure','多相焓比较','Phase comparison','选择同组成的多个结构。仅在完整、已收敛网格中估算交叉。','Select structures of one composition. Estimate crossings only on complete converged grids.'],
  screen:['pressure','高压构型筛选','High-pressure screening','同一外压下优化各个起点，比较每原子焓。','Relax candidates at one pressure and compare enthalpy per atom.']
};
const isMulti=key=>['batch','phases','screen'].includes(key);
export function pressureSettings(frame,v,{frames=[frame]}={}){
  const s=baseSettings(frame,v),key=s.mode;
  if(!frames?.length||frames.length>64||(['phases','screen'].includes(key)&&frames.length<2))
    fail('请同时选择 2 到 64 个候选结构。','Select 2 to 64 candidates together.');
  if(isMulti(key)){
    for(const item of frames)baseSettings(item,v);
    if(key!=='batch'&&new Set(frames.map(formula)).size!==1)
      fail('各候选的约分化学式须一致。','Use candidates with identical reduced composition.');
  }
  if(key==='batch'){
    checkBudget(frames.reduce((n,f)=>n+f.atoms.length,0),1);
    return s;
  }
  if(key==='search'){
    s.repeats=number(v.repeats??3,1,32,'扰动次数','Perturbations',true);
    s.amplitude=number(v.amplitude??.1,.001,2,'扰动半径','Perturbation radius');
    s.seed=number(v.seed??1,0,0xffffffff,'随机种子','Seed',true);
  }else{
    frames.forEach(f=>requireBulk(calculatorFrame(f)));
    if(key==='screen')s.pressures=[number(v.pressureGPa??0,-1000,1000,'外压','Pressure')];
    else{
      const start=number(v.startPressure??0,-1000,1000,'起始压力','Starting pressure'),
        end=number(v.endPressure??10,-1000,1000,'终止压力','Final pressure');
      if(key==='cycle'&&end<=start)fail('循环的终点压力应高于起点。','Use a higher peak pressure than the starting pressure.');
      s.pressures=linspace(start,end,number(v.points??5,2,31,'压力点数','Pressure points',true));
      if(key==='cycle')s.pressures.push(...s.pressures.slice(0,-1).reverse());
      s.cutoff=number(v.cutoff??2.5,.1,12,'近邻截断','Neighbor cutoff');
    }
  }
  s.optimizers=frames.map((item,i)=>optimizerSettings(item,{...v,cellMode:key==='search'?v.cellMode:
      choice(v.pressureCell??'full',['volume','diagonal','full']),pressureGPa:s.pressures?.[0]??v.pressureGPa,
    lockBasis:v.bases?.[i]??v.lockBasis}));
  checkBudget(frames.reduce((n,f)=>n+f.atoms.length,0),s.pressures?.length??(s.repeats+1),
    (s.pressures?.length??(s.repeats+1))*(s.optimizers[0].steps+1));
  return s;
}
export function attachEOS(run,kind){
  const tables=run.tables??={},params=[],curves=[];
  for(const [i,series] of run.series.entries()){
    try{
      const fit=fitEOS(series.map(r=>r.volume),series.map(r=>r.energy),kind);
      params.push([i+1,fit.v0,fit.e0,fit.b0,fit.bPrime,fit.rmse]);
      curves.push(...fit.curve.map(([v,e,p])=>[v,e,p,i+1]));
    }catch(e){
      if(!e.english)throw e;
      for(const point of run.summaries[i].points)point.warnings=[...(point.warnings??[]),'eos_unresolved'];
    }
  }
  if(params.length){
    tables.eos={columns:['model','V0_A3','E0_eV','B0_GPa','Bprime','RMSE_eV'],rows:params};
    tables.eos_curve={columns:['volume_A3','energy_eV','pressure_GPa','model'],rows:curves};
  }
  run.settings.eos=kind;
  return run;
}
function rankings(api,candidates){
  const rows=api.table('ranking',['frame','candidate','group','atoms','energy_eV_atom','objective_eV_atom','delta_eV_atom','rank','eligible']);
  const groups=new Map();
  for(const c of candidates){
    const f=c.r.frame,key=formula(f)+' '+f.pbc.join('');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(c);
  }
  let i=0;
  for(const group of groups.values()){
    i++;
    const candidates=group.filter(c=>c.ok).sort((a,b)=>a.h-b.h);
    for(const c of [...candidates,...group.filter(c=>!c.ok)]){
      const n=c.r.frame.atoms.length;
      rows.push([c.frame,c.id,i,n,c.r.energy/n,c.h,c.ok?c.h-candidates[0].h:null,c.ok?1+candidates.filter(b=>b.h<c.h-1e-10).length:null,+c.ok]);
    }
  }
}
function perturb(f,s,settings,random){
  const g=geometrySpace(f,settings),dx=Array(g.size).fill(0);
  for(let i=0;i<g.base;i+=3){
    const z=random()*2-1,t=2*Math.PI*random(),r=s.amplitude*Math.cbrt(random()),rho=r*Math.sqrt(1-z*z);
    dx[i]=rho*Math.cos(t);dx[i+1]=rho*Math.sin(t);dx[i+2]=r*z;
  }
  return g.satisfy(g.move(f,dx));
}
function latticeRow(index,p,phase,branch,r,cutoff,ok){
  const f=r.frame,cell=f.cell,angles=[[1,2],[0,2],[0,1]].map(([a,b])=>Math.acos(Math.max(-1,Math.min(1,
    dot(cell[a],cell[b])/(norm(cell[a])*norm(cell[b])))))*180/Math.PI);
  const nb=neighborTable(f,cutoff,f.pbc,undefined,1024);
  const counts=f.atoms.map((_,i)=>nb.shell(i).length);
  return [index,p,phase,branch,r.volume/f.atoms.length,...cell.map(norm),...angles,r.pressure,
    Math.min(...counts),counts.reduce((a,b)=>a+b,0)/counts.length,Math.max(...counts),r.minDistance,+ok];
}
export async function runPressure(frame,s,options={}){
  const frames=options.frames?.length?options.frames:[frame],n=s.mode==='search'?s.repeats+1:frames.length,
    api=study(s,options,n),candidates=[],samples=[],random=rand(s.seed);
  if(s.mode==='batch'){
    for(const [i,f] of frames.entries()){
      const r=await api.predict(f),k=api.segment([r],[{step:0}]);
      candidates.push({frame:k,id:i+1,r,h:r.energy/f.atoms.length,ok:true});
    }
    rankings(api,candidates);return api.finish();
  }
  const lattice=s.cutoff&&api.table('lattice',['frame','target_GPa','candidate','branch','volume_A3_atom','a_A','b_A','c_A',
    'alpha_deg','beta_deg','gamma_deg','pressure_GPa','coord_min','coord_mean','coord_max','shortest_A','converged']);
  const pressures=s.pressures??[s.optimizers[0].pressureGPa??0];
  for(let i=0;i<n;i++){
    const src=calculatorFrame(frames[s.mode==='search'?0:i]),cfg=s.optimizers[s.mode==='search'?0:i];
    let f=s.mode==='search'&&i?perturb(src,s,cfg,random):src;
    for(const [k,p] of pressures.entries()){
      const out=await relaxGeometry(f,{...cfg,pressureGPa:p},{...options,reference:s.mode==='search'?src:f,
        progress:progressSlice(options.progress,i*pressures.length+k,n*pressures.length)});
      const r=out.series[0].at(-1),{status,points}=out.summaries[0],point=points.at(-1),ok=status==='converged';
      const h=r.energy+(r.volume??0)*p/pressureFactor;
      const index=api.segment([r],[{...point,targetPressure:cfg.cellMode==='fixed'?null:p,stage:i+1,iteration:point.step}],status);
      if(s.mode==='search'&&cfg.rules)for(const [name,t] of Object.entries(out.tables)){
        if(name==='relaxation')continue;
        const tab=api.run.tables[name]??={columns:t.columns,rows:[]};
        for(const [frame,...rest] of t.rows)if(frame===points.length-1)tab.rows.push([index,...rest]);
      }
      candidates.push({frame:index,id:i+1,r,h:h/r.frame.atoms.length,ok});
      if(lattice){
        // The first endpoint takes the direction of the first interval.
        // At a cycle's peak the incoming interval is still loading.
        const ascending=k?p>pressures[k-1]:pressures[1]>p;
        lattice.push(latticeRow(index,p,i+1,ascending?1:-1,r,s.cutoff,ok));
      }
      if(s.mode==='phases')samples.push({phase:i+1,frame:index,pressure:p,energy:r.energy,volume:r.volume,composition:species(f),converged:ok});
      f=r.frame;
    }
  }
  if(samples.length)Object.assign(api.run.tables,phaseComparison(samples).tables);
  if(['screen','search'].includes(s.mode))rankings(api,candidates);
  return api.finish();
}
