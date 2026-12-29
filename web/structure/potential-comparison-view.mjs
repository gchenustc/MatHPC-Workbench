import {showOverlay} from './potential-comparison-plot.mjs';
import {fileSaveMessage} from './save-receipt.mjs';
import {overlaySegments,summaryLocation} from './potential-comparison-traces.mjs';
import {pairControls} from './potential-comparison-pair-view.mjs';
import {displayFloor,energyOrder,staticEnergySets} from './potential-comparison-energy.mjs';
import {summarizeComparison} from './potential-comparison.mjs';
import {runDetails} from './potential-run-details.mjs';
import {taskText} from './potential-tasks.mjs';
import {saveComparison,writeComparisonFolder,comparisonName} from './potential-comparison-output.mjs';
import {setNote} from './research-ui.mjs';
import {composition} from './energy-calculator.mjs';

const value=v=>!Number.isFinite(v)?'—':v===0?'0':Math.abs(v)<1e-4||Math.abs(v)>1e6?v.toExponential(3):String(+v.toPrecision(6));
const states={done:['完成','Done'],failed:['计算失败','Failed'],cancelled:['已取消','Cancelled'],removed:['已移除','Removed'],
  interrupted:['计算中断','Interrupted'],unreadable:['未通过核验','Unverified result']};

