import {advancedControls,cardStatus} from './panel-controls.mjs';
import {generateAdsorption,adsorptionFrame,packAdsorptions,needsPoscarReview} from './adsorption.mjs';
import {researchUI} from './research-ui.mjs';
import {fileSaveMessage} from './save-receipt.mjs';

const labels={top:'顶位 atop',bridge:'桥位 bridge',hollow:'空位 hollow'};
const list=field=>field.value.trim().split(/[\s,，;；]+/).map(token=>token ? Number(token) : NaN);
const decimal=n=>n.toFixed(2);
function label(item,i) {
    const {sites,tilt,azimuth,blocked}=item;
    return (blocked ? '⚠ 冲突 · ' : '')+(i+1)+' · '+labels[sites[0].kind]+' #'+sites[0].serial+
        ' · '+sites.length+' 个 · '+tilt+'° / '+azimuth+'°';
}

export function mountAdsorptionPanel({el,button,input,field,choices,onSubmit,help,frame,editable,basis,
    reservedIds=()=>[],picked,preview,invalidate,save,toRecipe}) {
    const panel=el('details','swb-adsorption'),title=el('summary','','吸附构型');
    const badge=cardStatus(title,el);
    const {tr,win}=researchUI(panel.ownerDocument);
    help.add(title,()=>tr(
        '在 a/b 周期表面沿朝向 +c 的法向放置同一种分子。只生成几何初态，不评估稳定性。倾角、方位角和分子数可各填多项，用逗号分隔，如 0, 30。覆盖度按分子数 / 顶层原子数计。',
        'Place one molecular species along the surface normal pointing toward +c. These are initial geometries, not stability predictions. Separate multiple tilts, azimuths or molecule counts with commas, e.g. 0, 30. Coverage = molecules / top-layer atoms.'));
    const guidance=el('p','swb-hint','请先将当前结构复制到工作副本。');
    const form=el('form','swb-form');
    function toolbar(...nodes) {const bar=el('div','swb-toolbar');bar.append(...nodes);return bar;}
    const select=(name,items)=>Object.assign(choices(items),{name});
    const number=(name,value,min,max,step='any')=>input('number',{name,value,min,max,step,required:true});
    const series=(name,value)=>input('text',{name,value,maxLength:72,required:true});
    const adsorbate=select('adsorbate',[['CO','CO · C 端'],['CHO','CHO · C 端']]);
    const site=select('site',[['all','全部位点'],...Object.entries(labels)]);
    const height=number('height',1.85,.1,8);
    const tilts=series('tilts','0'), azimuths=series('azimuths','0'), counts=series('counts','1');
    const hostId=input('text',{name:'hostId',placeholder:'可选，例如 1, 2',maxLength:120});
    const takeSelection=button('使用选中原子',()=>{
        const base=frame(), indices=[...picked()];
        if (!editable() || !indices.length || indices.length>4 || indices.some(i=>!base?.atoms[i])) {
            status.textContent='请先在画布或原子表中选中 1 至 4 个顶层原子。';return;
        }
        settingsChanged();
        hostId.value=indices.map(i=>base.atoms[i].id).join(', ');
        status.textContent='已填入支撑原子 ID。生成时仅保留包含这些原子的种子位点。';
    });
    takeSelection.hidden=!picked;
    const layer=number('layer',.35,0,1.5), cutoff=number('cutoff',3.4,.5,6), limit=number('limit',48,1,100,1);
    const submit=Object.assign(el('button','swb-primary','生成吸附构型'),{type:'submit'});
    const stop=button('取消生成或打包',()=>operation?.abort());
    const status=el('p','swb-measure');
    status.setAttribute('role','status');
    const limits=el('p','swb-hint');
    const advanced=advancedControls(el,toolbar(field('顶层厚度 (Å)',layer),field('面内邻接截断 (Å)',cutoff),field('最多生成',limit)),limits);
    help.add(advanced.firstElementChild,()=>tr(
        '按三维周期筛查：分子与基底距离小于共价半径和的 72%，或分子间/周期像间小于 85% 时阻止应用。',
        '3D periodic checks block contacts shorter than 72% of the sum of covalent radii for molecule–slab pairs, or 85% between molecules or periodic images.'));
    form.append(toolbar(field('吸附物',adsorbate,()=>tr(
            'CO 键长 1.15 Å；CHO 初态 C–O 1.22 Å、C–H 1.10 Å，O–C–H 120°。',
            'CO bond: 1.15 Å. Initial CHO: C–O 1.22 Å, C–H 1.10 Å, O–C–H 120°.')),
        field('位点类型',site,()=>tr(
            '按投影找直径圆内无其他点的桥位和三/四元等距空位；只合并周期重复，不按对称性去重。',
            'Projected bridge sites use empty diameter circles. Hollow sites are equidistant from three or four atoms. Only periodic duplicates are merged, not symmetry equivalents.')),
        field('C 端高度 (Å)',height,'自支撑原子的平均高度沿表面法向量起算；不是 C 与最近原子的键长。')),
        toolbar(field('C→O 倾角 (°)',tilts,'相对表面法向，0 至 90°。'),
            field('方位角 (°)',azimuths,'0° 沿 a，正向绕表面法向旋转，小于 360°。直立 CO 自动合并重复方向。'),
            field('每胞分子数',counts,'1 至 8 个。同一构型只使用一种位点和朝向；从种子位点逐个选最远的同类位点，不穷举排列。')),
        toolbar(field('种子支撑原子 ID',hostId,'最多 4 个顶层原子，逗号分隔。仅选择同时包含这些原子的位点作为布置起点；留空不筛选。'),takeSelection),
        advanced,toolbar(submit,stop),status);

    const results=el('section','swb-doping-results');
    const candidate=select('candidate',[]), summary=el('p','swb-hint'), contacts=el('p','swb-measure');
    const show=button('查看所选构型',display);
    show.dataset.action='preview-adsorption';
    const carry=button('',()=>{
        if (operation || !current() || carry.disabled || result.candidates[index()]?.blocked) return;
        try {toRecipe(result,index());}
        catch(error) {status.textContent=error.message;}
    });
    carry.dataset.action='adsorption-to-recipe';
    carry.dataset.rdtVerbatim='';
    carry.hidden=!toRecipe;
    help.add(carry,()=>tr('带入上方当前构型，不是全部勾选项。不应用修改；重放时逐个核对位点。',
        'Transfer the current candidate, not the export selection. No edits are applied. Replay verifies each site.'));
    const include=input('checkbox',{name:'includeCandidate'});
    const format=select('format',[['poscar','VASP POSCAR'],['extxyz','ExtXYZ']]);
    const confirm=input('checkbox',{name:'confirmPeriodic'});
    const review=field('确认仅对导出副本启用三维周期、平移至零原点',confirm);
    const archive=button('导出构型 ZIP',write);
    archive.dataset.action='export-adsorption';
    const all=button('全选无冲突构型',()=>mark(true)), none=button('清空勾选',()=>mark(false));
    const pickedCount=el('span','swb-hint'), report=el('p','swb-hint');
    const output=el('div');
    const poscarWarning=el('p','swb-hint');
    function translate() {
        carry.textContent=tr('带入建模配方','Use in modeling recipe');
        limits.textContent=tr('需 a、b 周期、上表面朝 +c 的平坦 slab。基底最多 2,500 个原子，顶层最多 96 个。',
            'Requires a flat slab, periodic in a/b, with its top facing +c. Up to 2,500 slab atoms and 96 top-layer atoms.');
        poscarWarning.textContent=tr('POSCAR 按元素分组且三维周期，请复核真空和 POTCAR 顺序。',
            'POSCAR groups atoms by species and is 3D periodic. Check vacuum and POTCAR order.');
    }
    translate();
    win.addEventListener('rdt-language-change',translate);
    output.append(toolbar(field('导出此构型',include),all,none,pickedCount),
        toolbar(field('构型格式',format,()=>tr('勾选的结构各存一个目录，另附 manifest.json 记录位点、朝向和 ID。不会提交计算。',
            'Each selected structure has its own folder. manifest.json records sites, orientations and IDs. No jobs are submitted.')),review,archive),
        poscarWarning,report);
    output.hidden=!save;
    results.append(toolbar(field('构型 · 倾角 / 方位角',candidate),show,carry),summary,contacts,output);
    panel.append(title,guidance,form,results);

    let result, operation, disposed=false;
    const selection=new Set();
    const index=()=>Number(candidate.value);
    const current=()=>!disposed && editable() && result && result.source===frame();
    function sync() {
        const busy=Boolean(operation), item=result?.candidates[index()];
        submit.disabled=busy || !editable() || !frame();
        guidance.hidden=editable();
        takeSelection.disabled=busy || !editable();
        results.hidden=!result;
        stop.hidden=!busy;
        show.disabled=!current() || item?.blocked || !item;
        carry.disabled=busy || show.disabled || !toRecipe;
        include.checked=selection.has(index());
        include.disabled=busy || show.disabled;
        poscarWarning.hidden=format.value!=='poscar';
        review.hidden=!current() || poscarWarning.hidden || !needsPoscarReview(result.source);
        confirm.disabled=busy;
        archive.disabled=busy || !current() || !selection.size || (!review.hidden && !confirm.checked);
        all.disabled=none.disabled=format.disabled=busy;
        pickedCount.textContent='已选 '+selection.size+' 个';
    }
    function reset() {
        operation?.abort();
        result=undefined;
        selection.clear();
        candidate.replaceChildren();
        badge('');status.textContent=report.textContent='';
        sync();
    }
    function update() {
        if (!editable() || (result && result.source!==frame())) {
            if (operation || result) reset();
        }
        sync();
    }
    function mark(enabled) {
        selection.clear();
        if (enabled) result?.candidates.forEach((item,i)=>{if (!item.blocked) selection.add(i);});
        sync();
    }
    function display() {
        if (!current()) return;
        const i=index(), item=result.candidates[i];
        if (!item) return;
        const ids=item.sites.map(s=>'#'+s.serial+' ('+s.support.map(a=>a.id).join('/')+')').join('、');
        const description=result.adsorbate+' · '+label(item,i)+' · 高度 '+item.height+' Å · 覆盖度 '+decimal(item.coverage);
        summary.textContent='位点（支撑原子 ID） '+ids+' · 覆盖度 '+item.sites.length+'/'+result.plane.surfaceAtoms+
            ' · 基底最近距离 '+decimal(item.closest)+' Å · 剩余法向间隔 '+decimal(item.remainingGap)+' Å';
        const issues=item.clashes.slice(0,3).map(c=>'原子 '+c.ids.join(' / ')+'：'+decimal(c.distance)+' < '+decimal(c.limit)+' Å'+
            (c.shift.some(Boolean) ? '（周期像）' : ''));
        contacts.textContent=item.blocked ? ['冲突，不可应用或导出',...item.warnings,...issues].join('；') : '未检出短接触。仅为初始几何，不代表稳定性。';
        sync();
        if (item.blocked) {invalidate();return;}
        preview(adsorptionFrame(result,i),description);
    }
    async function generate() {
        if (submit.disabled || !form.reportValidity()) return;
        reset();invalidate();
        const base=frame(), controller=operation=new AbortController();
        status.textContent='正在枚举几何位点并检查短接触…';
        sync();
        try {
            const run=await generateAdsorption(base,{adsorbate:adsorbate.value,site:site.value,height:height.valueAsNumber,
                tilts:list(tilts),azimuths:list(azimuths),counts:list(counts),layer:layer.valueAsNumber,
                cutoff:cutoff.valueAsNumber,limit:limit.valueAsNumber,reservedIds:reservedIds(),hostId:hostId.value,signal:controller.signal});
            if (disposed || controller.signal.aborted || frame()!==base || !editable()) return;
            result=run;
            candidate.replaceChildren(...choices(run.candidates.map((item,i)=>[String(i),label(item,i)])).options);
            mark(true);
            candidate.value=String(selection.values().next().value ?? 0);
            confirm.checked=false;
            const partial=base.atoms.some(a=>a.movable?.includes(false) && a.movable.includes(true));
            format.value=basis()==='lattice' && (partial || !needsPoscarReview(base)) ? 'poscar' : 'extxyz';
            const count=run.candidates.length;
            badge(count+' 个构型');
            status.textContent=run.plane.surfaceAtoms+' 个顶层原子 · '+count+' 个构型 · '+(count-selection.size)+' 个冲突'+
                (run.truncated ? '。达到构型或计算量上限，未列出全部组合；请缩小筛选范围。' : '。');
            display();
        } catch (error) {
            if (!disposed) status.textContent=controller.signal.aborted ? '已取消生成。' : error.message;
        } finally {operation=undefined;if (!disposed) sync();}
    }
    async function write() {
        if (!current() || !save || archive.disabled) return;
        const run=result, controller=operation=new AbortController();
        report.textContent='正在打包…';sync();
        try {
            const indices=[...selection].sort((a,b)=>a-b);
            const {name,bytes}=await packAdsorptions(run,indices,
                {format:format.value,constraintBasis:basis(),confirmPeriodic:confirm.checked,signal:controller.signal});
            if (!current() || run!==result || controller.signal.aborted) return;
            stop.hidden=true;
            const saved=await save(name,bytes);
            if (current() && run===result) report.textContent=fileSaveMessage(saved,tr,{
                cancelled:tr('已取消导出。','Export cancelled.'),
                reminder:tr('共 '+indices.length+' 个构型。',' Models: '+indices.length+'.')
            });
        } catch (error) {
            if (current() && run===result) report.textContent=controller.signal.aborted ? '已取消打包。' : error.message;
        } finally {operation=undefined;if (!disposed) sync();}
    }
    format.addEventListener('change',()=>{confirm.checked=false;report.textContent='';sync();});
    confirm.addEventListener('change',sync);
    include.addEventListener('change',()=>{if (include.checked) selection.add(index());else selection.delete(index());sync();});
    candidate.addEventListener('change',display);
    const settingsChanged=()=>{if (result || operation) {reset();invalidate();}};
    form.addEventListener('input',settingsChanged);
    form.addEventListener('change',settingsChanged);
    onSubmit(form,generate);
    panel.addEventListener('toggle',update);
    sync();
    return {panel,update,dispose(){disposed=true;operation?.abort();win.removeEventListener('rdt-language-change',translate);}};
}
