import {mountViewport} from './visual/viewport.mjs';
import {valueColor} from './selection-panel.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {cp2kCoordinatesInAngstrom} from './cp2k-pdb.mjs';

const evPerBohr=27.211386245988/.529177210903;
const fmt=n=>Number.isFinite(n) ? String(Number(n.toPrecision(7))) : '—';

export function cp2kMatchAtomRows(positions,atoms) {
  return positions.length===atoms.length && positions.every((row,i)=>row.id===atoms[i].id &&
    row.element.toLowerCase()===atoms[i].element.toLowerCase());
}

function latestProbe(win,load) {
  let version=0, pending, timer=0, running=false;
  function start() {
    if (!pending || timer || running) return;
    timer=win.setTimeout(async()=>{
      timer=0;
      const {row,ticket}=pending;
      pending=undefined;
      running=true;
      try {await load(row,()=>version===ticket);}
      finally {running=false;start();}
    },45);
  }
  return {
    request(row) {
      pending={row,ticket:++version};
      if (timer) {win.clearTimeout(timer);timer=0;}
      start();
    },
    clear() {
      version++;pending=undefined;
      if (timer) {win.clearTimeout(timer);timer=0;}
    }
  };
}

export function mountCp2kInspector({el,btn,field,doc,sourceMap,chooseAtom,traceAtom,saveDat,readInitialCell,scfMetadata}) {
  const win=doc.defaultView;
  const structure=el('details','vout-panel cp2k-frame-inspector'), structureState=el('p','vout-caption');
  const canvas=el('canvas','vout-geometry swb-canvas');canvas.tabIndex=0;
  canvas.setAttribute('aria-label','CP2K 当前记录的原子与物理量');
  const mode=el('select'), units=el('select');
  const options=(node,values,selected=node.value)=>{
    node.replaceChildren(...values.map(([key,label])=>Object.assign(el('option','',label),{value:key})));
    if (values.some(([key])=>key===selected)) node.value=selected;
  };
  options(units,[['angstrom','Å'],['bohr','bohr']]);
  const arrows=Object.assign(el('input'),{type:'checkbox',checked:true});
  const controls=el('div','vout-actions'), atomLine=el('p','vout-reading');
  const sourceUnits=new Map();
  let selected=-1, geometry, scaled, properties={}, watched, visible;
  const geometryProbe=latestProbe(win,loadGeometry);
  const viewport=mountViewport(canvas,{onPick:index=>{
    if (!geometry?.atoms[index]) return;
    selected=index;chooseAtom(geometry.atoms[index].id,mode.value);paint();
  }});
  const atomCurve=btn('绘制当前原子曲线',()=>traceAtom(mode.value));
  controls.append(field('着色依据',mode),field('坐标单位',units),field('方向箭头',arrows),
    btn('重置视图',()=>viewport.reset()),atomCurve);
  structure.append(el('summary','','当前步 · 三维结构'),structureState,controls,canvas,atomLine);
  controls.hidden=canvas.hidden=true;

  const science=el('details','vout-panel cp2k-scf-inspector'), scfState=el('p','vout-caption');
  const scfCanvas=el('canvas','vout-plot');
  const metric=el('select');
  options(metric,[['residual','SCF 残差'],['energy','总能量（Ha）'],['seconds','单次迭代耗时（s）']]);
  const scfTools=el('div','vout-actions');
  let scfRows=[], scfWatched;
  const scfProbe=latestProbe(win,loadScf);
  scfTools.append(field('迭代曲线',metric),btn('导出 SCF DAT',async()=>{
    if (!scfRows.length) return;
    try {
      const result=await saveDat('scf',['# CP2K SCF iterations',...(scfMetadata?.() ?? []).map(line=>'# '+line),
        'cycle\titeration\tmethod\ttime_s\tresidual\tenergy_Ha\tchange_Ha',
        ...scfRows.map(row=>[row.cycle,row.iteration,row.method,row.seconds,row.residual,row.energy,row.change].join('\t')),''].join('\n'));
      if (!result?.cancelled) scfState.textContent='已导出此记录的电子迭代。';
    } catch(error) {scfState.textContent=error.message;}
  }));
  science.append(el('summary','','当前步 · 收敛诊断'),scfState,scfTools,scfCanvas);
  scfTools.hidden=scfCanvas.hidden=true;
  const observer=new win.ResizeObserver(drawScf);observer.observe(scfCanvas);

  function paint() {
    if (!geometry || !structure.open) return;
    if (!scaled || scaled.unit!==units.value) scaled={unit:units.value,
      frame:cp2kCoordinatesInAngstrom(geometry,units.value,{scaleCell:geometry.embeddedCell})};
    const {frame}=scaled;
    const property=properties[mode.value];
    const vector=property?.mode==='vector', values=property?.values, max=property?.max;
    const selectedPosition=frame.atoms[selected]?.position;
    const value=values?.[selected];
    if (selected>=0) visible?.add(selected);
    const size=Math.max(...(frame.cell?.map(v=>Math.hypot(...v)) ?? [1]));
    const vectors=[];
    if (vector && max && arrows.checked) {
      property.top ??= values.map((_,i)=>i).sort((a,b)=>property.magnitudes[b]-property.magnitudes[a]).slice(0,150);
      const slots=selected>=0 && value && !property.top.includes(selected) ? [...property.top,selected] : property.top;
      for (const i of slots) {
        const from=frame.atoms[i].position;
        vectors.push({from,to:from.map((n,j)=>n+values[i][j]*size*.16/max)});
      }
    }
    viewport.update(frame,selected,[],{renderMode:'atoms',projection:'orthographic',overlays:true,vectors,visible,
      atomColor:values && max ? (_atom,i)=>valueColor(vector ? property.magnitudes[i]/max : .5+.5*values[i]/max) : undefined});
    arrows.disabled=!vector;
    atomCurve.disabled=selected<0 || !property;
    atomLine.textContent=selectedPosition ? '#'+frame.atoms[selected].id+' '+frame.atoms[selected].element+
      (value===undefined ? '' : vector ? ' · |F| '+fmt(Math.hypot(...value))+' eV/Å · '+value.map(fmt).join(' / ') :
        ' · '+fmt(value)+' μB') : '点击原子查看编号和当前属性。';
  }
  function queueGeometry(row) {
    watched=row;
    geometry=scaled=undefined;properties={};canvas.hidden=controls.hidden=true;atomLine.textContent='';
    if (!row?.trajectoryRef || !row.trajectorySource) {
      geometryProbe.clear();
      structureState.textContent='此记录没有已匹配的完整坐标帧。可在数据来源关联 CP2K 的 XYZ 或 PDB 轨迹，或切换到独立坐标序列。';return;
    }
    structureState.textContent='正在读取匹配的坐标和原子属性…';
    geometryProbe.request(row);
  }
  async function loadGeometry(row,isCurrent) {
    try {
      const map=sourceMap();
      const frame=await map.get(row.trajectorySource).request('geometry',{ref:row.trajectoryRef});
      if (!isCurrent() || !structure.open) return;
      const {atoms:positions}=frame;
      const failed=[], present={};
      const solved=await Promise.allSettled(['force','fileForce','mulliken','hirshfeld'].map(async key=>{
        const ref=row.refs?.[key];
        const force=key==='force' || key==='fileForce';
        if (!ref) return;
        if (force && !['Ha/bohr','eV/Å'].includes(ref.unit)) {failed.push('力单位待确认');return;}
        const values=await map.get(ref.source).request('atoms',{ref,all:true});
        if (!cp2kMatchAtomRows(positions,values)) {failed.push(key+' 原子顺序或标签未匹配');return;}
        const numbers=values.map(atom=>force ? atom.vector.map(n=>n*(ref.unit==='Ha/bohr' ? evPerBohr : 1)) : atom.value);
        const magnitudes=force ? numbers.map(value=>Math.hypot(...value)) : undefined;
        const max=(magnitudes ?? numbers).reduce((high,value)=>Math.max(high,Math.abs(value)),0);
        present[key]={mode:force ? 'vector' : 'scalar',values:numbers,magnitudes,max};
      }));
      if (!isCurrent() || !structure.open) return;
      if (solved.some(item=>item.status==='rejected')) failed.push('部分原子数据无法读取');
      const xyz=row.trajectoryRef.kind==='trajectory';
      const initial=xyz && !row.cellVectors && !frame.cell ? row.initialCell ?? await readInitialCell?.() : undefined;
      if (!isCurrent() || !structure.open) return;
      geometry={...frame,cell:row.cellVectors ?? frame.cell ?? (!initial?.referenceOnly ? initial?.vectors : undefined),
        referenceCell:initial?.referenceOnly ? initial.vectors : undefined,embeddedCell:!row.cellVectors && Boolean(frame.cell)};
      const step=Math.ceil(positions.length/6000);
      visible=step>1 ? new Set(Array.from({length:Math.ceil(positions.length/step)},(_,i)=>i*step)) : undefined;
      properties=present;selected=positions.findIndex(position=>position.id===atom);
      const choices=[['structure','元素'],...Object.keys(present).map(key=>[key,
        {force:'主日志原子力（eV/Å）',fileForce:'力轨迹（eV/Å）',mulliken:'Mulliken 自旋（μB）',hirshfeld:'Hirshfeld 自旋（μB）'}[key]])];
      options(mode,choices,mode.value && choices.some(([key])=>key===mode.value) ? mode.value : choices[1]?.[0]);
      units.value=sourceUnits.get(row.trajectorySource) ?? 'angstrom';
      canvas.hidden=controls.hidden=false;
      structureState.textContent=[positions.length+' 个原子',Number.isSafeInteger(row.step) ? '步 '+row.step : '第 '+(row.trajectoryIndex+1)+' 个模型',
        row.trajectoryRef.kind==='pdb-trajectory' && 'PDB',
        Number.isFinite(row.time) && fmt(row.time)+' fs',visible && '大结构已抽样绘制',
        initial ? initial.referenceOnly ? '初始晶胞（仅供参考）' : '使用初始晶胞' : !geometry.cell && '当前记录没有匹配的晶胞向量',
        ...failed].filter(Boolean).join(' · ');
      paint();viewport.fit();
    } catch(error) {if (isCurrent() && structure.open) structureState.textContent=error.message;}
  }

  function drawScf() {
    if (!scfRows.length || !science.open) return;
    const key=metric.value;
    let rows=scfRows;
    let label=metric.selectedOptions[0]?.textContent;
    if (key==='residual') {
      rows=scfRows.map(row=>({...row,residual:row.residual>0 ? Math.log10(row.residual) : undefined}));
      label='log₁₀（SCF 残差）';
    }
    paintOutcarPlot(scfCanvas,{rows,axis:{label:'电子迭代序号',value:row=>row.ordinal},
      curves:[{unit:label,color:plotColors[0],value:row=>row[key]}],breakBefore:(row,prior)=>row.cycle!==prior.cycle || row.iteration<=prior.iteration});
  }
  function queueScf(row) {
    scfWatched=row;
    scfRows=[];scfTools.hidden=scfCanvas.hidden=true;
    if (!row?.scfSource || !row.scfTrace?.length) {
      scfProbe.clear();
      scfState.textContent='此记录没有可验证的电子迭代表。可切换到单次力评估，或检查输出级别。';return;
    }
    scfState.textContent='正在读取电子迭代表…';
    scfProbe.request(row);
  }
  async function loadScf(row,isCurrent) {
    try {
      const source=sourceMap().get(row.scfSource);
      const records=await source.request('scf',{refs:row.scfTrace});
      if (!isCurrent() || !science.open) return;
      scfRows=records.map((item,i)=>({...item,ordinal:i+1}));
      scfTools.hidden=scfCanvas.hidden=!scfRows.length;
      scfState.textContent=[row.scfOK===true ? '收敛' : row.scfOK===false ? '未收敛' : '收敛状态未记录',
        scfRows.length+' 次迭代',row.scfTrace.length+' 个电子迭代表'].join(' · ');
      drawScf();
    } catch(error) {if (isCurrent() && science.open) scfState.textContent=error.message;}
  }
  for (const input of [mode,arrows]) input.addEventListener('change',paint);
  units.addEventListener('change',()=>{
    if (watched?.trajectorySource) sourceUnits.set(watched.trajectorySource,units.value);
    paint();
  });
  metric.addEventListener('change',drawScf);
  let current, atom;
  structure.addEventListener('toggle',()=>{if (structure.open) queueGeometry(current);else geometryProbe.clear();});
  science.addEventListener('toggle',()=>{if (science.open) queueScf(current);else scfProbe.clear();});
  return {structure,science,coordinateUnit:row=>sourceUnits.get(row?.trajectorySource) ?? 'angstrom',
    async linkedFrame(row,signal){
      if(!row?.trajectoryRef||!row.trajectorySource||signal.aborted)return;
      const source=sourceMap().get(row.trajectorySource);if(!source)return;
      const frame=await source.request('geometry',{ref:row.trajectoryRef});
      const xyz=row.trajectoryRef.kind==='trajectory';
      const initial=xyz&&!row.cellVectors&&!frame.cell?row.initialCell??await readInitialCell?.():undefined;
      if(signal.aborted||sourceMap().get(row.trajectorySource)!==source)return;
      const cell=row.cellVectors??frame.cell??(!initial?.referenceOnly?initial?.vectors:undefined);
      return cp2kCoordinatesInAngstrom({...frame,cell},sourceUnits.get(row.trajectorySource)??'angstrom',
        {scaleCell:!row.cellVectors&&Boolean(frame.cell)});
    },
    refreshGeometry(){if (structure.open) queueGeometry(current);},update(row,id) {
    current=row;atom=id;
    if (structure.open && watched!==row) queueGeometry(row);
    else if (structure.open && geometry && geometry.atoms[selected]?.id!==id) {
      selected=geometry.atoms.findIndex(position=>position.id===id);paint();
    }
    if (science.open && scfWatched!==row) queueScf(row);
  },dispose(){geometryProbe.clear();scfProbe.clear();observer.disconnect();viewport.dispose();}};
}
