import {hexToHsl,hexToRgb,hslToHex,rgbToHex} from './visual/color-value.mjs';

const palette=['#000000','#3f4d5a','#8394a6','#c5ced8','#ffffff','#e0454e','#ec833b','#efba39',
  '#a6bf46','#4caf66','#37b6a9','#45a9df','#345fe4','#7454c5','#bf60bf','#b47b5d'];

export function mountElementColor({el,input,field,button,commitNumber,onColor}) {
  const panel=el('details','swb-element-colors');
  const summary=el('summary');
  const sample=el('span','swb-color-sample');sample.setAttribute('aria-hidden','true');
  const code=el('span','swb-color-code');
  summary.append(sample,el('span','','元素颜色'),code);
  const native=input('color');
  const picker=el('div','swb-color-picker');
  const swatches=el('div','swb-color-palette');swatches.setAttribute('role','group');swatches.setAttribute('aria-label','颜色表');
  const chips=palette.map(color=>{
    const chip=button('',()=>set(color,true));
    chip.style.backgroundColor=color;chip.title=color;chip.setAttribute('aria-label',color);swatches.append(chip);
    return chip;
  });
  function channels(name,labels,maxima,toHex) {
    const group=el('fieldset','swb-color-channels');group.append(el('legend','',name));picker.append(group);
    const controls=labels.map((label,i)=>{
      const control=input('number',{min:0,max:maxima[i],required:true,value:'0'});
      group.append(field(label,control));
      return control;
    });
    const update=()=>{
      if (controls.every(control=>control.validity.valid)) set(toHex(...controls.map(control=>control.valueAsNumber)),true,name);
    };
    const sync=controls.map(control=>{
      const syncValue=commitNumber(control,update);
      control.addEventListener('input',update);
      return syncValue;
    });
    return {controls,sync};
  }
  picker.append(field('颜色选择器',native),swatches);
  const rgb=channels('RGB',['R','G','B'],[255,255,255],rgbToHex);
  const hsl=channels('HSL',['色相 (°)','饱和度 (%)','亮度 (%)'],[360,100,100],hslToHex);
  panel.append(summary,picker);
  native.addEventListener('input',()=>set(native.value,true));
  native.addEventListener('change',()=>set(native.value,true));

  function set(color,apply=false,from) {
    native.value=color;sample.style.backgroundColor=color;code.textContent=color;
    if (from!=='RGB') hexToRgb(color).forEach((value,i)=>rgb.sync[i](value));
    if (from!=='HSL') hexToHsl(color).forEach((value,i)=>hsl.sync[i](Number(value.toFixed(3))));
    chips.forEach((chip,i)=>chip.setAttribute('aria-pressed',String(color===palette[i])));
    if (apply) onColor(color);
  }
  return {panel,set,disable(disabled) {
    for (const control of [native,...chips,...rgb.controls,...hsl.controls]) control.disabled=disabled;
    panel.hidden=disabled;
  }};
}
