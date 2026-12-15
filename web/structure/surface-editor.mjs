import {defaultSurface,lamps,lightDirections,materialOptions,paintSwatch,renderStyles} from './visual/materials.mjs';
import {compareFinishes} from './surface-compare.mjs';

const defaults={...defaultSurface,depthBlur:0,depthSlope:1,depthClear:.08,shadows:false};
export const surfaceDefaults=()=>({...defaults,radiusProfile:'balanced'});
const valid=(value,max,fallback)=>Number.isFinite(value) && value>=0 && value<=max ? value : fallback;
const choice=(options,value,fallback)=>options.some(([key])=>key===value) ? value : fallback;

export function loadSurface(target,saved) {
  if (!saved) return;
  // Sessions from before the studio update saved neither the radius profile
  // nor the light rig. Reproduce those rather than inheriting the last view.
  const legacy=!Object.hasOwn(saved,'renderStyle');
  const fallback=legacy ? {...defaults,material:'gloss',intensity:.72,contact:0,renderStyle:'classic'} : defaults;
  target.material=choice(materialOptions,saved.material,fallback.material);
  target.light=choice(lightDirections,saved.light,fallback.light);
  target.renderStyle=choice(renderStyles,saved.renderStyle,fallback.renderStyle);
  target.radiusProfile=saved.radiusProfile==='classic' || legacy && !saved.radiusProfile ? 'classic' : 'balanced';
  target.shadows=saved.shadows===true;
  for (const [key,max] of Object.entries({intensity:1,ambient:1,highlights:2,rim:1,contact:1,depthBlur:1,depthClear:.95,depthSlope:4}))
    target[key]=valid(saved[key],max,fallback[key]);
}
export function lightingFor(appearance) {
  const {material,light:direction,intensity,ambient,renderStyle,highlights,rim,contact,shadows,
    atomOpacity,depthBlur,depthSlope,depthClear}=appearance;
  return {material,direction,intensity,ambient,renderStyle,highlights,rim,contact,shadows,
    atomOpacity,depthBlur,depthSlope,depthClear};
}

