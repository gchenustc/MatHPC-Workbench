import {pressureFactor} from './energy-calculator.mjs';
import {linspace} from './potential-study.mjs';
import {KB,sum,logSum,effective,weights} from './potential-bias-history.mjs';
import {simulation,random} from './potential-bias-dynamics.mjs';
import {mbar} from './potential-bias-umbrella.mjs';

const temperatures=s=>Array.from({length:s.replicas},(_,i)=>s.temperature*(s.hot/s.temperature)**(i/(s.replicas-1)));
const stream=(seed,i)=>random((seed+Math.imul(0x9e3779b9,i))>>>0);
export function exchangeLog(a,b,Ea,Eb){return (1/(KB*a)-1/(KB*b))*(Ea-Eb);}
async function replicas(api,f,s,warn){
  const exchange=s.mode==='biasExchange',Ts=exchange?temperatures(s):[s.temperature,s.temperature];
  const sims=Ts.map((temperature,i)=>simulation(api,f,{...s,cvs:[],temperature},stream(s.seed,i)));
  const at=Ts.map((_,i)=>i),who=at.slice(),rng=stream(s.seed,sims.length);
  const visits=api.table('bias_replica',['frame','step','walker','state','target_K','energy_eV']);
  const swaps=exchange&&api.table('bias_swaps',['step','state_low','state_high','walker_low','walker_high','log_ratio','accepted']);
  const trips=Ts.map(()=>({start:null,side:null,n:0}));
  for(const sim of sims)await sim.init();
  for(let step=0;step<=s.steps;step++){
    if(step)for(const [i,sim] of sims.entries())await sim.advance(step,{temperature:Ts[at[i]],pressure:null});
    if(exchange&&step&&step%s.exchange===0){
      const odd=Ts.length===2?0:(step/s.exchange-1)%2;
      for(let k=odd;k<Ts.length-1;k+=2){
        const l=k+1,a=who[k],b=who[l];
        const log=exchangeLog(Ts[k],Ts[l],sims[a].r.energy,sims[b].r.energy);
        const accept=Math.log(rng.uniform())<log;
        swaps.push([step,k+1,l+1,a+1,b+1,log,+accept]);
        if(accept){
          sims[a].rescale(Ts[l]/Ts[k]);sims[b].rescale(Ts[k]/Ts[l]);
          at[a]=l;at[b]=k;who[k]=b;who[l]=a;
        }
      }
    }
    sims.forEach((sim,i)=>{
      sim.record(step,{temperature:Ts[at[i]],pressure:null},at[i]+1);
      visits.push([i*(s.steps+1)+step,step,i+1,at[i]+1,Ts[at[i]],sim.r.energy]);
      const trip=trips[i];
      if(at[i]===0||at[i]===Ts.length-1){
        trip.start??=at[i];
        if(trip.side!==null&&trip.side!==at[i]&&at[i]===trip.start)trip.n++;
        trip.side=at[i];
      }
    });
  }
  sims.forEach(sim=>api.segment(sim.series,sim.points));
  if(exchange){
    const report=api.table('bias_trips',['walker','round_trips']);
    trips.forEach((trip,i)=>report.push([i+1,trip.n]));
    warn('biasExchange');
    if(trips.some(t=>!t.n))warn('biasShort');
  }
}
export function reduced(state,r,ref){
  return ((r.energy-ref.energy)+state.pressure*(r.volume-ref.volume)/pressureFactor)/(KB*state.temperature);
}
// Discrete expanded NPT ensemble. Each (T,P) has a frozen statistical
// bias f_k fitted by MBAR to independent NPT windows. Propose +/- one
// grid step on a uniformly selected axis. At the boundary this can be a
// null proposal, preserving symmetry. No simulated time is inferred.
async function expanded(api,f,s,warn){
  const T=temperatures(s),P=linspace(s.pressureGPa,s.highP,s.pressures);
  const states=T.flatMap((temperature,i)=>P.map((pressure,j)=>({temperature,pressure,i,j})));
  const rng=stream(s.seed,states.length+1),data=[],discard=Math.floor(s.pilot/2);
  const pilots=api.table('bias_pilot',['frame','state','target_K','target_GPa','used']);
  for(const [k,c] of states.entries()){
    const sim=simulation(api,f,{...s,cvs:[],temperature:c.temperature},stream(s.seed,k));
    await sim.init();
    for(let step=0;step<=s.pilot;step++){
      if(step)await sim.advance(step,c);
      sim.record(step,c,k+1);
      pilots.push([api.index+step,k+1,c.temperature,c.pressure,+(step>discard)]);
      if(step>discard)data.push(sim.r);
    }
    api.segment(sim.series,sim.points);
  }
  warn('biasExchange');
  const count=s.pilot-discard,ref=data[0];
  const u=data.map(r=>states.map(c=>reduced(c,r,ref)));
  const fit=mbar(u,states.map(()=>count));
  api.table('bias_pilot_fit',['ref_energy_eV','ref_volume_A3','converged','residual','used_per_state'])
    .push([ref.energy,ref.volume,+fit.converged,fit.err,count]);
  if(!fit.converged){warn('biasFitFailed');return;}
  // Bidirectional MBAR overlap O_ij = N_j sum_n W_ni W_nj.
  const prob=u.map((v,t)=>v.map((x,k)=>Math.exp(fit.f[k]-x-fit.den[t])));
  const links=api.table('bias_mix_overlap',['state_i','state_j','overlap']);
  const supported=new Set([0]);
  for(let i=0;i<states.length;i++)for(let j=0;j<i;j++){
    const overlap=count*sum(prob.map(a=>a[i]*a[j]));
    links.push([j+1,i+1,overlap]);
  }
  for(const i of supported)for(const [a,b,o] of links)if(o>.001&&(a===i+1||b===i+1))supported.add(a+b-i-2);
  if(supported.size<states.length)warn('biasDisconnected');
  const sim=simulation(api,f,{...s,cvs:[]},stream(s.seed,states.length));
  await sim.init();
  const samples=[],visits=states.map(()=>0);
  const moves=api.table('bias_moves',['frame','step','from_state','to_state','log_ratio','accepted']);
  const prod=api.table('bias_production',['frame','step','state','target_K','target_GPa','statistical_bias_kT','used']);
  let current=0;
  for(let step=0;step<=s.steps;step++){
    if(step)await sim.advance(step,states[current]);
    if(step&&step%s.exchange===0){
      let {i,j}=states[current];
      const sign=rng.uniform()>.5?1:-1;
      if(rng.uniform()>.5)i+=sign;else j+=sign;
      if(i>=0&&j>=0&&i<T.length&&j<P.length){
        const to=i*P.length+j;
        const log=fit.f[to]-fit.f[current]+reduced(states[current],sim.r,ref)-reduced(states[to],sim.r,ref);
        const accept=Math.log(rng.uniform())<log;
        moves.push([api.index+step,step,current+1,to+1,log,+accept]);
        if(accept){sim.rescale(states[to].temperature/states[current].temperature);current=to;}
      }
    }
    const c=states[current];
    sim.record(step,c,current+1);
    prod.push([api.index+step,step,current+1,c.temperature,c.pressure,-fit.f[current],+(step>s.burn)]);
    if(step>s.burn){
      const q=states.map(a=>reduced(a,sim.r,ref));
      samples.push({r:sim.r,q,den:logSum(q.map((x,k)=>fit.f[k]-x))});visits[current]++;
    }
  }
  api.segment(sim.series,sim.points);
  const report=api.table('bias_grid',['state','target_K','target_GPa','offset_kT','visits','weight_ESS','supported','mean_energy_eV','mean_volume_A3']);
  states.forEach((c,k)=>{
    const w=weights(samples.map(z=>-z.q[k]-z.den)),ess=effective(w);
    const ok=supported.has(k)&&visits[k]>=10&&ess>=50&&count>=10;
    const avg=key=>ok?sum(samples.map(({r},i)=>r[key]*w[i])):null;
    report.push([k+1,c.temperature,c.pressure,fit.f[k],visits[k],ess,+ok,avg('energy'),avg('volume')]);
    if(!ok)warn('biasShort');
  });
  warn('biasEstimate');
}
export function ensembleRun(api,f,s,warn){
  return (s.mode==='biasExpanded'?expanded:replicas)(api,f,s,warn);
}
