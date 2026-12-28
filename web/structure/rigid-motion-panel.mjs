import {previewRigid} from './rigid-motion.mjs';
import {researchUI} from './research-ui.mjs';

const fmt=n=>String(Number(n.toPrecision(7)));
const vectorText=v=>'('+v.map(fmt).join(', ')+')';
const axes=['x','y','z'];
const errors={
    selection:['先选中要一起移动的主原子。','Select primary atoms to move together.'],
    mixed:['请先取消镜像、键或待恢复对象的选择。不会将镜像映射到主原子。','Deselect replicas, bonds and hidden restoration targets. Replicas are not mapped to primary atoms.'],
    angle:['请输入有限的旋转角度。','Enter a finite rotation angle.'],
    distance:['请输入有限且非零的移动距离。','Enter a finite, non-zero distance.'],
    axis:['轴的两点须不同，且相距至少 10⁻¹²。','Choose distinct axis points at least 10⁻¹² units apart.'],
    cell:['当前结构没有可用晶胞，不能沿 a、b 或 c 移动。','This structure has no usable cell for moving along a, b or c.'],
    ordinal:['请填写当前帧内有效的原子总序号，从 1 开始。','Enter valid overall atom numbers in this frame, starting at 1.'],
    unchanged:['坐标没有变化。请检查位移、距离、角度和旋转轴。','No coordinates changed. Check displacement, distance, angle and axis.'],
    vector:['请检查坐标或位移的三个分量。','Check all three coordinate or displacement values.'],
    precision:['数值过大，无法保留组内距离。请减小位移或调整转轴。','These values cannot preserve group distances. Reduce displacement or adjust the axis.'],
    cutoff:['近接阈值必须是正数。','The contact threshold must be positive.'],
    geometry:['无法核验晶胞或坐标，请检查输入。工作副本未改变。','Cannot verify cell or coordinates. Check the inputs. The copy is unchanged.']
};

