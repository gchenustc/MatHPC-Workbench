import {buildSlab,matrixSupercell,slabCandidateProfile,slabCutPlane,slabPlaneFamily} from './surface-builder.mjs';
import {advancedControls,cardStatus} from './panel-controls.mjs';
import {dot,cross,norm} from './visual/bonds.mjs';
import {researchUI} from './research-ui.mjs';
import {compareTerminations} from './surface-compare.mjs';

const display = number => Number(number.toPrecision(6));
const formula = parts => parts.map(([element,count])=>element+' '+count).join(', ');
const volume = cell => Math.abs(dot(cell[0],cross(cell[1],cell[2])));

export function mountSurfacePanel({doc,el,button,input,field,choices,onSubmit,help,frame,editable,basis,preview,invalidate,redrawCut,onCampaign,reservedIds=()=>[]}) {
    const win = doc.defaultView;
    const panel = el('details','swb-surface-builder');
    const title = el('summary','','晶面建模与矩阵超胞');
    const badge = cardStatus(title,el);
    const {tr}=researchUI(doc);
    help.add(title,()=>tr('从周期晶胞切出可导出的 slab，或用整数矩阵创建非对角超胞。所有修改先预览，再应用到工作副本。',
        'Cut a slab from a periodic cell or use an integer matrix to create a non-diagonal supercell. Preview changes before applying them to the working copy.'));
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
    const vacuumSide = choices([['split','两侧平分'],['upper','仅上方（+c）'],['lower','仅下方（−c）']]);
    const termination = input('number',{min:0,max:.999999999999,step:'any',required:true,value:'0'});
    const cut = el('section','swb-slab-stage');
    const cutValues = el('div','swb-toolbar');
    cutValues.append(...miller.map((node,i)=>field('切面 '+'hkl'[i],node)),
        field('切面偏移（0–1）',termination,'沿晶面法向移动切面。偏移 0.25 表示移动四分之一个晶面周期。'));
    const cutActions = el('div','swb-toolbar');
    const recommend = button('推荐层间位置',recommendCut);
    const showCut = button('在原晶胞上预览切面',()=>{
        if (cutEnabled) {setCutEnabled(false);return;}
        setCutEnabled(true);
    });
    showCut.setAttribute('aria-pressed','false');
    const cutStatus=el('p','swb-hint');cutStatus.setAttribute('role','status');
    let comparison;
    const compare=button('比较终止面',()=>{
        if (comparison?.open || !slab.reportValidity() || !findCandidates()) return;
        const source=frame();
        const config={indices:indices(),layers:layers.valueAsNumber,vacuum:vacuum.valueAsNumber,vacuumSide:vacuumSide.value};
        const selected=options.find(o=>Math.abs(o.offset-termination.valueAsNumber)<1e-10);
        comparison=compareTerminations(panel,family,config,selected ?? recommended,option=>{
            if (source===frame() && editable() && options.includes(option)) chooseCut(option);
        });
        comparison.addEventListener('close',event=>{
            if (comparison===event.currentTarget) comparison=undefined;
        },{once:true});
    },'swb-compare-terminations');
    cutActions.append(recommend,showCut,compare);
    const slabSettings = el('section','swb-slab-stage');
    const slabValues = el('div','swb-toolbar');
    slabValues.append(
        field('重复层数（晶面周期）',layers,'按最简米勒指数的晶面周期复制。实际原子层数会在预览中单独显示。'),
        field('总真空厚度 (Å)',vacuum,'指两侧相加后的厚度。填零时沿用切出晶胞的法向厚度。'),
        field('真空层位置',vacuumSide,'上方和下方分别对应生成晶胞法向的 +c 和 −c 方向。'));
    const slabButton = el('button','swb-primary','预览 slab'); slabButton.type = 'submit';
    slabSettings.append(el('h4','','薄片与真空层'),slabValues,slabButton);
    const candidates = el('details','swb-slab-candidates');
    const candidateList = el('div','swb-slab-option-list');
    const candidateHint = el('p','swb-hint');
    const previous = button('上一组终止层',()=>showCandidates(page-1));
    const next = button('下一组终止层',()=>showCandidates(page+1));
    const pager = el('div','swb-toolbar'); pager.append(previous,next,candidateHint);
    pager.hidden = true;
    const candidateTitle = el('summary','','候选终止层');
    help.add(candidateTitle,'每个候选位于相邻原子层之间。点击一项，把偏移填入上方，并在原晶胞标出切面。');
    candidates.append(candidateTitle,pager,candidateList);
    candidates.addEventListener('toggle',()=>{if (candidates.open) findCandidates();});
    cut.append(el('h4','','切割位置'),cutValues,cutActions,cutStatus,candidates);
    if(onCampaign)cut.append(button('终止层批量计算',()=>{
        if(!slab.reportValidity() || !findCandidates())return;
        const source=frame(),offsets=options.map(o=>o.offset);
        const config={indices:indices(),layers:layers.valueAsNumber,vacuum:vacuum.valueAsNumber,vacuumSide:vacuumSide.value,
            constraintBasis:basis(),dropAmbiguous:drop.checked,reservedIds:reservedIds()};
        onCampaign({kind:'slab',count:offsets.length,basis:config.constraintBasis,variant:i=>{
            const candidate=buildSlab(source,{...config,termination:offsets[i]});
            return {frame:candidate.frame,lost:candidate.dropped,
                label:'('+config.indices.join(' ')+') · Δ '+display(offsets[i])+' · '+config.layers+' × d'};
        }});
    }));
    slab.append(cut,slabSettings);
    const profile = el('section','swb-slab-profile'); profile.hidden = true;
    const stage = el('canvas'); stage.setAttribute('aria-label','切面两侧的原子层、层间距和真空分布');
    const profileText = el('p','swb-hint');
    const profileGap=el('p','swb-hint'),profileFaces=el('p','swb-hint');
    const profileLock=input('checkbox',{checked:true});
    const profileHead=el('div','swb-toolbar');
    const profileTitle=el('strong','','沿表面法向的侧视');
    help.add(profileTitle,'上排虚线标出切面，下排浅蓝区域是真空。');
    profileHead.append(profileTitle,field('锁定侧视比例',profileLock));
    profile.append(profileHead,stage,profileGap,profileText,profileFaces);
    cut.after(profile);
    const matrix = el('form','swb-form');
    const entry = ['a','b','c'].map((_,i) => [0,1,2].map(j => input('number',{
        min:-10000,max:10000,step:1,required:true,value:String(Number(i===j))
    })));
    const grid = el('div','swb-matrix-input');
    for (const [i,row] of entry.entries()) grid.append(...row.map((node,j)=>field('abc'[i]+'′ 中的 '+'abc'[j],node)));
    const matrixButton = el('button','swb-primary','预览矩阵超胞'); matrixButton.type = 'submit';
    const matrixTitle = el('strong','','整数矩阵超胞');
    help.add(matrixTitle,()=>tr('每行是新基矢在原晶格 a、b、c 中的整数系数。行列式的绝对值等于原晶胞的复制倍数。',
        'Each row gives the integer coefficients of a new lattice vector in the original a, b, c basis. The absolute determinant is the number of original cells.'));
    matrix.append(matrixTitle,grid,matrixButton);
    const message = el('p','swb-measure'); message.setAttribute('role','status');
    const guidance = el('p','swb-hint','请先在编辑区复制当前轨迹帧，再预览晶面或矩阵变换。');
    guidance.hidden = true;
    panel.append(title,guidance,cases,slab,matrix,advancedControls(el,constraintOption),message);
    let previewSource,candidateSource,cutSource,cutPolygon,cutEnabled=false,recommended,model,family,planned,options=[],page=0;
    const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(paintProfile) : null;
    observer?.observe(stage);
    panel.addEventListener('toggle',paintProfile);
    profileLock.addEventListener('change',paintProfile);
    mode.addEventListener('change',sync);
    for (const control of [mode,drop,layers,vacuum,vacuumSide,termination,...miller,...entry.flat()]) control.addEventListener('input',() => {
        invalidate?.(); clearProfile();
        if (control === mode || miller.includes(control)) {
            clearCandidates(); candidates.open=false;
        }
        if (control===mode && cutEnabled) setCutEnabled(false);
        if (miller.includes(control) || control===termination) {
            if (options.length) markCandidate();
            if (cutEnabled) updateCut();
        }
        sync();
        refreshProfile();
    });
    function sync() {
        slab.hidden = mode.value !== 'slab'; matrix.hidden = !slab.hidden;
        vacuumSide.disabled = !(vacuum.valueAsNumber>0);
    }
    function clearProfile() {
        model = previewSource = undefined; profile.hidden = true; message.textContent = ''; badge('');
    }
    function clearCandidates() {
        comparison?.close();
        options=[];candidateSource=recommended=family=undefined;candidateList.replaceChildren();
        pager.hidden = true;
    }
    function indices() {return miller.map(node=>node.valueAsNumber);}
    function planeFamily() {
        if (candidateSource!==frame() || !family) {
            family=slabPlaneFamily(frame(),indices());candidateSource=frame();
        }
        return family;
    }
    function findCandidates() {
        if (!editable()) return;
        try {
            if (candidateSource!==frame() || !options.length) {
                options=planeFamily().options;
                if (!options.length) throw Error('当前结构没有可用于定位切面的原子层。');
                recommended = options.reduce((best,option)=>option.gap>best.gap+1e-10 ? option : best);
                showCandidates(0);
            }
            return recommended;
        } catch (error) { clearCandidates(); message.textContent = error.message; }
    }
    function recommendCut() {
        const option=findCandidates();
        if (option) chooseCut(option);
    }
    function setCutEnabled(enabled) {
        cutEnabled=enabled;
        showCut.setAttribute('aria-pressed',String(enabled));
        showCut.textContent=enabled ? '隐藏切面标记' : '在原晶胞上预览切面';
        updateCut(enabled);
        refreshProfile();
    }
    function updateCut(open=false) {
        cutSource=cutPolygon=undefined;
        cutStatus.textContent='';
        if (cutEnabled) {
            cutSource=frame();
            try {
                const section=slabCutPlane(frame(),indices(),termination.valueAsNumber);
                cutPolygon=section.polygon;
                const option=options.find(item=>Math.abs(termination.valueAsNumber-item.offset)<1e-10);
                cutStatus.textContent=option
                    ? '切面偏移 '+display(option.offset)+' · 层间距 '+display(option.gap)+' Å · 下表面 '+formula(option.bottom)+' · 上表面 '+formula(option.top)
                    : '已在原晶胞标出当前切面。';
            } catch (error) {cutStatus.textContent=error.message;}
        }
        redrawCut(open);
    }
    function chooseCut(option) {
        invalidate?.();clearProfile();
        termination.value=String(Math.min(+termination.max,Number(option.offset.toPrecision(12))));
        markCandidate();setCutEnabled(true);
    }
    function markCandidate() {
        for (const row of candidateList.children) row.setAttribute('aria-pressed',String(Math.abs(termination.valueAsNumber-Number(row.dataset.offset))<1e-10));
    }
    function showCandidates(index) {
        page = index;
        const first = page*6, last = Math.min(first+6,options.length);
        pager.hidden = !options.length;
        previous.hidden = next.hidden = options.length <= 6;
        previous.disabled = first === 0; next.disabled = last >= options.length;
        candidateHint.textContent = (first+1)+'–'+last+' / '+options.length+' 个候选';
        candidateList.replaceChildren(...options.slice(first,last).map(option=>{
            const choose = button('',()=>chooseCut(option));
            choose.dataset.offset=String(option.offset);
            choose.append(el('strong','','偏移 '+display(option.offset)+' · 层间距 '+display(option.gap)+' Å'),
                el('span','','下表面 '+formula(option.bottom)+' · 上表面 '+formula(option.top)));
            if (option===recommended) choose.append(el('span','swb-slab-recommended','层间距最宽'));
            return choose;
        }));
        markCandidate();
    }
    function paintProfile() {
        if (!planned || !stage.clientWidth) return;
        const result=model ?? planned;
        const w = stage.clientWidth, h = stage.clientHeight, ratio = Math.min(2,win.devicePixelRatio || 1);
        stage.width = Math.round(w*ratio); stage.height = Math.round(h*ratio);
        const ctx = stage.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio,ratio);
        const style = win.getComputedStyle(stage), color = style.getPropertyValue('--ink').trim() || '#243147';
        const focus = style.getPropertyValue('--swb-focus').trim() || '#3471c4';
        const lowColor='#bd7146',highColor='#418abe',width=Math.max(1,w-16);
        const reference=distance=>8+width*(.5+distance/(2*planned.spacing));
        const top=8,middle=Math.round(h*.44),bottom=h-7;
        const line=(x,y,end,stroke)=>{ctx.strokeStyle=stroke;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,end);ctx.stroke();};
        const left=reference(planned.before),right=reference(planned.after);
        ctx.fillStyle='#f4ab4840';ctx.fillRect(left,top,Math.max(1,right-left),middle-top);
        ctx.globalAlpha=.34;
        const columns=new Set();
        for (const height of planned.reference) for (const offset of [0,-planned.spacing]) columns.add(Math.round(reference(height+offset)));
        for (const at of columns) line(at,top,middle,color);
        ctx.globalAlpha=1;
        for (const [at,stroke] of [[left,highColor],[right,lowColor]]) {ctx.lineWidth=2;line(at,top,middle,stroke);}
        ctx.setLineDash([3,3]);line(reference(0),top-2,middle+3,focus);ctx.setLineDash([]);
        const span=profileLock.checked ? Math.max(result.height,planned.span) : result.height;
        const x=distance=>8+width*distance/span;
        const lower=x(result.lowerGap),upper=x(result.height-result.upperGap),base=middle+12;
        ctx.fillStyle='#78bdf440';ctx.fillRect(x(0),base,x(result.height)-x(0),Math.max(3,bottom-base));
        ctx.fillStyle='#938b7b45';ctx.fillRect(lower,base,Math.max(1,upper-lower),Math.max(3,bottom-base));
        for (const at of new Set(result.layerHeights.map(height=>Math.round(x(height))))) {
            ctx.globalAlpha=.52;ctx.lineWidth=1;line(at,base,bottom,focus);
        }
        ctx.globalAlpha=1;ctx.lineWidth=2;line(lower,base-4,bottom,lowColor);line(upper,base-4,bottom,highColor);
    }
    function refreshProfile() {
        planned=undefined;
        if (mode.value!=='slab' || !cutEnabled && !model) {profile.hidden=true;return;}
        try {
            planned=slabCandidateProfile(planeFamily(),{layers:layers.valueAsNumber,
                vacuum:vacuum.valueAsNumber,vacuumSide:vacuumSide.value,termination:termination.valueAsNumber});
            const result=model ?? planned;
            profileGap.textContent='切面两侧层间距 '+display(planned.gap)+' Å';
            profileText.textContent='下方真空 '+display(result.lowerGap)+' Å · '+result.planes+
                ' 层，原子厚度 '+display(result.thickness)+' Å · 上方真空 '+display(result.upperGap)+' Å';
            profileFaces.textContent='下表面 '+formula(result.bottom)+' · 上表面 '+formula(result.top);
            profile.hidden=false;paintProfile();
        } catch {profile.hidden=true;}
    }
    function run(build,describe) {
        if (!editable()) { message.textContent = '请先在编辑栏复制当前轨迹帧。'; return; }
        try {
            clearProfile();
            const source = frame();
            const result = build(source,{constraintBasis:basis(),dropAmbiguous:drop.checked,reservedIds:reservedIds()});
            const fixed = result.frame.atoms.reduce((count,atom)=>count+Number(atom.movable?.some(flag=>!flag) ?? false),0);
            const report = describe(source,result)+' · '+fixed+' 个原子保留固定约束'+
                (result.remapped ? ' · '+result.remapped+' 个原子的固定轴已换算' : '')+
                (result.dropped ? ' · 应用后清除 '+result.dropped+' 个无法映射的部分固定约束' : '')+
                (source.atoms.some(atom=>atom.imageFlags || atom.unwrappedPosition) ? ' · 生成的晶胞采用新坐标，清除旧镜像标记' : '');
            previewSource = source;
            if (result.layerHeights) {
                model=result;refreshProfile();
            }
            badge(result.frame.atoms.length+' 个原子 · '+(result.planes ? result.planes+' 层' : '×'+Math.abs(result.determinant)));
            message.textContent = report;
            preview(result.frame,report,result.layerHeights
                ? {kind:'slab',hkl:result.indices.join(' '),planes:result.planes}
                : {kind:'matrix',determinant:result.determinant});
        } catch (error) { message.textContent = error.message; }
    }
    onSubmit(slab,() => {
        if (cutEnabled) setCutEnabled(false);
        run((frame,options) => buildSlab(frame,{...options,indices:indices(),
        layers:layers.valueAsNumber,vacuum:vacuum.valueAsNumber,vacuumSide:vacuumSide.value,termination:termination.valueAsNumber}),(_,result) =>
        '('+result.indices.join(' ')+') · '+result.frame.atoms.length+' 个原子 · '+result.planes+' 个原子平面 · 原子厚度 '+
        display(result.thickness)+' Å · 真空间隔 '+display(result.gap)+' Å · 组成 '+formula(result.composition)+
        ' · 下表面 '+formula(result.bottom)+' · 上表面 '+formula(result.top));
    });
    onSubmit(matrix,() => run((frame,options) => matrixSupercell(frame,entry.map(row=>row.map(node=>node.valueAsNumber)),options),
        (source,result) => '行列式 '+result.determinant+' · '+source.atoms.length+' → '+result.frame.atoms.length+' 个原子 · 体积 '+
        display(volume(source.cell))+' → '+display(volume(result.frame.cell))+'（×'+display(volume(result.frame.cell)/volume(source.cell))+'，当前长度单位³）'));
    sync();
    return {panel,cutFor(source) {return cutSource===source ? cutPolygon : undefined;},update() {
        if (previewSource && previewSource !== frame()) clearProfile();
        if (candidateSource && candidateSource !== frame()) {clearCandidates();candidates.open=false;}
        if (cutSource && cutSource!==frame()) {
            cutSource=cutPolygon=undefined;cutEnabled=false;
            showCut.setAttribute('aria-pressed','false');showCut.textContent='在原晶胞上预览切面';cutStatus.textContent='';
            refreshProfile();
        }
        compare.disabled=recommend.disabled=showCut.disabled=slabButton.disabled=matrixButton.disabled=!frame()?.cell || !editable();
        guidance.hidden = !frame()?.cell || editable();
    },clearPreview:clearProfile,dispose(){comparison?.close();observer?.disconnect();}};
}