export function mountComparison(ui,root,batch,{showMember,openAnother,saveText,saveChart,recheck,revealJob,selection={}}){
  const {el,btn,select,tr,ref,row}=ui;
  const {group,shared,entries}=batch;
  const {rows:measures,initialVelocities,velocityMismatch}=summarizeComparison(batch);
  // The v1 file stores one pressure and its kind per model. Keep the two
  // kinds on different scales even when only some final frames have a time.
  const rows=measures.map(r=>Number.isFinite(r.timeFs)?{...r,instantPressure:r.pressure,pressure:null}:r);
  const good=rows.filter(r=>r.state==='done'),md=good.some(r=>Number.isFinite(r.timeFs));
  const fixed=staticEnergySets(batch);
  const metrics=[
    ['initialForceRms',tr('首帧力差 RMS','First-frame force RMSD'),'eV/Å'],
    ['lastMaxForce',tr('末帧最大力','Final max force'),'eV/Å'],
    ['deltaPerAtom',tr('势能变化','Δ potential energy'),'eV/atom'],
    ['instantPressure',tr('末帧瞬时压力','Final instantaneous pressure'),'GPa'],
    ['pressure',tr('末帧静态压力','Final static pressure'),'GPa'],
    ['temperature',tr('末帧温度','Final temperature'),'K'],
    ['volumePerAtom',tr('末帧每原子体积','Final volume per atom'),'Å³/atom']
  ].filter(([key])=>good.some(r=>Number.isFinite(r[key])&&(key!=='initialForceRms'||r.index!==0)));
  if(fixed.length)metrics.unshift(['pair',tr('相对能量 B − A','Relative energy B − A'),'meV/atom']);
  const box=ref(el('section','pw-compare pw-group-results'),'groupResults');
  const summary=el('div','pw-between'),headline=el('div');
  const heading=el('h3','',tr('多势对比','Model comparison')+' · '+taskText(group.mode,ui.english));
  headline.append(heading,el('div','pw-sub',composition(shared.frames[0])+' · '+good.length+' / '+rows.length+tr(' 个势已纳入对比',' models included')));
  const controls=row(btn(tr('导出对比','Export comparison'),'exportGroup',()=>exportDialog(ui,batch),'primary'),
    btn(tr('打开其他结果','Open another'),'readAnotherGroup',openAnother,'plain'));
  if(recheck&&!fixed.length&&entries.some(e=>e.packet?.rows.length>1)){
    controls.prepend(btn(tr('同构型复算','Recalculate A/B'),'recheckGroup',()=>{
      const packets=entries.filter(e=>e.state==='done'&&e.packet).map(e=>e.packet);
      const active=packets.findIndex(p=>p.rows.length>1);
      recheck(packets,packets[active].rows.length-1,active);
    },'plain'));
  }
  summary.append(headline,controls);box.append(summary);
  const panel=el('section','pw-card pw-comparison-chart');
  const top=el('div','pw-between'),data=el('div','pw-comp-rows'),help=el('p','pw-sub');
  const choose=select('comparisonMetric',metrics.map(([k,title,u])=>[k,title+' ('+u+')']));
  choose.setAttribute('aria-label',tr('比较指标','Metric'));
  top.append(el('strong','',tr('各势结果','Results by model')));
  if(metrics.length)top.append(choose);
  const pair=pairControls(ui,fixed,draw,saveText,selection.pair);
  // Keep only plain navigation state across a member visit. No packets or DOM
  // references survive a re-open from the queue or another imported group.
  const openMember=(packet,index,trace,origin='overlayGroup')=>showMember(packet,index,trace,{
    metric:choose.value,pair:pair?.pair(),overlay:selection.overlay,details:valuesTitle?.parentElement.open,
    origin
  });
  const segments=overlaySegments(batch);
  if(good.length>1&&(segments.length||pair)){
    controls.prepend(btn(tr('多势叠图','Compare curves'),'overlayGroup',()=>{
      const reference=pair?.pair().a;
      if(selection.overlay?.reference!==reference)selection.overlay=null;
      selection.overlay??={reference};
      showOverlay(ui,batch,{segments,reference,fixed:pair?.current(),showMember:openMember,
        saveText,saveChart,state:selection.overlay});
    },'plain'));
  }
  const breakdowns=new Map();
  let valuesTitle;
  const scope=ref(el('div','pw-group-decision'),'pairInterpretation');
  scope.setAttribute('aria-live','polite');
  function draw(){
    const key=choose.value,comparison=key==='pair';
    if(pair)pair.box.hidden=!comparison;
    scope.hidden=!comparison;
    const gaps=comparison?pair.values():null;
    if(valuesTitle)valuesTitle.textContent=comparison?tr('能差明细与其他数值','Energy breakdown and other values'):tr('数值与适用范围','Values and scope');
    for(const [index,update] of breakdowns)update(gaps?.get(index));
    const measureOf=r=>comparison?gaps.get(r.index)?.meV:r[key];
    if(comparison){
      const values=[...gaps.values()].map(r=>r.meV);
      const lo=Math.min(...values),hi=Math.max(...values);
      const order=energyOrder(values);
      const label=order==='A'?tr(values.length+' 个势都预测 A 每原子势能更低','All '+values.length+' models predict lower energy per atom for A'):
        order==='B'?tr(values.length+' 个势都预测 B 每原子势能更低','All '+values.length+' models predict lower energy per atom for B'):
        order==='near'?tr('各势能差均接近零','All energy differences are near zero'):
        order==='unclear'?tr('部分势的能差接近零','Some energy differences are near zero'):
        tr('各势对高低顺序的判断不同','Models differ on the energy order');
      const range=value(lo)===value(hi)?'ΔE ≈ '+value(lo):tr('能差范围 ','Range ')+value(lo)+' – '+value(hi);
      scope.replaceChildren(el('strong','',label),el('span','pw-sub',range+tr(' meV/原子',' meV/atom')));
    }
    // Keep round-off in a symmetric cell from looking like a large physical spread.
    const scale=Math.max(...good.map(r=>Math.abs(measureOf(r)??0)),displayFloor);
    data.replaceChildren();
    const signed=comparison||good.some(r=>measureOf(r)<0);
    for(const r of rows){
      const item=ref(el('div','pw-comp-item'),'compare-'+r.model.id),label=el('div','pw-comp-model');
      const name=el('strong','',r.model.name);
      const number=el('span','pw-comp-number',String(r.index+1).padStart(2,'0'));
      const title=row(number,name);
      if(!r.index)title.append(el('small','pw-comp-ref',tr('主势','Primary')));
      label.append(title);
      if(r.model.version&&!r.model.name.includes(r.model.version))label.append(el('small','pw-sub',r.model.version));
      item.append(label);
      if(r.state==='done'){
        const measure=el('div','pw-comp-measure'),v=measureOf(r);
        const track=el('div','pw-comp-track'),fill=el('div','pw-comp-fill');
        const size=scale&&Number.isFinite(v)?Math.abs(v)/scale*(signed?50:100):0;
        fill.style.width=size+'%';fill.style.left=(signed?(v<0?50-size:50):0)+'%';
        if(signed)track.classList.add('signed');
        if(v<0)fill.classList.add('negative');
        track.append(fill);measure.append(track,el('strong','',(comparison&&v>0?'+':'')+value(v)));
        const action='viewMember-'+r.index,packet=entries[r.index].packet,gap=gaps?.get(r.index);
        const detail=btn(tr('查看结果','View result'),action,()=>{
          const dest=summaryLocation(batch,r,key,tr,{fixed:comparison?pair.current():null,gap});
          openMember(packet,dest?.index,dest?.trace,action);
        },'plain');
        const frame=gap?.b??(key==='initialForceRms'?0:packet.rows.length-1);
        const context=Number.isFinite(v)?[choose.selectedOptions[0].text,tr('帧 ','Frame ')+(frame+1)]:[];
        detail.title=[r.model.name,...context].join(' · ');
        detail.setAttribute('aria-label',detail.textContent+' · '+detail.title);
        item.append(measure,detail);
      }else{
        const member=entries[r.index];
        const reason=member.error?.code==='comparisonInput'?tr('输入不一致 · 未计入','Input mismatch · Excluded'):
          member.error?.code==='missingResult'?tr('本机结果缺失','Local result missing'):tr(...states[r.state]);
        item.append(el('span','pw-comp-state',reason));
        if(revealJob&&member.id&&r.state!=='removed'){
          const locate=btn(tr('定位任务','Find job'),'locateMember-'+r.index,()=>revealJob(r.index),'plain');
          locate.setAttribute('aria-label',[locate.textContent,r.model.name,reason].join(' · '));
          item.append(locate);
        }else if(!revealJob&&r.state!=='removed'){
          const status=el('small','pw-sub',tr('仅保留状态','Status only'));
          status.title=tr('此包不含该项结果。若原队列仍在，可回队列查看。','No result for this model in the archive. Check the original queue if retained.');
          label.append(status);
        }
      }
      data.append(item);
    }
    help.textContent=comparison?tr('各势分别用 B 减 A。负值表示 B 的每原子势能更低。','Each model subtracts A from B. Negative means lower potential energy per atom for B.'):
      key==='initialForceRms'?tr('仅比较与主势首帧构型一致的力。差异大小不能判断哪个势更准。',
      'Forces are compared only at identical first-frame geometries. A difference does not identify the more accurate model.'):
      key==='deltaPerAtom'?tr('各势各自计算末帧减首帧。轨迹可能分叉，请勿据此比较稳定性。','Last minus first within each model. Trajectories may diverge, so this cannot rank stability.'):
      key==='instantPressure'?tr('正值表示压缩。瞬时压力不等于设定压力。','Positive values mean compression. Instantaneous pressure can differ from the target.'):
      key==='pressure'?tr('静态压力不含动能项，正值表示压缩。','Static pressure excludes the kinetic term. Positive values mean compression.'):
      key?tr('末帧取各自最后一次记录，详细数据可核对实际时刻。','The last recorded frames can have different times. Check the details below.'):
      !revealJob?tr('此包没有可比较的结果。','No results available for comparison in this archive.'):
      rows.some(r=>['cancelled','failed','interrupted'].includes(r.state))?
        tr('定位任务后可从头重跑。','Find the job in the queue to restart it.'):
        tr('暂无可比较的结果。','No results available for comparison.');
  }
  if(md&&metrics.some(([k])=>k==='deltaPerAtom'))choose.value='deltaPerAtom';
  if(metrics.some(([k])=>k===selection.metric))choose.value=selection.metric;
  choose.onchange=draw;
  panel.append(top);
  if(pair)panel.append(pair.box,scope);
  panel.append(data,help);
  box.append(panel);
  if(good.length){
    const details=el('details','pw-fold');
    details.open=!!selection.details;
    valuesTitle=ref(el('summary'),'comparisonDetails');
    details.append(valuesTitle);
    const grid=el('div','pw-comp-grid');
    for(const r of good){
      const card=el('div','pw-card');
      const {name,version}=r.model;
      card.append(el('strong','',version&&!name.includes(version)?name+' · '+version:name));
      if(pair){
        const info=ref(el('div','pw-comp-energy'),'pairEnergy-'+r.index);
        const line=(label,x)=>{
          const entry=el('div','pw-between');
          entry.append(el('span','pw-sub',label),el('b','',String(+x.toPrecision(12))));
          info.append(entry);
        };
        breakdowns.set(r.index,gap=>{
          info.hidden=!gap;
          info.replaceChildren();
          if(!gap)return;
          const {a,b,eA,eB,na,nb,meV}=gap;
          const perAtom=tr(' eV/原子',' eV/atom');
          line('A · #'+(a+1)+perAtom,eA/na);
          line('B · #'+(b+1)+perAtom,eB/nb);
          line('B − A'+tr(' meV/原子',' meV/atom'),meV);
        });
        card.append(info);
      }
      const add=(label,v)=>{
        const line=el('div','pw-between');line.append(el('span','pw-sub',label),el('b','',v));card.append(line);
      };
      add(tr('帧数 / 运行段','Frames / segments'),r.frames+' / '+r.segments);
      if(r.status)add(tr('结束状态','Run status'),r.status);
      if(r.timeFs!=null)add(tr('记录时刻','Time')+' (fs)',value(r.timeFs));
      for(const [key,title,unit] of metrics)if(key!=='pair')add(title+' ('+unit+')',value(r[key]));
      add(tr('末帧势能','Final potential energy')+' (eV/atom)',value(r.energyPerAtom));
      grid.append(card);
    }
    if(Array.isArray(shared.settings.parents)){
      const origin=shared.settings.parents.filter(r=>r&&Number.isSafeInteger(r.frame)&&typeof r.model==='string');
      if(origin.length)details.append(ref(el('p','pw-sub',tr('原始构型','Original frames')+' · '+
        origin.map((r,i)=>String(i+1)+' '+r.model+' #'+r.frame).join(' / ')),'groupParents'));
    }
    details.append(el('p','pw-sub',tr('每个势的能量基准可能不同，请勿按绝对势能排名。横线表示缺失或不适用。',
      'Energy references can differ. Do not rank by absolute potential energy. Dashes mean unavailable or inapplicable.')),grid);
    box.append(details);
    const guide=el('details','pw-fold');
    guide.append(el('summary','',tr('不同势的能量怎么看？','How do I compare energies?')));
    const explanation=[
      [tr('单个结构','Single structure'),tr('每套势都有自己的能量零点。总能量可以查阅，数值最低的势不一定最准。','Energy references can differ. The lowest raw energy does not identify the most accurate model.')],
      [tr('两个结构','Two structures'),tr('用「批量单点与排序」同时算 A 和 B。各势都算 E(B)/N(B) − E(A)/N(A)。例如 −12 meV/原子表示 B 每个原子平均低 0.012 eV。','Run A and B together in Batch ranking. Compare E(B)/N(B) − E(A)/N(A) within each model. A value of −12 meV/atom means B is lower by 0.012 eV per atom.')],
      [tr('比较条件','Conditions'),tr('组成、边界和电荷自旋条件需匹配。中性三维周期结构可按相同约分组成比较不同大小的超胞。微小能差需独立参考验证。','Match composition, boundaries, charge and spin. Neutral bulk cells can differ in size at fixed stoichiometry. Verify small differences against an independent reference.')],
      [tr('动力学与高压','Dynamics and pressure'),tr('轨迹按各自起点看变化。同一时刻可能已是不同构型。高压下比较相稳定性还要在相同外压下检查焓，有限温度另需自由能。','Use each trajectory’s own reference. Equal times can represent different geometries. For high-pressure phases check enthalpy at the same external pressure, and free energy at finite temperature.')]
    ];
    if(pair)explanation.push([tr('接近零','Near zero'),tr('图中把绝对值不超过 10⁻⁶ meV/原子的能差标为接近零，明细与导出保留数值。模型误差需要单独验证。',
      'The chart labels magnitudes up to 10⁻⁶ meV/atom as near zero. Values and exports retain the differences. Check model accuracy independently.')]);
    for(const [title,text] of explanation)guide.append(el('b','',title),el('p','pw-sub',text));
    box.append(guide);
  }
  const input=el('details','pw-fold');
  const n=shared.frames.length;
  input.append(el('summary','',tr('共同输入','Shared input')+' · '+n+tr(' 份结构',n===1?' structure':' structures')));
  if(shared.velocities&&good.length){
    const checked=entries.filter(e=>e.state==='done'&&e.packet?.tables?.input_velocities).length;
    const label=tr('已核对导入速度','Imported velocities verified')+' · '+checked+' / '+good.length;
    const detail=ref(el('p',checked===good.length?'pw-sub pw-input-verified':'pw-sub',label),'groupVelocityCheck');
    detail.title=tr('逐原子核对处理前的速度（Å/fs）。旧结果未记录时按未核对处理。',
      'Per-site input before processing (Å/fs). Results without the original values are excluded from the verified count.');
    input.append(detail);
    if(checked<good.length)input.append(el('p','pw-sub',tr('部分结果未记录处理前的速度。','Original velocities were not recorded in some results.')));
  }
  const notes=el('details','pw-input-notes');
  notes.append(el('summary','',tr('速度核对与导出','Velocities and export')));
  if(velocityMismatch)input.append(el('p','rs-problem',tr('已保存的初速度不一致，未合并。','Recorded initial velocities differ and were kept separate.')));
  else if(initialVelocities&&good.length>1)notes.append(el('p','pw-sub',tr('已核对零时刻速度，涉及 '+good.length+' 份结果。','Time-zero velocities checked for '+good.length+' results.')));
  if(md)notes.append(el('p','pw-sub',tr('对比包保留完整计算记录。自选输出中的速度开关只控制各势的 output 文件。',
    'The comparison package keeps complete records. The velocity switch only controls each model’s output folder.')));
  if(notes.childElementCount>1)input.append(notes);
  input.append(runDetails(ui,shared.settings,shared.frames[0]));
  box.append(input);
  draw();
  root.replaceChildren(box);
  if(selection.origin)root.querySelector('[data-rs="'+selection.origin+'"]')?.focus();
}

