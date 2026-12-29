import {buildWaterLayer,estimateWaterLayer,waterLayerCandidates} from './water-layer.mjs';
import {cross,norm,isAngstrom} from './periodic-distance.mjs';
import {cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';
import {fileSaveMessage} from './save-receipt.mjs';

const fmt=value=>String(Number(value.toPrecision(5)));

export function mountWaterLayerPanel({doc,el,input,field,button,help,frame,editable,preview,invalidate,reservedIds=()=>[],save}) {
    const {tr,win}=researchUI(doc);
    const panel=el('details','swb-water-layer swb-surface-builder');
    panel.dataset.rdtVerbatim='';
    const titleText=()=>tr('显式水层与电解质','Explicit water and electrolyte');
    const title=el('summary','',titleText()), badge=cardStatus(title,el);
    help.add(title,()=>tr(
        '在最高原子的 +c 一侧放置完整 H₂O 和等量 Na、Cl。不移动基底，不扩展晶胞。应用只改编辑副本；报告另存，不含输入文件。',
        'Place whole H₂O molecules and equal numbers of Na and Cl above the highest atom along +c. The slab and cell are unchanged. Apply edits the copy only. The separate report excludes the input file.'));
    const labels=[];
    function local(node,zh,en) {
        const refresh=()=>{node.textContent=tr(zh,en);};
        labels.push(refresh);refresh();return node;
    }
    function caption(node,zh,en) {
        const label=field(tr(zh,en),node);
        local(label.firstElementChild,zh,en);
        return label;
    }
    const bar=(...nodes)=>{const row=el('div','swb-toolbar');row.append(...nodes);return row;};
    const hint=(zh,en)=>local(el('p','swb-hint'),zh,en);
    const number=(name,value,min,max,step='any')=>input('number',{name,value:String(value),min,max,step,required:true});
    const confirm=input('checkbox',{name:'confirmSlab'});
    const water=number('waterCount',8,1,128,1), salt=number('saltPairs',0,0,16,1);
    const thickness=number('thickness',4.5,2,50),gap=number('gap',2.4,1.5,20),seed=number('seed',42,0,4294967295,1);
    const goals=el('details','swb-water-targets');
    const toggle=local(el('summary'),'按目标反算','Find counts from targets');
    toggle.dataset.action='water-targets';
    const density=number('targetDensity',1,0,1.6),concentration=number('targetSalt',1,0,Number.MAX_VALUE);
    const targetStatus=el('p','swb-hint'),options=el('div','swb-hbond-table'),choice=el('p','swb-measure');
    targetStatus.dataset.role='water-target-status';options.dataset.role='water-target-candidates';
    choice.dataset.role='water-target-selection';targetStatus.setAttribute('role','status');
    choice.setAttribute('role','status');
    goals.append(toggle,bar(caption(density,'目标名义密度 (g/cm³)','Target nominal density (g/cm³)'),
        caption(concentration,'目标 NaCl (mol/L)','Target NaCl (mol/L)')),
        hint('仅算新增水和盐，体积为 |a×b| × 层厚。Δ = 方案值 − 目标，非平衡值。收起后可手填计数。',
            'Added water and salt only, in |a×b| × thickness. Δ = nominal − target, not equilibrated. Collapse for manual counts.'),
        targetStatus,options,choice);
    let selected,cache;
    const targetValues=()=>({confirmSlab:confirm.checked,thickness:thickness.valueAsNumber,gap:gap.valueAsNumber,
        targetDensity:density.valueAsNumber,targetSalt:concentration.valueAsNumber,tr});
    const sameCounts=c=>water.valueAsNumber===c.waterCount&&salt.valueAsNumber===c.saltPairs;
    function explanation(p){
        const parts=[tr('层体积 ','Layer volume ')+fmt(p.volumeA3)+' Å³ · '+
            tr('每对 NaCl 对应 ','One NaCl pair gives ')+fmt(p.stepMolPerL)+' mol/L.'];
        if(!p.candidates.length)parts.push(tr('没有满足建模限制的相邻整数方案。','No neighboring integer combination meets the builder limits.'));
        else if(!p.concentrationExact){
            parts.push(tr('当前体积无法按整数对精确达到目标浓度。','Whole pairs cannot give the target concentration in this volume.'));
            if(p.desiredPairs<1&&Number.isFinite(p.singlePairThicknessA)){
                parts.push(tr('若放 1 对，需增大层体积至 ','For one pair increase the layer volume to ')+fmt(p.singlePairVolumeA3)+' Å³'+
                    tr('；当前面积下需层厚 ','; thickness at this area: ')+fmt(p.singlePairThicknessA)+' Å'+
                    tr('，可用上限 ','; available maximum: ')+fmt(p.maxThicknessA)+' Å.');
                if(p.singlePairThicknessA>p.maxThicknessA)parts.push(tr('层厚不足，请增大表面积或留出更多真空。',
                    'Insufficient thickness. Increase surface area or allow more vacuum.'));
            }else if(p.desiredPairs<=16)parts.push(tr('增大层体积可减小浓度步长。','Increase the layer volume for finer concentration steps.'));
        }else if(!p.exact)parts.push(tr('可匹配浓度，但整数水分子数不能精确匹配密度。','Concentration is attainable, but whole waters cannot match the density exactly.'));
        else parts.push(tr('有同时符合两个目标的整数方案。','An integer combination meets both targets.'));
        const reasons={
            pairLimit:tr('已排除超过 16 对的方案。降低浓度或减小体积。','Above 16 pairs excluded. Reduce concentration or volume.'),
            waterLimit:tr('已排除超过 128 个水分子的方案。降低密度或减小体积。','Above 128 waters excluded. Reduce density or volume.'),
            waterMinimum:tr('至少需 1 个水分子，部分方案会超过目标密度。','At least one water is required; some options overshoot the target density.'),
            densityCap:tr('已排除超过 1.6 g/cm³ 的方案。','Options over 1.6 g/cm³ excluded.')
        };
        return [...parts,...p.rejected.map(reason=>reasons[reason])].join(' ');
    }
    function adopt(plan,c){
        if(disposed||frame()!==base||!editable()||saving||!goals.open||cache?.plan!==plan)return;
        reset();
        water.value=c.waterCount;salt.value=c.saltPairs;
        selected={waterCount:c.waterCount,saltPairs:c.saltPairs,targetDensity:plan.targetDensity,
            targetSalt:plan.targetSalt,volumeA3:plan.volumeA3};
        display();
    }
    function showOptions(plan){
        const table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
        for(const title of ['H₂O / NaCl','ρ (g/cm³)','NaCl (mol/L)',tr('计数','Counts')])head.append(el('th','',title));
        for(const c of plan.candidates){
            const row=body.insertRow();
            row.insertCell().textContent=c.waterCount+' / '+c.saltPairs;
            const value=(actual,delta,target)=>{
                const d=Math.abs(delta)<=32*Number.EPSILON*Math.max(actual,target)?0:delta;
                row.insertCell().append(el('div','',fmt(actual)),el('div','swb-hint','Δ '+(d>0?'+':'')+fmt(d)));
            };
            value(c.densityGcm3,c.densityDeltaGcm3,plan.targetDensity);
            value(c.saltMolPerL,c.saltDeltaMolPerL,plan.targetSalt);
            const use=button(tr('采用此方案','Use counts'),()=>adopt(plan,c));
            Object.assign(use.dataset,{action:'select-water-target',waterCount:c.waterCount,saltPairs:c.saltPairs});
            use.setAttribute('aria-label',use.textContent+' · '+c.waterCount+' H₂O + '+c.saltPairs+' NaCl');
            row.insertCell().append(use);
        }
        options.replaceChildren(table);
    }
    function showTargets(active,enabled){
        water.readOnly=salt.readOnly=goals.open;
        if(!goals.open)return;
        const request=targetValues();
        const key=[enabled,confirm.checked,request.thickness,request.gap,request.targetDensity,request.targetSalt].join('/');
        if(!cache||cache.frame!==active||cache.key!==key){
            cache={frame:active,key};options.replaceChildren();
            targetStatus.textContent='';
            if(enabled&&!active.waterLayer)try{
                cache.plan=waterLayerCandidates(active,request);
                targetStatus.textContent=explanation(cache.plan);
                if(cache.plan.candidates.length)showOptions(cache.plan);
            }catch(e){targetStatus.textContent=e.message;}
        }
        for(const use of options.querySelectorAll('button')){
            const picked=Boolean(selected&&Number(use.dataset.waterCount)===selected.waterCount&&Number(use.dataset.saltPairs)===selected.saltPairs);
            use.setAttribute('aria-pressed',String(picked));use.disabled=saving||picked;
            use.textContent=picked?tr('已采用','Selected'):tr('采用此方案','Use counts');
        }
        choice.textContent=!cache.plan?.candidates.length?'':selected?
            selected.waterCount+' H₂O + '+selected.saltPairs+' NaCl · '+tr('已回填。生成预览时再检查碰撞。','Counts filled. Preview to check contacts.'):
            tr('请选择方案，计数不会自动改变。','Choose a combination. Counts are not changed automatically.');
    }
    const run=local(button('',build,'swb-primary'),'生成并预览水层','Build and preview');
    run.dataset.action='preview-water-layer';
    const download=local(button('',write),'导出放置报告 JSON','Export placement JSON');
    download.dataset.action='export-water-layer';
    download.hidden=!save;
    const summary=el('p','swb-hint'), status=el('p','swb-measure'),notice=el('p','swb-hint');
    status.setAttribute('role','status');status.dataset.role='water-status';
    notice.setAttribute('role','status');
    const form=el('div','swb-form');
    const thicknessField=caption(thickness,'层厚 (Å)','Thickness (Å)');
    help.add(thicknessField.firstElementChild,()=>tr(
        '名义密度 = 新增总质量 ÷ (表面积 × 层厚)。按三维周期筛查原子短接触，分子可跨 a/b 边界；过密则停止。',
        'Nominal density = added mass / (area × thickness). Contacts are screened in 3D periodic images. Whole molecules may cross a/b. Overcrowding stops placement.'));
    form.append(
        hint('a/b 须周期，c 垂直表面。','Periodic a/b and a surface-normal c are required.'),
        caption(confirm,'确认是中性平面基底，未跨 c 边界','The slab is neutral, planar and does not cross the c boundary'),
        bar(caption(water,'H₂O 分子数','H₂O molecules'),caption(salt,'NaCl 对数','NaCl pairs'),caption(seed,'随机种子','Seed')),
        bar(thicknessField,caption(gap,'表面间隔 (Å)','Surface gap (Å)')),summary,goals,
        bar(run,download),status,notice,
        hint('初态未经平衡，不含电荷、力场或键拓扑。','Unequilibrated geometry. No charges, force field or bond topology.'));
    panel.append(title,form);
    let base,result,error,saving=false,disposed=false;
    function describe(r) {
        return r.waterCount+' H₂O + '+r.saltPairs+' NaCl · '+tr('种子 ','Seed ')+r.seed+' · '+
            tr('最近接触 ','Closest contact ')+fmt(r.screen.closest.distanceA)+' Å · '+
            tr('距下一周期基底 ','Gap to next slab ')+fmt(r.box.remainingGapA)+' Å · '+
            tr('未平衡，请复核真空和元素顺序。','Unequilibrated. Review vacuum and species order.');
    }
    function metrics(active) {
        if (!isAngstrom(active) || !active?.cell?.[0] || !active.cell[1] || ![water,salt,thickness].every(c=>c.validity.valid)) return '';
        // Read-only count controls are excluded from HTML validation while
        // comparing options. Never display NaN or an invalid manual draft.
        if (![water,salt].every(c=>Number.isInteger(c.valueAsNumber)&&c.valueAsNumber>=Number(c.min)&&c.valueAsNumber<=Number(c.max))) return '';
        const area=norm(cross(active.cell[0],active.cell[1]));
        if (!Number.isFinite(area) || area<=0) return '';
        const r=estimateWaterLayer(area,thickness.valueAsNumber,water.valueAsNumber,salt.valueAsNumber);
        return tr('层体积 ','Layer volume ')+fmt(r.volumeA3)+' Å³ · '+tr('新增质量 ','Added mass ')+fmt(r.massU)+' u · '+
            tr('名义密度 ','Nominal density ')+fmt(r.densityGcm3)+' g/cm³ · NaCl '+fmt(r.saltMolPerL)+' mol/L';
    }
    function display() {
        if (disposed) return;
        const active=frame(), enabled=editable() && active?.cell;
        showTargets(active,enabled);
        const pending=goals.open&&!selected&&!active?.waterLayer;
        run.disabled=!enabled || !confirm.checked || saving || !!active.waterLayer || pending;
        download.disabled=!save || !enabled || !result || saving || pending;
        badge(result ? result.report.waterCount+' H₂O' : '');
        summary.textContent=metrics(active);
        status.textContent=!enabled ? tr('请打开带晶胞的结构，进入编辑副本。','Open a cell structure in an editable copy.') :
            error || (result ? describe(result.report) : active.waterLayer ?
                tr('已有水层。请撤销或从干净基底重新构建。','Already hydrated. Undo or start with the original slab.') : '');
    }
    function reset() {
        const hadPreview=result && base!==result.frame;
        result=error=undefined;
        notice.textContent='';
        if (hadPreview) invalidate();
    }
    function update() {
        if (disposed) return;
        const active=frame();
        if (active!==base || !editable()) {
            if (!editable() || !result || active!==result.frame) reset();
            base=active;confirm.checked=false;selected=cache=undefined;
        }
        display();
    }
    function build() {
        if (disposed || frame()!==base) {update();return;}
        if (run.disabled || !editable()) return;
        if (selected && (!sameCounts(selected)||selected.targetDensity!==density.valueAsNumber||
            selected.targetSalt!==concentration.valueAsNumber||selected.volumeA3!==thickness.valueAsNumber*norm(cross(base.cell[0],base.cell[1])))) {
            selected=cache=undefined;reset();display();return;
        }
        reset();
        if (![water,salt,thickness,gap,seed].every(control=>control.reportValidity())) {display();return;}
        try {
            result=buildWaterLayer(base,{confirmSlab:confirm.checked,waterCount:water.valueAsNumber,
                saltPairs:salt.valueAsNumber,thickness:thickness.valueAsNumber,gap:gap.valueAsNumber,
                seed:seed.valueAsNumber,reservedIds:reservedIds(),tr});
            if(selected){
                const r=result.report;
                r.targets={densityGcm3:selected.targetDensity,saltMolPerL:selected.targetSalt,
                    densityDeltaGcm3:r.densityGcm3-selected.targetDensity,saltDeltaMolPerL:r.saltMolPerL-selected.targetSalt,
                    basis:'Added H2O and NaCl only; nominal minus target. Not equilibrated.'};
            }
            preview(result.frame,describe(result.report));
        } catch (err) {result=undefined;error=err.message;}
        display();
    }
    async function write() {
        if (disposed || download.disabled || !result || !editable() || frame()!==base) return;
        const captured=result, report=result.report;
        saving=true;display();
        try {
            const bytes=new TextEncoder().encode(JSON.stringify(report,null,2)+'\n');
            const saved=await save('water-layer-'+report.seed+'.json',bytes);
            if (!disposed && result===captured) notice.textContent=fileSaveMessage(saved,tr,{cancelled:tr('已取消导出。','Export cancelled.')});
        } catch (err) {
            if (!disposed && result===captured) notice.textContent=err.message;
        } finally {saving=false;display();}
    }
    function changed(event) {
        if(event.target!==seed)selected=undefined;
        reset();display();
    }
    for (const node of [confirm,water,salt,thickness,gap,seed,density,concentration]) {
        node.addEventListener('input',changed);
        node.addEventListener('change',changed);
    }
    function translate() {
        for (const refresh of labels) refresh();
        title.firstChild.textContent=titleText();title.dataset.panelTitle=titleText();cache=undefined;
        display();
    }
    panel.addEventListener('toggle',update);
    goals.addEventListener('toggle',update);
    win.addEventListener('rdt-language-change',translate);
    return {panel,update,dispose(){disposed=true;win.removeEventListener('rdt-language-change',translate);}};
}
