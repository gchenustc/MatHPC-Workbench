import {frameOf,insist,short,decimal,get,only,bounded} from './cp2k-lab-source.mjs';
import {sitePicker} from './cp2k-lab-design-view.mjs';
import {textBox} from './cp2k-lab-advice-view.mjs';
import {exportTable} from './cp2k-lab-experiment-view.mjs';
import {collective,collectiveDraft,trajectoryFrames,quality,variableCoordinates,matchCells,pathMaximum,vibrationDraft,checkModes} from './cp2k-lab-reaction.mjs';
import {windowsFromRows,wham} from './cp2k-lab-wham.mjs';
import {parseCp2k} from './cp2k-output.mjs';
import {displacedVibration} from './cp2k-vibration.mjs';
import {frameText} from './cp2k-lab-paths.mjs';

const fields=u=>(k,label,def,items)=>u.field(k,label,def,items,true);
const names={
  ok:['匹配','Matched'],restart:['步号或时间回退','Step or time reversal'],stride:['步号间隔异常','Step stride'],time:['时间异常','Time mismatch'],
  temperature:['温度异常','Temperature'],contact:['原子过近','Short contact'],duplicate:['重复步号','Repeated step'],missing:['缺帧','Missing frame'],invalid:['晶胞无效','Invalid cell']
};
const pretty=(s,t)=>t(...names[s]);
function inspectMD(u){
  const {p,add,upload,bar,t,first,form,note,table,plot,viewer}=u,f=fields(u);
  const md=only(p,'MOTION/MD',true);
  add(upload('energy','CP2K · .ener'),upload('xyz',t('位置 XYZ / Å（可选）','Positions XYZ / Å (optional)')),
    upload('cells',t('变胞必须提供 .cell','Required .cell for changing cells')),
    bar(f('stepTime',t('目标步长 / fs','Expected timestep / fs'),get(md,'TIMESTEP')??.5),
      f('stride',t('能量输出间隔 / 步','Energy stride'),1),f('min','T min / K',0),f('max','T max / K',1500),
      f('drift',t('漂移阈值 / meV·atom⁻¹·ps⁻¹','Drift limit / meV·atom⁻¹·ps⁻¹'),1),f('clearance',t('接触阈值 / Å','Contact threshold / Å'),.65)),
    note(t('各连续段对 Cons Qty 作最小二乘拟合，至少三点。请去掉热化区，按系综和体系设阈值。未提供晶胞表时仅适用定胞。','Fit Cons Qty separately per run with ≥3 points. Exclude equilibration and adapt thresholds to the system and ensemble. Without a cell table use only fixed cells.')));
  const ener=first('energy'),xyz=first('xyz'),cell=first('cells');
  if(!ener)return;
  const source=frameOf(p);
  let frames=xyz?trajectoryFrames(source,xyz.text,{steps:true}):[];
  if(xyz&&!cell)insist(!/^NPT|^NPH/i.test(get(md,'ENSEMBLE')),'该系综必须提供逐帧 .cell。','Supply a cell table for this ensemble.');
  if(cell&&xyz){
    const a=matchCells(frames,cell.text,{stride:form.stride});
    frames=a.rows.flatMap(x=>x.frame?[x.frame]:[]);
    if(a.rows.length!==frames.length)add(note(t('缺有效晶胞，未检查接触的帧数','Frames without a usable cell, contacts skipped')+' '+(a.rows.length-frames.length),'warn'));
  }
  const {rows,metrics,extra}=quality(source,ener.text,frames,form);
  add(table([t('运行段','Segment'),'N',t('漂移 / meV·atom⁻¹·ps⁻¹','Drift / meV·atom⁻¹·ps⁻¹'),t('状态','State')],
    metrics.map(a=>[a.seg+1,a.count,short(a.slope),a.slope==null?t('样本不足','Too few samples'):a.exceeded?t('超过阈值','Above limit'):'✓'])),
    plot([rows.map(x=>x.temperature)],t('逐行温度 / K','Temperature by row / K')),
    plot([rows.map(x=>x.conserved)],'Cons Qty / Ha'),
    note(t('异常记录','Flagged rows')+' '+rows.filter(x=>x.flags.length).length+' / '+rows.length+' · '+t('额外轨迹帧','Extra frames')+' '+extra),
    table(['L','Step','Δt / fs','K','Å','IDs',t('标记','Flags')],rows.map(x=>[x.line,x.step,short(x.dt),short(x.temperature),short(x.nearest),
      x.ids?.join('–'),x.flags.map(y=>pretty(y,t)).join(' · ')||'—'])),
    exportTable(u,'aimd-quality',['line','segment','step','time_fs','dt_fs','temperature_K','conserved_Ha','min_A','sites','flags'],
      rows.map(x=>[x.line,x.seg+1,x.step,x.time,x.dt,x.temperature,x.conserved,x.nearest,x.ids?.join(' '),x.flags.join(' ')])));
  const bad=rows.filter(x=>x.flags.includes('contact')).sort((a,b)=>a.nearest-b.nearest)[0];
  if(bad)add(viewer(bad.frame,{selected:bad.ids,legend:t('最短接触 · 步','Closest contact · step')+' '+bad.step+' · '+short(bad.nearest)+' Å'}));
}
function cvEditor(u,frame){
  const {add,t,bar,form,render}=u,f=fields(u);
  add(f('cvtype',t('反应坐标','Coordinate'),'distance',[['distance',t('键长','Bond length')],['coord',t('配位数','Coordination number')],
    ['com',t('质心距离','Center-of-mass distance')],['difference',t('键长差 AB − BC','Bond difference AB − BC')],['linear',t('距离线性组合','Linear combination of distances')]]));
  if(['coord','com'].includes(form.cvtype)){
    sitePicker(u,frame,[['a',t('中心 A','From A')],['b',t('另一组 B','To B')]],['#098d87','#db8040']);
    if(form.cvtype==='coord')add(bar(f('r0','R₀ / Å',2),f('nn','NN',6),f('nd','ND',12)),
      u.note(t('按 A 原子数平均。距离恰为 R₀ 时取 NN / ND。','Average over A sites. At R₀ use NN / ND.')));
    else add(u.note(t('按元素质量或已知显式质量加权。各组相对首原子展开，需为紧凑分子并核实同位素。','Use elemental or explicit masses. Unwrap compact groups relative to their first site. Check isotopes.')));
    if(!form.a||!form.b)return;
  }else if(form.cvtype==='linear'){
    const n=textBox(u,'terms',t('每行两个编号和系数','Two IDs and coefficient per row'),'1 2 1\n1 3 -1');
    n.querySelector('textarea').onchange=()=>render();add(n);
  }else{
    sitePicker(u,frame,[['sites',t('依次选择','Pick in order')]],['#098d87']);
    if(!form.sites)return;
  }
  const cv=collective(frame,form);
  add(u.note(t('初始值','Initial')+' '+short(cv.current)+' '+cv.unit,'good'),u.fold('COLVAR',u.pre(cv.body.join('\n'))));
  return cv;
}
function coordinatePage(u){
  const {p,page,form,add,upload,t,first,table,plot,bar,button,preview,toggle,note,go}=u,f=fields(u);
  const variable=page===50,frame=frameOf(p);
  if(variable)add(upload('xyz',t('位置 XYZ / Å，带步号','Position XYZ in Å with steps')),upload('cells','CP2K · .cell'),
    f('stride',t('轨迹步间隔','Trajectory stride'),1));
  const cv=cvEditor(u,frame);
  if(!cv)return;
  if(!variable){
    add(toggle('bias',t('MD 添加单个谐偏置','Add one harmonic MD bias'),false,true));
    if(form.bias)add(bar(f('target',t('中心','Center')+' / '+cv.unit,short(cv.current)),f('k','K / a.u.',.01)),
      note(t('CP2K 使用 K·(x−x₀)²。目标转换为原子单位。','CP2K uses K·(x−x₀)². Targets are converted to atomic units.')));
    const seed=JSON.stringify(form);
    add(bar(button(t('预览反应坐标','Preview coordinate'),()=>{
      insist(seed===JSON.stringify(form),'请先刷新组合项。','Refresh terms before preview.');
      preview(collectiveDraft(p,cv,form),'collective',{physics:true});
    },'primary'),button(u.label(50),()=>{u.forms.set(50,{...form});go(50);})));
    return;
  }
  if(!first('xyz')||!first('cells'))return;
  const frames=trajectoryFrames(frame,first('xyz').text,{steps:true});
  insist(frames.length*cv.ids.length**2<30000000,'请分段计算。','Use shorter trajectory segments.');
  const r=variableCoordinates(frames,first('cells').text,cv,form);
  const flags=a=>[a.state,...(a.gap?['stride']:[])];
  add(note(t('严格步号配对。时间冲突、重启后的歧义和缺胞帧留空。未匹配晶胞','Strict step matching. Conflicts, ambiguous restarts and missing cells leave gaps. Unmatched cells')+' '+r.unmatched.length,r.complete?'good':'warn'),
    plot([r.rows.map(x=>x.value)],t('逐帧反应坐标','Coordinate per frame')+' / '+cv.unit),
    table(['#','Step','fs','V / Å³',cv.unit,t('状态','State')],r.rows.map(a=>[a.index+1,a.step,short(a.time),short(a.volume),short(a.value),flags(a).map(x=>pretty(x,t)).join(' · ')])),
    exportTable(u,'variable-cell',['frame','step','time_fs','V_A3','CV_'+cv.unit,'flags'],r.rows.map(a=>[a.index+1,a.step,a.time,a.volume,a.value,flags(a).join(' ')])));
  add(f('inspect',t('查看帧','Inspect frame'),1));
  const x=r.rows[bounded(form.inspect,1,r.rows.length,true)-1];
  if(x.frame)add(u.viewer(x.frame,{selected:cv.ids,legend:'Step '+x.step+' · '+short(x.value)+' '+cv.unit}));
}

