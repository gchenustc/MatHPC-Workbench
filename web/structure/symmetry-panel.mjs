import {canPresentResult} from './panel-controls.mjs';
import {mountOperationPreflight} from './operation-preflight.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {dot, norm} from './visual/bonds.mjs';
import {researchUI} from './research-ui.mjs';

const readable = value => Number(value.toPrecision(6));
export function mountSymmetryPanel({el,button,field,input,choices,onSubmit,help,frame,run,save,onChange}) {
    const panel = el('details','swb-symmetry');
    const title = el('summary','','空间群与标准晶胞');
    help.add(title,'识别当前三维周期结构的空间群，并生成标准常规胞和原胞。调整容差可检查轻微畸变的影响。');
    const form = el('form','swb-toolbar');
    const tolerance = input('number',{min:.00001,max:.2,step:'any',value:'.001',required:true});
    const submit = el('button','swb-primary','识别空间群'); submit.type = 'submit';
    const status = el('p','swb-measure'); status.setAttribute('role','status');
    const show = button('查看标准晶胞',open);
    show.hidden = true;
    form.append(field('识别容差 (Å)',tolerance,'检测相等位置允许的笛卡尔距离误差。容差过大可能把不同结构识别为同一个高对称结构。'),submit,show);
    onSubmit(form,calculate);
    const dialog = el('dialog','swb-result-dialog swb-standard-dialog');
    const head = el('header','swb-toolbar');
    head.append(el('h3','','标准晶胞预览'),button('关闭晶胞预览',() => dialog.close()));
    const {tr,win}=researchUI(dialog.ownerDocument);
    help.add(head.firstElementChild,()=>tr('换用原胞时体积和原子数可能改变。属性核对按所选晶胞显示。',
        'Switching to the primitive cell may change the volume and atom count. Property checks follow the selected cell.'));
    const mode = choices([['conventional','标准常规胞'],['primitive','标准原胞']]);
    mode.addEventListener('change',update);
    const symmetry = el('p','swb-standard-symmetry');
    const group = el('strong');
    const groupDetails = el('span');
    symmetry.append(group,groupDetails);
    const metrics = el('p','swb-measure');
    const stage = el('div','swb-standard-stage');
    const views = new Map();
    for (const [key,name] of [['original','原结构'],['primitive','标准原胞'],['conventional','标准常规胞']]) {
        const tile = el('section','swb-standard-tile'), heading = el('h4','',name);
        const canvas = el('canvas','swb-canvas'); canvas.tabIndex = 0; canvas.setAttribute('aria-label',name+'三维预览');
        const caption = el('p','swb-hint');
        const view = mountViewport(canvas,{onCamera(camera) {
            for (const [other,view] of views) if (other !== key) {
                view.viewport.setCamera({...view.viewport.camera(),orientation:camera.orientation,zoom:camera.zoom});
            }
        }});
        tile.append(heading,canvas,caption); stage.append(tile);
        views.set(key,{tile,viewport:view,caption});
    }
    const transformation = el('pre','swb-standard-matrix');
    const checks = el('ul','swb-standard-checks');
    const warning = el('p','swb-hint');
    const exportWarning=()=>{warning.textContent=tr('导出时只能保留目标格式支持的属性。','Only properties supported by the target format can be exported.');};
    win.addEventListener('rdt-language-change',exportWarning);
    exportWarning();
    const write = button('导出所选晶胞',() => {
        if (!result) return;
        const chosen = result[mode.value];
        const unresolved = chosen.standardization.annotations.filter(row => row.review > 0);
        const notes = unresolved.map(row => row.label+'：'+row.review+' 个目标位点需要重新设置。');
        if (result.reindexed) notes.push('原子编号会按标准晶胞中的顺序重新生成。');
        if (result.withStep) notes.push('标准晶胞只保存结构几何，不沿用轨迹步号。');
        if (notes.length && !dialog.ownerDocument.defaultView.confirm(notes.join('\n')+'\n\n导出标准晶胞？')) return;
        dialog.close(); save?.(chosen,'standard-'+mode.value);
    },'swb-primary');
    dialog.append(head,symmetry,field('预览晶胞',mode),metrics,stage,transformation,checks,warning,write);
    const checksBefore=mountOperationPreflight({doc:panel.ownerDocument,frame,owner:panel,options:()=>({target:'standard'})});
    panel.append(title,checksBefore.panel,form,status,dialog);
    let result,original,resolvedTolerance,disposed=false;
    const isCurrent=()=>Boolean(result && original===frame() && tolerance.valueAsNumber===resolvedTolerance);
    tolerance.addEventListener('input',()=>{
        show.hidden=!isCurrent();
        onChange?.();
    });
    function open() {
        if (!isCurrent() || dialog.open) return;
        group.textContent = '空间群 '+spaceGroupName();
        groupDetails.textContent = symmetryDetails();
        dialog.showModal();
        for (const [key,entry] of views) {
            const frame = key === 'original' ? original : result[key];
            const volume = key === 'original' ? result.original.volume : frame.standardization.volume;
            entry.viewport.update(frame,-1,[],{renderMode:'atoms',projection:'orthographic',interactive:false,angstrom:true,size:.74});
            entry.viewport.fit();
            entry.caption.textContent = frame.atoms.length+' 个原子 · '+readable(volume)+' Å³';
        }
        update();
    }
    function update() {
        const standardized = result?.[mode.value];
        if (!standardized) return;
        const lengths = standardized.cell.map(norm);
        const angles = [[1,2],[2,0],[0,1]].map(([i,j]) => Math.acos(Math.max(-1,Math.min(1,dot(standardized.cell[i],standardized.cell[j])/(lengths[i]*lengths[j]))))*180/Math.PI);
        const {linear,originShift,volume,mapped,annotations} = standardized.standardization;
        metrics.textContent = standardized.atoms.length+' 个原子 · a, b, c = '+lengths.map(readable).join(', ')+' Å · α, β, γ = '+
            angles.map(readable).join(', ')+'° · 原子数 '+result.original.atoms+' → '+standardized.atoms.length+
            ' · 体积 '+readable(result.original.volume)+' → '+readable(volume)+' Å³';
        const rows = [0,1,2].map(i => linear.map(column => readable(column[i])).join('    '));
        transformation.textContent = '晶格基变换矩阵（按行显示）\n'+rows.join('\n')+
            '\n输入分数坐标原点平移  '+originShift.map(readable).join('    ');
        checks.replaceChildren(el('li','','源原子位点映射 '+mapped+' / '+result.original.atoms),
            ...annotations.map(row => el('li','',row.label+' · 源结构 '+row.source+' 个 · 可映射 '+row.preserved+
                ' 个目标位点'+(row.review ? ' · '+row.review+' 个目标位点需重新设置' : ''))));
        if (result.reindexed) checks.append(el('li','','原子 ID · 导出时按标准晶胞重新编号'));
        if (result.withStep) checks.append(el('li','','原始步号 · 请以源轨迹记录为准'));
        for (const [key,entry] of views) entry.tile.classList.toggle('is-selected',key === mode.value);
    }
    function spaceGroupName() { return result.symbol+'（第 '+result.number+' 号）'; }
    function symmetryDetails() {
        return result.pearson+' · '+result.operations+' 个对称操作 · '+result.orbits+' 个不等价位点 · 识别容差 '+result.tolerance+' Å';
    }
    async function calculate() {
        const source = frame();
        if (!source || !run) { status.textContent = '请先读取结构。'; return; }
        const requested=tolerance.valueAsNumber;
        submit.disabled=true;show.hidden=true;result=null;status.textContent='正在识别空间群…';
        onChange?.();
        try {
            const analyzed=await run(source,requested);
            if (disposed) return;
            if (source!==frame() || requested!==tolerance.valueAsNumber) {
                status.textContent='结构或容差已改变，请重新识别空间群。';return;
            }
            result=analyzed;resolvedTolerance=requested;
            original = source;
            status.textContent = spaceGroupName()+' · '+symmetryDetails();
            show.hidden = false;
            if (canPresentResult(show)) open();
        } catch (error) { if (!disposed) status.textContent = error.message || String(error); }
        finally {submit.disabled=false;if (!disposed) onChange?.();}
    }
    return {panel,update:checksBefore.update,settingsFields:{tolerance},orbitsFor(current){
        return current===original && isCurrent() && result.siteOrbits?.length===current.atoms.length ? result.siteOrbits : undefined;
    },dispose(){
        disposed = true;checksBefore.dispose();
        win.removeEventListener('rdt-language-change',exportWarning);
        if (dialog.open) dialog.close();
        for (const entry of views.values()) entry.viewport.dispose();
    }};
}