function exportDialog(ui,batch){
  const {tr,el,btn,ref,row,select,win}=ui;
  const {panel,main}=ui.dialog('pw pw-info pw-export-group',tr('导出多势对比','Export comparison'),
    comparisonName(batch.group));
  const profile=select('groupOutput',[
    ['full',tr('完整对比和自选输出','Comparison with selected outputs')],
    ['results',tr('仅结果包与对比','Results and comparison only')]
  ]);
  profile.setAttribute('aria-label',tr('输出内容','Content'));
  const tree=ref(el('div','pw-export-tree'),'groupTree');
  function preview(){
    const item=(name,label,child=false)=>{
      const line=el('div',child?'pw-tree-child':'');
      line.append(el('b','',name),el('span','pw-sub',label));return line;
    };
    tree.replaceChildren(
      item('comparison.tsv',tr('各势汇总','Model summary')),
      item('manifest.json',tr('版本、状态及校验值','Versions, status and hashes')),
      item('shared/',tr('共同结构、参数和可用的初速度','Shared inputs and available velocities')),
      item('compare/',staticEnergySets(batch).length?tr('相对能量表、逐段数据与首帧力差','Relative energies, series and matched forces'):tr('逐段数据与可比较的首帧力差','Series and comparable initial forces')),
      item('models/',tr('按序号和模型版本分目录','One folder per model revision')),
      item('status.json',tr('单项状态','Run status'),true),
      item('result.mhresult',tr('完整结果，支持单独打开','Complete result, opens separately'),true));
    if(profile.value==='full')tree.append(item('output/',tr('按计算时的输出设置另存','Selected formats and tables'),true));
  }
  const note=ref(el('p','pw-sub'),'groupSaveNote');
  note.setAttribute('role','status');
  profile.onchange=()=>{preview();setNote(note,'');};
  preview();
  const zip=btn(tr('保存 ZIP','Save ZIP'),'saveGroup',()=>save(false),'primary');
  const folder=btn(tr('保存为目录','Save as folder'),'saveGroupFolder',()=>save(true),'plain');
  folder.hidden=!win.showDirectoryPicker;
  async function save(directory){
    profile.disabled=zip.disabled=folder.disabled=true;
    setNote(note,tr('正在核验并整理各势输出…','Checking model outputs…'));
    try{
      const reply=directory?await writeComparisonFolder(batch,await win.showDirectoryPicker({mode:'readwrite'}),profile.value):
        await saveComparison(batch,profile.value,win);
      setNote(note,directory?tr('已保存到新目录 ','Saved to new folder ')+reply:fileSaveMessage(reply,tr));
    }catch(e){
      if(e.name==='AbortError')setNote(note,tr('已取消。','Cancelled.'));
      else setNote(note,ui.english?e.english||e.message:e.message,true);
    }finally{profile.disabled=zip.disabled=folder.disabled=false;}
  }
  const tip=tr('未完成项只保留状态。完整 ZIP 或目录均可在本机重新打开。','Incomplete runs keep only their status. Reopen the entire ZIP or folder locally.');
  main.append(profile,tree,el('p','pw-sub',tip),row(zip,folder),note);
  panel.showModal();
}
