// Continuous-time, single-tracer, rejection-free jump process.
// https://kmos.readthedocs.io/en/latest/topic_guides/kmc_concept.html
import {randomState,randomStream} from './potential-ensemble-bath.mjs';
import {checkedRate} from './potential-kinetics-rates.mjs';
import {budget,check,ensure,numericRows,retain} from './potential-kinetics-common.mjs';

function alternating(s,packet){
  const {temperature,forward,reverse}=checkedRate(packet,s.rateRow);
  const input=[1,2].flatMap(id=>[-s.jumpA,s.jumpA].map(dx=>[id,3-id,dx,0,0,id===1?forward:reverse]));
  return {input,temperature,dimension:1};
}

const key=(from,to,d)=>[from,to,...d].join(',');
export function prepare(f,s,packet){
  const {input,temperature,dimension}=s.networkMode==='chain'?alternating(s,packet):
    {input:numericRows(s.channels,6,2000),temperature:null,dimension:s.dimension};
  ensure(input.length,'请填写跃迁通道或选择交替链。','Enter channels or select the alternating chain.');
  const graph=new Map(),lookup=new Map(),edges=[];
  for(const [i,[from,to,x,y,z,rate]] of input.entries()){
    const d=[x,y,z];
    ensure([from,to].every(id=>Number.isSafeInteger(id)&&id>=1&&id<=1e6)&&rate>=1e-35&&rate<=1e35&&
      d.every((x,k)=>Math.abs(x)<=1e5&&(k<dimension||x===0))&&(from!==to||d.some(x=>x!==0)),
      '请核对第 '+(i+1)+' 个通道。须用正整数状态号、正速率和所选维度的有效位移。',
      'Check channel '+(i+1)+'. Use positive integer states, positive rates and displacements consistent with the dimension.');
    const k=key(from,to,d);
    ensure(!lookup.has(k),'同一起点、终点和位移的通道重复，请先合并其速率。','Repeated channel. Combine rates with the same endpoints and displacement.');
    for(const id of [from,to])if(!graph.has(id))graph.set(id,{id,out:[],time:0,visits:0,rate:0});
    const edge={id:i+1,from,to,d,rate,count:0};
    graph.get(from).out.push(edge);lookup.set(k,edge);edges.push(edge);
  }
  const start=graph.get(s.initialState);
  ensure(start?.out.length,'初始状态需要至少一条出通道。','The initial state needs an outgoing edge.');
  const states=[...graph.values()];
  for(const state of states){
    // Increasing rates keep small contributions representable in the CDF.
    state.out.sort((a,b)=>a.rate-b.rate);
    for(const edge of state.out){
      edge.cumulative=state.rate+=edge.rate;
      edge.reverse=lookup.get(key(edge.to,edge.from,edge.d.map(x=>-x)));
    }
  }
  const reached=new Set([start]);
  for(const state of reached)for(const edge of state.out)reached.add(graph.get(edge.to));
  ensure(reached.size===states.length,'有初始状态不可达的状态，请检查有向通道。','Some states cannot be reached from the initial state. Check the directed edges.');
  // A reversible graph admits single-valued log π at each state. The
  // difference across a paired edge is log(k_forward/k_reverse). This
  // checks cycles and inequivalent channels, including periodic self-hops.
  for(const root of states){
    if(root.logPi!==undefined)continue;
    root.logPi=0;
    const connected=new Set([root]);
    for(const state of connected)for(const edge of state.out){
      if(!edge.reverse)continue;
      const next=graph.get(edge.to),want=state.logPi+Math.log(edge.rate)-Math.log(edge.reverse.rate);
      if(next.logPi===undefined){next.logPi=want;connected.add(next);}
      edge.residual=next.logPi-want;
    }
  }
  const maxRate=Math.max(...states.map(x=>x.rate));
  const duration=s.timeMode==='seconds'?s.durationSec:s.waits/maxRate;
  budget(duration>=1e-40&&duration<=1e40&&duration*maxRate*s.walkers<=4e6&&s.walkers*s.intervals<=2e6);
  return {graph,edges,start,states,dimension,temperature,duration};
}

