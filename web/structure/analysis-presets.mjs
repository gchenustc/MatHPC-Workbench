export function readAnalysisState(storage,key) {
    try {return JSON.parse(storage.getItem(key) || 'null');}
    catch {return null;}
}
export function writeAnalysisState(storage,key,state) {
    try {storage.setItem(key,JSON.stringify(state));return true;}
    catch {return false;}
}
export function captureFields(fields) {
    return Object.fromEntries(Object.entries(fields).map(([key,control])=>
        [key,control.type==='checkbox' ? control.checked : control.value]));
}
export function applyFields(fields,values) {
    for (const [key,value] of Object.entries(values || {})) {
        const node=fields[key];
        if (!node) continue;
        if (node.type==='checkbox' && typeof value==='boolean') node.checked=value;
        else if (typeof value==='string' && (node.tagName!=='SELECT' || [...node.options].some(item=>item.value===value))) node.value=value;
    }
}
export function mountAnalysisPresets(doc,kind,{capture,restore}) {
    const storage=doc.defaultView.localStorage,key='rdt.analysis-presets.v1:'+kind;
    const make=(tag,text)=>Object.assign(doc.createElement(tag),text ? {textContent:text} : {});
    const box=make('details');box.className='rdt-analysis-presets';
    const title=make('summary','分析模板'),controls=make('div');controls.className='rdt-figure-controls';
    const name=Object.assign(make('input'),{placeholder:'模板名称',maxLength:70});
    name.setAttribute('aria-label','模板名称');
    const list=make('select');list.setAttribute('aria-label','已保存的分析模板');
    const status=make('p');status.setAttribute('role','status');
    const records=()=>{const v=readAnalysisState(storage,key);return Array.isArray(v) ? v : [];};
    function offer(chosen) {
        const presets=records();
        list.replaceChildren(...presets.map(row=>Object.assign(make('option',row.name),{value:row.name})));
        if (presets.some(row=>row.name===chosen)) list.value=chosen;
    }
    function button(text,fn) {
        const control=make('button',text);control.type='button';control.onclick=fn;return control;
    }
    controls.append(name,button('保存模板',()=>{
        const label=name.value.trim();
        if (!label) {status.textContent='请输入模板名称。';return;}
        const state=capture();
        if (!state) {status.textContent='请先打开可用的分析。';return;}
        const rows=records();
        if (rows.some(row=>row.name===label) && !doc.defaultView.confirm('更新模板「'+label+'」？')) return;
        if (writeAnalysisState(storage,key,[{name:label,state},...rows.filter(row=>row.name!==label)].slice(0,24))) {
            offer(label);status.textContent='已保存模板。';
        } else status.textContent='本地模板存储不可用。';
    }),list,button('应用模板',()=>{
        const picked=records().find(row=>row.name===list.value);
        if (!picked) return;
        restore(picked.state);name.value=picked.name;status.textContent='已应用模板。';
    }),button('删除模板',()=>{
        const chosen=list.value;
        if (!chosen || !doc.defaultView.confirm('删除模板「'+chosen+'」？')) return;
        if (writeAnalysisState(storage,key,records().filter(row=>row.name!==chosen))) {offer();status.textContent='已删除模板。';}
    }));
    box.append(title,controls,status); box.addEventListener('toggle',()=>{if (box.open) offer(list.value);});offer();
    return box;
}
