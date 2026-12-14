import {searchInterfaceMatches,buildInterface} from './interface-match.mjs';
import {parseVasp} from './vasp.mjs';
import {cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';

const num=n=>Number(n.toFixed(5));
const pct=n=>num(n*100)+'%';
const matrix=rows=>rows.map(row=>'['+row.join(' ')+']').join(' ');
const area=([a,b])=>a[0]*b[1]-a[1]*b[0];

export function mountInterfaceMatch({doc,el,button,input,field,choices,help,frame,editable,basis,preview,invalidate,reservedIds=()=>[]}) {
    const {tr,win}=researchUI(doc);
    const panel=el('details','swb-interface-match swb-surface-builder');
    panel.dataset.rdtVerbatim='';
    const title=el('summary','',tr('双材料界面匹配','Bilayer lattice matching'));
    const badge=cardStatus(title,el);
    help.add(title,()=>tr('当前编辑副本为下层 A。上层 B 仅读取本机 POSCAR / CONTCAR 的几何与约束，不上传文件。确认应用后才更改编辑副本。',
        'The editable copy is bottom slab A. A local POSCAR / CONTCAR supplies geometry and constraints for top slab B. No upload. Only applying changes the editable copy.'));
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
    const hint=(zh,en)=>local(el('p','swb-hint'),zh,en);
    const bar=(...nodes)=>{const row=el('div','swb-toolbar');row.append(...nodes);return row;};
    const number=(name,value,min,max,step='any')=>input('number',{name,value:String(value),required:true,min,max,step});
    const file=input('file',{name:'interfacePartner'});
    const confirm=input('checkbox',{name:'confirmSlabs'});
    const fixed=choices([['A','A'],['B','B']]);fixed.name='fixed';
    local(fixed.options[0],'保持 A · 变形 B','Keep A · deform B');
    local(fixed.options[1],'保持 B · 变形 A','Keep B · deform A');
    const index=number('maxIndex',8,1,16,1),strain=number('maxStrain',5,0,15),atoms=number('maxAtoms',2000,2,2000,1);
    const search=local(button('',find,'swb-primary'),'搜索面内匹配','Search lattices');search.dataset.action='search';
    const candidate=choices([]);candidate.name='candidate';
    candidate.style.maxWidth='100%';
    const gap=number('gap',2.5,0,100),vacuum=number('vacuum',15,2,1000);
    const u=number('shiftA',0,-1,1),v=number('shiftB',0,-1,1);
    const periodic=input('checkbox',{name:'periodicC'});
    const assemble=local(button('',build,'swb-primary'),'生成界面结构','Build interface');assemble.dataset.action='assemble';
    const source=el('p','swb-hint'),status=el('p','swb-hint'),description=el('p','swb-hint');
    status.setAttribute('role','status');status.dataset.role='interface-status';
    const first=el('section','swb-slab-stage'),second=el('section','swb-slab-stage');
    const firstTitle=local(el('h4'),'1 · 确认两侧表面','1 · Confirm both surfaces');
    const secondTitle=local(el('h4'),'2 · 选择匹配并堆叠','2 · Select a match and stack');
    help.add(firstTitle,()=>tr('保持侧不施加应变，另一侧只沿面内变形。','Only the moving side is strained, in plane.'));
    help.add(secondTitle,()=>tr('失配以保持侧为基准，应变以变形侧为基准。旋转角相对于两侧各自的 a 轴。平移作用于 B，以新面内晶格为单位。',
        'Mismatch refers to the fixed lattice; strain to the moving lattice. Rotation is relative to each slab’s a axis. B shifts in fractions of the new in-plane vectors.'));
    first.append(firstTitle,
        caption(file,'上层 B · 本地文件','Top slab B · local file'),source,
        caption(confirm,'两侧都是独立薄层，c 垂直于表面','Both are isolated slabs with c normal to the surface'),
        hint('三维周期输入须沿 c 留有明确外侧真空。','3D periodic inputs need distinct outer vacuum along c.'),
        bar(caption(fixed,'匹配方式','Lattice target'),caption(index,'每侧面积倍数上限','Max index per side'),
            caption(strain,'主应变上限 (%)','Strain cap (%)'),caption(atoms,'原子数上限','Atom cap')),search);
    second.append(secondTitle,
        caption(candidate,'候选 · 应变、原子数、面内转角','Matches · strain, atom count, in-plane angle'),description,
        bar(caption(gap,'层间距 (Å)','Gap (Å)'),caption(vacuum,'真空总厚 (Å)','Total vacuum (Å)'),
            caption(u,'B 沿 a 平移','B shift along a'),caption(v,'B 沿 b 平移','B shift along b')),
        caption(periodic,'按三维周期建模（POSCAR，原点归零）','3D periodic cell for POSCAR (reset origin to zero)'),
        assemble,hint('结果未经弛豫，请检查近邻和原子约束。','Unrelaxed geometry. Check contacts and constraints.'));
    const content=el('div','swb-form');content.append(first,second,status);
    panel.append(title,content);
    let base,partner,pending=false,version=0,disposed=false,results=[],model,issue;
    const options=()=>({fixed:fixed.value,maxIndex:index.valueAsNumber,maxStrain:strain.valueAsNumber/100,
        maxAtoms:atoms.valueAsNumber,basis:basis(),confirmSlabs:confirm.checked,tr});
    function describe() {
        const m=results[candidate.selectedIndex];
        if (!m) {description.textContent='';return;}
        description.textContent='A '+matrix(m.matrixA)+' ×'+area(m.matrixA)+' · B '+matrix(m.matrixB)+' ×'+area(m.matrixB)+
            ' · '+num(m.area)+' Å² · '+tr('失配 ','Mismatch ')+pct(m.mismatch)+' · '+tr('主应变 ','Principal strains ')+m.principal.map(pct).join(' / ');
    }
    function display() {
        const active=frame();
        source.textContent=pending ? tr('正在本机读取 B…','Reading B locally…') :
            'A: '+(active?.atoms?.length ?? '—')+' · B: '+(partner?.atoms.length ?? '—')+tr(' 个原子',' atoms')+
            (partner?.warnings?.length ? tr(' · 仅使用几何和约束，未导入重启数据。',' · Geometry and constraints only. Restart data ignored.') : '');
        search.disabled=!partner || !confirm.checked || !active?.cell || !editable();
        second.hidden=!results.length;
        assemble.disabled=!results.length || search.disabled;
        badge(model ? model.frame.atoms.length+tr(' 个原子',' atoms') : results.length ? results.length+tr(' 个候选',' matches') : '');
        if (issue) status.textContent=issue;
        else if (!active?.cell || !editable()) status.textContent=tr('请先打开带晶胞的结构并进入编辑副本。','Open a structure with a cell and enter its editable copy.');
        else if (model) status.textContent=report(model);
        else if (results.length) status.textContent=tr('按最大绝对主应变和原子数排序，最多显示 60 项。','Ranked by maximum absolute principal strain and atom count. Up to 60 matches shown.');
        else status.textContent='';
        describe();
    }
    function report(result) {
        const m=result.frame.interfaceMatch;
        return tr('双材料界面','Bilayer')+' A '+result.countA+' + B '+result.countB+' · '+tr('保持 ','Fixed ')+m.fixed+
            ' · '+tr('应变 ','Strain ')+pct(m.strain)+' · '+tr('层间距 ','Gap ')+num(m.gap)+' Å · '+
            tr('最近跨层原子 ','Nearest A–B pair ')+'#'+result.pair.join(' / #')+' : '+num(result.minimumDistance)+' Å · '+
            tr('总真空 ','Vacuum ')+num(m.vacuum)+' Å · '+tr('仅面内周期，导出 POSCAR 后请复核元素与 POTCAR 顺序。','In-plane periodicity only. Recheck species and POTCAR order after POSCAR export.');
    }
    function reset(clear=true) {
        model=issue=undefined;
        if (clear) { results=[];candidate.replaceChildren(); }
        invalidate();
        display();
    }
    function populate() {
        const previous=candidate.selectedIndex;
        candidate.replaceChildren(...results.map((m,i)=>{
            const option=el('option','',(i+1)+'. '+pct(m.strain)+' · '+m.count+tr(' 原子',' atoms')+' · '+num(m.angle)+'°');
            option.value=String(i);
            return option;
        }));
        if (results.length) candidate.selectedIndex=Math.max(0,previous);
    }
    function find() {
        if (search.disabled) return;
        reset();
        try {
            base=frame();
            results=searchInterfaceMatches(base,partner,options());
            if (!results.length) issue=tr('范围内无可用匹配。请检查约束方向，或调整面积倍数、原子数和应变上限。','No matches in range. Check constraint axes or adjust index, atom and strain caps.');
            populate();
        } catch (error) {issue=error.message;}
        display();
    }
    function build() {
        if (assemble.disabled) return;
        if (frame()!==base) { update();return; }
        reset(false);
        try {
            model=buildInterface(base,partner,results[candidate.selectedIndex],{...options(),gap:gap.valueAsNumber,
                vacuum:vacuum.valueAsNumber,periodicC:periodic.checked,shift:[u.valueAsNumber,v.valueAsNumber],reservedIds:reservedIds()});
            preview(model.frame,report(model));
        } catch (error) {model=undefined;issue=error.message;}
        display();
    }
    file.addEventListener('change',async()=>{
        const token=++version,selected=file.files?.[0];
        partner=undefined;pending=Boolean(selected);confirm.checked=false;reset();
        if (!selected) return;
        try {
            if (selected.size>2*1024*1024) throw Error(tr('B 文件超过 2 MiB。','B exceeds 2 MiB.'));
            const text=await selected.text();
            if (token!==version || disposed) return;
            partner=parseVasp(text,'poscar').getFrame(0);
        } catch (error) {
            if (token!==version || disposed) return;
            issue=tr('无法载入 B：','Cannot load B: ')+error.message;
        }
        pending=false;display();
    });
    for (const control of [confirm,fixed,index,strain,atoms,candidate,gap,vacuum,u,v,periodic]) {
        const clear=[confirm,fixed,index,strain,atoms].includes(control);
        for (const type of ['input','change']) control.addEventListener(type,()=>reset(clear));
    }
    function update() {
        if (base!==frame()) {
            base=frame();confirm.checked=false;
            if (results.length || model) {reset();return;}
        }
        display();
    }
    function translate() {
        for (const refresh of labels) refresh();
        title.firstChild.textContent=tr('双材料界面匹配','Bilayer lattice matching');
        title.dataset.panelTitle=title.firstChild.textContent;
        populate();display();
    }
    win.addEventListener('rdt-language-change',translate);
    return {panel,update,dispose(){disposed=true;version++;win.removeEventListener('rdt-language-change',translate);}};
}