function draw(state,u){
  const target=u*state.rate;
  let lo=0,hi=state.out.length-1;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(target<state.out[mid].cumulative)hi=mid;
    else lo=mid+1;
  }
  return state.out[lo];
}

export function execute({api,s,packet,plan,notes,options}){
  const {graph,edges,states,start,dimension,duration,temperature}=plan;
  retain(api,packet,[packet.rows.at(-1)]);
  const data=api.table('kmc_diffusion',['elapsed_s','events_mean','msd_A2','centered_A2','diffusion_cm2_s',
    'mean_x_A','mean_y_A','mean_z_A','dimension','temperature_K']);
  const channels=api.table('kmc_edges',['channel','from_state','to_state','dx_A','dy_A','dz_A','rate_s_1',
    'reverse_id','log_balance_error','event_count']);
  const occupancy=api.table('kmc_states',['state','exit_rate_s_1','visit_count','time_fraction','absorbing']);
  const trace=api.table('kmc_trace',['elapsed_s','state','x_A','y_A','z_A','event_count']);
  const bins=Array.from({length:s.intervals+1},(_,i)=>({t:duration*(i/s.intervals),mean:[0,0,0],events:0,m2:0,raw:0}));
  const rng=randomStream(randomState(s.seed));
  // Use more than a 32-bit variate for disparate rates. Keep endpoints open.
  const uniform=()=>((rng.uniform()*4294967296-.5)*1048576+Math.floor(rng.uniform()*1048576)+.5)/4503599627370496;
  const wait=state=>state.rate?-Math.log(uniform())/state.rate:Infinity;
  let jumps=0;
  for(let i=1;i<=s.walkers;i++){
    check(options);
    let state=start,events=0,arrival=0,next=wait(state);
    state.visits++;
    const position=[0,0,0];
    for(const bin of bins){
      // Carry the scheduled jump across observation times. Observation bins
      // must not change the stochastic trajectory or consume random numbers.
      while(next<=bin.t){
        if(++jumps%4096===0){check(options);budget(jumps<=5000000);}
        const edge=draw(state,uniform());
        state.time+=next-arrival;
        arrival=next;events++;edge.count++;
        for(let k=0;k<dimension;k++)position[k]+=edge.d[k];
        state=graph.get(edge.to);state.visits++;
        next=arrival+wait(state);
      }
      if(i===1)trace.push([bin.t,state.id,...position,events]);
      bin.events+=events;
      for(let k=0;k<dimension;k++){
        const x=position[k],d=x-bin.mean[k];
        bin.mean[k]+=d/i;
        bin.m2+=d*(x-bin.mean[k]); // Welford's centered displacement sum
        bin.raw+=x*x;
      }
    }
    state.time+=duration-arrival;
    if(i%16===0)options.progress?.({fraction:.99*i/s.walkers,step:i,count:s.walkers});
  }
  for(const bin of bins){
    const variance=bin.m2/(s.walkers-1);
    const D=bin.t&&bin.events?variance*1e-16/(2*dimension*bin.t):null;
    data.push([bin.t,bin.events/s.walkers,bin.raw/s.walkers,variance,D,...bin.mean,dimension,temperature]);
  }
  for(const edge of edges){
    channels.push([edge.id,edge.from,edge.to,...edge.d,edge.rate,edge.reverse?.id??null,edge.residual??null,edge.count]);
    if(!edge.reverse)notes.add('kmc_reverse');
    if(Math.abs(edge.residual)>1e-7)notes.add('kmc_balance');
    if(edge.rate/graph.get(edge.from).rate<1e-14)notes.add('kmc_rare');
  }
  for(const state of states){
    occupancy.push([state.id,state.rate,state.visits,state.time/(duration*s.walkers),+!state.rate]);
    if(!state.rate)notes.add('kmc_trap');
  }
  if(jumps<10*s.walkers||states.some(x=>!x.visits))notes.add('kmc_sparse');
  notes.add(s.networkMode==='chain'?'kmc_chain':'kmc_manual');
  notes.add('kmc_finite');
}
