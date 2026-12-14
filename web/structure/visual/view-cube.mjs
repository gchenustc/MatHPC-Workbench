import {cross,dot} from './bonds.mjs';

// Preset IDs are also used by the existing direction menu. Numeric 0–2 are
// direct lattice vectors, 3–5 positive normals. The sign denotes camera side.
const faces=[
  ['front','前方',2,1],['back','后方',2,-1],['left','左侧',0,-1],
  ['right','右侧',0,1],['top','上方',1,1],['bottom','下方',1,-1]
];
const presets=faces.flatMap(([face,,i,sign])=>{
  const a='abc'[i],x='XYZ'[i],prefix=sign<0?'-':'',symbol=sign<0?'−':'+';
  return [
    {face,i,sign,basis:'lattice',id:sign<0?'-'+a:String(i),label:symbol+a},
    {face,i,sign,basis:'normal',id:prefix+(i+3),label:symbol+a+'*'},
    {face,i,sign,basis:'cartesian',id:prefix+x,label:symbol+x}
  ];
});
export function facePreset(face,basis) {
  return presets.find(p=>p.face===face && p.basis===basis);
}
function unit(v) {
  if (!v || v.length!==3 || !v.every(Number.isFinite)) return;
  const scale=Math.max(...v.map(Math.abs));
  if (!scale) return;
  const scaled=v.map(n=>n/scale),length=Math.hypot(...scaled);
  return scaled.map(n=>n/length);
}
export function viewDirection(id,cell) {
  const preset=presets.find(p=>p.id===id);
  if (!preset) return;
  const {i,sign,basis}=preset;
  if (basis==='cartesian') return [0,1,2].map(j=>i===j?sign:0);
  if (!cell || cell.length!==3) return;
  const axis=unit(cell[i]);
  if (!axis) return;
  if (basis==='lattice') return axis.map(x=>sign*x);
  const a=unit(cell[(i+1)%3]),b=unit(cell[(i+2)%3]);
  const normal=a && b && unit(cross(a,b));
  if (!normal) return;
  // In a left-handed cell the positive side is opposite to the cross product.
  const side=Math.sign(dot(normal,axis));
  if (side) return normal.map(x=>x*side*sign);
}

export function mountViewCube({el,button,choices,look}) {
  const node=el('div','swb-view-cube');
  node.setAttribute('role','group');node.setAttribute('aria-label','六面观察');
  const actions=el('div','swb-face-actions');
  const toggle=button('六面观察',()=>{
    actions.hidden=!actions.hidden;
    toggle.setAttribute('aria-expanded',String(!actions.hidden));
    node.classList.toggle('is-collapsed',actions.hidden);
  },'swb-view-cube-toggle');
  toggle.setAttribute('aria-expanded','true');
  const mode=choices([['lattice','晶胞矢量'],['normal','晶面法向'],['cartesian','笛卡尔轴']]);
  mode.dataset.viewBasis='';mode.setAttribute('aria-label','方位基准');
  actions.append(mode);
  const buttons=faces.map(([face,name])=>{
    const target=button('',()=>look(facePreset(face,mode.value).id));
    target.dataset.viewFace=face;
    const label=el('small');label.dataset.rdtVerbatim='';
    target.append(el('span','',name),label);actions.append(target);
    return {face,target,label};
  });
  node.append(toggle,actions);
  let preferred='lattice',last;
  function updateLabels() {
    for (const {face,label} of buttons) label.textContent=facePreset(face,mode.value).label;
  }
  mode.addEventListener('change',()=>{preferred=mode.value;updateLabels();});
  function update(hasFrame,hasCell) {
    const state=!hasFrame?'empty':hasCell?'cell':'molecule';
    if (last===state) return;
    last=state;
    mode.options[0].disabled=mode.options[1].disabled=!hasCell;
    mode.value=hasCell?preferred:'cartesian';
    mode.disabled=!hasCell;
    for (const {target} of buttons) target.disabled=!hasFrame;
    updateLabels();
  }
  update(false,false);
  return {node,update};
}
