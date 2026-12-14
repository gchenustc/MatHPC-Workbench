import {cross, dot, norm, sub, isAngstrom, knownPeriodicAxes, measurementGeometry} from './visual/bonds.mjs';
import {researchUI} from './research-ui.mjs';
import {measureLocalPlane} from './local-plane.mjs';

const limit=32;
const kinds=['','','distance','angle','dihedral'];
const finitePoint=p=>p?.length===3 && typeof p.every==='function' && p.every(Number.isFinite);
const validId=id=>Number.isSafeInteger(id) || typeof id==='string' && Boolean(id.trim());
const unitOf=frame=>isAngstrom(frame) ? 'Å' : frame.units==='native' ? frame.sourceUnits || 'native' : frame.units || 'unknown';
const sameVector=(a,b)=>finitePoint(a) && a.every((n,i)=>n===b[i]);
const geometryKey=f=>JSON.stringify([f.atoms.length,f.units,f.sourceUnits,f.cell,f.origin,knownPeriodicAxes(f)]);

// The live measurement and the retained reading use the same convention.
export function measurement(points) {
  if (points.length === 2) return norm(sub(points[1], points[0]));
  if (points.length === 3) {
    const a = sub(points[0], points[1]), b = sub(points[2], points[1]);
    if (!norm(a) || !norm(b)) return NaN;
    return Math.atan2(norm(cross(a, b)), dot(a, b)) * (180 / Math.PI);
  }
  const a = sub(points[1], points[0]), b = sub(points[2], points[1]), c = sub(points[3], points[2]);
  // A collinear decimal triple can leave a tiny, arbitrary plane normal.
  // As for a local plane, test each doubled area / longest edge² separately.
  const length=norm(b);
  const plane=(x,y,span)=>{
    const scale=Math.max(norm(x),norm(y),norm(span));
    if (!(scale>0 && Number.isFinite(scale))) return null;
    const n=cross(x.map(t=>t/scale),y.map(t=>t/scale));
    return norm(n)>1e-10 ? n : null;
  };
  const u=plane(a,b,sub(points[2],points[0])),v=plane(b,c,sub(points[3],points[1]));
  if (!u || !v) return NaN;
  return Math.atan2(dot(cross(u,v),b.map(t=>t/length)),dot(u,v)) * (180 / Math.PI);
}

// Snapshots contain only the measured sites, not a frame, undo entry or path.
// A mark's shift is the image the user picked, relative to the displayed frame.
export function captureMeasurement({frame,ordinal=0,draft=false,marks,mic=false,wrap=false,scope=0,localPlane=false}) {
  if (!frame?.atoms || !Number.isSafeInteger(ordinal) || ordinal<0 || !Array.isArray(marks) ||
      marks.length<2 || marks.length>4) return null;
  const sites=[];
  for (const mark of marks) {
    const index=mark?.index, shift=mark?.shift ?? [0,0,0], atom=frame.atoms[index];
    if (!Number.isSafeInteger(index) || index<0 || !validId(atom?.id) || !finitePoint(atom.position) ||
        !Array.isArray(shift) || shift.length!==3 || !shift.every(Number.isSafeInteger) ||
        (shift.some(Boolean) && !(frame.cell?.length===3 && frame.cell.every(finitePoint))) ||
        sites.some(s=>s.index===index && sameVector(s.shift,shift))) return null;
    sites.push({index,id:atom.id,element:atom.element,position:[...atom.position],shift:[...shift]});
  }
  const useMic=Boolean(mic && frame.cell && knownPeriodicAxes(frame).some(Boolean));
  if (localPlane && (marks.length!==4 || mic && !useMic)) return null;
  const geometry=localPlane ? measureLocalPlane(frame,sites,useMic) : measurementGeometry(frame,sites,useMic);
  if (!geometry || geometry.error || !geometry.points.every(finitePoint)) return null;
  const value=localPlane ? geometry.distance : measurement(geometry.points);
  if (!Number.isFinite(value)) return null;
  sites.forEach((site,i)=>site.effectiveShift=geometry.shifts[i]);
  return {ordinal,step:frame.step,draft,scope,wrap,geometry:geometryKey(frame),sites,
    points:geometry.points.map(p=>[...p]),kind:localPlane?'plane-height':kinds[sites.length],method:useMic?'MIC':'direct',
    ...(localPlane && {foot:geometry.foot,normal:geometry.normal}),
    value,unit:localPlane || sites.length===2 ? unitOf(frame) : '°',lengthUnit:unitOf(frame)};
}

