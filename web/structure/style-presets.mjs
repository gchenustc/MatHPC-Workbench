import {knownPeriodicAxes} from './geometry-edit.mjs';
import {isAngstrom} from './periodic-distance.mjs';

// "native" is a parser category, not a unit: XYZ may carry nm or bohr in
// sourceUnits. Already-converted coordinates use the frame's active unit.
const unitName=value=>typeof value==='string' ? value.trim().toLowerCase().normalize('NFC') : '';
export function styleCutoffUnits(frame) {
  const active=unitName(frame?.units);
  const unit=active==='native' ? unitName(frame.sourceUnits) : active;
  if (isAngstrom({units:unit}) || /^ångströms?$/.test(unit)) return 'angstrom';
  if (/^(?:nm|nanomet(?:er|re)s?)$/.test(unit)) return 'native:nm';
  if (/^(?:bohrs?|a0)$/.test(unit)) return 'native:bohr';
  if (/^(?:pm|picomet(?:er|re)s?)$/.test(unit)) return 'native:pm';
  // Undeclared, reduced (e.g. LJ), or unrecognized scales are not transferable.
  return null;
}

// A basic preset is reusable across materials, but not across different
// length units. Old presets have no profile and must not reset cutoffs.
export function readStyleCutoffs(profile,frame) {
  const units=styleCutoffUnits(frame);
  if (!profile || !units || profile.units!==units ||
      !Number.isFinite(profile.uniform) || profile.uniform<0 || !Array.isArray(profile.pairs)) return;
  const pairs=new Map();
  for (const pair of profile.pairs) {
    if (!Array.isArray(pair) || pair.length!==2 || typeof pair[0]!=='string' ||
        !pair[0].includes('–') || !Number.isFinite(pair[1]) || pair[1]<0) return;
    pairs.set(pair[0],pair[1]);
  }
  return {uniform:profile.uniform,pairs};
}

const storageKey='rdt.structure.style-presets.v1';

export function styleFamily(frame) {
  const units=styleCutoffUnits(frame);
  if (!units) return null;
  // Keep previously saved Å families byte-for-byte. An old "native" family
  // has no scale proof and must not apply its visibility/cutoff snapshot.
  const scale=isAngstrom(frame) ? frame.units : {native:units};
  return JSON.stringify([scale,knownPeriodicAxes(frame),
    [...new Set(frame.atoms.map(atom=>atom.element ?? ''))].sort()]);
}

export function atomLayoutKey(frame) {
  let hash=2166136261;
  for (const atom of frame.atoms) {
    const key=JSON.stringify([String(atom.id),atom.element]);
    for (let i=0;i<key.length;i++) hash=Math.imul(hash^key.charCodeAt(i),16777619);
  }
  return `${frame.atoms.length}:${hash>>>0}`;
}

function isPreset(row) {
  return typeof row?.id==='string' && typeof row.name==='string' && Boolean(row.style?.display?.appearance) &&
    (row.kind==='basic' || row.kind==='system' && Array.isArray(row.style.visibility?.atoms) &&
      Array.isArray(row.style.visibility?.bonds) && row.style.visibility.uniform && row.style.visibility.pairs);
}

