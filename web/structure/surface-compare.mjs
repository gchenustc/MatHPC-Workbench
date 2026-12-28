import {researchUI,prettyNumber} from './research-ui.mjs';
import {slabCandidateProfile} from './surface-builder.mjs';
import {materialOptions} from './visual/materials.mjs';

// A dialog owns its controls and canvases. Nothing here participates in the
// workbench's form/session serialization, camera controls or undo stack.
function comparison(owner,title,description,kind) {
    const ui=researchUI(owner.ownerDocument);
    const {panel,main}=ui.dialog('swb-pair-view',title,description,owner.closest('.swb') ?? owner.ownerDocument.body);
    panel.dataset.compare=kind;
    const columns=ui.el('div','swb-pair-columns');
    main.append(columns);
    function column(id) {
        const card=ui.el('section','rs-card');
        card.dataset.side=id;
        columns.append(card);
        return card;
    }
    return {panel,main,column};
}

export function drawFinish(view,canvas,material) {
    // publicationView() captured the camera once. Keep all other scene
    // settings (including masks, projection, representation and selection).
    const scale=Math.min(1080/view.w,800/view.h,2);
    canvas.width=Math.max(1,Math.round(view.w*scale));
    canvas.height=Math.max(1,Math.round(view.h*scale));
    const settings={...view.settings,lighting:{...view.settings.lighting,material}};
    view.draw(canvas,{settings,contain:true});
}

export function compareFinishes(owner,view,apply) {
    const {tr,el,select,field,btn,text}=researchUI(owner.ownerDocument);
    const {panel,main,column}=comparison(owner,tr('同视角比较材质','Compare finishes in this view'),
        tr('相同的结构、视角和表示方式','One structure, camera and representation'),'finish');
    const material=view.settings.lighting.material;
    const items=materialOptions.map(([key,label])=>[key,text(label)]);
    for (const [id,initial] of [['A',material],['B',material==='metal'?'flat':'metal']]) {
        const card=column(id);
        const pick=select('finish-'+id,items,initial);
        const canvas=el('canvas');
        const error=el('p','rs-problem');
        const use=btn(tr('使用此材质','Use this finish'),'use-'+id,()=>{
            panel.close();
            if (pick.value!==material) apply(pick.value);
        });
        card.append(field(id+' · '+tr('表面材质','Finish'),pick),canvas,error,use);
        function paint() {
            error.hidden=true;
            canvas.hidden=false;
            use.disabled=false;
            canvas.setAttribute('aria-label',id+' · '+pick.selectedOptions[0].textContent);
            try { drawFinish(view,canvas,pick.value); }
            catch {
                canvas.hidden=use.disabled=true;
                error.hidden=false;
                error.textContent=tr('无法绘制，请关闭后重试。','Cannot render. Close and try again.');
            }
        }
        pick.onchange=paint;
        paint();
    }
    const scope=el('div','rd-reading-line');
    scope.append(el('span','',tr('应用后仅改变显示。','Applying affects display only.')),
        owner.ownerDocument.defaultView.rdtReading.hint(tr('光照与导出','Lighting and export'),
            tr('零光照下各材质均显示原色。使用材质不改坐标、选区和结构导出。','Zero light shows base colors. Changing a finish leaves coordinates, selection and structure exports untouched.')));
    main.append(scope);
    panel.showModal();
    return panel;
}

const angstrom=n=>prettyNumber(Math.abs(n)<1e-10?0:n,6)+' Å';
const formula=parts=>parts.map(([el,count])=>el+' × '+count).join(', ');

// The horizontal ruler uses a common span even for unequal terminations.
// Only the graphic is sampled (by slabCandidateProfile); counts are exact.
function paintLayers(canvas,p) {
    canvas.width=800;
    canvas.height=90;
    const ctx=canvas.getContext('2d');
    if (!ctx) return;
    const x=n=>8+Math.round(784*n/p.span);
    const left=x(p.lowerGap),right=x(p.height-p.upperGap);
    ctx.fillStyle='#78bdf440';ctx.fillRect(8,10,x(p.height)-8,70);
    ctx.fillStyle='#74889866';ctx.fillRect(left,10,right-left,70);
    ctx.fillStyle='#71869a';
    for (const at of new Set(p.layerHeights.map(x))) ctx.fillRect(at-1,10,3,70);
    for (const [at,color] of [[left,'#bd7146'],[right,'#418abe']]) {
        ctx.fillStyle=color;ctx.fillRect(at-3,3,6,84);
    }
}

