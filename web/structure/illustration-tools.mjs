import {researchUI} from './research-ui.mjs';
import {defaultSection,sectionConfig,structureSection} from './visual/section.mjs';
import {atomAnchor,screenAnchor,pointCounts,maxNotes,checkedNote,anchorCode} from './visual/illustration.mjs';

export function mountIllustrations({doc,el,button,field,input,choices,help,canvas,frame,picked,view,look,units,changed,redraw,stop}){
    const {tr,text:localized}=researchUI(doc);
    const group=(...nodes)=>{const n=el('div','swb-ink-row');n.append(...nodes);return n;};
    const tag=(name,node)=>{node.dataset.ink=name;return node;};
    const choose=(key,options)=>tag(key,choices(options));
    const number=(key,value,min,max,step='any')=>tag(key,input('number',{value,min,max,step,required:true}));
    const checkbox=(key,checked)=>tag(key,input('checkbox',{checked}));
    function panel(name){
        const p=el('details','swb-bond-settings swb-ink');
        p.append(el('summary','',name));return p;
    }
    function say(node,t,warn=false){
        node.hidden=!t;node.classList.toggle('is-warning',warn);
        if(node.textContent!==t)node.textContent=t;
    }
    const fmt=x=>Number(x.toPrecision(7));
    const rounded=x=>String(Number(x.toPrecision(10)));
    const cut=panel('剖切与局部观察'),notes=panel('科研图片标注');
    const enabled=checkbox('enabled',false),guide=checkbox('guide',true);
    const visualOnly=checkbox('visual-only',false);
    const guideLine=choose('guide-line',[['solid','实线'],['dash','虚线'],['dot','点线']]);
    const guideWidth=number('guide-width',1.6,.5,8,.1);
    const guideOpacity=number('guide-opacity',22,0,100,1);
    const customGuideColor=checkbox('guide-custom-color',false);
    const guideColor=tag('guide-color',input('color',{value:'#28bbd0'}));
    const guideStyleRow=group(field('剖切线型',guideLine),field('剖切线宽 (px)',guideWidth),field('剖切面不透明度 (%)',guideOpacity));
    const guideColorRow=group(field('自定义剖切面颜色',customGuideColor),field('剖切面颜色',guideColor));
    const basis=choose('basis',[['hkl','米勒指数'],['normal','笛卡尔法向'],['axis-range','坐标区间']]);
    const side=choose('side',[['below','保留负侧'],['above','保留正侧'],['slab','两平面之间']]);
    const vector=[0,1,2].map(i=>number('v'+i,+(i===2),-1e6,1e6));
    const vectorFields=vector.map((v,i)=>field('hkl'[i],v));
    const pos=number('offset',.5,-1e10,1e10),width=number('width',2,1e-8,1e10);
    const rangeAxis=choose('range-axis',[['x','X'],['y','Y'],['z','Z']]);rangeAxis.value='z';
    const lower=number('range-min',1,-1e10,1e10),upper=number('range-max',5,-1e10,1e10);
    const lowerField=field('坐标下限',lower),upperField=field('坐标上限',upper);
    const axisRow=group(field('坐标轴',rangeAxis),lowerField,upperField);
    const sideField=field('保留区域',side),vectorRow=group(...vectorFields);
    const slider=tag('slider',input('range',{min:0,max:1000,step:1,value:500}));
    slider.setAttribute('aria-label','移动剖切面');
    const positionHint=()=>basis.value==='axis-range'?'上下限是所选轴的绝对笛卡尔坐标，包含边界。':basis.value==='hkl'?'hu + kv + lw = t。t 为分数坐标平面位置，厚度沿法向取实际长度。':
        '法向自动归一化。位置从晶胞原点沿法向量取有符号距离。';
    const posField=field('t',pos,positionHint),widthField=field(tr('总厚度','Full thickness'),width);
    const positionRow=group(posField,widthField);
    const status=tag('cut-status',el('p','swb-ink-status'));
    status.setAttribute('role','status');
    const planeList=tag('visual-planes',el('div','swb-ink-list'));
    let cfg=defaultSection(),cache,editing=false,invalid=false,visualPlanes=[],suppressCurrentPlane=false;
    const issues={
        cell:'缺少有效晶胞，请选择笛卡尔法向。',
        axisRange:'请输入有效的坐标上下限，下限必须小于上限。',
        limits:'请填写有限的位置和正的薄层厚度。',
        normal:'法向需要三个数，且不能同时为零。',
        hkl:'米勒指数需要三个整数，绝对值不超过 9999。'
    };
    function read(){
        const style={line:guideLine.value,width:guideWidth.valueAsNumber,
            opacity:guideOpacity.valueAsNumber/100,color:customGuideColor.checked?guideColor.value:null};
        if(basis.value==='axis-range')return sectionConfig({basis:basis.value,axis:rangeAxis.value,
            min:lower.valueAsNumber,max:upper.valueAsNumber,enabled:enabled.checked,guide:guide.checked,style});
        return sectionConfig({basis:basis.value,vector:vector.map(v=>v.valueAsNumber),enabled:enabled.checked,
            offset:pos.valueAsNumber,width:side.value==='slab'?width.valueAsNumber:cfg.width,side:side.value,guide:guide.checked,style});
    }
    function planeConfig(){
        return sectionConfig({...read(),enabled:false,guide:true});
    }
    function clonePlane(value){
        return {...value,vector:[...value.vector],style:{...value.style}};
    }
    function planeKey(value){
        return JSON.stringify({
            basis:value.basis,axis:value.axis,vector:value.vector,side:value.side,
            offset:value.offset,width:value.width,min:value.min,max:value.max
        });
    }
    function planeLabel(value,index){
        if(value.basis==='axis-range')return `${index+1} · ${value.axis.toUpperCase()} ${fmt(value.min)}–${fmt(value.max)}`;
        const v=value.vector.map(fmt).join(', ');
        return `${index+1} · ${value.basis==='hkl'?'hkl':tr('法向','Normal')} (${v}) · ${fmt(value.offset)}`;
    }
    function refreshPlaneList(){
        planeList.replaceChildren();
        for(const [index,value] of visualPlanes.entries()){
            const remove=button('删除',()=>{
                visualPlanes.splice(index,1);
                if(!visualPlanes.length)suppressCurrentPlane=true;
                refreshPlaneList();changed(undefined,'删除剖切面');
            });
            remove.setAttribute('aria-label',tr(`删除剖切面 ${index+1}`,`Remove section plane ${index+1}`));
            planeList.append(group(el('span','swb-ink-item-label',planeLabel(value,index)),remove));
        }
        planeList.hidden=!visualPlanes.length;
    }
    function labels(){
        const m=basis.value==='hkl',u=units(frame())||'',r=basis.value==='axis-range';
        axisRow.hidden=!r;
        guideStyleRow.hidden=guideColorRow.hidden=!guide.checked;
        guideColor.disabled=!customGuideColor.checked;
        sideField.hidden=visualOnly.checked||r;
        vectorRow.hidden=positionRow.hidden=slider.hidden=fromSelected.hidden=camera.hidden=r;
        lowerField.firstElementChild.textContent=tr('坐标下限','Lower bound')+(u?' ('+u+')':'');
        upperField.firstElementChild.textContent=tr('坐标上限','Upper bound')+(u?' ('+u+')':'');
        vectorFields.forEach((v,i)=>v.firstChild.textContent=(m?tr('剖切','Cut'):tr('法向','Normal'))+' '+(m?'hkl':'XYZ')[i]);
        widthField.hidden=visualOnly.checked||side.value!=='slab';widthField.firstChild.textContent=tr('总厚度','Full thickness')+' ('+u+')';
        posField.firstChild.textContent=m?tr('剖切位置 t','Cut position t'):tr('法向位置','Offset')+' ('+u+')';
    }
    function fill(){
        basis.value=cfg.basis;side.value=cfg.side;
        vector.forEach((v,i)=>v.value=String(cfg.vector[i]));
        enabled.checked=cfg.enabled;guide.checked=cfg.guide;pos.value=String(cfg.offset);width.value=String(cfg.width);
        rangeAxis.value=cfg.axis??'z';lower.value=String(cfg.min??1);upper.value=String(cfg.max??5);
        guideLine.value=cfg.style.line;guideWidth.value=String(cfg.style.width);
        guideOpacity.value=rounded(cfg.style.opacity*100);
        customGuideColor.checked=Boolean(cfg.style.color);guideColor.value=cfg.style.color??'#28bbd0';
        invalid=false;labels();
        refreshPlaneList();
    }
    function refresh(f){
        if(!f)return;
        if(cache?.frame!==f || cache.cfg!==cfg){
            cache={frame:f,cfg};
            try{cache.section=structureSection(f,cfg);}
            catch(e){cache.error=issues[e.issue]||issues.cell;}
        }
        const s=cache.section;
        fromSelected.disabled=!picked();align.disabled=!s;
        slider.disabled=!s||!!invalid;
        if(!invalid){
            if(s){
                const [a,b]=s.range;
                slider.value=String(Math.round(1000*(cfg.offset-a)/(b-a||1)));
                const n=s.matching.size;
                const coordinate=cfg.basis==='axis-range' ? cfg.axis.toUpperCase()+' '+fmt(cfg.min)+'–'+fmt(cfg.max) : fmt(s.offset);
                const summary=visualOnly.checked
                    ? tr('仅绘制剖切面 · 保留全部原子','Planes only · all atoms retained')
                    : (cfg.enabled?tr('剖切已开启','Section on'):tr('预览范围','Preview'))+' · '+n+' / '+f.atoms.length+
                        tr(' 个源原子',' source atoms');
                const current=visualOnly.checked&&!suppressCurrentPlane&&guide.checked;
                const faces=visualPlanes.length+(current&&!visualPlanes.some(plane=>planeKey(plane)===planeKey(cfg))?1:0);
                say(status,summary+' · '+coordinate+' '+units(f)+(faces
                    ? tr(` · ${faces} 个参考面`,` · ${faces} guide plane${faces===1?'':'s'}`)
                    : (n?'':tr(' · 该范围内无源原子',' · No source atoms in range'))),!visualOnly.checked&&!n);
            }else say(status,cache.error,true);
        }
        return (cfg.enabled||visualOnly.checked||cut.open)?s:undefined;
    }
    function update(groupKey){
        try{
            cfg=read();invalid=false;suppressCurrentPlane=false;
            if(!editing)labels();
            const f=frame();
            if(f)refresh(f);
            changed(groupKey,'调整结构剖切');
        }catch(e){
            invalid=true;slider.disabled=true;
            say(status,(e.issue==='axisRange' ? tr(issues.axisRange,'Enter finite bounds with the lower bound below the upper bound.') : (issues[e.issue]||issues.limits))+
                tr(' 保留上次有效范围。',' Keeping the last valid range.'),true);
        }
    }
    const fromSelected=tag('through',button('经过选中原子',()=>{
        try{
            const p=picked();if(!p)return;
            const d=structureSection(frame(),{...read(),offset:0});
            pos.value=String(d.at(p));enabled.checked=true;update();
        }catch(e){say(status,issues[e.issue]||issues.cell,true);}
    }));
    const align=tag('align',button('正视剖切面',()=>{if(cache?.section)look(cache.section.normal);}));
    const camera=tag('camera',button('平行屏幕',()=>{
        const {orientation,center}=view();
        basis.value='normal';vector.forEach((v,i)=>v.value=rounded(orientation[2][i]));
        try{
            const s=structureSection(frame(),{...read(),offset:0});
            pos.value=rounded(s.at(center));enabled.checked=true;update();
        }catch(e){say(status,issues[e.issue]||issues.cell,true);}
    }));
    const reset=tag('reset',button('重置剖切',()=>{
        cfg=defaultSection();if(!frame()?.cell)cfg.basis='normal';
        visualOnly.checked=false;visualPlanes=[];suppressCurrentPlane=false;
        fill();update();
    }));
    const addPlane=tag('add-plane',button(tr('添加当前面','Add current plane'),()=>{
        try{
            const value=planeConfig();
            if(visualPlanes.some(item=>planeKey(item)===planeKey(value))){
                say(status,tr('该剖切面已经添加。','This section plane is already added.'),true);return;
            }
            visualPlanes.push(clonePlane(value));
            suppressCurrentPlane=false;
            visualOnly.checked=true;
            refreshPlaneList();changed(undefined,'添加剖切面');redraw();
        }catch(e){say(status,issues[e.issue]||issues.limits,true);}
    }));
    const clearPlanes=tag('clear-planes',button(tr('清空已添加面','Clear added planes'),()=>{
        if(!visualPlanes.length)return;
        visualPlanes=[];suppressCurrentPlane=true;refreshPlaneList();changed(undefined,'清空剖切面');redraw();
    }));
    cut.append(group(field('启用剖切',enabled),field('仅绘制剖切面（保留原子）',visualOnly),field('显示参考面',guide)),
        group(field('定义方式',basis),sideField),
        vectorRow,positionRow,axisRow,guideStyleRow,guideColorRow,slider,status,
        group(addPlane,clearPlanes),planeList,group(fromSelected,camera,align,reset));
    help.add(cut.firstElementChild,()=>localized(positionHint())+' '+
        localized('按原子中心筛选，每个周期镜像独立判断。键的两端都在范围内才显示。只影响画布、图片和动画，结构文件保持完整。'));
    for(const c of [side,enabled,visualOnly,basis,guide,pos,width,...vector,rangeAxis,lower,upper,guideLine,guideWidth,guideOpacity,customGuideColor,guideColor])c.addEventListener('change',()=>{
        if((c===guideWidth||c===guideOpacity)&&(!Number.isFinite(c.valueAsNumber)||c.valueAsNumber<Number(c.min)||c.valueAsNumber>Number(c.max))){
            c.value=String(c===guideWidth?cfg.style.width:cfg.style.opacity*100);return;
        }
        if(c===basis){
            if(basis.value==='normal'&&cache?.section&&cfg.basis==='hkl'){
                vector.forEach((v,i)=>v.value=rounded(cache.section.normal[i]));pos.value=rounded(cache.section.offset);
            }else if(basis.value==='hkl'){
                vector.forEach((v,i)=>v.value=String(+(i===2)));pos.value='.5';
            }
        }
        if(c===enabled&&!c.checked&&invalid){cfg={...cfg,enabled:false};fill();}
        if(c===visualOnly&&c.checked)guide.checked=true;
        labels();update();
    });
    slider.oninput=()=>{
        if(!cache?.section || cfg.basis==='axis-range')return;
        const [a,b]=cache.section.range;
        pos.value=String(fmt(a+(b-a)*slider.valueAsNumber/1000));enabled.checked=true;
        editing=true;update(slider);editing=false;
    };
    fill();

    const kinds={text:'文字',arrow:'箭头',dash:'虚线',scale:'比例尺',
        angle:'角度弧线',lens:'局部放大'};
    const kind=choose('kind',Object.entries(kinds)),binding=choose('binding',[['screen','固定屏幕'],['atom','跟随原子']]);
    const label=tag('label',input('text',{maxLength:120,placeholder:'输入标注文字'}));
    const color=tag('color',input('color',{value:'#ffcf65'}));
    const font=number('font',17,8,84),stroke=number('stroke',2,.5,14),radius=number('radius',62,12,320);
    const dx=number('dx',0,-1500,1500),dy=number('dy',0,-1500,1500),zoom=number('zoom',2,1.1,10),length=number('length',1,.000001,1e6);
    const bindingField=field('定位方式',binding),rField=field('半径 (px)',radius);
    const lensField=field('放大倍数',zoom),barField=field('长度',length);
    const progress=tag('instruction',el('p','swb-ink-status'));
    progress.setAttribute('role','status');progress.hidden=true;
    const list=tag('items',el('div','swb-ink-list'));
    const start=tag('start',button('在画布放置',()=>begin(),'swb-primary'));
    const cancel=tag('cancel',button('取消放置',()=>cancelPick()));
    const apply=tag('apply',button('更新选中标注',updateNote));
    const move=tag('move',button('重新定位',()=>begin(true)));
    const remove=tag('remove',button('删除标注',()=>{
        if(current<0)return;items.splice(current,1);current=-1;cancelPick(false);refreshList();changed(undefined,'删除图片标注');
    }));
    let items=[],current=-1,placing=false,pending=[],replacing=false;
    const all=checkbox('show',true);
    function exactBinding(){return kind.value!=='scale' && binding.value==='atom';}
    function screenPoint(){return !exactBinding()||kind.value==='lens'&&pending.length===1;}
    function hints(){
        const k=kind.value;
        bindingField.hidden=k==='scale';rField.hidden=k!=='angle'&&k!=='lens';lensField.hidden=k!=='lens';barField.hidden=k!=='scale';
        barField.firstChild.textContent=tr('实际长度','Length')+' ('+units(frame())+')';
        label.placeholder=k==='text'?'输入文字':'附注（选填）';
    }
    function placementHint(){
        return {
            text:'输入文字后点选锚点。可用偏移量把文字移到原子旁。',
            arrow:'依次点起点和箭头尖端。',
            dash:'依次点虚线的两端。',
            scale:'点击比例尺中心。正交投影显示实际长度，透视投影以视图中心深度近似。',
            angle:exactBinding()?'依次点三个原子，第二个为顶点。显示三维夹角。':
                '点三个位置，第二个为顶点。显示屏幕投影角。',
            lens:'先选放大区域中心，再点屏幕上的放大图位置。'
        }[kind.value];
    }
    function style(){
        return {kind:kind.value,color:color.value,label:label.value,dx:dx.valueAsNumber,dy:dy.valueAsNumber,
            font:font.valueAsNumber,stroke:stroke.valueAsNumber,radius:rField.hidden?62:radius.valueAsNumber,
            length:barField.hidden?1:length.valueAsNumber,zoom:lensField.hidden?2:zoom.valueAsNumber};
    }
    function valid(){
        if(kind.value==='text'&&!label.value.trim()){say(progress,'先输入标注文字。',true);label.focus();return false;}
        const c=[font,stroke,dx,dy,...(!rField.hidden?[radius]:[]),...(!lensField.hidden?[zoom]:[]),...(!barField.hidden?[length]:[])].find(n=>!n.validity.valid);
        if(c){c.reportValidity();return false;}return true;
    }
    function chooseNote(index){
        cancelPick(false);current=index;
        const i=items[index];
        for(const n of [kind,color,label,dx,dy,font,stroke,radius,length,zoom])n.value=String(i[n.dataset.ink]);
        binding.value=i.points[0].key?'atom':'screen';
        hints();refreshList();redraw();
    }
    function refreshList(){
        list.replaceChildren();
        for(const [index,item] of items.entries()){
            const toggle=checkbox('visible-'+index,item.visible);
            toggle.setAttribute('aria-label',tr('显示标注 ','Show label ')+(index+1));
            toggle.onchange=()=>{item.visible=toggle.checked;changed(undefined,'显示或隐藏标注');};
            const row=button((index+1)+' · '+localized(kinds[item.kind])+(item.label?'  '+item.label:'')+(item.points[0].key?tr(' · 原子',' · atom'):''),()=>chooseNote(index));
            row.setAttribute('translate','no');
            row.setAttribute('aria-pressed',String(current===index));row.style.setProperty('--ink-mark',item.color);
            list.append(group(toggle,row));
        }
        move.hidden=apply.hidden=remove.hidden=current<0;sync();
    }
    function sync(){
        start.disabled=placing||items.length>=maxNotes;cancel.hidden=!placing;
        apply.disabled=move.disabled=remove.disabled=placing;
        canvas.classList.toggle('is-annotating',placing);
    }
    function cancelPick(paint=true){
        placing=false;pending=[];replacing=false;say(progress,'');sync();if(paint)redraw();
    }
    function step(){
        const k=kind.value;
        say(progress,(pending.length+1)+' / '+pointCounts[k]+' · '+(screenPoint()?tr('点击画布位置','Click on the canvas'):tr('请点击一个原子','Pick an atom'))+' · Esc');
    }
    function begin(replace=false){
        if(!valid()||!frame())return;
        stop();pending=[];placing=true;replacing=replace;all.checked=true;sync();step();redraw();
        canvas.focus({preventScroll:true});
    }
    function updateNote(){
        if(current<0||!valid())return;
        const old=items[current];
        if(old.kind!==kind.value||!!old.points[0].key!==exactBinding())return begin(true);
        const next=checkedNote({...old,...style()});if(!next)return;
        items[current]=next;refreshList();changed(undefined,'编辑图片标注');say(progress,'');
    }
    function place({x,y,w,h,atom,shift}){
        if(!placing||!valid())return;
        if(!screenPoint()&&!atom){say(progress,'此处没有原子，请重新点选。',true);return;}
        const point=screenPoint()?screenAnchor(x,y,w,h):atomAnchor(atom,shift);
        if(pending.some(a=>a.key&&point.key?anchorCode(a)===anchorCode(point):a.u===point.u&&a.v===point.v&&a.u!=null)){
            say(progress,'请使用不同的点。',true);return;
        }
        pending.push(point);
        if(pending.length<pointCounts[kind.value]){step();redraw();return;}
        const next=checkedNote({...style(),points:pending});
        if(!next){cancelPick();say(progress,'标注参数无效。',true);return;}
        if(replacing&&current>=0)items[current]=next;
        else current=items.push(next)-1;
        cancelPick(false);refreshList();changed(undefined,'添加或移动标注');
    }
    for(const node of [kind,binding])node.onchange=()=>{
        if(kind.value==='angle'&&node===kind)radius.value='32';
        if(kind.value==='lens'&&node===kind)radius.value='68';
        cancelPick();hints();
    };
    all.onchange=()=>{if(!all.checked)cancelPick(false);changed(undefined,'显示或隐藏标注');};
    const key=e=>{
        if(placing&&e.key==='Escape'){e.preventDefault();e.stopPropagation();cancelPick();}
    };
    canvas.addEventListener('keydown',key,true);
    notes.addEventListener('toggle',()=>{if(!notes.open&&placing)cancelPick();else if(notes.open)hints();});
    cut.addEventListener('toggle',()=>{if(cut.open){labels();refresh(frame());}});
    notes.append(group(field('标注类型',kind,placementHint),bindingField),
        group(field('文字',label),field('颜色',color)),
        group(field('字号',font),field('线宽',stroke),rField,lensField,barField),
        group(field('文字右移 (px)',dx),field('文字下移 (px)',dy)),
        group(start,cancel),progress,group(field('显示标注',all)),list,group(apply,move,remove));
    help.add(notes.firstElementChild,()=>localized(placementHint())+' '+
        localized('原子锚点按编号和元素跟随，同一原子的周期镜像可分别标注。换帧时需保持 ID 或行序一致。标注随视图和图片保存。'));
    hints();refreshList();
    const language=()=>{
        addPlane.textContent=tr('添加当前面','Add current plane');
        clearPlanes.textContent=tr('清空已添加面','Clear added planes');
        labels();hints();refreshList();refreshPlaneList();if(placing)step();if(cut.open)refresh(frame());
    };
    doc.defaultView.addEventListener('rdt-language-change',language);
    return {cut,notes,place,scene(f){
        if(placing&&(!notes.open||!notes.offsetWidth))cancelPick(false);
        const current=cfg.enabled||cut.open||visualOnly.checked?refresh(f):undefined;
        const section=cfg.enabled&&!visualOnly.checked?current:undefined;
        const sectionGuides=[],sectionGuideStyles=[];
        let activeKey;
        if(visualOnly.checked){
            try{activeKey=planeKey(planeConfig());}catch{}
        }
        if(visualOnly.checked&&!suppressCurrentPlane&&current&&!visualPlanes.some(value=>planeKey(value)===activeKey)){
            for(const polygon of current.polygons??[]){
                sectionGuides.push(polygon);sectionGuideStyles.push(current.style);
            }
        }
        for(const value of visualPlanes){
            try{
                const result=structureSection(f,value);
                for(const polygon of result.polygons??[]){
                    sectionGuides.push(polygon);sectionGuideStyles.push(result.style);
                }
            }catch{}
        }
        return {section,sectionGuides,sectionGuideStyles,sectionGuideStyle:current?.style??visualPlanes[0]?.style,
            notes:all.checked?items:[],pendingNotes:pending,placingNote:placing};
    },capture:()=>({section:{...cfg,visualOnly:visualOnly.checked,suppressCurrentPlane},visualOnly:visualOnly.checked,
        planes:visualPlanes.map(clonePlane),suppressCurrentPlane,items,visible:all.checked}),restore(v){
        try{cfg=sectionConfig(v?.section);}catch{cfg=defaultSection();}
        visualOnly.checked=Boolean(v?.visualOnly??v?.section?.visualOnly);
        suppressCurrentPlane=Boolean(v?.suppressCurrentPlane??v?.section?.suppressCurrentPlane);
        visualPlanes=Array.isArray(v?.planes)?v.planes.map(value=>{
            try{return clonePlane(sectionConfig({...value,enabled:false,guide:true}));}
            catch{return null;}
        }).filter(Boolean):[];
        items=Array.isArray(v?.items)?v.items.slice(0,maxNotes).map(checkedNote).filter(Boolean):[];
        current=-1;all.checked=v?.visible!==false;cancelPick(false);fill();refreshList();hints();
    },dispose(){doc.defaultView.removeEventListener('rdt-language-change',language);canvas.removeEventListener('keydown',key,true);}};
}
