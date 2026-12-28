import {calculate} from './energy-calculator.mjs';
import {checkedPrediction,run as runEnsemble,settings as planEnsemble} from './potential-ensemble.mjs';
import {firstMismatch,modelSlots} from './potential-model-match.mjs';
import {checkBudget,choice,fail,number} from './potential-study.mjs';
export {catalogue} from './potential-watch-labels.mjs';

function sampled(s,k){return k===s.steps||k%s.watchEvery===0;}
export function budget(n,count,steps){
  checkBudget(n,count,steps);
  // The archive duplicates velocities, thermo, DAT and XYZ alongside the
  // packet. Keep room for full precision forces and optional site moments.
  if(count*(700*n+6400)+1200*n>60*1024*1024)
    fail('结果包预计过大，请增大间隔或减少步数。','Result too large. Increase intervals or run fewer steps.');
}
export function settings(raw,v){
  choice(v.start??'fresh',['fresh','velocities']);
  const base=planEnsemble(raw,v);
  const s={...base,mode:'trajectoryWatch',partner:v.partner??'mattersim',third:v.third??'none',
    watchEvery:number(v.watchEvery??10,1,100000,'复核间隔','Check interval',true),
    warnForce:number(v.warnForce??.2,0,10000,'力差提醒值','Force alert')};
  const issue=firstMismatch(s,[raw]);
  if(issue)throw issue;
  const extra=modelSlots(s).length-1;
  let checks=0,kept=0;
  for(let i=0;i<=s.steps;i++){
    if(sampled(s,i))checks++;
    if(sampled(s,i)||i===s.equilibration||i%s.saveEvery===0)kept++;
  }
  budget(raw.atoms.length,kept+extra*checks,s.steps+1+checks*extra);
  return s;
}
function forceGap(primary,secondary){
  let peak=-1,site,vector,sum=0;
  for(let i=0;i<primary.length;i++){
    const delta=secondary[i].map((x,j)=>x-primary[i][j]),value=Math.hypot(...delta);
    if(value>peak){peak=value;site=i+1;vector=delta;}
    sum+=value*value;
  }
  return [site,peak,Math.sqrt(sum/primary.length),...vector];
}

// A second calculation has no access to the integrator's state, frame,
// random stream or force arrays. It cannot alter a kick or a cell move.
export async function run(raw,input,options={}){
  const s=settings(raw,input),{signal,evaluate=calculate}=options;
  const partners=modelSlots(s).slice(1).map(k=>s[k]);
  const {partner,third,watchEvery,warnForce,...main}=s;
  main.mode='ensembleRun';
  const checks=partners.map(()=>[]),rows=[];
  const run=await runEnsemble(raw,main,{...options,retainStep:k=>sampled(s,k),
    async onStep(p){
      if(sampled(s,p.step)){
        for(const [i,model] of partners.entries()){
          signal?.throwIfAborted();
          const frame=structuredClone(p.frame);
          const out=await evaluate(structuredClone(frame),{model,boundary:'frame'});
          signal?.throwIfAborted();
          const r=checkedPrediction(out,frame,{model});
          const [site,peak,rms,...vector]=forceGap(p.prediction.forces,r.forces);
          const {step,timeFs,stage}=p;
          checks[i].push({r,point:{step,timeFs,stage}});
          rows.push([null,step,timeFs,i+2,null,site,peak,rms,warnForce,+(peak>warnForce),0,0,...vector]);
        }
      }
      await options.onStep?.(p);
    }
  });
  const mainPoints=run.summaries[0].points;
  const indices=new Map(mainPoints.map(({step},i)=>[step,i]));
  let peak,first;
  for(const [k,row] of rows.entries()){
    row[0]=indices.get(row[1]);
    row[4]=mainPoints.length+(row[3]-2)*checks[0].length+Math.floor(k/partners.length);
    if(!peak||row[6]>peak[6])peak=row;
    // If two models raise their first alert on the same step, select the
    // larger gap. An exact tie stays with the earlier model and atom.
    if(row[9]&&(!first||row[1]===first[1]&&row[6]>first[6]))first=row;
  }
  peak[11]=1;
  if(first)first[10]=1;
  mainPoints[0].warnings.push('watchSampling');
  if(first)mainPoints[first[0]].warnings.push('watchAlert');
  for(const series of checks){
    run.series.push(series.map(x=>x.r));
    run.summaries.push({status:'completed',points:series.map(x=>x.point)});
  }
  run.tables.watch_forces={columns:['frame','step','time_fs','model_index','checked_frame','site','max_difference_eV_A',
    'rms_difference_eV_A','threshold_eV_A','triggered','first_exceedance','peak_difference',
    'difference_x_eV_A','difference_y_eV_A','difference_z_eV_A'],rows};
  // A composite result is not an exact single-trajectory checkpoint.
  delete run.settings.checkpoint;
  Object.assign(run.settings,{mode:s.mode,partner,third,watchEvery,warnForce});
  return run;
}
