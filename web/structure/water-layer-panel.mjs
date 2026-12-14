import {buildWaterLayer,estimateWaterLayer} from './water-layer.mjs';
import {cross,norm,isAngstrom} from './periodic-distance.mjs';
import {cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';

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
        bar(thicknessField,caption(gap,'表面间隔 (Å)','Surface gap (Å)')),summary,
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
        const area=norm(cross(active.cell[0],active.cell[1]));
        if (!Number.isFinite(area) || area<=0) return '';
        const r=estimateWaterLayer(area,thickness.valueAsNumber,water.valueAsNumber,salt.valueAsNumber);
        return tr('层体积 ','Layer volume ')+fmt(r.volumeA3)+' Å³ · '+tr('新增质量 ','Added mass ')+fmt(r.massU)+' u · '+
            tr('名义密度 ','Nominal density ')+fmt(r.densityGcm3)+' g/cm³ · NaCl '+fmt(r.saltMolPerL)+' mol/L';
    }
    function display() {
        if (disposed) return;
        const active=frame(), enabled=editable() && active?.cell;
        run.disabled=!enabled || !confirm.checked || saving || !!active.waterLayer;
        download.disabled=!save || !enabled || !result || saving;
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
            base=active;confirm.checked=false;
        }
        display();
    }
    function build() {
        if (disposed || frame()!==base) {update();return;}
        if (run.disabled || !editable()) return;
        reset();
        if (![water,salt,thickness,gap,seed].every(control=>control.reportValidity())) {display();return;}
        try {
            result=buildWaterLayer(base,{confirmSlab:confirm.checked,waterCount:water.valueAsNumber,
                saltPairs:salt.valueAsNumber,thickness:thickness.valueAsNumber,gap:gap.valueAsNumber,
                seed:seed.valueAsNumber,reservedIds:reservedIds(),tr});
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
            if (!disposed && result===captured) notice.textContent=saved?.cancelled ?
                tr('已取消导出。','Export cancelled.') : tr('已另存放置报告。','Placement report saved.');
        } catch (err) {
            if (!disposed && result===captured) notice.textContent=err.message;
        } finally {saving=false;display();}
    }
    function changed() {reset();display();}
    for (const node of [confirm,water,salt,thickness,gap,seed]) {
        node.addEventListener('input',changed);
        node.addEventListener('change',changed);
    }
    function translate() {
        for (const refresh of labels) refresh();
        title.firstChild.textContent=titleText();title.dataset.panelTitle=titleText();
        display();
    }
    panel.addEventListener('toggle',update);
    win.addEventListener('rdt-language-change',translate);
    return {panel,update,dispose(){disposed=true;win.removeEventListener('rdt-language-change',translate);}};
}
