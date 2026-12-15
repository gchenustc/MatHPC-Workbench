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

const PORTABLE_RECIPE='mathpc.analysis-recipe';
export const analysisRecipeSize=48*1024;
const kindFields={
    rdf:'start end stride pairs basis typePairs range bins cutoff mode windows thirds',
    msd:'start end dt timeBasis timeStyle interval elements ids types molecules coordinates drift assumeOrder averageOrigins',
    xrd:'wavelength lower upper fwhm step'
};
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);
export function analysisRecipeUnit(unit) {
    const text=String(unit || '').normalize('NFKC').trim().toLowerCase();
    if (/^(?:a|å|angstroms?)$/.test(text)) return 'angstrom';
    if (/^(?:nm|nanometers?|nanometres?)$/.test(text)) return 'nm';
    if (/^(?:bohr|a0|a₀)$/.test(text)) return 'bohr';
    if (text==='pm') return 'pm';
    return '';
}
export function analysisRecipeState(kind,state) {
    const list=kindFields[kind];
    if (typeof list!=='string' || !object(state) || !object(state.fields)) return null;
    const allowed=new Set(list.split(' ')), fields={};
    for(const [key,value] of Object.entries(state.fields)) {
        if (!allowed.has(key) && !(kind==='msd' && /^option-[a-zA-Z0-9-]{1,40}$/.test(key) && typeof value==='boolean')) continue;
        if (typeof value==='boolean' || typeof value==='string' && value.length<=512 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fields[key]=value;
    }
    if (!Object.keys(fields).length) return null;
    if (kind==='xrd' && Object.keys(fields).some(key=>typeof fields[key]!=='string' || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(fields[key]) || !Number.isFinite(+fields[key]))) return null;
    const result={fields};
    const unit=analysisRecipeUnit(state.lengthUnit);
    if (unit) result.lengthUnit=unit;
    if(kind==='rdf' && ['rdf','integral'].includes(state.graph)) result.graph=state.graph;
    if(kind==='msd') for(const k of ['lower','upper']) if(typeof state[k]==='string' && state[k].length<=40 && Number.isFinite(+state[k])) result[k]=state[k];
    return result;
}
export function analysisRecipeUnitCheck(state,current) {
    const wanted=analysisRecipeUnit(state?.lengthUnit);
    const live=analysisRecipeUnit(current);
    return !wanted ? 'unchecked' : wanted===live ? 'match' : 'mismatch';
}
export function portableAnalysisRecipes(kind,rows) {
    if (!Object.hasOwn(kindFields,kind) || !Array.isArray(rows) || !rows.length || rows.length>24) return null;
    const unique=new Set(), recipes=[];
    for(const row of rows) {
        const name=typeof row?.name==='string' ? row.name.trim() : '';
        const state=analysisRecipeState(kind,row?.state);
        if (!name || name.length>70 || /[\u0000-\u001f]/.test(name) || unique.has(name) || !state) return null;
        unique.add(name);recipes.push({name,state});
    }
    return {format:PORTABLE_RECIPE,version:1,kind,recipes};
}
export function parseAnalysisRecipes(text,kind) {
    if (typeof text!=='string' || text.length>analysisRecipeSize || new TextEncoder().encode(text).byteLength>analysisRecipeSize) return null;
    try {
        const file=JSON.parse(text.replace(/^\uFEFF/,''));
        return file?.format===PORTABLE_RECIPE && file?.version===1 && file.kind===kind ? portableAnalysisRecipes(kind,file.recipes) : null;
    } catch {return null;}
}

const recipeLabels={
    "分析模板": "Analysis presets",
    "模板名称": "Preset name",
    "已保存的分析模板": "Saved analysis presets",
    "保存模板": "Save preset",
    "应用模板": "Apply preset",
    "删除模板": "Delete preset",
    "导出参数配方": "Export analysis recipes",
    "导入参数配方": "Import analysis recipes",
    "配方不含源文件或路径。应用后，请核对当前源、单位、帧范围和适用条件，再运行。": "Recipes do not contain source files or paths. After applying, check the current source, units, frame bounds and model assumptions before running."
};

export function mountAnalysisPresets(doc,kind,{capture,restore,currentUnit}) {
    const key='rdt.analysis-presets.v1:'+kind;
    let storage;
    try {storage=doc.defaultView.localStorage;} catch {}
    const make=(tag,text)=>Object.assign(doc.createElement(tag),text ? {textContent:text} : {});
    const box=make('details');box.className='rdt-analysis-presets';
    const title=make('summary','分析模板'),controls=make('div');controls.className='rdt-figure-controls';
    const name=Object.assign(make('input'),{placeholder:'模板名称',maxLength:70});
    name.setAttribute('aria-label','模板名称');
    const list=make('select');list.setAttribute('aria-label','已保存的分析模板');
    const status=make('p');status.setAttribute('role','status');

    const portable=Object.hasOwn(kindFields,kind);
    const isEnglish=()=>String(doc.defaultView.rdtLocale?.language || doc.documentElement?.lang || '').startsWith('en');
    const translate=(zh,en)=>isEnglish()?en:zh;
    let latestNote;
    const note=(zh,en)=>{latestNote=[zh,en];status.textContent=translate(zh,en);};
    const localized=[];
    function label(node,zh,property='textContent') {
        if (!portable) return node;
        const update=()=>{
            const text=translate(zh,recipeLabels[zh] ?? zh);
            if(property==='aria-label') node.setAttribute(property,text);
            else node[property]=text;
        };
        localized.push(update);update();return node;
    }
    label(title,'分析模板');label(name,'模板名称','placeholder');label(name,'模板名称','aria-label');
    label(list,'已保存的分析模板','aria-label');
    box.refreshRecipeLanguage=()=>{localized.forEach(update=>update());if (latestNote) note(...latestNote);};
    const records=()=>{const v=readAnalysisState(storage,key);return Array.isArray(v) ? v.filter(row=>typeof row?.name==='string' && row.state!=null).slice(0,24) : [];};
    function offer(chosen) {
        const presets=records();
        list.replaceChildren(...presets.map(row=>Object.assign(make('option',row.name),{value:row.name})));
        if (presets.some(row=>row.name===chosen)) list.value=chosen;
    }
    function button(text,fn) {
        const control=make('button',text);control.type='button';control.onclick=fn;return label(control,text);
    }
    controls.append(name,button('保存模板',()=>{
        const label=name.value.trim();
        if (!label) {note('请输入模板名称。','Enter a preset name.');return;}
        const state=capture();
        if (!state) {note('请先打开可用的分析。','Open an available analysis first.');return;}
        const rows=records();
        if (portable && rows.length>=24 && !rows.some(row=>row.name===label)) {
            note('最多保留 24 个配方；请先清理不需要的模板。','At most 24 recipes are allowed. Remove unused presets first.');return;
        }
        if (rows.some(row=>row.name===label) && !doc.defaultView.confirm(translate('更新模板「'+label+'」？','Update the existing preset '+label+'?'))) return;
        if (writeAnalysisState(storage,key,[{name:label,state},...rows.filter(row=>row.name!==label)].slice(0,24))) {
            offer(label);note('已保存模板。','Preset saved.');
        } else note('本地模板存储不可用。','Analysis preset storage is unavailable.');
    }),list,button('应用模板',()=>{
        const picked=records().find(row=>row.name===list.value);
        if (!picked) return;
        if (portable && analysisRecipeUnitCheck(picked.state,currentUnit?.())==='mismatch') {
            note('当前长度单位与配方不符或尚未确认，未加载。','The current length unit differs from the recipe or is not confirmed. Nothing was loaded.');return;
        }
        restore(picked.state);name.value=picked.name;
        if(portable) note('已应用模板。请核对当前源、单位和帧范围，再运行。','Preset applied. Check the current source, units and frame bounds before running.');
        else status.textContent='已应用模板。';
    }),button('删除模板',()=>{
        const chosen=list.value;
        if (!chosen || !doc.defaultView.confirm(translate('删除模板「'+chosen+'」？','Delete the preset “'+chosen+'”?'))) return;
        if (writeAnalysisState(storage,key,records().filter(row=>row.name!==chosen))) {offer();note('已删除模板。','Preset deleted.');}
    }));
    box.append(title,controls,status);

    if (portable) {
        const file=make('input');
        Object.assign(file,{type:'file',accept:'.json,application/json',hidden:true,multiple:false});
        let revision=0;
        const getExport=button('导出参数配方',()=>{
            const payload=portableAnalysisRecipes(kind,records());
            if (!payload) {note('请先保存可用的本工具配方。','Save a usable recipe for this tool first.');return;}
            const json=JSON.stringify(payload,null,2);
            if (new TextEncoder().encode(json).byteLength>analysisRecipeSize) {note('配方文件超过大小上限。','The recipe file exceeds the size limit.');return;}
            const owner=doc.defaultView, href=owner.URL.createObjectURL(new owner.Blob([json+'\n'],{type:'application/json'}));
            const a=make('a');Object.assign(a,{href,download:'mathpc-'+kind+'-recipes.json'});
            box.append(a);a.click();a.remove();owner.setTimeout(()=>owner.URL.revokeObjectURL(href),1000);
        });
        const getImport=button('导入参数配方',()=>file.click());
        file.onchange=async()=>{
            const token=++revision, chosen=file.files?.[0];
            file.value='';
            if (!chosen) return;
            try {
                const incoming=chosen.size<=analysisRecipeSize ? parseAnalysisRecipes(await chosen.text(),kind) : null;
                if (revision!==token || !box.isConnected) return;
                if (!incoming) {note('配方无效、超过限制或不是本工具的格式。','Invalid, oversized or different analysis recipe format.');return;}
                const existing=records(), names=new Set(existing.map(row=>row.name));
                const fresh=incoming.recipes.filter(row=>!names.has(row.name));
                if (existing.length+fresh.length>24) {note('最多保留 24 个配方；请先清理不需要的模板。','At most 24 recipes are allowed. Remove unused presets first.');return;}
                if (!fresh.length) {note('配方名称已存在；没有覆盖。','Recipes with these names already exist. Nothing was overwritten.');return;}
                if (!writeAnalysisState(storage,key,[...fresh,...existing])) {note('分析模板存储不可用。','Analysis preset storage is unavailable.');return;}
                offer(fresh[0].name);
                note('已导入配方，不覆盖同名模板。请选中后应用；不会自动运行。','Recipes imported without replacing duplicates. Select one and apply it; no analysis was run.');
            } catch {
                if (revision===token && box.isConnected) note('无法读取配方文件。','Could not read the recipe file.');
            }
        };
        controls.append(file,getImport,getExport);
        const hint=label(make('p'),'配方不含源文件或路径。应用后，请核对当前源、单位、帧范围和适用条件，再运行。');
        hint.className='swb-hint';box.append(hint);
    }
    box.addEventListener('toggle',()=>{if (box.open) offer(list.value);});offer();
    return box;
}