export function measurementStatus(pin,{frame,ordinal=0,draft=false,scope=0,preview=false,changed=false,shown}) {
  if (changed) return 'changed';
  if (preview) return 'preview';
  if (!frame?.atoms || pin.ordinal!==ordinal || pin.draft!==draft) return 'elsewhere';
  if (scope!==pin.scope || pin.step!==frame.step || geometryKey(frame)!==pin.geometry ||
      !pin.sites.every(site=>{
        const atom=frame.atoms[site.index];
        return atom && atom.id===site.id && atom.element===site.element && sameVector(atom.position,site.position);
      })) return 'changed';
  if (shown && !pin.sites.every(site=>shown(site.index,site.shift))) return 'filtered';
  return 'visible';
}

// Tab-separated, with compact JSON arrays in point order for an unambiguous
// distinction between an atom ID and its 1-based ordinal. No source paths.
export function measurementTable(pins) {
  const fields=['pin','frame','step','source','kind','method','value','unit','length_unit','wrapped',
    'atom_numbers','atom_ids','elements','picked_shifts','effective_shifts','measured_xyz'];
  const planes=pins.some(p=>p.kind==='plane-height');
  if (planes) fields.push('normal_xyz','foot_xyz');
  const cell=x=>typeof x==='string' && /^[\w°Å.-]+$/u.test(x) ? x : JSON.stringify(x??null);
  const rows=pins.map((p,i)=>[p.number??i+1,p.ordinal+1,p.step??null,p.draft?'draft':'original',p.kind,
    p.method,p.value,p.unit,p.lengthUnit,Number(p.wrap),p.sites.map(s=>s.index+1),p.sites.map(s=>s.id),
    p.sites.map(s=>s.element),p.sites.map(s=>s.shift),p.sites.map(s=>s.effectiveShift),p.points,
    ...(planes?[p.normal,p.foot]:[])].map(cell).join('\t'));
  return [fields.join('\t'),...rows,''].join('\n');
}

const short=n=>String(Number(n.toPrecision(6)));
const reading=p=>'M'+p.number+' · '+short(p.value)+' '+p.unit;
const siteText=s=>'#'+(s.index+1)+' '+(s.element||'')+' (ID '+s.id+')'+
  (s.shift.some(Boolean)?' ['+s.shift.join(',')+']':'');