export function mountSurfaceEditor({el,button,field,choices,input,commitNumber,appearance,save,captureView}) {
  const panel=el('details','swb-bond-settings swb-surface-controls swb-studio');
  const doc=panel.ownerDocument;
  const grid=el('div','swb-material-grid');
  grid.setAttribute('role','group');grid.setAttribute('aria-label','表面材质');
  const material=choices(materialOptions),style=choices(renderStyles),light=choices(lightDirections);
  const shadows=input('checkbox');
  const header=el('div','swb-studio-caption');
  const status=el('p','swb-hint swb-surface-note');
  const reset=button('重置光影',()=>{
    Object.assign(appearance,defaults);
    sync();save();
  });
  reset.title='恢复默认材质、光照和景深，不改变元素颜色、半径或不透明度。';
  const caption=field('表面材质',material,'材质样片使用相同的蓝色示例。切换材质会同时更新原子和键，不改变元素原色。');
  header.append(caption,reset);
  const swatches=materialOptions.map(([key,label])=>{
    const sample=el('canvas');
    sample.width=sample.height=84;
    sample.setAttribute('aria-hidden','true');
    const control=button('',()=>{
      material.value=key;
      material.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
    },'swb-swatch');
    control.dataset.finish=key;
    control.append(sample,el('span','',label));
    grid.append(control);
    return {sample,key,control};
  });
  const rig=el('div','swb-light-rig');
  rig.append(field('渲染风格',style,'选择柔和的漫射、强调纵深的侧逆光或适合示意图的轮廓风格。经典光照用于复现旧版。'),
    field('光照方向',light));
  function select(control,key) {
    control.addEventListener('change',()=>{
      appearance[key]=control.value;updateSamples();save();
    });
  }
  select(material,'material');select(light,'light');select(style,'renderStyle');
  shadows.addEventListener('change',()=>{appearance.shadows=shadows.checked;save();});
  const syncInputs=[];
  function slider(title,key,hint,max=100) {
    const line=el('div','swb-adjust');
    const number=input('number',{min:0,max,step:1});
    const label=field(title,number,hint);
    const track=input('range',{min:0,max,step:1});
    track.setAttribute('aria-label',title);
    track.dataset.adjust=key;
    const setTrack=value=>{
      track.value=value;
      track.style.setProperty('--progress',Math.round(value/max*100)+'%');
    };
    const setNumber=commitNumber(number,value=>{
      appearance[key]=value/100;setTrack(value);updateSamples();save(number);
    });
    track.oninput=()=>{
      appearance[key]=track.valueAsNumber/100;
      setNumber(track.valueAsNumber);setTrack(track.valueAsNumber);save(track);
    };
    track.onchange=updateSamples;
    syncInputs.push(()=>{
      const percent=Number((appearance[key]*100).toPrecision(12));
      setNumber(percent);setTrack(percent);
    });
    line.append(label,track);
    return line;
  }
  const lighting=el('div','swb-studio-group');
  lighting.append(slider('光照强度 (%)','intensity','0% 使用原始颜色。增加强度可增强明暗层次。'),
    slider('环境补光 (%)','ambient','补充暗面光线，降低阴影反差。'),
    slider('高光强度 (%)','highlights','控制材质反射的亮斑。100% 使用当前材质的默认高光。',200),
    slider('轮廓光 (%)','rim','在暗侧边缘增加柔和的反射光，帮助区分重叠的原子。'),
    slider('接触阴影 (%)','contact','根据可见表面的深度为邻近区域补充阴影。透明物体与大体系快速绘制时不参与。'),
    field('投影阴影',shadows));
  const focus=el('div','swb-studio-group swb-studio-lens');
  focus.append(el('h4','','景深'),
    slider('景深模糊 (%)','depthBlur','控制远处原子和键的最大模糊范围。0% 关闭景深。'),
    slider('清晰范围 (%)','depthClear','从前向后保持清晰的深度比例。增加此值可让前面更多层原子保持清晰。',95),
    slider('景深模糊斜率 (%)','depthSlope','100% 是默认增长速度。降低数值会让模糊随深度变化得更缓，增大数值会更快达到最大强度。',400));
  const compare=button('同视角比较材质',()=>{
    if (comparison?.open) return;
    const view=captureView?.();
    if (!view) return;
    comparison=compareFinishes(panel,view,key=>{
      material.value=key;
      material.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
    });
    comparison.addEventListener('close',event=>{
      if (comparison===event.currentTarget) comparison=undefined;
    },{once:true});
  },'swb-compare-finishes');
  let comparison;
  compare.hidden=!captureView;
  panel.append(el('summary','','材质与光照'),header,grid,compare,status,rig,lighting,focus);
  let previewKey;
  function updateSamples() {
    const next=[appearance.light,appearance.renderStyle,appearance.intensity,appearance.ambient,appearance.highlights,appearance.rim].join();
    for (const {control,key,sample} of swatches) {
      control.setAttribute('aria-pressed',String(key===appearance.material));
      if (previewKey!==next) {
        try {paintSwatch(sample,'#549ae9',key,{...lightingFor(appearance),lamp:lamps[appearance.light]});}
        catch { /* Labels and the native selector still work without canvas support. */ }
      }
    }
    previewKey=next;
    status.hidden=appearance.material!=='flat';
    status.textContent=status.hidden ? '' : '平面材质使用原色，不显示高光、轮廓光和接触阴影。';
  }
  function sync() {
    material.value=appearance.material;light.value=appearance.light;style.value=appearance.renderStyle;
    shadows.checked=appearance.shadows;
    for (const refresh of syncInputs) refresh();
    updateSamples();
  }
  sync();
  return {panel,sync,dispose:()=>comparison?.close()};
}
