export function readOpacityOverrides(rows) {
  return new Map(Array.isArray(rows) ? rows.filter(row=>Array.isArray(row) && typeof row[0]==='string' &&
    Number.isFinite(row[1]) && row[1]>=0 && row[1]<=1).map(([key,opacity])=>[key,opacity]) : []);
}

export function mountOpacityEditor({el,input,field,choices,button,onSubmit,heading,items,targets,apply,defaultOpacity,options=[]}) {
  const form=el('form','swb-form swb-opacity-editor');
  const row=el('div','swb-toolbar');
  const mode=choices(items);
  const value=input('number',{min:0,max:100,step:'any',required:true,value:'100'});
  const applyButton=el('button','swb-primary','应用不透明度'); applyButton.type='submit';
  const reset=button('沿用总体设置',()=>updateValues(undefined));
  const quantity=el('p','swb-hint');quantity.setAttribute('role','status');
  row.append(field(heading,mode),...options.map(option=>option.node),field('设置值 (%)',value),applyButton,reset);
  form.append(row,quantity);
  let targetKey;
  function update(force=false) {
    for (const option of options) option.node.hidden=mode.value!==option.mode;
    const selection=targets(mode.value);
    applyButton.disabled=reset.disabled=!selection.keys.length;
    const identity=selection.keys.join('\n');
    if (force || targetKey!==identity) {
      value.value=String(Number(((selection.value ?? defaultOpacity())*100).toPrecision(8)));
      targetKey=identity;
    }
    quantity.textContent=selection.keys.length ? selection.message : '先选择目标，或切换筛选方式。';
  }
  function updateValues(opacity) {
    const selection=targets(mode.value);
    if (selection.keys.length) apply(selection.keys,opacity);
    update(true);
  }
  onSubmit(form,()=>{if (value.reportValidity()) updateValues(value.valueAsNumber/100);});
  mode.addEventListener('change',()=>update(true));
  for (const option of options) option.node.addEventListener('change',()=>update(true));
  return {form,update};
}