export function mountRigidMotionPanel({doc,el,input,field,button,choices,frame,editable,copy,units,
    selection,reviewing,busy,invalidate,decision,preview}) {
    const {tr,win}=researchUI(doc);
    const panel=el('details','swb-rigid swb-surface-builder');
    panel.dataset.rdtVerbatim='';
    const labels=[];
    function local(node,zh,en) {
        const refresh=()=>{node.textContent=tr(zh,en);};
        labels.push(refresh);refresh();return node;
    }
    function caption(node,zh,en) {
        const wrapper=field(tr(zh,en),node);
        local(wrapper.firstElementChild,zh,en);
        return wrapper;
    }
    const row=(...nodes)=>{const r=el('div','swb-toolbar');r.append(...nodes);return r;};
    const hint=(zh,en)=>local(el('p','swb-hint'),zh,en);
    function options(name,values) {
        const node=choices(values);
        node.name='rigid'+name;
        values.forEach(([,zh,en],i)=>local(node.options[i],zh,en));
        return node;
    }
    const number=(key,value,step='any')=>input('number',{name:'rigid'+key,value,step,required:true});
    const triple=(key,z=0)=>axes.map((axis,i)=>number(key+axis,i===2?z:0));
    const vectorRow=(nodes,label)=>row(...nodes.map((node,i)=>{
        const name=label+axes[i].toUpperCase();
        return field(name,node);
    }));
    const mode=options('Mode',[['translate','坐标分量平移','Component translation'],['directional','沿方向移动','Move along direction'],['rotate','绕轴旋转','Rotate about axis']]);
    const axis=options('Axis',[['atoms','两个原子 A → B','Atoms A → B'],['points','两点 P → Q','Points P → Q'],
        ...['X','Y','Z'].map(key=>[key,'过 P 的 +'+key+' 轴','+'+key+' through P'])]);
    const directionKind=options('DirectionKind',[
        ['xyz','笛卡尔 X / Y / Z','Cartesian X / Y / Z'],['abc','晶胞 a / b / c','Cell a / b / c'],
        ['vector','自定义笛卡尔向量','Custom Cartesian vector'],['atoms','原子 A → B','Atoms A → B']]);
    const directionAxis=options('DirectionAxis',[['X','X','X'],['Y','Y','Y'],['Z','Z','Z']]);
    const cellAxis=options('CellAxis',[['A','a','a'],['B','b','b'],['C','c','c']]);
    const d=triple('D'), p=triple('P'), q=triple('Q',1);
    const directionVector=triple('DirectionVector',1);
    const a=number('A',1,1), b=number('B',2,1), angle=number('Angle',90), cutoff=number('Cutoff',0.7);
    const distance=number('Distance',1);
    a.min=b.min='1';
    const deltaRow=vectorRow(d,'Δ'), pointP=vectorRow(p,'P'), pointQ=vectorRow(q,'Q');
    const rotation=row(caption(axis,'转轴','Axis'),caption(angle,'右手角度 (°)','Right-hand angle (°)'));
    const byNumber=row(caption(a,'A 总序号','A · number'),caption(b,'B 总序号','B · number'));
    const directionAxisRow=row(caption(directionAxis,'方向','Direction'));
    const cellAxisRow=row(caption(cellAxis,'方向','Direction'));
    const directionVectorRow=vectorRow(directionVector,'Vector ');
    const distanceField=caption(distance,'有符号距离','Signed distance');
    const distanceLabel=distanceField.firstElementChild;
    labels.push(()=>{distanceLabel.textContent=tr('有符号距离','Signed distance')+' ('+units()+')';});
    const directed=row(caption(directionKind,'方向来源','Direction source'),directionAxisRow,cellAxisRow,
        directionVectorRow,distanceField);
    const status=el('p','swb-hint'), report=el('div','swb-rigid-report');
    report.setAttribute('role','status');
    const makeCopy=local(button('',copy),'复制此帧以编辑','Copy frame to edit');
    const run=local(button('',begin,'swb-primary'),'预览刚体变换','Preview rigid motion');
    run.dataset.action='rigid-preview';
    const fixed=input('checkbox',{name:'rigidFixed'}), risk=input('checkbox',{name:'rigidRisk'});
    const fixedGate=caption(fixed,'允许移动受约束的原子，保留原约束','Allow constrained atoms to move; retain their constraint flags');
    const riskGate=caption(risk,'已复核近接和周期边界风险','I have reviewed contact and periodic-boundary risks');
    panel.append(local(el('summary'),'选区刚体','Rigid selection'),status,makeCopy,
        hint('仅移动工作副本中选中的主原子。使用已存的笛卡尔坐标，不跨周期边界展开，也不自动回卷。跨界分子请先确认组内形状。显示镜像随主原子更新。',
             'Only selected primary atoms in the working copy move. Stored Cartesian coordinates are used without unfolding across periodic boundaries or wrapping. Check split groups first. Replicas follow their primary atoms.'),
        row(caption(mode,'变换方式','Motion')),deltaRow,directed,rotation,byNumber,pointP,pointQ,
        row(caption(cutoff,'近接阈值（小于）','Contact threshold (<)'),run),report,fixedGate,riskGate);
    let review=null, error='';
    function params() {
        const value=node=>node.valueAsNumber, read=nodes=>nodes.map(value);
        return {mode:mode.value,axis:axis.value,delta:read(d),p:read(p),q:read(q),a:value(a),b:value(b),
            directionKind:directionKind.value,directionAxis:directionKind.value==='abc'?cellAxis.value:directionAxis.value,
            directionVector:read(directionVector),directionA:value(a),directionB:value(b),distance:value(distance),
            angle:value(angle),cutoff:value(cutoff)};
    }
    const mixed=s=>s.mirrors || s.bonds || s.restoring;
    function canApply() {
        if (!review || !reviewing() || !editable() || frame()!==review.base ||
            JSON.stringify(params())!==review.key) return false;
        const {plan}=review,s=selection();
        if (mixed(s) || s.indices.length!==plan.indices.length ||
            (plan.needsFixed&&!fixed.checked) || (plan.needsRisk&&!risk.checked)) return false;
        const selected=new Set(s.indices);
        return plan.indices.every(i=>selected.has(i));
    }
    function begin() {
        if (busy() || !editable()) return;
        invalidate();
        const base=frame(), s=selection(), options=params();
        error='';fixed.checked=risk.checked=false;
        let plan;
        try {
            if (mixed(s)) throw Error('mixed');
            plan=previewRigid(base,s.indices,options);
        } catch (e) {
            error=Object.hasOwn(errors,e.message) ? e.message : 'geometry';
            update();return;
        }
        review={base,key:JSON.stringify(options),plan,options};
        renderReport();
        const operation=options.mode==='rotate' ? tr('选区刚体旋转','Rigid rotation')+' '+options.angle+'°'
            : tr('选区刚体平移','Rigid translation')+' '+vectorText(plan.delta??options.delta);
        preview(plan,operation+' · '+tr('移动原子：','Atoms moved: ')+plan.moved.length);
    }
    function renderReport() {
        report.replaceChildren();
        if (!review) return;
        const {plan,options}=review,{contacts,indices,moved,fixed,outside,start,unit,delta,split,uncertain}=plan;
        const id=i=>'#'+(i+1)+(plan.frame.atoms[i].id==null?'':' (ID '+plan.frame.atoms[i].id+')');
        const line=(zh,en)=>report.append(el('p','swb-hint',tr(zh,en)));
        const list=(zh,en,items)=>{
            const node=el('p','swb-hint',tr(zh,en)+' ('+items.length+'): '+items.map(id).join(', '));
            node.style.cssText='max-height:7em;overflow:auto;overflow-wrap:anywhere';
            report.append(node);
        };
        list('已选','Selected',indices);
        if (moved.length!==indices.length) list('实际移动','Moved',moved);
        if (options.mode==='rotate') {
            const desc=vectorText(start)+' + t·'+vectorText(unit)+' · '+options.angle+'°';
            line('转轴与角度：'+desc,'Axis and angle: '+desc);
        } else if (options.mode==='directional') {
            line('单位方向：'+vectorText(unit)+' · 实际位移：'+vectorText(delta),
                'Unit direction: '+vectorText(unit)+' · Actual displacement: '+vectorText(delta));
        } else line('位移：'+vectorText(options.delta),'Displacement: '+vectorText(options.delta));
        if (fixed.length) list('将移动的受约束原子','Constrained atoms to move',fixed);
        if (outside.length) list('变换后位于周期边界外，未回卷','Outside periodic bounds after motion; not wrapped',outside);
        if (split) line('选区在周期方向跨度超过半个晶胞，可能跨界。不会自动展开。','Selection spans over half a cell along a periodic axis and may be split. No unfolding.');
        if (uncertain) line('周期性未完全确认，只检查已知的周期方向。','Periodicity is uncertain. Only confirmed periodic directions are checked.');
        const mask=plan.pbc.map((yes,i)=>yes?'abc'[i]:'–').join('');
        const summary=mask+' · < '+plan.cutoff+' '+units()+' · '+(contacts.complete?'':'≥ ')+contacts.count;
        line('涉及移动原子的近接对（周期方向 · 阈值 · 对数）：'+summary,'Contacts involving moved atoms (periodic axes · threshold · pairs): '+summary);
        for (const c of contacts.contacts) {
            const info=c.indices.map(id).join(' ↔ ')+' · '+fmt(c.distance)+' '+units()+' · '+vectorText(c.shift);
            line('距离与镜像位移：'+info,'Distance and image shift: '+info);
        }
        if (contacts.self) line('自身周期镜像过近：'+fmt(contacts.self.distance),'Close periodic self-image: '+fmt(contacts.self.distance));
        if (!contacts.complete) line('近接检查未完成，不能排除其他冲突。','Contact check incomplete. Further clashes cannot be ruled out.');
    }
    function update() {
        if (!reviewing() && review) {
            review=null;fixed.checked=risk.checked=false;report.replaceChildren();
        }
        const rotating=mode.value==='rotate';
        const directional=mode.value==='directional',kind=directionKind.value;
        deltaRow.hidden=rotating||directional;directed.hidden=!directional;
        directionAxisRow.hidden=kind!=='xyz';cellAxisRow.hidden=kind!=='abc';
        directionVectorRow.hidden=kind!=='vector';
        cellAxis.disabled=kind==='abc'&&!Array.isArray(frame()?.cell);
        rotation.hidden=!rotating;byNumber.hidden=!(rotating&&axis.value==='atoms'||directional&&kind==='atoms');
        pointP.hidden=!rotating || axis.value==='atoms';pointQ.hidden=!rotating || axis.value!=='points';
        const s=selection();
        status.textContent=(mixed(s)?tr(...errors.mixed):tr('已选主原子：','Primary atoms selected: ')+s.indices.length)
            +(frame()?' · '+units():'');
        makeCopy.hidden=editable(); makeCopy.disabled=busy() || !frame();
        run.disabled=busy() || !editable();
        if (error) report.textContent=tr(...errors[error]);
        report.hidden=!review && !error;
        fixedGate.hidden=!review?.plan.needsFixed;
        riskGate.hidden=!review?.plan.needsRisk;
    }
    function changed({target}) {
        if (target===fixed || target===risk) {decision();return;}
        error='';invalidate();update();
    }
    panel.addEventListener('input',changed);
    panel.addEventListener('change',changed);
    panel.addEventListener('toggle',update);
    function translate() {
        labels.forEach(f=>f());
        renderReport();update();
    }
    win.addEventListener('rdt-language-change',translate);
    return {panel,update,canApply,dispose:()=>win.removeEventListener('rdt-language-change',translate)};
}
