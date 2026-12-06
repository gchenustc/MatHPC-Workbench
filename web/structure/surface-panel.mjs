import {buildSlab,matrixSupercell,slabTerminations} from './surface-builder.mjs';
import {advancedControls,cardStatus} from './panel-controls.mjs';
import {dot,cross,norm} from './visual/bonds.mjs';

const display = number => Number(number.toPrecision(6));
const formula = parts => parts.map(([element,count])=>element+' '+count).join(' · ');
const volume = cell => Math.abs(dot(cell[0],cross(cell[1],cell[2])));

export function mountSurfacePanel({doc,el,button,input,field,choices,onSubmit,help,frame,editable,basis,preview,invalidate}) {
    const win = doc.defaultView;
    const panel = el('details','swb-surface-builder');
    const title = el('summary','','晶面建模与矩阵超胞');
    const badge = cardStatus(title,el);
    help.add(title,'从周期晶胞切出可导出的 slab，或用整数矩阵创建非对角超胞。所有修改先预览，再应用到工作副本。');
    const mode = choices([['slab','按晶面切 slab'],['matrix','整数矩阵超胞']]);
    const drop = input('checkbox');
    const cases = el('div','swb-toolbar');
    cases.append(field('构建方式',mode));
    const constraintOption = field('清除无法映射的部分固定约束',drop,
        '默认保留固定约束。勾选后，只有无法用目标晶胞轴表示的部分固定约束会被清除并计数。');
    const slab = el('form','swb-form');
    const miller = ['h','k','l'].map((_,i) => input('number',{min:-100,max:100,step:1,required:true,value:String(Number(i===2))}));
    const layers = input('number',{min:1,max:500,step:1,required:true,value:'4'});
    const vacuum = input('number',{min:0,max:10000,step:'any',required:true,value:'12'});
    const termination = input('number',{min:0,max:.999999999,step:'any',required:true,value:'0'});
    const slabValues = el('div','swb-toolbar');
    slabValues.append(...miller.map((node,i)=>field('切面 '+'hkl'[i],node)),
        field('重复层数（晶面周期）',layers,'按最简米勒指数的晶面周期复制。实际原子层数会在预览中单独显示。'),
        field('总真空厚度 (Å)',vacuum,'数值大于零时，真空平均放在两侧表面外。填零时沿用切出晶胞的法向厚度。'),
        field('切面偏移（0–1）',termination,'在一个晶面周期内移动切面，改变上下表面终止层。'));
    const slabButton = el('button','swb-primary','预览 slab'); slabButton.type = 'submit';
    slabValues.append(slabButton); slab.append(slabValues);
    const candidates = el('section','swb-slab-candidates');
    const candidateList = el('div','swb-toolbar');
    const candidateHint = el('p','swb-hint');
    const listCandidates = button('列出候选终止层',findCandidates);
    const previous = button('上一组终止层',()=>showCandidates(page-1));
    const next = button('下一组终止层',()=>showCandidates(page+1));
    const pager = el('div','swb-toolbar'); pager.append(previous,next,candidateHint);
    pager.hidden = true;
    candidates.append(listCandidates,pager,candidateList);
    const profile = el('section','swb-slab-profile'); profile.hidden = true;
    const stage = el('canvas'); stage.setAttribute('aria-label','沿表面法向的原子层与真空区');
    const profileText = el('p','swb-hint');
    profile.append(el('strong','','沿表面法向的侧视'),stage,profileText);
    const matrix = el('form','swb-form');
    const entry = ['a','b','c'].map((_,i) => [0,1,2].map(j => input('number',{
        min:-10000,max:10000,step:1,required:true,value:String(Number(i===j))
    })));
    const grid = el('div','swb-matrix-input');
    for (const [i,row] of entry.entries()) grid.append(...row.map((node,j)=>field('abc'[i]+'′ 中的 '+'abc'[j],node)));
    const matrixButton = el('button','swb-primary','预览矩阵超胞'); matrixButton.type = 'submit';
    matrix.append(el('p','swb-hint','每行是新基矢在原晶格 a、b、c 中的整数系数。行列式的绝对值等于原晶胞的复制倍数。'),grid,matrixButton);
    const message = el('p','swb-measure'); message.setAttribute('role','status');
    const guidance = el('p','swb-hint','请先在编辑区复制当前轨迹帧，再预览晶面或矩阵变换。');
    guidance.hidden = true;
    panel.append(title,guidance,cases,slab,candidates,profile,matrix,advancedControls(el,constraintOption),message);
    let previewSource, candidateSource, model, options = [], page = 0;
    const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(paintProfile) : null;
    observer?.observe(stage);
    panel.addEventListener('toggle',paintProfile);
    mode.addEventListener('change',sync);
    for (const control of [mode,drop,layers,vacuum,termination,...miller,...entry.flat()]) control.addEventListener('input',() => {
        invalidate?.(); clearProfile();
        if (control === mode || miller.includes(control)) clearCandidates();
    });
    function sync() {
        slab.hidden = candidates.hidden = mode.value !== 'slab'; matrix.hidden = !slab.hidden;
    }
    function clearProfile() {
        model = previewSource = undefined; profile.hidden = true; message.textContent = ''; badge('');
    }
    function clearCandidates() {
        options = []; candidateSource = undefined; candidateList.replaceChildren();
        pager.hidden = true;
    }
    function findCandidates() {
        if (!editable()) return;
        try {
            candidateSource = frame();
            options = slabTerminations(candidateSource,miller.map(node=>node.valueAsNumber));
            showCandidates(0);
        } catch (error) { clearCandidates(); message.textContent = error.message; }
    }
    function showCandidates(index) {
        page = index;
        const first = page*6, last = Math.min(first+6,options.length);
        pager.hidden = !options.length;
        previous.hidden = next.hidden = options.length <= 6;
        previous.disabled = first === 0; next.disabled = last >= options.length;
        candidateHint.textContent = (first+1)+'–'+last+' / '+options.length+' 个候选';
        candidateList.replaceChildren(...options.slice(first,last).map(option=>{
            const choose = button('下 '+formula(option.bottom)+' / 上 '+formula(option.top),()=>{
                termination.value = String(Number(option.offset.toPrecision(10)));
                slab.requestSubmit();
                for (const candidate of candidateList.querySelectorAll('button'))
                    candidate.setAttribute('aria-pressed',String(candidate === choose));
                choose.focus({preventScroll:true});
            });
            choose.title = '切面偏移 '+display(option.offset);
            choose.setAttribute('aria-pressed',String(Math.abs(termination.valueAsNumber-option.offset)<1e-9));
            return choose;
        }));
    }
    function paintProfile() {
        if (!model || !stage.clientWidth) return;
        const w = stage.clientWidth, h = stage.clientHeight, ratio = Math.min(2,win.devicePixelRatio || 1);
        stage.width = Math.round(w*ratio); stage.height = Math.round(h*ratio);
        const ctx = stage.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio,ratio);
        const style = win.getComputedStyle(stage), color = style.getPropertyValue('--ink').trim() || '#243147';
        const focus = style.getPropertyValue('--swb-focus').trim() || '#3471c4';
        const x = distance => 7+(w-14)*distance/model.height;
        const lower = x(model.lowerGap), upper = x(model.height-model.upperGap);
        ctx.strokeStyle = color; ctx.globalAlpha = .4; ctx.strokeRect(7,8,w-14,h-19);
        ctx.fillStyle = focus; ctx.fillRect(lower,8,Math.max(1,upper-lower),h-19);
        ctx.globalAlpha = .85; ctx.strokeStyle = focus;
        ctx.beginPath();
        for (const height of model.layerHeights) {
            const at = x(height); ctx.moveTo(at,5); ctx.lineTo(at,h-8);
        }
        ctx.stroke();
        ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.beginPath();
        for (const at of [lower,upper]) { ctx.moveTo(at,3); ctx.lineTo(at,h-6); }
        ctx.stroke();
    }
    function run(build,describe) {
        if (!editable()) { message.textContent = '请先在编辑栏复制当前轨迹帧。'; return; }
        try {
            clearProfile();
            const source = frame();
            const result = build(source,{constraintBasis:basis(),dropAmbiguous:drop.checked});
            const fixed = result.frame.atoms.reduce((count,atom)=>count+Number(atom.movable?.some(flag=>!flag) ?? false),0);
            const report = describe(source,result)+' · '+fixed+' 个原子保留固定约束'+
                (result.remapped ? ' · '+result.remapped+' 个原子的固定轴已换算' : '')+
                (result.dropped ? ' · 应用后清除 '+result.dropped+' 个无法映射的部分固定约束' : '')+
                (source.atoms.some(atom=>atom.imageFlags || atom.unwrappedPosition) ? ' · 生成的晶胞采用新坐标，清除旧镜像标记' : '');
            previewSource = source;
            if (result.layerHeights) {
                model = result; profile.hidden = false;
                profileText.textContent = '下方真空 '+display(result.lowerGap)+' Å · '+result.planes+
                    ' 层，原子厚度 '+display(result.thickness)+' Å · 上方真空 '+display(result.upperGap)+' Å';
                paintProfile();
            }
            badge(result.frame.atoms.length+' 个原子 · '+(result.planes ? result.planes+' 层' : '×'+Math.abs(result.determinant)));
            message.textContent = report; preview(result.frame,report);
        } catch (error) { message.textContent = error.message; }
    }
    onSubmit(slab,() => run((frame,options) => buildSlab(frame,{...options,indices:miller.map(node=>node.valueAsNumber),
        layers:layers.valueAsNumber,vacuum:vacuum.valueAsNumber,termination:termination.valueAsNumber}),(_,result) =>
        '('+result.indices.join(' ')+') · '+result.frame.atoms.length+' 个原子 · '+result.planes+' 个原子平面 · 原子厚度 '+
        display(result.thickness)+' Å · 真空间隔 '+display(result.gap)+' Å · 组成 '+formula(result.composition)+
        ' · 下表面 '+formula(result.bottom)+' · 上表面 '+formula(result.top)));
    onSubmit(matrix,() => run((frame,options) => matrixSupercell(frame,entry.map(row=>row.map(node=>node.valueAsNumber)),options),
        (source,result) => '行列式 '+result.determinant+' · '+source.atoms.length+' → '+result.frame.atoms.length+' 个原子 · 体积 '+
        display(volume(source.cell))+' → '+display(volume(result.frame.cell))+'（×'+display(volume(result.frame.cell)/volume(source.cell))+'，当前长度单位³）'));
    sync();
    return {panel,update() {
        if (previewSource && previewSource !== frame()) clearProfile();
        if (candidateSource && candidateSource !== frame()) clearCandidates();
        listCandidates.disabled = slabButton.disabled = matrixButton.disabled = !frame()?.cell || !editable();
        guidance.hidden = !frame()?.cell || editable();
    },clearPreview:clearProfile,dispose(){observer?.disconnect();}};
}
