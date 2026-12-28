import {bounded,recorded,preview,columnsOf} from './potential-summary-values.mjs';
import {phononTriples,uniqueAtomRows} from './potential-phonon-input.mjs';

const fromTrajectory=new Set(['vacf','dynamicStructure','modePower','effectivePhonons','anharmonicity']);
const frequencyModes=new Set(['vacf','dynamicStructure','modePower']);
const close=(a,b)=>a>0&&Number.isFinite(a)&&Math.abs(a-b)<=1e-8*Math.abs(b);

// A complete row count alone does not rule out a gap or reordered samples.
function sampledEvenly(rows,n,stride,dt){
  return Array.isArray(rows)&&rows.length===n&&rows.every((row,i)=>{
    if(!Number.isSafeInteger(row?.step)||!Number.isFinite(row?.timeFs))return false;
    const prev=rows[i-1];
    return !i||row.step-prev.step===stride&&Math.abs(row.timeFs-prev.timeFs-dt)<=1e-8*Math.max(1,dt);
  });
}

// Original input frame offsets in the table are zero based and span the
// whole source packet. The reopened result contains only the selected block.
function timing(s,{packet,tr,group,steps},add){
  const block=packet?.tables?.phonon_block;
  if(!block)return;
  const [first,last,n,stride,dt,elapsed]=columnsOf(block,
    ['first_input_frame','last_input_frame','count','step_stride','dt_fs','duration_fs']);
  const rows=packet.rows,bad=tr('记录不一致','Inconsistent record');
  if(bounded(first,0,29999)==null||bounded(last,first,29999)==null||!bounded(n,8,16000)||last-first+1!==n||
      !bounded(stride,1,Number.MAX_SAFE_INTEGER)||!Number.isFinite(dt)||dt<1e-6||dt>=1e7||
      !close(elapsed,(n-1)*dt)||!sampledEvenly(rows,n,stride,dt)||
      s.skip!=null&&(bounded(s.skip,0,first)==null||s.segment===1&&first!==s.skip)||
      s.take!=null&&s.take!==0&&s.take!==n){
    add(tr('轨迹数据','Trajectory data'),bad);
    return;
  }
  add(tr('原始帧（从 1 起）','Source frames (1-based)'),(first+1)+'–'+(last+1));
  add(tr('使用帧数','Frames used'),n);
  add(tr('相邻帧步距','Step stride'),steps(stride));
  add(tr('采样间隔','Sample interval'),recorded(dt,'fs'));
  add(tr('首末帧时间差','First to last sample'),recorded(elapsed,'fs'));
  const grid=packet.tables.spectral_resolution;
  if(!grid||!frequencyModes.has(s.mode))return;
  const [period,raw,padded,limit]=columnsOf(grid,
    ['period_fs','physical_spacing_THz','padded_spacing_THz','nyquist_THz']);
  if(!close(period,n*dt)||!close(raw,1000/(n*dt))||!close(limit,500/dt)||
      !close(padded,1000/(dt*2**Math.ceil(Math.log2(2*n-1))))){
    add(tr('频率网格','Frequency grid'),bad);
    return;
  }
  const bin=group(tr('频率网格','Frequency grid'));
  bin(tr('变换周期','Transform period'),recorded(period,'fs'));
  bin(tr('未补零频率间隔','Unpadded spacing'),recorded(raw,'THz'));
  bin(tr('补零后频率间隔','Padded spacing'),recorded(padded,'THz'));
  bin(tr('奈奎斯特上限','Nyquist limit'),recorded(limit,'THz'));
}

export function appendSpectrumSummary(s,context){
  if(!fromTrajectory.has(s.mode))return;
  const {group,tr,frame,measure}=context;
  const source=group(tr('轨迹取样','Trajectory sampling'));
  source(tr('原轨迹段','Source segment'),bounded(s.segment,1,30000));
  source(tr('段首跳过帧数','Frames skipped in segment'),bounded(s.skip,0,29999));
  source(tr('选帧数','Requested frames'),s.take===0?tr('余下全部','All remaining'):bounded(s.take,8,16000));
  if(frequencyModes.has(s.mode))
    source(tr('窗函数','Window'),s.window==='hann'?tr('汉宁窗','Hann'):s.window==='rect'?tr('矩形窗','Rectangular'):null);
  timing(s,context,source);

  const atoms=Array.isArray(frame?.atoms)?frame.atoms:[];
  const element=x=>typeof x==='string'&&/^[A-Z][a-z]?$/.test(x)&&atoms.some(a=>a.element===x);
  const yesNo=x=>typeof x==='boolean'?x?tr('是','Yes'):tr('否','No'):null;
  if(s.mode==='vacf'){
    const add=group(tr('速度投影','Velocity projection'));
    const all=tr('全部','All'),ids=uniqueAtomRows(s.selection,atoms.length);
    add(tr('元素','Element'),s.element===''?all:element(s.element)?s.element:null);
    if(ids)add(tr('原子行号（从 1 起）','Atom rows (1-based)'),ids.length?preview(ids,12):all);
    add(tr('投影方向','Projection'),s.direction==='all'?all:['x','y','z'].includes(s.direction)?s.direction.toUpperCase():null);
    add(tr('逐帧去除质心速度','Remove COM drift'),yesNo(s.removeDrift));
    return;
  }
  const add=group(s.mode==='dynamicStructure'?tr('波矢与参考','Wave vectors and reference'):
    s.mode==='modePower'?tr('模态与拟合','Modes and fitting'):tr('参考结构与拟合','Reference and fitting'));
  if(s.mode==='dynamicStructure'){
    const points=phononTriples(s.hkl,1,48,true)?.map(v=>v.join(' '));
    if(points&&!points.includes('0 0 0')&&new Set(points).size===points.length)
      add(tr('波矢 (h k l)','Wave vectors (h k l)'),preview(points.map(v=>'('+v+')'),4));
    if(element(s.pairA)&&element(s.pairB))add(tr('元素对','Element pair'),s.pairA+'–'+s.pairB);
    add(tr('谐波参考','Harmonic reference'),yesNo(s.overlay));
    if(s.overlay!==true)return;
  }
  if(s.mode==='modePower'){
    add(tr('模态序号','Mode number'),s.branch===0?tr('最高频','Highest frequency'):bounded(s.branch,1,Math.min(192,3*atoms.length)));
    add(tr('拟合半窗','Fit half range'),measure(s.halfWidth,'THz'));
    add(tr('简并容差','Degeneracy tolerance'),measure(s.degeneracy,'THz'));
    add(tr('设定分块数','Requested blocks'),bounded(s.blocks,2,10));
  }
  if(s.mode==='dynamicStructure'||s.mode==='effectivePhonons'){
    const reps=phononTriples(s.repeatGrid,1,1,true)?.[0];
    if(reps?.every(x=>x>=1&&x<=40)&&atoms.length&&atoms.length%reps.reduce((a,b)=>a*b)===0)
      add(tr('参考晶胞重复数','Reference repeats'),reps.join(' × '));
  }
  if(s.mode==='effectivePhonons'){
    add(tr('末段留出','Final holdout'),measure(s.holdout,'%'));
    add(tr('相对岭参数','Relative ridge'),measure(s.ridge));
    add(tr('每段路径区间数','Intervals per path segment'),bounded(s.intervals,1,100));
  }else add(tr('谐波差分位移','Harmonic displacement'),measure(s.displacement,'Å'));
}
