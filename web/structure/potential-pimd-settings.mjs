import {baseSettings,choice,fail,freeFrame,number} from './potential-study.mjs';
import {masses} from './potential-ensemble-settings.mjs';

const compare=[['single','仅选定副本数','Selected bead count'],
  ['classical','加算经典极限','Include classical limit'],['ladder','从 1 逐级加倍','Double from one bead']];
export const catalogue={pimd:{
  group:'dynamics',title:['PIMD · 核量子效应','PIMD · quantum nuclei'],
  hint:['定容环聚合物平衡采样。帧显示各原子环的质心及其单点势能，核动能与副本平均势能见专表。忽略核交换与跨周期绕行。请确认势适用于轻元素，分别收敛副本数与步长。采样顺序不提供真实扩散或光谱。',
    'Fixed-volume equilibrium ring polymers. Frames show centroids and their single-point energies. Use the tables for nuclear kinetic energy and bead averages. Exchange and periodic winding are omitted. Check light-element validity and converge beads and step size separately. Sampling does not yield physical diffusion or spectra.'],
  fields:[
    {key:'temperature',label:['温度 (K)','Temperature (K)'],value:300,min:1,max:5000},
    {key:'beads',label:['副本数 P','Beads P'],value:4,min:1,max:64,step:1,
      help:['P=1 为经典极限。低温和高频模式通常需要更多副本。','P=1 is classical. Low temperatures and high frequencies generally require more beads.']},
    {key:'comparison',label:['副本对照','Bead comparison'],value:'classical',options:compare,when:v=>v.beads>1,
      help:['逐级加倍会追加选定的副本数。各段从同一结构独立起跑。','Doubling includes the selected final count. Segments start independently from the same geometry.']},
    {key:'steps',label:['每段总步数','Steps per segment'],value:200,min:1,max:100000,step:1},
    {key:'equilibration',label:['其中平衡步数','Equilibration steps'],value:50,min:0,max:99999,step:1,
      help:['起点的副本完全重合。统计从平衡后第一步开始，需留足时间让环展开。','All beads coincide initially. Give the rings time to spread before production.']},
    {key:'dt',label:['采样步长 (fs)','Sampling step (fs)'],value:.25,min:.001,max:2},
    {key:'saveEvery',label:['质心存帧间隔 (步)','Centroid interval (steps)'],value:10,min:1,max:100000,step:1},
    {key:'halfStep',label:['最大 P 再算半步长','Repeat largest P at half step'],value:false,more:true,
      help:['总步数、平衡步、分块和存帧间隔加倍，采样时长保持相同。','Double all step counts and intervals to keep the sampling duration fixed.']},
    {key:'blockSize',label:['分块步数','Steps per block'],value:25,min:1,max:100000,step:1,more:true,
      help:['均值取全部生产步。标准误取至少两个等长整块，尾部不足一块时不参与标准误。增加块长直至误差稳定。','Means use every production step. Standard errors use at least two full blocks, excluding a short tail. Increase block length until errors stabilize.']},
    {key:'tauFs',label:['质心摩擦时间 (fs)','Centroid friction time (fs)'],value:25,min:.001,max:100000,more:true,
      help:['局域 Langevin 热浴。质心摩擦率为 1/τ，其余模式采用 2ω。保留整体平动。','Local Langevin bath with centroid friction 1/τ and 2ω for internal modes. Overall translation is retained.']},
    {key:'seed',label:['随机种子','Random seed'],value:1,min:0,max:4294967295,step:1,more:true}
  ]
}};

export function schedule(s){
  const trials=[];
  function add(beads,k=1){
    // Match the selected bead count to its stand-alone run. Give comparison
    // segments separate streams for combining the estimated uncertainties.
    const seed=k===1&&beads===s.beads?s.seed:(s.seed+Math.imul(0x9e3779b9,beads+65*(k-1)))>>>0;
    trials.push({...s,beads,seed,dt:s.dt/k,steps:s.steps*k,equilibration:s.equilibration*k,
      blockSize:s.blockSize*k,saveEvery:s.saveEvery*k});
  }
  if(s.comparison==='ladder')for(let j=1;j<s.beads;j*=2)add(j);
  if(s.comparison==='classical'&&s.beads>1)add(1);
  add(s.beads);
  if(s.halfStep)add(s.beads,2);
  return trials;
}

export function settings(frame,v){
  const base=baseSettings(frame,{...v,task:'pimd'});
  freeFrame(frame);
  masses(frame);
  const steps=number(v.steps??200,1,100000,'总步数','Steps',true);
  const beads=number(v.beads??4,1,64,'副本数','Beads',true);
  const dt=number(v.dt??.25,.001,2,'采样步长','Sampling step');
  const s={...base,beads,dt,steps,integrator:'BCOCB',thermostat:'PILE-L',
    comparison:beads===1?'single':choice(v.comparison??'classical',compare.map(x=>x[0])),
    halfStep:choice(v.halfStep??false,[true,false]),
    temperature:number(v.temperature??300,1,5000,'温度','Temperature'),
    equilibration:number(v.equilibration??Math.floor(steps/4),0,steps-1,'平衡步数','Equilibration steps',true),
    saveEvery:number(v.saveEvery??10,1,100000,'存帧间隔','Frame interval',true),
    blockSize:number(v.blockSize??25,1,100000,'分块步数','Steps per block',true),
    tauFs:number(v.tauFs??25,dt,1e5,'质心摩擦时间','Centroid friction time'),
    seed:number(v.seed??1,0,4294967295,'随机种子','Seed',true)};
  const n=frame.atoms.length,trials=schedule(s);
  const frames=trials.length*(2+Math.floor((steps-1)/s.saveEvery)+Number(s.equilibration%s.saveEvery!==0));
  const pathSites=n*trials.reduce((sum,t)=>sum+t.beads,0);
  const work=n*trials.reduce((sum,t)=>sum+(t.steps+1)*t.beads,0);
  if(frames>20000||n*frames>150000||pathSites>250000||
      frames*(700*n+4800)+pathSites*530+n*trials.length*250>56*1024*1024)
    fail('预计结果过大，请增大存帧间隔或拆开对照。','Large output. Increase the frame interval or split the comparisons.');
  if(work>20000000)fail('本次势函数计算过多，请减少副本、原子或步数。','Too many potential evaluations. Reduce beads, atoms or steps.');
  return s;
}
