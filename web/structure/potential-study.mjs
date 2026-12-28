// Shared input checks, progress, and numeric result assembly for potential studies.
import {calculate,calculatorFrame,checkModel,modelOptions} from './energy-calculator.mjs';

export function fail(zh,en){throw Object.assign(Error(zh),{english:en});}
export function number(x,lo,hi,cn,en,integer=false){
  if(!Number.isFinite(x)||x<lo||x>hi||integer&&!Number.isInteger(x))
    fail(cn+'须在 '+lo+' 到 '+hi+' 之间'+(integer?'，并取整数。':'。'),
      en+' must be '+(integer?'an integer ':'')+'between '+lo+' and '+hi+'.');
  return x;
}
export function choice(x,allowed){
  if(!allowed.includes(x))fail('计算选项不适用，请重新选择。','Invalid option. Choose an available setting.');
  return x;
}
export function linspace(a,b,n){
  if(a===b&&n>1)fail('范围的起点和终点不能相同。','Start and end must differ.');
  return Array.from({length:n},(_,i)=>i===n-1?b:a+(b-a)*i/(n-1));
}
export function requireBulk(f){
  if(!f.cell||!f.pbc?.every(Boolean))fail('这项计算要求三轴周期晶胞。','This task requires a cell with full periodicity.');
}
export function freeFrame(raw){
  if(raw.atoms.some(a=>a.movable?.includes(false)))fail('当前任务需要所有原子方向可动。请先处理固定方向。','This task requires fully movable atoms. Review fixed axes first.');
}
export function baseSettings(f,v){
  const s={mode:v.task,model:v.model,...modelOptions(v.model,v)};
  checkModel(calculatorFrame(f),s.model,s);
  return s;
}
export function checkBudget(n,frames,work=frames){
  if(n*frames>150000||frames>20000||n*work>1500000)
    fail('预计计算或轨迹超过本机限制，请减少原子、采样点或步数。','This exceeds the local calculation or trajectory budget. Use fewer sites, points or steps.');
}
export function atomNumber(x,n){return number(x,1,n,'原子行号','Atom row',true);}
export function species(frame){
  const counts={};
  for(const a of frame.atoms)counts[a.element]=(counts[a.element]??0)+1;
  return counts;
}
export function formula(frame){
  const counts=species(frame);
  const gcd=(a,b)=>b?gcd(b,a%b):a,d=Object.values(counts).reduce(gcd);
  return Object.keys(counts).sort().map(x=>x+(counts[x]/d)).join('');
}
export function rand(seed){
  let state=seed;
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}
export function progressSlice(progress,i,n){
  return info=>progress?.({...info,step:i+1,count:n,fraction:(i+info.fraction)/n});
}
export function study(settings,options={},work=1){
  const {progress,signal,evaluate=calculate}=options;
  const run={settings,series:[],summaries:[],tables:{}};
  let index=0,evaluations=0;
  function table(key,columns){
    const rows=[];
    run.tables[key]={columns,rows};
    return rows;
  }
  function segment(series,points,status='completed'){
    const start=index;
    run.series.push(series);run.summaries.push({points,status});
    index+=series.length;
    return start;
  }
  async function predict(f,extra={}){
    signal?.throwIfAborted?.();
    const r=await evaluate(f,{...settings,...extra,progress:fraction=>progress?.({
      fraction:Math.min(.999,(evaluations+fraction)/work),step:evaluations+1,count:work})});
    evaluations++;progress?.({step:evaluations,count:work,fraction:Math.min(.999,evaluations/work),energy:r.energy,maxForce:r.maxForce});
    return r;
  }
  return {run,predict,table,segment,get index(){return index;},finish(){progress?.({fraction:1});return run;}};
}