export function mountMeasurementPins({doc,el,button,save,redraw,current}) {
  const {win,tr}=researchUI(doc);
  const panel=el('div','swb-measure-pins');
  panel.dataset.rdtVerbatim='';
  const bar=el('div','swb-toolbar');
  const add=button('',pinCurrent,'swb-primary'),copy=button('',()=>output(pins,false));
  const download=button('',()=>output(pins,true));
  add.dataset.pin='add';copy.dataset.pin='copy-all';download.dataset.pin='export';
  const hint=el('p','swb-hint'),feedback=el('p','swb-hint'),list=el('ol','swb-pin-list');
  feedback.setAttribute('aria-live','polite');
  bar.append(add,copy,download);
  panel.append(bar,hint,list,feedback);
  const pins=[];
  let next=1,busy=false;
  function refresh() {
    copy.hidden=download.hidden=list.hidden=!pins.length;
    add.title=pins.length>=limit ? tr('最多 32 项，请先移除一项。','Limit: 32 pins. Remove one first.') : '';
    download.disabled=!save || busy;
    copy.disabled=busy;
    add.textContent=tr('固定本次测量','Pin measurement');
    copy.textContent=tr('复制全部','Copy all');
    download.textContent=tr('导出 DAT','Export DAT');
    hint.textContent=tr('仅保留在本次工作台，关闭前请导出。固定标注不写入图像。','Kept in this workbench only. Export before closing. Pins are omitted from images.');
    feedback.textContent='';
    for (const pin of pins) updateRow(pin);
  }
  function updateRow(pin) {
    const {row,summary,info,state,toggle,remove,copyOne}=pin.ui;
    row.dataset.state=pin.status;
    const kind=pin.foot ? tr('点面距','Plane height') : tr(['','','距离','夹角','二面角'][pin.sites.length],pin.kind);
    summary.textContent=reading(pin)+' · '+kind+' · '+(pin.method==='MIC'?'MIC':tr('直接','Direct'));
    info.textContent=tr('帧 ','Frame ')+(pin.ordinal+1)+(pin.draft?tr(' · 副本',' · draft'):'')+
      (pin.step==null?'':tr(' · 步 ',' · step ')+pin.step)+' · '+pin.sites.map(siteText).join(' → ');
    const statuses={
      changed:tr('原子、结构或来源已变，仅保留原读数。','Sites, geometry or source changed. Original reading only.'),
      elsewhere:tr('不在此帧或副本。','Different frame or copy.'),
      preview:tr('预览时暂停标注。','Pins paused during preview.'),
      filtered:tr('测量点当前不可见。','A measured site is not visible.')
    };
    state.textContent=statuses[pin.status]||'';
    state.hidden=!state.textContent;
    toggle.textContent=pin.visible ? tr('隐藏','Hide') : tr('显示','Show');
    row.dataset.visible=String(pin.visible);
    copyOne.textContent=tr('复制','Copy');remove.textContent=tr('移除','Remove');
    for (const b of [toggle,copyOne,remove]) b.setAttribute('aria-label',b.textContent+' M'+pin.number);
  }
  function pinCurrent() {
    const data=current(),result=data && captureMeasurement(data);
    if (pins.length>=limit) return;
    if (!result) {
      feedback.textContent=tr('请在当前帧重新选择具有有效 ID 的测量点。','Reselect sites with valid IDs on the current frame.');
      return;
    }
    const pin={...result,number:next++,visible:true};
    const row=el('li'),summary=el('strong','swb-measure'),info=el('p','swb-hint'),state=el('p','swb-hint');
    row.dataset.measurement=pin.number;
    const controls=el('div','swb-toolbar');
    const toggle=button('',()=>{pin.visible=!pin.visible;updateRow(pin);redraw();});
    const copyOne=button('',()=>output([pin],false));
    const remove=button('',()=>{
      pins.splice(pins.indexOf(pin),1);row.remove();refresh();redraw();
    });
    toggle.dataset.pin='toggle';remove.dataset.pin='remove';copyOne.dataset.pin='copy';
    controls.append(toggle,copyOne,remove);
    row.append(summary,info,state,controls);list.append(row);
    pin.ui={row,summary,info,state,toggle,copyOne,remove};pins.push(pin);
    refresh();redraw();list.scrollTop=list.scrollHeight;
  }
  async function output(rows,file) {
    if (busy || !rows.length) return;
    const text=measurementTable(rows);
    busy=true;refresh();
    try {
      if (file) {
        const result=await save('pinned-measurements',text);
        if (result?.error) throw Error(result.error);
        feedback.textContent=result===false || result?.cancelled ? tr('已取消导出。','Export cancelled.') : tr('测量表已导出。','Measurements exported.');
      } else {
        await win.navigator.clipboard.writeText(text);
        feedback.textContent=tr('测量表已复制。','Measurements copied.');
      }
    } catch {
      feedback.textContent=file ? tr('导出失败，请重试。','Export failed. Please try again.') : tr('复制失败，请改用导出。','Copy failed. Use Export instead.');
    } finally {
      busy=false;copy.disabled=false;download.disabled=!save;
    }
  }
  function update(context,complete) {
    add.disabled=!complete || pins.length>=limit;
    const visible=[];
    for (const pin of pins) {
      const status=measurementStatus(pin,context);
      if (status!==pin.status) {pin.status=status;updateRow(pin);}
      if (pin.visible && status==='visible') visible.push({points:pin.points,foot:pin.foot,label:reading(pin),number:pin.number});
    }
    return visible;
  }
  refresh();win.addEventListener('rdt-language-change',refresh);
  return {panel,update,dispose(){win.removeEventListener('rdt-language-change',refresh);}};
}