export function compareTerminations(owner,family,config,initial,choose) {
    const {tr,el,field,select,input,btn}=researchUI(owner.ownerDocument);
    const {options}=family;
    const {panel,main,column}=comparison(owner,tr('比较终止面','Compare terminations'),
        '('+config.indices.join(' ')+') · '+config.layers+' × d · '+tr('总真空输入','Vacuum input')+' '+angstrom(config.vacuum),'termination');
    const n=options.length;
    if (n===1) main.prepend(el('p','rs-note',tr('此晶面只有一个候选终止面。','Only one termination candidate for this plane.')));
    // Avoid creating tens of thousands of options for a noisy input cell.
    const items=n<=200 ? options.map(({offset},i)=>[String(i+1),(i+1)+' · Δ '+prettyNumber(offset,6)]) : null;
    const first=Math.max(0,options.findIndex(o=>o===initial));
    for (const [id,index] of [['A',first],['B',(first+1)%n]].slice(0,Math.min(n,2))) {
        const card=column(id);
        const pick=items ? select('cut-'+id,items,String(index+1))
            : input('number','cut-'+id,{min:1,max:n,step:1,required:true,value:index+1});
        const sketch=el('canvas');
        sketch.setAttribute('aria-hidden','true');
        const stats=el('dl');
        stats.setAttribute('aria-live','polite');
        const use=btn(tr('预览此切面','Preview this cut'),'use-'+id,()=>{
            if (!pick.reportValidity()) return;
            panel.close();
            choose(options[Number(pick.value)-1]);
        });
        card.append(field(id+' · '+tr('候选','Candidate')+' (1–'+n+')',pick),sketch,stats,use);
        function show() {
            stats.replaceChildren();
            const option=options[Number(pick.value)-1];
            sketch.hidden=use.disabled=!pick.validity.valid || !option;
            if (use.disabled) return;
            const p=slabCandidateProfile(family,{...config,termination:option.offset});
            paintLayers(sketch,p);
            const row=(name,value)=>stats.append(el('dt','',name),el('dd','',String(value)));
            row(tr('切面偏移','Offset'),prettyNumber(option.offset,8));
            row(tr('原子层数','Atomic layers'),p.planes);
            row(tr('原子厚度','Slab thickness'),angstrom(p.thickness));
            row(tr('下方真空','Lower vacuum'),angstrom(p.lowerGap));
            row(tr('上方真空','Upper vacuum'),angstrom(p.upperGap));
            row(tr('下表面','Lower face'),formula(p.bottom));
            row(tr('上表面','Upper face'),formula(p.top));
        }
        if (items) pick.onchange=show;
        else pick.oninput=show;
        show();
    }
    const scope=el('div','rd-reading-line');
    scope.append(el('span','',tr('仅比较几何。请预览 slab 后确认应用。','Geometry only. Preview the slab and confirm to apply.')),
        owner.ownerDocument.defaultView.rdtReading.details(tr('图示与判定','How to read the diagram'),tr('比较终止面','Compare terminations'),[
            {label:tr('表面与真空','Surfaces and vacuum'),text:tr('左侧为下表面，右侧为上表面。浅蓝为真空，填零保留原晶面周期间隙。','The profile runs from the lower face to the upper face. Pale blue marks vacuum. Enter zero to keep natural layer gaps.')},
            {label:tr('暴露元素','Exposed elements'),text:tr('按最外原子层统计，无法据此判断稳定性。','Counts include the outermost layers only. Surface stability requires a separate calculation.')}
        ]));
    main.append(scope);
    panel.showModal();
    return panel;
}