function freeEnergy(u){
  const {add,bar,t,note,form,upload,first,button,render,cache,plot,table}=u,f=fields(u);
  const a=textBox(u,'samples',t('每行一个样本，三列依次为中心、K、坐标','One sample per row · center, K, coordinate'),'',6);
  add(note(t('单温度一维谐偏置。每窗先去热化，再抽稀。角度按度输入，扭转角须先在同一连续区间展开。','One temperature and one harmonic coordinate. Discard equilibration then thin each window. Unwrap angular samples and targets onto a common continuous interval in degrees.')),
    bar(f('unit',t('坐标单位','Coordinate unit'),'A',[['A','Å'],['deg','°'],['1','1']]),
      f('kUnit',t('偏置形式','Bias convention'),'au',[['au','CP2K · K (a.u.) × Δx²'],['kj','K × Δx² · kJ/mol'],['half','½ K × Δx² · kJ/mol']]),
      f('temperature','T / K',300),f('bins',t('分箱','Bins'),48),f('blocks',t('分块数','Blocks'),5),
      f('warmup',t('每窗跳过行数','Discard per window'),0),f('thin',t('抽稀间隔','Thin'),1),f('minOverlap',t('重叠阈值','Overlap threshold'),.1)),
    upload('samples',t('上传样本表，优先于粘贴','Load a sample table to override pasted data')),a);
  const key=()=>JSON.stringify(form),src=first('samples');
  a.querySelector('textarea').oninput=e=>{form.samples=e.target.value;delete cache.wham;panel.replaceChildren();};
  const panel=u.box('cl-wham');
  add(bar(button(t('计算自由能','Compute free energy'),()=>{
    delete cache.wham;panel.replaceChildren();
    const windows=windowsFromRows(src?.text??form.samples,form);
    cache.wham={source:src,key:key(),r:wham(windows,form)};render();
  },'primary'),button(t('载入合成示例','Load synthetic example'),()=>{
    if(src){u.setData('samples',[]);}
    Object.assign(form,{kUnit:'kj',unit:'A',temperature:'300',bins:'20',blocks:'5',warmup:'0',thin:'1',
      samples:[1,1.25,1.5].flatMap(c=>Array.from({length:300},(_,i)=>[c,15,c+.19*(Math.cos(i*1.9)+Math.sin(i*.47))].join(' '))).join('\n')});
    render();
  })),panel);
  if(cache.wham?.key!==key()||cache.wham.source!==src)return;
  const {r}=cache.wham,rows=r.rows,axis={lo:rows[0].x,hi:rows.at(-1).x,centers:r.centers};
  panel.append(plot(r.hist.map((a,i)=>a.map(x=>x/r.totals[i])),t('窗口覆盖','Window coverage'),false,axis),
    table(['A','B',t('重叠系数','Overlap'),t('建议加窗','Add window')],r.edges.map(e=>[e.a,e.b,short(e.overlap),short(e.suggest)])));
  if(!r.connected||!r.converged){
    panel.append(note(r.connected?t('迭代未收敛，检查窗口与样本。','Unconverged WHAM. Review windows and sampling.'):
      t('覆盖不连通，无法确定各段相对自由能，请按建议补采样。','Disconnected sampling. Add bridging windows before comparing free energies.'),'warn'));
    return;
  }
  panel.append(note('WHAM · '+r.iterations+' · Δ '+short(r.delta)+' · '+t('有效删块估计','Valid jackknife replicates')+' '+r.replicates+' / '+r.blocks),
    plot([rows.map(a=>a.energy)],'PMF / kJ mol⁻¹',false,axis),
    note(t('整体最低采样箱作参照。逐窗同步删去一段连续样本作刀切法估计，分块长度应超过相关时间。无样本、删块断开或样本不足时相应值留空。','Reference the minimum sampled bin. Delete one contiguous block in each window together. Choose blocks longer than the correlation time. Missing bins, disconnected replicates and insufficient samples leave blanks.')),
    table(['x','N','P','PMF','SE · kJ/mol'],rows.map(a=>[short(a.x),a.count,short(a.p),short(a.energy),short(a.error)])),
    exportTable(u,'wham',['x_'+form.unit,'count','probability','PMF_kJ_mol','SE_kJ_mol'],rows.map(a=>[a.x,a.count,a.p,a.energy,a.error])));
}
async function bandValues(file){
  const bytes=new TextEncoder().encode(file.text);
  const x=await parseCp2k({format:'log',size:bytes.length,read:async(i,n)=>bytes.subarray(i,i+n)});
  const groups=x.runs.filter(r=>r.bands?.length);
  insist(groups.length===1,'请选择含一个完整 BAND 运行段的日志。','Select a log with a single complete BAND run.');
  return groups[0].bands.at(-1);
}
function transition(u){
  const {p,add,bar,form,t,note,upload,first,button,render,preview,table,plot,toggle}=u,f=fields(u);
  add(upload('path',t('按路径顺序合并的 XYZ / Å','Ordered path images in a single XYZ / Å')),
    upload('band',t('可选 BAND 日志','Optional BAND log')),button(t('读取完整能量序列','Read complete energies'),async()=>{
      insist(first('band'),'请导入 BAND 日志。','Load a BAND log.');
      const result=await bandValues(first('band'));
      form.energies=result.energies.join(' ');form.confirm=false;render();
    }),f('energies',t('各图像能量 / Ha','Image energies / Ha'),''),
    bar(f('dx','DX / bohr',.01),f('eps','EPS_SCF','1e-8')),
    note(t('必须使用同一步的能量和结构。路径最高点只是候选，先检查残余力并精修至驻点。预览会移除 MOTION。','Use energies and structures from one band step. Check residual forces and refine the highest image to a stationary point. Preview removes MOTION.')));
  if(!first('path')||!form.energies)return;
  const frames=trajectoryFrames(frameOf(p),first('path').text),energies=form.energies.trim().split(/[\s,]+/).map(decimal),path=pathMaximum(frames,energies);
  add(plot([energies],'NEB / Ha'),u.viewer(path.frame,{legend:t('峰值图像','Peak image')+' '+(path.i+1)}),
    toggle('confirm',t('已核对图像、步号、原子顺序和晶胞','Verified images, step, atom order and cell'),false,true));
  if(!form.confirm)return;
  add(button(t('预览振动任务','Preview vibration job'),()=>preview(vibrationDraft(p,path,form),'vibrations',{physics:true}),'primary'),
    upload('modes','Molden · .mol'),upload('vib',t('振动日志（可选）','Vibration log (optional)')),
    bar(f('threshold',t('虚频阈值 / cm⁻¹','Imaginary cutoff / cm⁻¹'),40),f('alignment',t('最小绝对投影','Minimum projection'),.55)));
  if(!first('modes'))return;
  const a=checkModes(path,first('modes').text,first('vib')?.text,form),mode=a.imaginary[0];
  add(note(t('显著虚频','Significant imaginary modes')+' '+a.imaginary.length+' · '+t('小负频','Small negative modes')+' '+a.soft.length+
    ' · '+(a.aligned?t('单虚频与路径方向相符','One aligned imaginary mode'):t('请复核峰值或模态','Review the peak or modes')),a.aligned&&!a.soft.length?'good':'warn'),
    note(t('比较笛卡尔位移与相邻图像切向的绝对余弦。先对齐分子并检查平移和转动。需沿正负方向验证两端连接。','Absolute cosine of Cartesian displacements with the neighboring-image tangent. Align molecules and check rotations and translations. Verify both downhill connections.')),
    table(['ID','cm⁻¹','|cos|'],a.rows.map(x=>[x.id,x.frequency,short(x.projection)])));
  if(!mode)return;
  const shifted=[-1,1].map(i=>displacedVibration(path.frame,mode,.08,i*Math.PI/2));
  add(button(t('导出正负位移','Export both displacements'),()=>preview(new Map([['minus.xyz',frameText(shifted[0])],['plus.xyz',frameText(shifted[1])]]),'displaced',{exportOnly:true})));
}
export function reactionPage(u){
  if(u.page===46)return inspectMD(u);
  if(u.page===48)return freeEnergy(u);
  if(u.page===49)return transition(u);
  return coordinatePage(u);
}
