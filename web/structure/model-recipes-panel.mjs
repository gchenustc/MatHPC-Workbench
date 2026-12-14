import {cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';
import {validateModelRecipe,replayModelRecipe,packModelRecipes,recipeNeedsReview,MAX_RECIPE_BYTES} from './model-recipes.mjs';

const split=value=>value.trim().split(/[\s,，]+/).map(s=>s ? Number(s) : NaN);
const defaults=[
    {op:'slab',indices:[1,1,1],layers:4,vacuum:15},
    {op:'supercell',repeats:[2,2,1]},
    {op:'fixBottom',count:2,tolerance:.15},
    {op:'adsorb',adsorbate:'CO',site:'top',height:1.85,candidate:1}
];
const stepDefaults={termination:'0',placement:'center',region:'bottom',mode:'layers'};
const template={version:1,steps:defaults.filter(s=>s.op!=='supercell')};
const exampleIds=ids=>ids.slice(0,12).join(', ')+(ids.length>12?' …':'');
const triple=value=>Array.isArray(value) ? value.join(' ') : String(value);

export function mountModelRecipesPanel({doc,el,button,input,choices,field,onSubmit,help,frame,editable,
    basis=()=>undefined,reservedIds=()=>[],preview,invalidate,save}) {
    const {tr,text,english}=researchUI(doc);
    const panel=el('details','swb-model-recipes');
    panel.dataset.rdtVerbatim='';
    const title=el('summary','',tr('建模配方','Modeling recipes')), badge=cardStatus(title,el);
    help.add(title,tr('对同一工作副本按顺序重放，原文件保持不变。','Replay on the same working copy without changing the original file.'));
    const hint=(zh,en)=>el('p','swb-hint',tr(zh,en));
    const bar=(...children)=>{const div=el('div','swb-toolbar');div.append(...children);return div;};
    const select=(name,entries)=>Object.assign(choices(entries),{name});
    const decimal=(name,min,max,step='any')=>input('number',{name,min,max,step,required:true});
    const tripleInput=name=>input('text',{name,maxLength:24,required:true});
    const action=(node,key)=>{node.dataset.action=key;return node;};
    const guide=hint('先复制到工作副本，再选择需要的步骤。','Create a working copy first, then select steps.');
    const form=el('form','swb-form');
    Object.assign(form.style,{display:'grid',gridTemplateColumns:'minmax(0,1fr)',gap:'8px'});
    const rows=[];
    function row(op,title,description,controls,labels) {
        const enabled=input('checkbox',{name:'recipeEnable_'+op});
        const toggle=field(title,enabled,description);
        // Keep each heading together, even inside a narrow inspector.
        Object.assign(toggle.style,{width:'100%',whiteSpace:'nowrap',justifyContent:'flex-end'});
        Object.assign(toggle.firstElementChild.style,{flex:'none',fontWeight:'650'});
        enabled.style.flex='none';
        const fields={};
        for(const [key,control] of Object.entries(controls)) {
            const [caption,tip]=labels[key];
            fields[key]=field(caption,control,tip);
            Object.assign(control.style,{width:'100%',minWidth:'0',boxSizing:'border-box'});
        }
        const group=bar(...Object.values(fields));
        Object.assign(group.style,{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,118px),1fr))'});
        const item={op,enabled,controls,group,fields,heading:toggle.firstElementChild};
        rows.push(item);
        form.append(toggle,group);
        return item;
    }
    const vacuumHelp=tr('居中时真空层由两侧平分；放在底部时，真空层仅在上方（+c）。','Center splits the vacuum equally. Bottom places all vacuum above the slab.');
    row('slab',tr('切面与真空','Slab & vacuum'),
        tr('沿指定晶面切割，可调整切面偏移以比较终止层。','Cut along the selected plane. Change the cut offset to compare surface terminations. ')+vacuumHelp,
        {indices:tripleInput('recipeIndices'),termination:decimal('recipeTermination',0,1),layers:decimal('recipeLayers',1,64,1),vacuum:decimal('recipeVacuum',.1,200),
            placement:select('recipePlacement',[['center',tr('居中','Center')],['bottom',tr('放在底部','Bottom')]])},
        {indices:[tr('晶面 h k l','Plane h k l')],
            termination:[tr('切面偏移（0–1）','Cut offset (0–1)'),tr('范围为 0 ≤ 偏移 < 1。0.25 表示沿晶面法向移动四分之一个晶面周期。','Use 0 ≤ offset < 1. An offset of 0.25 moves the cut by one quarter of the plane period along the normal.')],layers:[tr('重复层数','Repeats'),tr('按晶面周期重复，实际原子层数见切面预览。','Repeat by plane period. See the slab preview for the number of atomic planes.')],
            vacuum:[tr('总真空厚度 (Å)','Total vacuum (Å)')],
            placement:[tr('结构位置','Slab position'),vacuumHelp]});
    row('supercell',tr('扩胞','Supercell'),
        tr('按 a、b、c 三个晶格方向依次输入整数倍数，例如 2 2 1 只沿 a、b 扩胞。','Enter integer factors along a, b and c. For example, 2 2 1 repeats only along a and b.'),
        {repeats:tripleInput('recipeRepeats')},{repeats:[tr('倍数 a b c','Factors a b c')]});
    const fixedHeading=region=>region==='middle'?tr('固定中间','Fix middle'):tr('固定底层','Fix bottom');
    const regionHelp=tr('沿垂直于 a、b 且指向 +c 的法向选取。底部从最低处向上选，中间从结构上下表面的中点向两侧选，等距时优先下方。',
        'Use the a/b normal toward +c. Start at the bottom or work out from halfway between the two surfaces, preferring the lower side on ties.');
    const modeHelp=tr('按层数固定完整原子层。按原子比例计算时，原子数向上取整。按比例或个数可选中部分层内原子。保留已有约束，至少留一个可动原子。',
        'Layers hold complete planes. Percent rounds up to whole atoms. Percent and count can select part of a layer. Existing masks are preserved; leave at least one atom mobile.');
    const fixed=row('fixBottom',fixedHeading('bottom'),regionHelp+tr('',' ')+modeHelp,
        {region:select('recipeRegion',[['bottom',tr('底部','Bottom')],['middle',tr('中间','Middle')]]),
            mode:select('recipeFixedMode',[['layers',tr('按层数','Layers')],['percent',tr('按原子比例','Atom %')],['atoms',tr('按原子个数','Atom count')]]),
            count:decimal('recipeFixed',1,64,1),tolerance:decimal('recipeTolerance',0,2)},
        {region:[tr('固定区域','Region'),regionHelp],mode:[tr('固定方式','Select by'),modeHelp],
            count:[tr('固定层数','Layers to fix'),modeHelp],
            tolerance:[tr('分层容差 (Å)','Layer tolerance (Å)'),tr('同层原子相对该层最低原子的最大法向高度差。','Maximum height difference from the lowest atom in each plane.')]});
    const countModes={
        layers:{caption:tr('固定层数','Layers to fix'),min:1,max:64,step:1},
        percent:{caption:tr('原子比例 (%)','Atom share (%)'),min:0,max:100,step:'any'},
        atoms:{caption:tr('原子个数','Atoms to fix'),min:1,max:4096,step:1}
    };
    let modeCounts;
    function syncFixed() {
        const {region,mode,count,tolerance}=fixed.controls;
        const {caption,min,max,step}=countModes[mode.value];
        fixed.heading.textContent=fixedHeading(region.value);
        fixed.fields.count.firstElementChild.textContent=caption;
        Object.assign(count,{min,max,step});
        fixed.fields.tolerance.hidden=mode.value!=='layers';
        tolerance.disabled=fixed.group.hidden || fixed.fields.tolerance.hidden;
    }
    row('adsorb',tr('放置吸附物','Place adsorbate'),
        tr('放置单个分子，C 端朝下，倾角和方位角均为 0°。','Place a single molecule C-end down, with 0° tilt and azimuth.'),
        {adsorbate:select('recipeAdsorbate',[['CO','CO'],['CHO','CHO']]),
            site:select('recipeSite',[['top',tr('顶位','Atop')],['bridge',tr('桥位','Bridge')],['hollow',tr('空位','Hollow')]]),
            height:decimal('recipeHeight',.1,8),candidate:decimal('recipeCandidate',1,16,1)},
        {adsorbate:[tr('吸附物','Adsorbate')],site:[tr('位点','Site')],height:[tr('C 端高度 (Å)','C height (Å)')],candidate:[tr('同类位点序号','Site # within type')]});
    const sweep=select('recipeSweep',[['',tr('单组','Single')],['layers',tr('切面重复数','Slab repeats')],
        ['indices',tr('晶面','Miller indices')],['termination',tr('切面偏移（0–1）','Cut offset (0–1)')],['vacuum',tr('总真空 (Å)','Total vacuum (Å)')],['height',tr('吸附高度 (Å)','Adsorption height (Å)')]]);
    const values=input('text',{name:'recipeValues',maxLength:256,required:true});
    const valuesLabel=field(tr('批量值','Values'),values);
    const status=el('p','swb-measure'), identity=el('p','swb-hint');
    status.setAttribute('role','status');
    const sweepHelp=tr('批量值替换对应参数，最多 8 组，如 4,5,6。切面偏移示例为 0,0.25,0.5。晶面用分号分组，如 1 1 1;1 0 0。每组从同一源结构开始。',
        'Up to 8 values replace the chosen parameter, e.g. 4,5,6. For cut offset use e.g. 0,0.25,0.5. Separate planes with “;”, e.g. 1 1 1;1 0 0. Every model starts from the same source.');
    form.append(bar(field(tr('批量参数','Vary'),sweep,sweepHelp),valuesLabel));
    const more=el('details','swb-advanced-controls'), json=el('textarea');
    Object.assign(json,{name:'recipeJson',rows:9,spellcheck:false,maxLength:MAX_RECIPE_BYTES});
    json.style.width='100%';
    const file=input('file',{name:'recipeFile',accept:'.json,application/json'});
    const reset=button(tr('载入示例','Reset example'),()=>load(template));
    const rebind=button(tr('改用当前结构','Use current source'),()=>{
        try {
            const recipe=validateModelRecipe(json.value);
            delete recipe.sourceId;
            load(recipe);
            status.textContent=tr('已解除原结构绑定。重放后会绑定当前工作副本。','Unbound. Replay to bind the current working copy.');
        } catch(error) {status.textContent=errorText(error.message);}
    });
    const importTitle=el('summary','',tr('导入或编辑配方 JSON','Import or edit recipe JSON'));
    help.add(importTitle,tr('从 ZIP 解压 recipe.json 后选择文件，或直接粘贴。指纹防止误用其他晶胞、原子顺序或约束。','Extract recipe.json from the ZIP, then choose it or paste JSON. Fingerprints guard against mismatched cells, atom order or constraints.'));
    more.append(importTitle,field(tr('本地配方','Local recipe'),file),field('JSON',json),bar(reset));
    const submit=action(Object.assign(el('button','swb-primary',tr('重放并预览','Replay & preview')),{type:'submit'}),'run-recipe');
    const stop=button(tr('取消','Cancel'),()=>operation?.abort());
    form.append(more,identity,bar(submit,stop,rebind),status);

    const results=el('section','swb-doping-results');
    const variant=select('recipeVariant',[]), step=select('recipeStep',[]);
    const show=button(tr('查看此步','Show step'),display);
    const summary=el('p','swb-measure'), stats=el('p','swb-hint'), changes=el('p','swb-hint');
    const format=select('recipeFormat',[['extxyz','ExtXYZ'],['poscar','VASP POSCAR']]);
    const confirm=input('checkbox',{name:'recipeConfirmPeriodic'});
    const review=field(tr('仅在 POSCAR 副本中转为三维周期并平移至零原点','Set 3D PBC and zero origin only on POSCAR copies'),confirm);
    const saveRecipe=action(button(tr('保存配方 ZIP','Save recipe ZIP'),()=>write(true)),'save-recipe');
    const archive=action(button(tr('导出全部构型 ZIP','Export models ZIP'),()=>write(false)),'export-recipes');
    const exports=el('div');
    exports.hidden=!save;
    exports.append(bar(saveRecipe),bar(field(tr('构型格式','Format'),format),review,archive),
        hint('批量包仅含每组最终构型、配方和步骤清单。仅做几何建模，不继承能量、力或电荷；请检查真空、短接触、约束及 POTCAR 顺序。',
            'Batch ZIP contains final models, recipe and step manifest. Geometry only: no energies, forces or charges. Check vacuum, contacts, masks and POTCAR order.'));
    const stepHelp=tr('“应用修改”只应用当前预览步骤的累计结果，可在工作副本中撤销。请先按需保存批量包。',
        'Apply commits only the previewed cumulative step and is undoable. Save your batch ZIP first.');
    results.append(bar(field(tr('构型','Model'),variant),field(tr('预览步骤','Preview step'),step,stepHelp),show),
        summary,stats,changes,exports);
    panel.append(title,guide,form,results);
    let run,operation,disposed=false,sourceId,valid=true,fileTicket=0;
    const ready=()=>!disposed && editable() && Boolean(frame());
    const current=()=>ready() && run && run.source===frame() && run.constraintBasis===basis();
    const options=(selector,entries)=>selector.replaceChildren(...Array.from(choices(entries).options));
    function sync() {
        const busy=Boolean(operation), live=Boolean(current());
        guide.hidden=ready();
        for(const row of rows) {
            row.group.hidden=!row.enabled.checked;
            for(const control of Object.values(row.controls)) control.disabled=row.group.hidden;
        }
        syncFixed();
        values.placeholder=sweep.value==='indices'?'1 1 1;1 0 0':sweep.value==='termination'?'0,0.25,0.5':'4,5,6';
        values.disabled=valuesLabel.hidden=!sweep.value;
        submit.disabled=busy || !ready() || !valid;
        rebind.hidden=!sourceId;
        rebind.disabled=busy || !ready();
        stop.hidden=!busy;
        results.hidden=!live;
        variant.disabled=step.disabled=show.disabled=saveRecipe.disabled=format.disabled=busy || !live;
        review.hidden=!live || format.value!=='poscar' || !run.variants.some(v=>recipeNeedsReview(v.frame));
        confirm.disabled=busy;
        archive.disabled=busy || !live || (!review.hidden && !confirm.checked);
        identity.textContent=sourceId ? tr('已绑定源结构 · ','Bound source · ')+sourceId.slice(0,12) : tr('未绑定 · 将使用当前工作副本','Unbound · uses current working copy');
    }
    function errorText(message) {
        if(!english || typeof message!=='string') return message;
        const at=message.match(/^第 (\d+) 组，第 (\d+) 步：(.*)$/u);
        if(at) return 'Model '+at[1]+', step '+at[2]+': '+errorText(at[3]);
        const quota=message.match(/^本步要固定 (\d+) 个原子，当前共 (\d+) 个，/u);
        if(quota) return 'Requested '+quota[1]+' of '+quota[2]+' atoms. Leave at least one atom mobile.';
        const layers=message.match(/^仅识别出 (\d+) 层，/u);
        if(layers) return 'Detected '+layers[1]+' layers. Leave at least one layer unfixed.';
        const messages={
            '切面偏移须在 [0,1) 内。':'Cut offset must be at least 0 and less than 1.',
            '批量参数须对应已启用的晶面、切面偏移、重复数、真空或吸附高度。':'Select a batch parameter from an enabled step.',
            '结构位置须为居中或置底。':'Choose Center or Bottom for the slab.',
            '固定区域须为底部或中间。':'Choose Bottom or Middle as the region.',
            '请选择按层数、原子比例或原子个数固定。':'Choose Layers, Atom % or Atom count.',
            '固定原子比例须大于 0 且不超过 100%。':'Atom share must be above 0% and at most 100%.',
            '固定层数须为 1 至 64 的整数。':'Enter a whole number of layers from 1 to 64.',
            '固定原子个数须为 1 至 4096 的整数。':'Enter a whole number of atoms from 1 to 4096.',
            '分层容差 (Å)须为 0 至 2。':'Layer tolerance must be between 0 and 2 Å.',
            '所有原子均已固定，请检查已有约束。':'All atoms are fixed. Check the existing constraints.',
            '晶胞法向无效。':'The cell normal is invalid.',
            '晶胞高度或原子投影无效。':'The cell height or projected atom position is invalid.',
            '切面后的实际真空位置与配方不符，请检查晶胞和坐标。':'Vacuum placement differs from the recipe. Check the cell and coordinates.'
        };
        return Object.hasOwn(messages,message)?messages[message]:text(message);
    }
    function clear() {
        fileTicket++;
        operation?.abort();
        const hadResult=Boolean(run);
        run=undefined;badge('');status.textContent='';confirm.checked=false;
        if(hadResult) invalidate();
    }
    function fill(recipe) {
        sourceId=recipe.sourceId;
        for(const [i,row] of rows.entries()) {
            const s=recipe.steps.find(step=>step.op===row.op);
            row.enabled.checked=Boolean(s);
            for(const [name,control] of Object.entries(row.controls)) control.value=triple((s??defaults[i])[name]??stepDefaults[name]);
        }
        modeCounts={layers:'2',percent:'25',atoms:'1',[fixed.controls.mode.value]:fixed.controls.count.value};
        sweep.value=recipe.sweep?.field??'';
        values.value=recipe.sweep?.values.map(triple).join(sweep.value==='indices'?';':',')??'';
    }
    function load(input) {
        clear();
        try {
            const recipe=validateModelRecipe(input);
            fill(recipe);
            json.value=JSON.stringify(recipe,null,2);
            valid=true;
        } catch(error) {status.textContent=errorText(error.message);}
        sync();
    }
    function fromControls() {
        const steps=rows.filter(r=>r.enabled.checked).map(({op,controls})=>{
            const s={op};
            for(const [name,control] of Object.entries(controls)) {
                if(control.value===stepDefaults[name] && name!=='termination') continue;
                const value=control.type==='number' ? control.valueAsNumber :
                    ['indices','repeats'].includes(name) ? split(control.value) : control.value;
                // An incomplete layer input must not block a non-layer mode.
                s[name]=name==='tolerance' && controls.mode.value!=='layers' && !(value>=0 && value<=2) ? .15 : value;
            }
            return s;
        });
        const data={version:1,steps,sourceId};
        if(sweep.value) data.sweep={step:steps.findIndex(s=>Object.hasOwn(s,sweep.value))+1,field:sweep.value,
            values:sweep.value==='indices'?values.value.split(/[;；]/).map(split):split(values.value)};
        return JSON.stringify(data,null,2);
    }
    function changed(event) {
        if(event.target===file) return;
        clear();
        try {
            const {mode,count}=fixed.controls;
            if(event.target===mode) count.value=modeCounts[mode.value];
            if(event.target===count) modeCounts[mode.value]=count.value;
            if(event.target!==json) json.value=fromControls();
            const recipe=validateModelRecipe(json.value);
            if(event.target===json) fill(recipe);
            valid=true;
        } catch(error) {valid=false;status.textContent=errorText(error.message);}
        sync();
    }
    file.addEventListener('change',async()=>{
        const selected=file.files?.[0];
        if(!selected) return;
        clear();sync();
        const ticket=fileTicket;
        file.value='';
        if(selected.size>MAX_RECIPE_BYTES) {status.textContent=tr('配方不能超过 16 KiB。','Recipe limit: 16 KiB.');return;}
        try {
            const value=await selected.text();
            if(!disposed && ticket===fileTicket) load(value);
        } catch {if(!disposed && ticket===fileTicket) status.textContent=tr('读取配方失败。','Could not read recipe.');}
    });
    function stageSummary({step:s,details:d,summary,before,after}) {
        if(!english) return summary;
        let label;
        if(s.op==='slab') label='Slab ('+d.indices.join(' ')+') · offset '+d.termination+' · '+d.planes+' planes · '+s.vacuum+' Å vacuum · '+(d.placement==='bottom'?'bottom':'centered');
        else if(s.op==='supercell') label='Supercell '+s.repeats.join(' × ');
        else if(s.op==='fixBottom') {
            const amount=d.mode==='layers'?s.count+' / '+d.heights.length+' layers':d.mode==='percent'?s.count+'%':s.count+' atoms';
            label=fixedHeading(d.region)+' · '+amount+' · '+d.held.length+' selected';
        } else label=s.adsorbate+' · '+s.site+' #'+s.candidate+' · support ID '+d.supportIds.join('/');
        return label+' · '+before+' → '+after+' atoms';
    }
    function display() {
        if(!current()) return;
        const history=run.variants[Number(variant.value)]?.steps;
        const item=history?.[Number(step.value)];
        if(!item) return;
        const {addedIds,changedIds}=item;
        const note=tr('第 ','Model ')+(Number(variant.value)+1)+tr(' 组 · 第 ',' · Step ')+(Number(step.value)+1)+tr(' 步 · ',' · ')+stageSummary(item);
        summary.textContent=note;
        // The last step may be adsorption. Include the earlier stages actually previewed.
        const lines=[];
        for(const {step:stage,details:d,after} of history.slice(0,Number(step.value)+1)) {
            if(stage.op==='slab') lines.push(tr('切面真空：下方 ','Slab vacuum: below ')+d.lowerGap+' Å'+tr('，上方 ',', above ')+d.upperGap+' Å');
            if(stage.op==='fixBottom') lines.push(fixedHeading(d.region)+tr('：选中 ',': selected ')+d.held.length+'/'+after+
                tr('，新增固定 ',', newly fixed ')+d.newlyFixed+tr('，累计固定 ',', total fixed ')+d.totalFixed);
        }
        stats.textContent=lines.join(' · ');
        stats.hidden=!lines.length;
        const info=(label,ids)=>label+' '+ids.length+(ids.length?' (ID: '+exampleIds(ids)+')':'');
        changes.textContent=info(tr('新增','Added'),addedIds)+' · '+info(tr('移动或约束变化','Moved or mask changed'),changedIds);
        preview(item.frame,note);
    }
    function chooseModel() {
        if(!current()) return;
        const history=run.variants[Number(variant.value)].steps;
        const label={slab:tr('切面','Slab'),supercell:tr('扩胞','Supercell'),fixBottom:fixedHeading(fixed.controls.region.value),adsorb:tr('吸附','Adsorb')};
        options(step,history.map((s,i)=>[String(i),(i+1)+' · '+label[s.step.op]+' · '+s.after]));
        step.value=String(history.length-1);display();
    }
    async function execute() {
        if(submit.disabled || !form.reportValidity()) return;
        clear();
        const base=frame(), controller=operation=new AbortController();
        sync();
        try {
            const result=await replayModelRecipe(base,json.value,{constraintBasis:basis(),reservedIds:reservedIds(),signal:controller.signal,
                onProgress:p=>{status.textContent=tr('重放 ','Model ')+p.variant+'/'+p.variants+tr(' · 步骤 ',' · Step ')+p.step+'/'+p.steps;}});
            if(disposed || controller.signal.aborted || !editable() || frame()!==base) return;
            run=result;
            sourceId=run.recipe.sourceId;
            json.value=JSON.stringify(run.recipe,null,2);
            options(variant,run.variants.map((v,i)=>[String(i),String(i+1)+(run.recipe.sweep?' · '+triple(run.recipe.sweep.values[i]):'')+
                ' · '+v.frame.atoms.length+tr(' 原子',' atoms')]));
            variant.value='0';
            format.value=basis()==='lattice' && run.variants.some(v=>v.frame.atoms.some(a=>a.movable?.includes(false)&&a.movable.includes(true)))?'poscar':'extxyz';
            badge(run.variants.length+tr(' 组',' models'));
            status.textContent=tr('重放完成，尚未应用。','Replay complete. Not applied.');
            sync();chooseModel();
        } catch(error) {
            if(!disposed && !controller.signal.aborted) status.textContent=errorText(error.message);
        } finally {operation=undefined;if(!disposed) sync();}
    }
    async function write(recipeOnly) {
        if(!save || !current() || (recipeOnly?saveRecipe:archive).disabled) return;
        const result=run,controller=operation=new AbortController();
        sync();status.textContent=tr('正在打包…','Packing…');
        try {
            const {name,bytes}=await packModelRecipes(result,{format:format.value,confirmPeriodic:confirm.checked,recipeOnly,signal:controller.signal});
            if(!current() || run!==result || controller.signal.aborted) return;
            stop.hidden=true;
            const saved=await save(name,bytes);
            if(current() && run===result) status.textContent=saved?.cancelled ? tr('已取消保存。','Save cancelled.') : tr('已保存 ','Saved ')+name;
        } catch(error) {if(current() && run===result && !controller.signal.aborted) status.textContent=errorText(error.message);}
        finally {operation=undefined;if(!disposed) sync();}
    }
    function update() {
        if(run && !current()) clear();
        sync();
    }
    stop.addEventListener('click',()=>{status.textContent=tr('已取消。','Cancelled.');});
    form.addEventListener('input',changed);
    form.addEventListener('change',changed);
    variant.addEventListener('change',chooseModel);
    step.addEventListener('change',display);
    format.addEventListener('change',()=>{confirm.checked=false;sync();});
    confirm.addEventListener('change',sync);
    onSubmit(form,execute);
    load(template);
    return {panel,update,dispose(){disposed=true;operation?.abort();run=undefined;fileTicket++;}};
}