export function mountStylePresets({doc,el,button,field,input,choices,onSubmit,help,capture,apply,ready}) {
  const panel=el('details','swb-bond-settings swb-style-presets');
  const win=doc.defaultView;
  const storage=()=>win.localStorage;
  const name=input('text',{required:true,maxLength:40});
  const kind=choices([['basic','基础样式'],['system','体系样式']]);
  const list=choices([]);
  const save=el('button','swb-primary','保存样式');save.type='submit';
  const form=el('form','swb-toolbar');form.append(field('样式名称',name),field('保存内容',kind),save);
  const confirmation=el('div','swb-toolbar');
  confirmation.hidden=true;
  const replace=button('替换样式',()=>commit(true),'swb-primary');
  confirmation.append(el('span','swb-hint','已有同名样式，替换此预设？'),replace,
    button('取消',()=>{confirmation.hidden=true;name.focus({preventScroll:true});}));
  const actions=el('div','swb-toolbar');
  const activate=button('应用样式',()=>{
    const row=selected();
    if (row && ready()) {
      try {status.textContent=apply(row);}
      catch (error) {status.textContent=error.message;}
      confirmation.hidden=true;
      name.focus({preventScroll:true});
    }
  });
  const remove=button('删除样式',()=>{
    saveRows(rows().filter(row=>row.id!==list.value));
  });
  actions.append(field('已保存样式',list),activate,remove);
  const status=el('p','swb-hint');status.setAttribute('role','status');
  const scope=el('p','swb-hint');
  const title=el('summary','','样式预设');
  help.add(title,'基础样式保存外观和成键截断；仅在长度单位相同时应用成键截断。体系样式还保存晶胞外原子样式、镜像设置和当前视角（旋转、缩放、平移）。');
  panel.append(title,form,confirmation,actions,scope,status);
  function rows() {
    try {
      const values=JSON.parse(storage().getItem(storageKey));
      return Array.isArray(values) ? values.filter(isPreset).slice(0,40) : [];
    } catch {return [];}
  }
  const selected=()=>rows().find(row=>row.id===list.value);
  function availability() {save.disabled=replace.disabled=!ready();activate.disabled=!ready() || !list.value;remove.disabled=!list.value;}
  function describe() {
    const row=selected();
    scope.textContent=!row ? '' : row.kind==='basic' ? (row.style.bondCutoffs ? '基础样式（含成键阈值）' : '基础样式') : row.style.view ? '体系样式（含视角）' : '体系样式（旧预设，未保存视角）';
  }
  function refresh(id=list.value) {
    const data=rows();
    list.replaceChildren(...data.map(row=>{
      const option=el('option');option.value=row.id;
      option.textContent=row.name;option.setAttribute('translate','no');
      return option;
    }));
    if (data.some(row=>row.id===id)) list.value=id;
    availability();describe();
  }
  function saveRows(data,id) {
    try {storage().setItem(storageKey,JSON.stringify(data));}
    catch {status.textContent='无法保存样式，请检查本机存储空间。';return false;}
    refresh(id);status.textContent='已更新样式预设。';return true;
  }
  function commit(confirmReplace) {
    const title=name.value.trim();
    if (!title || !ready()) return;
    const data=rows(), existing=data.find(row=>row.name===title);
    if (existing && !confirmReplace) {
      confirmation.hidden=false;
      replace.focus({preventScroll:true});
      return;
    }
    if (!existing && data.length===40) {status.textContent='最多保存 40 个样式预设。';return;}
    const id=existing?.id ?? win.crypto.randomUUID();
    const row={id,name:title,kind:kind.value,style:capture(kind.value)};
    if (saveRows(existing ? data.map(item=>item.id===id ? row : item) : [...data,row],id)) {
      confirmation.hidden=true;
      name.value='';
      name.focus({preventScroll:true});
    }
  }
  onSubmit(form,()=>commit(false));
  name.addEventListener('input',()=>{confirmation.hidden=true;});
  panel.addEventListener('toggle',()=>{if (panel.open) refresh();else confirmation.hidden=true;});
  list.addEventListener('change',()=>{availability();describe();});
  function onStorage(event) {
    if (event.key!==storageKey && event.key!==null) return;
    if (confirmation.contains(doc.activeElement)) name.focus({preventScroll:true});
    confirmation.hidden=true;
    const id=list.value;
    refresh(id);
    if (id && list.value!==id) {
      list.value='';availability();describe();
    }
  }
  win.addEventListener('storage',onStorage);
  refresh();
  return {panel,update:availability,dispose:()=>win.removeEventListener('storage',onStorage)};
}
