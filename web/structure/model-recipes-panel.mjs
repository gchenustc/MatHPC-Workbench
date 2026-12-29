import {cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';
import {fileSaveMessage} from './save-receipt.mjs';
import {reviewModelRecipes} from './model-recipes-review.mjs';
import {validateModelRecipe,inspectRecipeSource,adoptRecipeSource,recipeAdsorptionStep,recipeText,replayModelRecipe,retryModelVariant,packModelRecipes,recipeNeedsReview,MAX_RECIPE_BYTES} from './model-recipes.mjs';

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
    const ui=researchUI(doc), {tr,text,win}=ui;
    // The panel is verbatim because it hosts editable JSON and source identifiers.
    // Bind only authored captions, never derive translations from displayed data.
    const translations=[];
    const local=(zh,en)=>()=>tr(zh,en);
    const valueOf=caption=>typeof caption==='function'?caption():caption;
    function bind(node,caption) {
        if(typeof caption==='function') translations.push(()=>{node.firstChild.data=caption();});
        return node;
    }
    const labelled=(caption,control,tip)=>{
        const wrapper=field(valueOf(caption),control,tip);
        bind(wrapper.firstElementChild,caption);
        return wrapper;
    };
    const literal=(tag,cls,caption)=>bind(el(tag,cls,caption()),caption);
    const command=(caption,action)=>bind(button(caption(),action),caption);
    const panel=el('details','swb-model-recipes');
    panel.dataset.rdtVerbatim='';
    const title=literal('summary','',local('建模配方','Modeling recipes')), badge=cardStatus(title,el);
    help.add(title,local('对同一工作副本按顺序重放，原文件保持不变。','Replay on the same working copy without changing the original file.'));
    const hint=(zh,en)=>literal('p','swb-hint',local(zh,en));
    const bar=(...children)=>{const div=el('div','swb-toolbar');div.append(...children);return div;};
    const select=(name,entries)=>{
        const node=choices(entries.map(([id,caption])=>[id,valueOf(caption)]));
        entries.forEach(([,caption],i)=>bind(node.options[i],caption));
        return Object.assign(node,{name});
    };
    const decimal=(name,min,max,step='any')=>input('number',{name,min,max,step,required:true});
    const tripleInput=name=>input('text',{name,maxLength:24,required:true});
    const action=(node,key)=>{node.dataset.action=key;return node;};
    const guide=hint('先复制到工作副本，再选择需要的步骤。','Create a working copy first, then select steps.');
    const form=el('form','swb-form');
    Object.assign(form.style,{display:'grid',gridTemplateColumns:'minmax(0,1fr)',gap:'8px'});
    const rows=[];
    function row(op,title,description,controls,labels) {
        const enabled=input('checkbox',{name:'recipeEnable_'+op});
        const toggle=labelled(title,enabled,description);
        // Keep each heading together, even inside a narrow inspector.
        Object.assign(toggle.style,{width:'100%',whiteSpace:'nowrap',justifyContent:'flex-end'});
        Object.assign(toggle.firstElementChild.style,{flex:'none',fontWeight:'650'});
        enabled.style.flex='none';
        const fields={};
        for(const [key,control] of Object.entries(controls)) {
            const [caption,tip]=labels[key];
            fields[key]=labelled(caption,control,tip);
            Object.assign(control.style,{width:'100%',minWidth:'0',boxSizing:'border-box'});
        }
        const group=bar(...Object.values(fields));
        Object.assign(group.style,{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,118px),1fr))'});
        const item={op,enabled,controls,group,fields,heading:toggle.firstElementChild};
        rows.push(item);
        form.append(toggle,group);
        return item;
    }
    const vacuumHelp=local('居中时真空层由两侧平分；放在底部时，真空层仅在上方（+c）。','Center splits the vacuum equally. Bottom places all vacuum above the slab.');
    row('slab',local('切面与真空','Slab & vacuum'),
        ()=>tr('沿指定晶面切割，可调整切面偏移以比较终止层。','Cut along the selected plane. Change the cut offset to compare surface terminations. ')+vacuumHelp(),
        {indices:tripleInput('recipeIndices'),termination:decimal('recipeTermination',0,1),layers:decimal('recipeLayers',1,64,1),vacuum:decimal('recipeVacuum',.1,200),
            placement:select('recipePlacement',[['center',local('居中','Center')],['bottom',local('放在底部','Bottom')]])},
        {indices:[local('晶面 h k l','Plane h k l')],
            termination:[local('切面偏移（0–1）','Cut offset (0–1)'),local('范围为 0 ≤ 偏移 < 1。0.25 表示沿晶面法向移动四分之一个晶面周期。','Use 0 ≤ offset < 1. An offset of 0.25 moves the cut by one quarter of the plane period along the normal.')],layers:[local('重复层数','Repeats'),local('按晶面周期重复，实际原子层数见切面预览。','Repeat by plane period. See the slab preview for the number of atomic planes.')],
            vacuum:[local('总真空厚度 (Å)','Total vacuum (Å)')],
            placement:[local('结构位置','Slab position'),vacuumHelp]});
    row('supercell',local('扩胞','Supercell'),
        local('按 a、b、c 三个晶格方向依次输入整数倍数，例如 2 2 1 只沿 a、b 扩胞。','Enter integer factors along a, b and c. For example, 2 2 1 repeats only along a and b.'),
        {repeats:tripleInput('recipeRepeats')},{repeats:[local('倍数 a b c','Factors a b c')]});
    const fixedHeading=region=>region==='middle'?tr('固定中间','Fix middle'):tr('固定底层','Fix bottom');
    const regionHelp=local('沿垂直于 a、b 且指向 +c 的法向选取。底部从最低处向上选，中间从结构上下表面的中点向两侧选，等距时优先下方。',
        'Use the a/b normal toward +c. Start at the bottom or work out from halfway between the two surfaces, preferring the lower side on ties.');
    const modeHelp=local('按层数固定完整原子层。按原子比例计算时，原子数向上取整。按比例或个数可选中部分层内原子。保留已有约束，至少留一个可动原子。',
        'Layers hold complete planes. Percent rounds up to whole atoms. Percent and count can select part of a layer. Existing masks are preserved; leave at least one atom mobile.');
    const fixed=row('fixBottom',fixedHeading('bottom'),()=>regionHelp()+tr('',' ')+modeHelp(),
        {region:select('recipeRegion',[['bottom',local('底部','Bottom')],['middle',local('中间','Middle')]]),
            mode:select('recipeFixedMode',[['layers',local('按层数','Layers')],['percent',local('按原子比例','Atom %')],['atoms',local('按原子个数','Atom count')]]),
            count:decimal('recipeFixed',1,64,1),tolerance:decimal('recipeTolerance',0,2)},
        {region:[local('固定区域','Region'),regionHelp],mode:[local('固定方式','Select by'),modeHelp],
            count:[tr('固定层数','Layers to fix'),modeHelp],
            tolerance:[local('分层容差 (Å)','Layer tolerance (Å)'),local('同层原子相对该层最低原子的最大法向高度差。','Maximum height difference from the lowest atom in each plane.')]});
    const countModes={
        layers:{caption:local('固定层数','Layers to fix'),min:1,max:64,step:1},
        percent:{caption:local('原子比例 (%)','Atom share (%)'),min:0,max:100,step:'any'},
        atoms:{caption:local('原子个数','Atoms to fix'),min:1,max:4096,step:1}
    };
    let modeCounts;
    function fixedLabels() {
        fixed.heading.textContent=fixedHeading(fixed.controls.region.value);
        fixed.fields.count.firstElementChild.textContent=countModes[fixed.controls.mode.value].caption();
    }
    function syncFixed() {
        const {mode,count,tolerance}=fixed.controls;
        const {min,max,step}=countModes[mode.value];
        fixedLabels();
        Object.assign(count,{min,max,step});
        fixed.fields.tolerance.hidden=mode.value!=='layers';
        tolerance.disabled=fixed.group.hidden || fixed.fields.tolerance.hidden;
    }
    const adsorb=row('adsorb',local('放置吸附物','Place adsorbate'),
        local('默认按序号放置单分子，角度为 0°。也可从「吸附构型」带入选中的分子朝向、数量和支撑位点。','Default: one molecule by index at 0°. Use Adsorption to transfer a selected pose, count and support sites.'),
        {adsorbate:select('recipeAdsorbate',[['CO','CO'],['CHO','CHO']]),
            site:select('recipeSite',[['top',local('顶位','Atop')],['bridge',local('桥位','Bridge')],['hollow',local('空位','Hollow')]]),
            height:decimal('recipeHeight',.1,8),candidate:decimal('recipeCandidate',1,16,1)},
        {adsorbate:[local('吸附物','Adsorbate')],site:[local('位点','Site')],height:[local('C 端高度 (Å)','C height (Å)')],candidate:[local('同类位点序号','Site # within type')]});
    // Keep the selected pose separate from the legacy ordinal fields. Only
    // height (and its sweep) can be edited without choosing new sites.
    const boundInfo=el('section'), pose=el('p','swb-measure'), hosts=el('p','swb-hint');
    boundInfo.dataset.role='recipe-adsorption-binding';
    boundInfo.style.overflowWrap='anywhere';
    const undoCarry=action(command(local('撤回带入','Undo transfer'),()=>{
        if(!prior || operation) return;
        const previous=prior;
        load(previous.json,previous.edited);
        status.textContent=tr('已恢复带入前的配方，尚未重放。','Previous recipe restored. Replay to preview.');
    }),'undo-adsorption-transfer');
    const onlyPose=action(command(local('仅保留此吸附步骤','Keep only this adsorption step'),()=>{
        if(operation || !valid) return;
        const recipe=validateModelRecipe(json.value), step=recipe.steps.find(s=>s.binding);
        if(!step) return;
        recipe.steps=[step];
        delete recipe.sweep;
        load(recipe,true,prior);
        status.textContent=tr('已移除前置步骤及批量参数。重放时将对当前工作副本核对位点。',
            'Earlier steps and sweep removed. Replay to verify the sites on the current working copy.');
    }),'only-recipe-adsorption');
    const unlock=action(command(local('改用单分子序号模式（角度归零）','Switch to one molecule by index (reset angles)'),()=>{
        if(operation || !binding) return;
        binding=undefined;
        adsorb.controls.candidate.value='1';
        changed({target:adsorb.controls.candidate});
    }),'unbind-recipe-sites');
    boundInfo.append(pose,hosts,bar(undoCarry,onlyPose,unlock));
    form.append(boundInfo);
    const sweep=select('recipeSweep',[['',local('单组','Single')],['layers',local('切面重复数','Slab repeats')],
        ['indices',local('晶面','Miller indices')],['termination',local('切面偏移（0–1）','Cut offset (0–1)')],['vacuum',local('总真空 (Å)','Total vacuum (Å)')],['height',local('吸附高度 (Å)','Adsorption height (Å)')]]);
    const values=input('text',{name:'recipeValues',maxLength:256,required:true});
    const valuesLabel=labelled(local('批量值','Values'),values);
    const status=el('p','swb-measure'), identity=el('p','swb-hint');
    status.setAttribute('role','status');
    const sweepHelp=local('批量值替换对应参数，最多 8 组，如 4,5,6。切面偏移示例为 0,0.25,0.5。晶面用分号分组，如 1 1 1;1 0 0。每组从同一源结构开始。',
        'Up to 8 values replace the chosen parameter, e.g. 4,5,6. For cut offset use e.g. 0,0.25,0.5. Separate planes with “;”, e.g. 1 1 1;1 0 0. Every model starts from the same source.');
    form.append(bar(labelled(local('批量参数','Vary'),sweep,sweepHelp),valuesLabel));
    const more=el('details','swb-advanced-controls'), json=el('textarea');
    Object.assign(json,{name:'recipeJson',rows:9,spellcheck:false,maxLength:MAX_RECIPE_BYTES});
    json.style.width='100%';
    const file=input('file',{name:'recipeFile',accept:'.json,application/json'});
    const reset=command(local('载入示例','Reset example'),()=>load(template,false));
    const rebind=action(command(local('核对源结构','Check source'),inspectSource),'check-recipe-source');
    const sourceChanges=el('section'), sourceNotes=el('div');
    sourceChanges.dataset.role='recipe-source-difference';
    sourceChanges.style.overflowWrap='anywhere';
    sourceChanges.hidden=true;
    const keepSource=action(command(local('保留原绑定','Keep original binding'),()=>{
        if(operation) return;
        dismissSource();
        status.textContent=tr('已保留原绑定。请恢复原结构后再重放。','Original binding kept. Restore that source before replay.');
        sync();
    }),'keep-recipe-source');
    const adoptSource=action(command(local('确认改用当前结构','Confirm current source'),confirmSource),'adopt-recipe-source');
    sourceChanges.append(sourceNotes,
        hint('确认仅更新本地配方的源绑定。不会写回结构；请再次重放，原有吸附位点仍需逐个核对。',
            'Only the local recipe binding changes. No structure is written. Replay again to verify every bound adsorption site.'),
        bar(keepSource,adoptSource));
    const importTitle=literal('summary','',local('导入或编辑配方 JSON','Import or edit recipe JSON'));
    help.add(importTitle,local('从 ZIP 解压 recipe.json 后选择文件，或直接粘贴。指纹防止误用其他晶胞、原子顺序或约束。','Extract recipe.json from the ZIP, then choose it or paste JSON. Fingerprints guard against mismatched cells, atom order or constraints.'));
    more.append(importTitle,labelled(local('本地配方','Local recipe'),file),labelled('JSON',json),bar(reset));
    const submit=action(Object.assign(literal('button','swb-primary',local('重放并预览','Replay & preview')),{type:'submit'}),'run-recipe');
    const stop=command(local('取消','Cancel'),()=>operation?.abort());
    form.append(more,identity,bar(submit,stop,rebind),status,sourceChanges);

    const results=el('section','swb-doping-results');
    results.style.gridTemplateColumns='minmax(0,1fr)';
    const comparison=el('div');
    comparison.style.minWidth='0';
    const variant=select('recipeVariant',[]), step=select('recipeStep',[]);
    const show=command(local('查看此步','Show step'),display);
    const summary=el('p','swb-measure'), stats=el('p','swb-hint'), changes=el('p','swb-hint');
    const format=select('recipeFormat',[['extxyz','ExtXYZ'],['poscar','VASP POSCAR']]);
    const confirm=input('checkbox',{name:'recipeConfirmPeriodic'});
    const review=labelled(local('仅在 POSCAR 副本中转为三维周期并平移至零原点','Set 3D PBC and zero origin only on POSCAR copies'),confirm);
    const confirmExclusions=input('checkbox',{name:'recipeConfirmExclusions'});
    const exclusions=labelled(local('排除重放失败或体检有错误的构型，只导出其余组','Exclude failed or blocked models and export the rest'),confirmExclusions);
    const saveRecipe=action(command(local('保存配方 ZIP','Save recipe ZIP'),()=>write(true)),'save-recipe');
    const archive=action(button(tr('导出全部构型 ZIP','Export models ZIP'),()=>write(false)),'export-recipes');
    const exports=el('div');
    exports.hidden=!save;
    exports.append(bar(saveRecipe),bar(labelled(local('构型格式','Format'),format),review),exclusions,bar(archive),
        hint('批量包包含可导出的最终构型、配方及每组体检记录。仅做几何建模，不继承能量、力或电荷。警告和未核验项需要人工复核。',
            'The ZIP includes eligible final models, recipe and per-model checks. Geometry only; no energies, forces or charges. Review warnings and skipped checks manually.'));
    const stepHelp=local('“应用修改”只应用当前预览步骤的累计结果，可在工作副本中撤销。请先按需保存批量包。',
        'Apply commits only the previewed cumulative step and is undoable. Save your batch ZIP first.');
    results.append(bar(labelled(local('构型','Model'),variant),labelled(local('预览步骤','Preview step'),step,stepHelp),show),
        summary,stats,changes,comparison,exports);
    panel.append(title,guide,form,results);
    let run,operation,disposed=false,sourceId,valid=true,fileTicket=0,checks=[];
    let binding,prior,edited=false,sourceProof,sourceCheck;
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
        boundInfo.hidden=adsorb.group.hidden || !binding;
        adsorb.fields.candidate.hidden=Boolean(binding);
        if(binding) {
            adsorb.controls.site.disabled=adsorb.controls.adsorbate.disabled=adsorb.controls.candidate.disabled=true;
            const {count,tilt,azimuth,layer,cutoff,sites}=binding;
            pose.textContent=tr('已绑定 ','Bound ')+adsorb.controls.adsorbate.value+' × '+count+
                tr(' · 倾角 / 方位角 ',' · Tilt / azimuth ')+tilt+'° / '+azimuth+'°'+
                tr(' · 顶层厚度 ',' · Layer ')+layer+tr(' Å · 截断 ',' Å · Cutoff ')+cutoff+' Å';
            hosts.textContent=tr('支撑原子（ID 与面内周期像）：','Supports (ID and in-plane image): ')+
                sites.map((s,i)=>'#'+(i+1)+' '+s.support.map(a=>a.element+' '+a.id+' ['+a.shift.slice(0,2).join(',')+']').join(' / ')).join(' · ');
            undoCarry.hidden=!prior;
            undoCarry.disabled=busy;
            onlyPose.hidden=!rows.some(row=>row!==adsorb && row.enabled.checked) && !sweep.value;
            onlyPose.disabled=unlock.disabled=busy || !valid;
        }
        syncFixed();
        values.placeholder=sweep.value==='indices'?'1 1 1;1 0 0':sweep.value==='termination'?'0,0.25,0.5':'4,5,6';
        values.disabled=valuesLabel.hidden=!sweep.value;
        submit.disabled=busy || !ready() || !valid || Boolean(sourceCheck);
        rebind.hidden=!sourceId;
        rebind.disabled=busy || !ready() || !valid || Boolean(sourceCheck);
        adoptSource.disabled=keepSource.disabled=busy || !sourceCheck || !ready();
        stop.hidden=!busy;
        results.hidden=!live;
        variant.disabled=step.disabled=show.disabled=busy || !live || !variant.options.length;
        saveRecipe.disabled=format.disabled=busy || !live;
        const eligible=checks.filter(c=>c.canExport).length;
        review.hidden=!live || format.value!=='poscar' || !run.variants.some((v,i)=>checks[i]?.canExport && recipeNeedsReview(v.frame));
        exclusions.hidden=!live || !eligible || eligible===checks.length;
        confirm.disabled=confirmExclusions.disabled=busy;
        for(const node of comparison.querySelectorAll('input,button')) node.disabled=busy||!live;
        archive.disabled=busy || !live || !eligible || (!review.hidden && !confirm.checked) || (!exclusions.hidden && !confirmExclusions.checked);
        exportLabels(eligible);
    }
    function exportLabels(eligible) {
        archive.textContent=eligible===checks.length ? tr('导出全部构型 ZIP','Export models ZIP') :
            tr('导出可用构型 ZIP','Export eligible ZIP')+' ('+eligible+'/'+checks.length+')';
        identity.textContent=sourceId ? tr('已绑定源结构 · ','Bound source · ')+sourceId.slice(0,12) : tr('未绑定 · 将使用当前工作副本','Unbound · uses current working copy');
    }
    function errorText(message) {
        if(!ui.english || typeof message!=='string') return message;
        const at=message.match(/^第 (\d+) 组，第 (\d+) 步：(.*)$/u);
        if(at) return 'Model '+at[1]+', step '+at[2]+': '+errorText(at[3]);
        const site=message.match(/^吸附位点 (\d+) 的支撑 ID/u);
        if(site) return 'Site '+site[1]+': support IDs, species, periodic images or in-plane position do not match. Restore the slab or generate and transfer a new candidate.';
        if(/^吸附位点绑定/u.test(message)) return 'Invalid adsorption binding. Check the site count, support atoms, images and in-plane coordinates.';
        if(/^(倾角|方位角|每胞分子数|顶层厚度|邻接截断)/u.test(message)) return 'Invalid adsorption parameters. Check tilt, azimuth, count, layer thickness and cutoff.';
        const quota=message.match(/^本步要固定 (\d+) 个原子，当前共 (\d+) 个，/u);
        if(quota) return 'Requested '+quota[1]+' of '+quota[2]+' atoms. Leave at least one atom mobile.';
        const layers=message.match(/^仅识别出 (\d+) 层，/u);
        if(layers) return 'Detected '+layers[1]+' layers. Leave at least one layer unfixed.';
        if(/^源结构分项指纹|^源结构原子数/u.test(message)) return 'Invalid source evidence. Use the original recipe and its combined fingerprint.';
        const messages={
            '配方或当前结构已变化，请重新核对源结构。':'The recipe or current structure changed. Check the source again.',
            '源结构指纹不匹配，请核对差异后再决定是否改用当前结构。':'Source mismatch. Check the differences before choosing whether to adopt this source.',
            '配方尚未绑定源结构。':'The recipe is not bound to a source yet.',
            '请先核对差异并确认改用当前结构。':'Review the differences and confirm the current source first.',
            '吸附面的面内晶格或法向已变。请恢复原表面，或在吸附构型中重新生成并带入。':'The in-plane lattice or surface normal changed. Restore the slab or generate and transfer a new candidate.',
            '绑定的吸附构型存在短接触或边界冲突。请调整高度、真空或重新生成，未替换位点。':'Contact or boundary conflict. Adjust height or vacuum, or regenerate. No site was substituted.',
            '吸附预览已变化，请重新生成并选择构型。':'The adsorption preview changed. Generate and select the candidate again.',
            '只支持 CO 或 CHO，以及顶位、桥位或空位。':'Select CO or CHO and an atop, bridge or hollow site.',
            '绑定吸附位点时不能同时指定序号。':'A bound site cannot also use an ordinal.',
            '吸附面基向量无效。':'Invalid surface basis.',
            '支撑原子 ID 无效。':'Invalid support atom ID.',
            '支撑元素无效。':'Invalid support element.',
            '支撑原子只允许面内周期像。':'Support images must be in the surface plane.',
            '同一位点的支撑原子和周期像不可重复。':'A support ID and periodic image cannot be repeated at a site.',
            '吸附构型中存在重复位点。':'The selection contains duplicate sites.',

            '只能重试失败的批量构型。':'Only a failed sweep model can be retried.',
            '请确认排除失败或未通过体检的构型。':'Confirm that failed or blocked models will be excluded.',
            '没有通过导出体检的构型。':'No models passed export checks.',
            '请移除重复的批量值。':'Remove duplicate sweep values.',
            '该位点存在短接触或边界冲突，未自动替换位点。请调整高度或序号。':'Contact or boundary conflict. Change the height or site number; the site was not replaced.',
            '没有找到指定序号的吸附位点。请调整位点类型或序号。':'No matching site. Change the site type or number.',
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
    function dismissSource() {
        sourceCheck=undefined;
        sourceNotes.replaceChildren();
        sourceChanges.hidden=true;
    }
    const sourceOptions=()=>({constraintBasis:basis(),reservedIds:[...reservedIds()]});
    const reserveKey=values=>JSON.stringify([...new Set(values.map(String))].sort());
    function sameInput(check) {
        return ready() && check.base===frame() && check.text===json.value && check.constraintBasis===basis() &&
            reserveKey(check.reservedIds)===reserveKey([...reservedIds()]);
    }
    function showSourceReview(review,check) {
        if(!sameInput(check)) {
            status.textContent=tr('源结构已变化，请重新核对。','The source changed. Check it again.');
            return;
        }
        sourceCheck={...check,review};
        status.textContent=tr('源结构指纹不匹配，已停止重放。','Source fingerprint mismatch. Replay is blocked.');
        const heading=tr('原绑定 ','Original ')+review.originalId.slice(0,12)+' → '+
            tr('当前 ','Current ')+review.currentId.slice(0,12);
        sourceNotes.replaceChildren(el('strong','',heading));
        if(review.evidence==='legacy') {
            sourceNotes.append(hint('此配方只有总指纹，无法判断具体差异。请核实文件、工作副本和原子顺序。',
                'This recipe has only a combined fingerprint. Specific differences are unknown. Check the file, working copy and atom order.'));
        } else if(review.evidence==='inconsistent') {
            sourceNotes.append(hint('分项指纹与总指纹不一致，无法可靠定位差异。请核对原始配方文件。',
                'The detailed and combined fingerprints disagree. Differences cannot be located reliably. Check the original recipe.'));
        } else {
            const labels={
                cell:tr('晶胞向量或原点','Cell vectors or origin'),pbc:tr('周期边界 (PBC)','Periodic boundaries (PBC)'),
                ids:tr('原子 ID 集合或编号类型','Atom IDs or ID types'),order:tr('原子顺序','Atom order'),
                species:tr('元素','Elements'),positions:tr('笛卡尔坐标','Cartesian positions'),
                masks:tr('原子固定标记','Atom constraint flags'),basis:tr('约束坐标基','Constraint basis'),
                properties:tr('质量、标签或占位率','Mass, label or occupancy'),reserved:tr('保留 ID（影响新增编号）','Reserved IDs for new atoms')
            };
            const list=el('ul','swb-hint');
            list.style.paddingInlineStart='20px';
            for(const key of review.differences) {
                const row=el('li','',labels[key]);
                row.dataset.sourceAspect=key;
                list.append(row);
            }
            sourceNotes.append(el('p','swb-hint',tr('原子数 ','Atom count ')+review.originalCount+' → '+review.currentCount+
                tr('。以下项目不一致：','. Differences:')),list);
            sourceNotes.append(review.byId?
                hint('按 ID 对齐原子后精确比较，不判断晶胞或坐标是否物理等价。',
                    'Atoms are compared exactly by ID. Physical equivalence of cells or positions is not inferred.'):
                hint('ID 集合不同，无法判断原子顺序或逐个配对。元素、坐标、固定标记及属性仅比较各自的无序集合（含重复项）。',
                    'Different IDs prevent atom matching and order checks. Elements, positions, flags and properties are compared as separate unordered lists including duplicates.'));
        }
        sourceChanges.hidden=false;
    }
    async function inspectSource() {
        if(rebind.disabled || !sourceId) return;
        const check={base:frame(),text:json.value,...sourceOptions()};
        const controller=operation=new AbortController();
        sync();
        try {
            const review=await inspectRecipeSource(check.base,check.text,{...check,signal:controller.signal});
            if(disposed || controller.signal.aborted || !sameInput(check)) return;
            if(review.mismatch) {clear();showSourceReview(review,check);}
            else status.textContent=tr('总指纹一致，无需换源。','Combined fingerprints match. No change needed.');
        } catch(error) {
            if(!disposed && !controller.signal.aborted) status.textContent=errorText(error.message);
        } finally {operation=undefined;if(!disposed) sync();}
    }
    async function confirmSource() {
        if(adoptSource.disabled || !sourceCheck) return;
        const pending=sourceCheck, controller=operation=new AbortController();
        sync();
        try {
            const adopted=await adoptRecipeSource(frame(),json.value,pending.review,{...sourceOptions(),confirm:true,signal:controller.signal});
            if(disposed || controller.signal.aborted || sourceCheck!==pending) return;
            if(!sameInput(pending)) throw Error('配方或当前结构已变化，请重新核对源结构。');
            load(adopted);
            status.textContent=tr('已确认改用当前结构。请重放并预览，尚未应用修改。',
                'Current source confirmed. Replay and preview next. No edits applied.');
        } catch(error) {
            if(!disposed && !controller.signal.aborted) {dismissSource();status.textContent=errorText(error.message);}
        } finally {operation=undefined;if(!disposed) sync();}
    }
    function clear() {
        dismissSource();
        fileTicket++;
        operation?.abort();
        const hadResult=Boolean(run);
        run=undefined;checks=[];comparison.replaceChildren();badge('');status.textContent='';confirm.checked=confirmExclusions.checked=false;
        if(hadResult) invalidate();
    }
    function fill(recipe) {
        sourceId=recipe.sourceId;
        sourceProof=recipe.sourceProof;
        binding=recipe.steps.find(s=>s.op==='adsorb')?.binding;
        for(const [i,row] of rows.entries()) {
            const s=recipe.steps.find(step=>step.op===row.op);
            row.enabled.checked=Boolean(s);
            for(const [name,control] of Object.entries(row.controls)) control.value=triple(s?.[name]??defaults[i][name]??stepDefaults[name]);
        }
        modeCounts={layers:'2',percent:'25',atoms:'1',[fixed.controls.mode.value]:fixed.controls.count.value};
        sweep.value=recipe.sweep?.field??'';
        values.value=recipe.sweep?.values.map(triple).join(sweep.value==='indices'?';':',')??'';
    }
    function takeAdsorption(result,index) {
        if(operation || !ready() || frame()!==result.source)
            throw Error(tr('请等待配方操作结束，或重新生成吸附构型。','Wait for recipe work to finish or regenerate the adsorption candidates.'));
        if(!valid) throw Error(tr('请先在建模配方中修正无效输入或载入示例。','Fix the invalid modeling recipe or reset the example first.'));
        try {
            const step=recipeAdsorptionStep(result,index,{reservedIds:reservedIds()});
            // The untouched bulk example is not a user's slab preparation.
            // Preserve a real draft (including its binding and sweep) instead.
            const next=edited?validateModelRecipe(json.value):{version:1,steps:[]};
            next.steps=next.steps.filter(s=>s.op!=='adsorb').concat(step);
            const snapshot={json:json.value,edited};
            const clean=validateModelRecipe(next);
            recipeText(clean);
            load(clean,true,snapshot);
            status.textContent=tr('已带入当前吸附构型，尚未应用。重放时会逐一核对支撑位点。',
                'Current candidate transferred, not applied. Replay checks every support site.')+
                (next.steps.length>1 || next.sweep ? tr(' 已保留原前置步骤和批量设置；如直接使用当前表面，请仅保留吸附步骤。',
                    ' Existing steps and sweep retained. To use this slab directly, keep only the adsorption step.'):'')+
                (next.sweep?.field==='height' ? tr(' 注意：原吸附高度批量值会覆盖带入的高度。',
                    ' The previous height sweep overrides the transferred height.'):'');
        } catch(error) {throw Error(errorText(error.message));}
    }
    function load(input,isEdited=true,restore) {
        clear();
        try {
            const recipe=validateModelRecipe(input);
            const value=recipeText(recipe).trimEnd();
            fill(recipe);
            edited=isEdited;prior=restore;
            json.value=value;
            valid=true;
        } catch(error) {status.textContent=errorText(error.message);}
        sync();
    }
    function fromControls() {
        const steps=rows.filter(r=>r.enabled.checked).map(({op,controls})=>{
            const s={op};
            if(op==='adsorb' && binding) s.binding=binding;
            for(const [name,control] of Object.entries(controls)) {
                if(s.binding && name==='candidate') continue;
                if(control.value===stepDefaults[name] && name!=='termination') continue;
                const value=control.type==='number' ? control.valueAsNumber :
                    ['indices','repeats'].includes(name) ? split(control.value) : control.value;
                // An incomplete layer input must not block a non-layer mode.
                s[name]=name==='tolerance' && controls.mode.value!=='layers' && !(value>=0 && value<=2) ? .15 : value;
            }
            return s;
        });
        const data={version:1,steps,sourceId,sourceProof};
        if(sweep.value) data.sweep={step:steps.findIndex(s=>Object.hasOwn(s,sweep.value))+1,field:sweep.value,
            values:sweep.value==='indices'?values.value.split(/[;；]/).map(split):split(values.value)};
        return recipeText(data).trimEnd();
    }
    function changed(event) {
        if(event.target===file) return;
        prior=undefined;edited=true;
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
        // Never let a failed or pending file import replay the previous
        // selection under the mistaken impression that it was imported.
        clear();valid=false;sync();
        const ticket=fileTicket;
        file.value='';
        if(selected.size>MAX_RECIPE_BYTES) {status.textContent=tr('配方不能超过 16 KiB。','Recipe limit: 16 KiB.');return;}
        try {
            const value=await selected.text();
            if(!disposed && ticket===fileTicket) {
                load(value);
                if(!valid) status.textContent=tr('未导入；请重新选取文件或编辑原有配方。','Import failed. Choose another file or edit the previous recipe. ')+status.textContent;
            }
        } catch {if(!disposed && ticket===fileTicket) status.textContent=tr('读取配方失败。','Could not read recipe.');}
    });
    function stageSummary({step:s,details:d,summary,before,after}) {
        if(!ui.english) return summary;
        let label;
        if(s.op==='slab') label='Slab ('+d.indices.join(' ')+') · offset '+d.termination+' · '+d.planes+' planes · '+s.vacuum+' Å vacuum · '+(d.placement==='bottom'?'bottom':'centered');
        else if(s.op==='supercell') label='Supercell '+s.repeats.join(' × ');
        else if(s.op==='fixBottom') {
            const amount=d.mode==='layers'?s.count+' / '+d.heights.length+' layers':d.mode==='percent'?s.count+'%':s.count+' atoms';
            label=fixedHeading(d.region)+' · '+amount+' · '+d.held.length+' selected';
        } else if(s.binding) label=s.adsorbate+' × '+s.binding.count+' · '+s.site+' · '+s.binding.tilt+'° / '+s.binding.azimuth+
            '° · support ID '+d.verifiedSites.map(site=>site.support.map(a=>a.id).join('/')).join(' · ');
        else label=s.adsorbate+' · '+s.site+' #'+s.candidate+' · support ID '+d.supportIds.join('/');
        return label+' · '+before+' → '+after+' atoms';
    }
    function display() {
        if(!current()) return;
        const history=run.variants[Number(variant.value)]?.steps;
        const item=history?.[Number(step.value)];
        if(!item) return;
        const {addedIds,changedIds}=item;
        for(const b of comparison.querySelectorAll('[data-preview-recipe]'))
            b.setAttribute('aria-pressed',String(Number(b.dataset.previewRecipe)===Number(variant.value)+1));
        const note=tr('第 ','Model ')+(Number(variant.value)+1)+tr(' 组 · 第 ',' · Step ')+(Number(step.value)+1)+tr(' 步 · ',' · ')+stageSummary(item);
        summary.textContent=note;
        // The last step may be adsorption. Include the earlier stages actually previewed.
        const lines=[];
        for(const {step:stage,details:d,after} of history.slice(0,Number(step.value)+1)) {
            if(stage.binding) lines.push(tr('已核对 ','Verified ')+d.verifiedSites.length+tr(' 个位点 · C 端高度 ',' sites · C height ')+stage.height+' Å');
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
        const history=run.variants[Number(variant.value)]?.steps;
        if(!history) return;
        const label={slab:tr('切面','Slab'),supercell:tr('扩胞','Supercell'),fixBottom:fixedHeading(fixed.controls.region.value),adsorb:tr('吸附','Adsorb')};
        options(step,history.map((s,i)=>[String(i),(i+1)+' · '+label[s.step.op]+' · '+s.after]));
        step.value=String(history.length-1);display();
    }
    function refreshReview() {
        confirm.checked=confirmExclusions.checked=false;
        if(!current()) return;
        checks=reviewModelRecipes(run,format.value);
        const sweepField=run.recipe.sweep?.field;
        comparison.replaceChildren(renderRecipeComparison({el,tr,button,field,input,bar,rows:checks,
            format:format.value,sweepField,parameter:sweepField?sweep.selectedOptions[0].textContent:'',
            errorText,retry,choose:i=>{variant.value=String(i);chooseModel();}}));
        sync();
    }
    function accept(result,preferred) {
        run=result;
        sourceId=run.recipe.sourceId;
        sourceProof=run.recipe.sourceProof;
        edited=true;
        json.value=recipeText(run.recipe).trimEnd();
        if(run.recipe.sweep) values.value=run.recipe.sweep.values.map(triple).join(sweep.value==='indices'?';':',');
        const usable=run.variants.flatMap((v,i)=>v.failure?[]:[[String(i),String(i+1)+
            (run.recipe.sweep?' · '+triple(run.recipe.sweep.values[i]):'')+' · '+v.frame.atoms.length+tr(' 原子',' atoms')]]);
        options(variant,usable);
        if(preferred===undefined) {
            format.value=basis()==='lattice' && run.variants.some(v=>v.frame?.atoms.some(a=>
                a.movable?.includes(false)&&a.movable.includes(true)))?'poscar':'extxyz';
        }
        const count=usable.length+'/'+run.variants.length;
        badge(count+tr(' 组',' models'));
        status.textContent=usable.length===run.variants.length ? tr('重放完成，尚未应用。','Replay complete. Not applied.') :
            tr('重放成功 ','Replayed ')+count+tr('，失败详情见下方，尚未应用。','. See failures below. Not applied.');
        refreshReview();
        if(usable.length) {
            variant.value=usable.some(([v])=>v===String(preferred))?String(preferred):usable[0][0];
            chooseModel();
        } else {
            options(step,[]);
            summary.textContent=stats.textContent=changes.textContent='';
            invalidate();
        }
    }
    const progress=p=>{status.textContent=tr('重放 ','Model ')+p.variant+'/'+p.variants+tr(' · 步骤 ',' · Step ')+p.step+'/'+p.steps;};
    async function retry(index,edit) {
        if(operation || !current() || !edit.reportValidity()) return;
        const previous=run, controller=operation=new AbortController();
        const value=sweep.value==='indices'?split(edit.value):edit.value.trim()?Number(edit.value):NaN;
        sync();
        try {
            const next=await retryModelVariant(previous,index,value,{reservedIds:reservedIds(),signal:controller.signal,onProgress:progress});
            if(controller.signal.aborted || !current() || previous!==run) return;
            accept(next,next.variants[index].failure?variant.value:index);
        } catch(error) {
            if(!disposed && !controller.signal.aborted) status.textContent=errorText(error.message);
        } finally {operation=undefined;if(!disposed) sync();}
    }
    async function execute() {
        if(submit.disabled || !form.reportValidity()) return;
        clear();
        const check={base:frame(),text:json.value,...sourceOptions()}, controller=operation=new AbortController();
        sync();
        try {
            const result=await replayModelRecipe(check.base,check.text,{...check,signal:controller.signal,allowPartial:true,onProgress:progress});
            if(disposed || controller.signal.aborted || !sameInput(check)) return;
            accept(result);
        } catch(error) {
            if(disposed || controller.signal.aborted) return;
            if(error.sourceReview) showSourceReview(error.sourceReview,check);
            else status.textContent=errorText(error.message);
        } finally {operation=undefined;if(!disposed) sync();}
    }
    async function write(recipeOnly) {
        if(!save || !current() || (recipeOnly?saveRecipe:archive).disabled) return;
        const result=run,controller=operation=new AbortController();
        sync();status.textContent=tr('正在打包…','Packing…');
        try {
            const {name,bytes}=await packModelRecipes(result,{format:format.value,confirmPeriodic:confirm.checked,
                confirmExclusions:confirmExclusions.checked,recipeOnly,signal:controller.signal});
            if(!current() || run!==result || controller.signal.aborted) return;
            stop.hidden=true;
            const saved=await save(name,bytes);
            if(current() && run===result) status.textContent=fileSaveMessage(saved,tr,{cancelled:tr('已取消保存。','Save cancelled.')});
        } catch(error) {if(current() && run===result && !controller.signal.aborted) status.textContent=errorText(error.message);}
        finally {operation=undefined;if(!disposed) sync();}
    }
    function update() {
        if(run && !current()) clear();
        if(sourceCheck && !sameInput(sourceCheck)) {
            clear();
            status.textContent=tr('源结构已变化，请重新核对。','The source changed. Check it again.');
        }
        sync();
    }
    stop.addEventListener('click',()=>{status.textContent=tr('已取消。','Cancelled.');});
    form.addEventListener('input',changed);
    form.addEventListener('change',changed);
    variant.addEventListener('change',chooseModel);
    step.addEventListener('change',display);
    format.addEventListener('change',refreshReview);
    confirmExclusions.addEventListener('change',sync);
    confirm.addEventListener('change',sync);
    onSubmit(form,execute);
    load(template,false);
    function translate() {
        for(const refresh of translations) refresh();
        title.dataset.panelTitle=title.firstChild.data;
        fixedLabels();
        exportLabels(checks.filter(c=>c.canExport).length);
    }
    win.addEventListener('rdt-language-change',translate);
    return {panel,update,takeAdsorption,dispose(){
        win.removeEventListener('rdt-language-change',translate);
        disposed=true;operation?.abort();run=undefined;fileTicket++;
    }};
}

// Put models in columns so the comparison remains legible in the narrow
// inspector. The row labels stay in place while the model columns scroll.
function renderRecipeComparison({el,tr,button,field,input,bar,rows,format,parameter,sweepField,choose,retry,errorText}) {
    const root=el('div'), scroll=el('div'), table=el('table'), body=el('tbody');
    root.dataset.role='recipe-comparison';
    root.style.minWidth='0';
    Object.assign(scroll.style,{maxWidth:'100%',overflowX:'auto'});
    scroll.tabIndex=0;
    scroll.setAttribute('role','region');
    scroll.setAttribute('aria-label',tr('构型对比','Model comparison'));
    Object.assign(table.style,{borderCollapse:'collapse',width:'100%',fontSize:'12px'});
    const cell=(tag,value)=>{
        const node=el(tag);
        if(value?.nodeType) node.append(value); else node.textContent=String(value??'—');
        Object.assign(node.style,{textAlign:'left',padding:'5px 7px',borderBottom:'1px solid var(--swb-border)',
            whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums'});
        return node;
    };
    const add=(label,value,head=false)=>{
        const line=el('tr'), name=cell('th',label);
        name.scope='row';
        Object.assign(name.style,{position:'sticky',left:'0',background:'var(--swb-panel, Canvas)',zIndex:'1'});
        line.append(name);
        for(const [i,row] of rows.entries()) {
            const data=cell(head?'th':'td',value(row,i));
            if(head) data.scope='col';
            data.dataset.recipeCase=String(i+1);
            line.append(data);
        }
        body.append(line);
    };
    const formula=face=>face?.map(([e,n])=>e+(n===1?'':n)).join(' ');
    const num=n=>Number.isFinite(n)?String(+n.toPrecision(6)):'—';
    const label=r=>r.failure?tr('重放失败','Replay failed'):!r.canExport?tr('禁止导出','Blocked'):
        r.preflight.skipped.length?tr('有未核验项','Checks skipped'):r.preflight.warnings?tr('需核对','Review'):tr('通过','Passed');
    add(tr('构型','Model'),(r,i)=>{
        if(r.failure) return '#'+r.model;
        const b=button('#'+r.model+' '+tr('预览','View'),()=>choose(i));
        b.dataset.previewRecipe=String(r.model);
        return b;
    },true);
    if(parameter && (sweepField!=='termination'||!rows.some(r=>r.cut))) add(parameter,r=>triple(r.value));
    if(rows.some(r=>r.cut)) {
        add(tr('切面偏移','Cut offset'),r=>r.cut?.offset??(sweepField==='termination'?r.value:'—'));
        add(tr('上表面','Top face'),r=>formula(r.cut?.top));
        add(tr('下表面','Bottom face'),r=>formula(r.cut?.bottom));
        add(tr('原子层','Planes'),r=>r.cut?.planes);
    }
    add(tr('固定 / 总数','Fixed / all'),r=>r.failure?'—':r.fixed+' / '+r.atoms);
    add(tr('最近距离 (Å)','Nearest (Å)'),r=>r.failure?'—':!r.closest.complete?tr('未查完','Incomplete'):
        r.closest.lowerBound?'≥ '+r.closest.lowerBound:num(r.closest.distance));
    if(rows.some(r=>r.adsorbateDistance!=null)) add(tr('吸附距离 (Å)','Adsorbate (Å)'),r=>num(r.adsorbateDistance));
    add(tr('法向空隙 (Å)','Gap (Å)'),r=>num(r.preflight?.gap));
    add(tr('导出体检','Preflight'),label);
    table.append(body);scroll.append(table);
    root.append(el('strong','swb-hint',tr('构型对比 · ','Compare · ')+format.toUpperCase()),scroll);
    const hint=el('p','swb-hint',tr(
        '表面和层数取切面步骤；最近距离按导出副本的周期边界检查，含自身镜像。短接触阈值 0.7 Å；有表面法向时检查 10 Å 空隙。',
        'Faces and planes refer to the cut step. Nearest distances use export PBC, including self-images. Contact threshold: 0.7 Å. Gap threshold: 10 Å when a normal is known.'));
    root.append(hint);
    for(const [i,r] of rows.entries()) {
        const details=el('details','swb-bond-settings');
        details.dataset.recipeReview=String(r.model);
        details.open=!r.canExport;
        const c=r.preflight;
        const title='#'+r.model+' · '+label(r)+(c?' · '+c.errors+tr(' 错误 / ',' errors / ')+
            c.warnings+tr(' 警告 / ',' warnings / ')+c.skipped.length+tr(' 未核验',' skipped'):'');
        details.append(el('summary','',title));
        if(r.failure) {
            const problem=r.failure.step===null?tr('规模或边界检查','Size or PBC check'):
                tr('步骤 ','Step ')+r.failure.step;
            details.append(el('p','swb-error',problem+': '+errorText(r.failure.message)));
            const edit=input('text',{name:'recipeRetry'+r.model,maxLength:64,required:true,value:triple(r.value)});
            const b=button(tr('只重试此组','Retry this model'),()=>retry(i,edit));
            b.dataset.retryRecipe=String(r.model);
            details.append(bar(field(parameter,edit),b));
        } else {
            if(c.speciesOrder?.length) details.append(el('p','swb-hint',tr('元素顺序 ','Species order ')+c.speciesOrder.join(' ')));
            for(const issue of c.issues) {
                const ids=issue.indices.length?tr(' · 源行 ',' · Source rows ')+issue.indices.map(x=>x+1).join(', '):'';
                details.append(el('p',issue.level==='error'?'swb-error':'swb-hint',tr(issue.zh,issue.en)+ids));
            }
            if(!r.closest.complete) details.append(el('p','swb-hint',tr('最短距离未查完，不提供估计值。','Nearest search incomplete; no estimate shown.')));
        }
        root.append(details);
    }
    return root;
}
