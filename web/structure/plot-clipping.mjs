// The renderer has already counted finite data in source units. No sample
// array or stride calculation is needed when opening this read-only review.
export function clippingButton(ui,parent,summary,fit,{panelLabel,shared=[],isCurrent}={}){
    const {tr,btn,el,dialog,row}=ui;
    const {samples,bars,series}=summary;
    const label=[samples&&tr('图外 '+samples+' 点',samples+(samples===1?' point outside':' points outside')),bars&&tr('截断 '+bars+' 组误差棒',bars+(bars===1?' clipped error set':' clipped error sets'))].filter(Boolean).join(' · ');
    const axisName=a=>a==='r'?tr('右 Y','Right Y'):a==='y'&&summary.dual?tr('左 Y','Left Y'):a.toUpperCase();
    const trigger=btn(panelLabel?tr('检查范围','Review limits'):label,'clip-review',open,'plain');
    if(panelLabel)trigger.setAttribute('aria-label',panelLabel+' · '+trigger.textContent);
    trigger.title=tr('按曲线查看超出坐标范围的数据，选择需要恢复的轴。','Review clipped data by series and choose which axes to fit.');
    trigger.setAttribute('aria-haspopup','dialog');
    function open(){
        if(isCurrent&&!isCurrent())return;
        trigger.focus({preventScroll:true});
        const title=tr('坐标范围检查','Axis range check');
        const {panel,main,signal}=dialog('rs-clip-review',panelLabel?panelLabel+' · '+title:title,
            panelLabel?tr('恢复所选轴的自动范围和刻度。可在组图中撤销，原图不变。','Fit limits and ticks. Undo in the layout. The original plot stays unchanged.'):
                tr('恢复所选轴的自动范围和刻度。原始数据和图包中的数值表保持完整。','Fit limits and ticks on selected axes. Source values and ZIP data stay intact.'),parent);
        const table=el('table','rs-clip-table'),thead=el('thead'),head=el('tr'),tbody=el('tbody');
        const captions=[tr('曲线','Series'),tr('图外点 / 有效点','Outside / valid')];
        if(bars)captions.push(tr('截断误差棒（组）','Clipped sets'));
        captions.push(tr('涉及轴','Axes'));
        for(const caption of captions){
            const th=el('th','',caption);th.scope='col';head.append(th);
        }
        for(const item of series){
            const line=el('tr'),name=el('th','',item.label||tr('曲线 ','Series ')+(item.index+1));name.scope='row';
            const swatch=el('span','rs-clip-swatch');swatch.style.backgroundColor=item.color;name.prepend(swatch);
            if(item.alias&&item.alias!==item.label)name.append(el('small','rs-sub',tr('图例 · ','Legend · ')+item.alias));
            line.append(name,el('td','',item.samples+' / '+item.total));
            if(bars)line.append(el('td','',String(item.bars)));
            line.append(el('td','',item.axes.map(axisName).join(' / ')));
            tbody.append(line);
        }
        thead.append(head);table.append(thead,tbody);
        const wrap=el('div','rs-clip-scroll');wrap.append(table);
        const actions=row(el('strong','',tr('恢复范围','Fit range')));
        const apply=axes=>{
            if(!panel.open)return;
            panel.close();
            if(!isCurrent||isCurrent())fit(axes);
        };
        if(shared.length)main.append(el('strong','rs-clip-shared',
            tr('共用轴会恢复所有曲线子图的范围。其他轴只改本图。','Shared axes fit all plot panels. Other axes only change this panel.')));
        for(const a of summary.axes){
            const text=shared.includes(a)?tr('共用 ','Shared ')+axisName(a):axisName(a);
            actions.append(btn(text,'fit-'+a,()=>apply([a]),summary.axes.length===1?'primary':''));
        }
        if(summary.axes.length>1)actions.append(btn(tr('恢复全部','Fit affected axes'),'fit-clipped',()=>apply(summary.axes),'primary'));
        main.append(actions,wrap,el('p','rs-sub',bars?tr(
            '每个有效点只计一次。中心点在图内时，才统计按间隔绘制且越界的误差棒。同一点的横向和纵向误差合计一组。',
            'Each finite sample counts once. Only drawn error bars with centers inside are checked. X and Y errors at one point count as one set.'):
            tr('图外点按曲线逐点统计，跨轴不重复计数。缺测行不计入有效点。',
                'Each sample outside either axis counts once per series. Rows with missing values are excluded.')));
        // A child created by a scripted click can share a native close group
        // with its parent. Escape must never discard the edited figure.
        panel.addEventListener('keydown',event=>{
            if(event.key!=='Escape'||event.isComposing||event.defaultPrevented||event.target.closest('dialog')!==panel)return;
            event.preventDefault();
            if(!event.repeat)panel.close();
        });
        parent.addEventListener('close',()=>panel.close(),{once:true,signal});
        panel.showModal();
    }
    return trigger;
}
