import {cvUnit} from './potential-bias-units.mjs';
import {bounded,columnsOf} from './potential-summary-values.mjs';

const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(a),Math.abs(b));

function columnMap(table,keys,count){
  const {columns,rows}=table??{};
  if(!Array.isArray(columns)||new Set(columns).size!==columns.length||!keys.every(k=>columns.includes(k))||
     !Array.isArray(rows)||rows.length!==count||!rows.every(r=>Array.isArray(r)&&r.length===columns.length))return null;
  return Object.fromEntries(keys.map(k=>[k,columns.indexOf(k)]));
}

function windowGrid(s){
  const n=bounded(s.windows,2,32);
  if(!n||!Array.isArray(s.cvs)||!s.cvs.every(cv=>typeof cv?.kind==='string'))return null;
  if(s.dim==='two'){
    const x=bounded(s.windows1,2,16),y=bounded(s.windows2,2,16);
    return x&&y&&x*y===n&&s.cvs.length===2?[x,y]:null;
  }
  return s.cvs.length===1?[n]:null;
}

// Each archive segment starts again at step 0. Exclude its initial frame
// and its own burn-in. Check window order, sampling trace and PMF counts
// before displaying a number as an observation rather than a request.
function verifiedSamples(s,p,grid){
  if(!grid||!bounded(s.steps,1,10000)||bounded(s.burn,0,s.steps-1)==null||!bounded(s.bins,4,80))return;
  const n=s.windows,stride=s.steps+1,dual=grid.length===2;
  const {bias_windows:w,bias_samples:a,bias_pmf:b,bias_fit:fit}=p.tables;
  if(!Array.isArray(p.segments)||p.segments.length!==n||!Array.isArray(p.rows)||p.rows.length!==n*stride)return;
  const keys=s.cvs.map((cv,i)=>'cv'+(i+1)+'_'+cvUnit(cv));
  const springs=['spring_eV_per_CV2','spring2_eV_per_CV2'].slice(0,grid.length);
  const win=columnMap(w,['frame','window','samples',...keys,...springs],n);
  const trace=columnMap(a,['frame','step','window','spring_eV',...keys],p.rows.length);
  const bins=columnMap(b,['hits','PMF_eV',...keys],s.bins**grid.length);
  if(!win||!trace||!bins)return;
  let total=0;
  for(let i=0;i<n;i++){
    const start=i*stride,seg=p.segments[i],row=w.rows[i];
    if(seg?.start!==start||seg.segment!==i||seg.count!==stride||
       row[win.window]!==i+1||row[win.frame]!==start+s.steps)return;
    for(let axis=0;axis<grid.length;axis++){
      const j=dual?(axis?i%grid[1]:Math.floor(i/grid[1])):i;
      const from=axis?s.first2:s.first,to=axis?s.last2:s.last,k=axis?s.spring2:s.spring;
      if(!Number.isFinite(from)||!Number.isFinite(to)||Math.abs(from-to)<1e-8||!(k>0))return;
      const center=j===grid[axis]-1?to:from+(to-from)*j/(grid[axis]-1);
      if(!close(row[win[keys[axis]]],center)||!close(row[win[springs[axis]]],k))return;
    }
    let retained=0;
    for(let step=0;step<stride;step++){
      const id=start+step,r=p.rows[id],sample=a.rows[id];
      if(r?.index!==id||r.segment!==i||r.step!==step||sample[trace.frame]!==id||
         sample[trace.window]!==i+1||sample[trace.step]!==step)return;
      // A correct count alone cannot identify a stale coordinate trace.
      let energy=0;
      for(let axis=0;axis<grid.length;axis++){
        const key=keys[axis],x=sample[trace[key]];
        if(!Number.isFinite(x))return;
        energy+=.5*row[win[springs[axis]]]*(x-row[win[key]])**2;
      }
      if(!close(energy,sample[trace.spring_eV]))return;
      if(step>s.burn)retained++;
    }
    if(row[win.samples]!==retained)return;
    total+=retained;
  }
  const [connected,converged]=columnsOf(fit,['connected','solver_converged']);
  if(![0,1].includes(connected)||![0,1].includes(converged))return;
  let hits=0,hasPMF=false;
  for(const row of b.rows){
    if(bounded(row[bins.hits],0,total)==null)return;
    hits+=row[bins.hits];
    if(row[bins.PMF_eV]!==null){
      if(!Number.isFinite(row[bins.PMF_eV])||row[bins.hits]===0)return;
      hasPMF=true;
    }
  }
  if(hits!==total||hasPMF!==!!(connected&&converged))return;
  return {total,connected,converged};
}

export function appendUmbrellaSummary(s,{group,tr,steps,packet}){
  const add=group(tr('伞形窗口','Umbrella windows')),grid=windowGrid(s);
  if(s.method==='wham'||s.method==='mbar')add(tr('合并方法','Estimator'),s.method.toUpperCase());
  if(grid)add(tr('窗口数','Windows'),grid.length===1?s.windows:grid.join(' × ')+' = '+s.windows);
  add(tr('每窗步数','Steps per window'),steps(s.steps));
  add(tr('每窗舍弃','Discard per window'),steps(s.burn));
  add(tr('每轴分箱数','Bins per axis'),bounded(s.bins,4,80));
  if(s.repeats===0||bounded(s.repeats,40,500)){
    add(tr('重采样次数','Bootstrap draws'),s.repeats);
    if(s.repeats)add(tr('重采样块长','Block length'),steps(s.block));
  }
  if(!packet?.tables?.bias_windows)return;
  const observed=group(tr('实测留样','Recorded samples'));
  if(!packet.tables.bias_samples||!packet.tables.bias_pmf||!packet.tables.bias_fit){
    observed(tr('窗口数据','Window data'),tr('缺少核对所需的表','Missing tables'));
    return;
  }
  const result=verifiedSamples(s,packet,grid);
  if(!result){
    observed(tr('窗口数据','Window data'),tr('记录不一致','Inconsistent record'));
    return;
  }
  observed(tr('每窗留样数','Samples per window'),result.total/s.windows);
  observed(tr('总留样数','Total samples'),result.total);
  observed(tr('平均力势拟合','PMF fit'),!result.connected?tr('窗口未连通','Disconnected windows'):
    result.converged?tr('数值收敛','Converged'):tr('未收敛','Not converged'));
}
