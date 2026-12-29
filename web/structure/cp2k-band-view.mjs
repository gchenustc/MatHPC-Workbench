import {parseCp2kBands,bandPath,sampledBandEdges,cp2kBandSvg,cp2kBandDat} from './cp2k-bands.mjs';
import {hartreeEv} from './cp2k-neb.mjs';

export function mountCp2kBands({doc,entries,readText,saveDat,saveChart,initial,getPdos,broaden}) {
  const el=(tag,text='',className='')=>Object.assign(doc.createElement(tag),{textContent:text,className});
  const input=(type,attrs)=>Object.assign(el('input'),{type,...attrs});
  const options=(node,entries)=>node.replaceChildren(...entries.map(([value,label])=>Object.assign(el('option',label),{value})));
  const button=(label,fn)=>Object.assign(el('button',label),{type:'button',onclick:fn});
  const field=(name,node)=>{const label=el('label','','vout-field');label.append(el('span',name),node);return label;};
  const actions=(...nodes)=>{const content=el('div','','vout-actions');content.append(...nodes);return content;};
  const panel=el('details','','vout-panel');
  const files=el('select'),run=el('select'),spin=el('select');
  options(files,[['','选择同目录能带文件'],...entries.filter(item=>/\.(?:bs|bands?)$/i.test(item.name)).map(item=>[item.path,item.name])]);
  options(spin,[['0','全部'],['1','通道 1 / α'],['2','通道 2 / β']]);
  const file=input('text',{placeholder:'文件名或服务器绝对路径'});
  files.onchange=()=>{file.value='';changeSource();};
  file.addEventListener('input',changeSource);
  file.addEventListener('change',changeSource);
  const low=input('number',{step:'any',placeholder:'自动'}),high=input('number',{step:'any',placeholder:'自动'});
  const zero=input('number',{step:'any',placeholder:'默认原始能量零点'});
  const join=input('checkbox');
  join.title='只将同一计算的能带和已加入的 PDOS 画在同一能量轴上。费米能量需相符。';
  const status=el('p','','vout-caption');
  status.setAttribute('role','status');
  const image=el('img','','electronic-preview');
  image.alt='CP2K 能带与投影态密度联合图';
  image.hidden=true;
  const loadBtn=button('读取能带',()=>void load()),renderBtn=button('更新联合图',render);
  const svg=button('导出联合 SVG',()=>void save(true)),dat=button('导出能带和 PDOS DAT',()=>void save(false));
  panel.append(el('summary','能带与 PDOS 联合图'),
    actions(field('能带文件',files),field('指定能带路径（可选）',file),loadBtn,field('能带记录',run),field('自旋通道',spin)),
    actions(field('最低能量（eV）',low),field('最高能量（eV）',high),field('能量零点（eV）',zero),
      field('已核对是同一次计算，加入上方 PDOS',join),renderBtn,dat,svg),status,image);
  let groups=[],figure,model,source='',url,disposed=false,version=0,dropped=0;
  function dirty(message='已修改设置，请更新联合图。') {
    figure=model=undefined;svg.disabled=dat.disabled=true;
    image.hidden=true;image.removeAttribute('src');
    if (url) doc.defaultView.URL.revokeObjectURL(url);
    url=undefined;
    if (groups.length) status.textContent=message;
  }
  function selectionChanged() {
    // Confirmation belongs to one band record and one explicit set of projections.
    const joined=join.checked;
    join.checked=false;
    join.disabled=!groups.length || !getPdos().traces.length;
    if (joined) dirty(join.disabled ? '已移除全部投影，请更新能带图。' :
      '能带记录或投影已更改。请重新核对同源后勾选 PDOS，或仅更新能带图。');
  }
  function render() {
    if (!groups.length) return;
    try {
      const selected=groups[+run.value];
      const path=bandPath(selected,+spin.value);
      if (!path.paths.length) throw Error('当前路径没有选定的自旋。');
      const edges=sampledBandEdges(path.paths);
      const {traces,sigma}=getPdos();
      const compared=join.checked ? traces : [];
      let energyZero=zero.value==='' ? 0 : zero.valueAsNumber;
      if (join.checked) {
        if (!compared.length) throw Error('请先将对应的 PDOS 投影加入比较。');
        const fermi=compared[0].block.fermi*hartreeEv;
        if (compared.some(trace=>Math.abs(trace.block.fermi*hartreeEv-fermi)>.02))
          throw Error('选定 PDOS 的费米能级不一致，请核对投影所处的算例和记录。');
        energyZero=zero.value==='' ? fermi : zero.valueAsNumber;
      }
      if (zero.validity.badInput || !Number.isFinite(energyZero)) throw Error('能量零点无效。');
      let min=Infinity,max=-Infinity;
      for (const {points} of path.paths) for (const point of points) for (const {energy} of point.bands) {
        min=Math.min(min,energy-energyZero);max=Math.max(max,energy-energyZero);
      }
      const lower=low.value==='' ? Math.floor(min-.5) : low.valueAsNumber;
      const upper=high.value==='' ? Math.ceil(max+.5) : high.valueAsNumber;
      if (low.validity.badInput || high.validity.badInput || ![lower,upper].every(Number.isFinite) || upper<=lower)
        throw Error('请输入有效的能量区间。');
      const dos=compared.length ? broaden(compared,{sigma,reference:'absolute',min:lower+energyZero,
        max:upper+energyZero,preferredStep:Math.max(.025,(upper-lower)/1800)}).map(row=>({...row,ev:row.ev-energyZero})) : [];
      const labels=compared.map(trace=>trace.label);
      const zeroSource=zero.value!==''?'manual':compared.length?'pdos_fermi':'unshifted';
      model={path,source,zero:energyZero,low:lower,high:upper,dos,labels,edges,sigma,
        projections:compared.slice(),record:+run.value+1,recordCount:groups.length,headerLine:selected[0].headerLine,
        spinFilter:+spin.value,segments:selected.length,zeroSource};
      showPreview();
    } catch(error) {dirty(error.message);}
  }
  function showPreview() {
    if (!model) return;
    const english=(doc.defaultView.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en');
    const {path,edges,segments,zero,labels}=model;
    try {
      figure=cp2kBandSvg({...model,english});
      if (url) doc.defaultView.URL.revokeObjectURL(url);
      url=doc.defaultView.URL.createObjectURL(new Blob([figure.text],{type:'image/svg+xml'}));
      image.src=url;image.hidden=false;svg.disabled=!saveChart;dat.disabled=!saveDat;
      const gap=edges.partial ? (english?'Partial occupations':'存在部分占据') : Number.isFinite(edges.gap) ?
        (english?'Sampled edge difference ':'采样带边差 ')+Number(edges.gap.toPrecision(7))+' eV' :
        (english?'Incomplete sampled edges':'采样中没有完整带边');
      const parts=[segments+(english?' k-path segment(s)':' 段 k 路径'),gap,
        (english?'Energy zero ':'对齐零点 ')+Number(zero.toPrecision(9))+' eV'];
      if (labels.length) parts.push(labels.length+(english?' PDOS curves on the shared axis':' 条 PDOS（同一能量轴）'));
      if (dropped) parts.push(english?'Incomplete blocks skipped: '+dropped:'已跳过 '+dropped+' 个不完整路径块');
      const missing=path.specialPoints.filter(n=>n.point===undefined);
      if (missing.length) {
        const list=missing.slice(0,3).map(n=>'#'+n.line+' '+Array.from(n.label).slice(0,32).join('')).join(', ');
        parts.push((english?'Unmatched k labels: ':'未定位高对称点 ')+list+(missing.length>3?'…':'')+
          (english?' (see DAT)':'（详见 DAT）'));
      }
      status.textContent=parts.join(' · ');
    } catch(error) {dirty(error.message);}
  }
  function clearBands() {
    groups=[];source='';dropped=0;dirty();
    options(run,[]);run.disabled=renderBtn.disabled=true;
    join.checked=false;join.disabled=true;
  }
  function changeSource() {
    version++;clearBands();
    status.textContent='文件已更改，请读取当前选择。';
  }
  async function load() {
    if (loadBtn.disabled) return;
    const target=file.value.trim() || files.value,request=++version;
    clearBands();
    if (!target) {status.textContent='请选择带 BAND_STRUCTURE 输出的 .bs 文件。';return;}
    loadBtn.disabled=true;
    status.textContent='正在读取能带路径…';
    try {
      const text=await readText(target);
      if (disposed || request!==version) return;
      const data=parseCp2kBands(text);
      groups=data.groups;source=target;dropped=data.dropped;run.disabled=renderBtn.disabled=false;
      options(run,groups.map((sets,i)=>[String(i),'第 '+(i+1)+' 组 · '+sets.length+' 段路径']));
      run.value=String(groups.length-1);selectionChanged();render();
    } catch(error) {if (!disposed && request===version) status.textContent=error.message;}
    finally {loadBtn.disabled=false;}
  }
  async function save(isSvg) {
    if (!figure) return;
    const submitted=figure;
    try {
      if (isSvg) await saveChart({kind:'cp2k-band-pdos',format:'svg',...figure});
      else await saveDat('bands',cp2kBandDat(model.path,model));
    } catch(error) {if (!disposed && submitted===figure) status.textContent=error.message;}
  }
  for (const node of [spin,low,high,zero,join]) node.addEventListener('input',()=>dirty());
  run.addEventListener('change',()=>{dirty();selectionChanged();});
  doc.defaultView.addEventListener('rdt-language-change',showPreview);
  clearBands();
  return {panel,refreshPdos({selectionChanged:changed=false}={}){
      if (changed) selectionChanged();
      else if (join.checked) dirty();
    },
    start(){if (initial) {panel.open=true;file.value=initial;void load();}},
    dispose(){disposed=true;doc.defaultView.removeEventListener('rdt-language-change',showPreview);clearBands();}};
}
