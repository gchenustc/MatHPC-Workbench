import {dosPalette,knownElements} from './vasp-electronic-series.mjs';

export function mountDosRows({el,button,field,select,onChange}) {
    const list=el('div','electronic-dos-list');
    const controls=el('div','vout-actions electronic-dos-actions');
    const basis=select([['cell','按晶胞'],['atom','每原子'],['formula','每化学式单元']],'cell');
    const mirror=Object.assign(el('input'),{type:'checkbox',checked:true});
    const status=el('p','vout-caption');
    const add=button('添加 DOS 曲线',()=>{addRow(undefined,true);onChange();});
    let datasets=[],rows=[],serial=0;
    controls.append(field('DOS 归一化',basis,'按每个算例的晶胞原子数或化学式单元数缩放所有曲线。'),
        field('镜像显示自旋下',mirror),add);
    const panel=el('details','electronic-card electronic-dos-panel');
    panel.open=true;
    panel.append(el('summary','','DOS 与轨道'),controls,list,status);
    basis.addEventListener('change',onChange);
    mirror.addEventListener('change',onChange);

    function addRow(source,open,definition) {
        if (rows.length>=12 || !datasets.length) return;
        const id=serial++,card=el('details','electronic-dos-curve'),head=el('summary'),swatch=el('i'),label=el('span');
        card.open=open;
        head.append(swatch,label);
        const sourcePick=select(datasets.map(x=>[x.path,labelFor(x.path)]),source);
        const kind=select([['total','总态密度'],['integral','积分态密度'],['projected','投影态密度']],'total');
        const element=select([['','全部元素']],'');
        const atoms=Object.assign(el('input'),{type:'text',placeholder:'全部原子',maxLength:140});
        const orbital=select([['tot','全部轨道']],'tot');
        const spin=select([['all','全部'],['up','自旋上'],['down','自旋下']],'all');
        const color=Object.assign(el('input'),{type:'color',value:dosPalette[id%dosPalette.length]});
        const visible=Object.assign(el('input'),{type:'checkbox',checked:true});
        const name=Object.assign(el('input'),{type:'text',placeholder:'自动命名',maxLength:80});
        const elements=field('投影元素',element),atomField=field('投影原子编号',atoms,
            '输入从 1 开始的原子编号，例如 1,3,8。留空使用所选元素。'),orbitalField=field('投影轨道',orbital);
        const grid=el('div','electronic-settings');
        const remove=button('移除此曲线',()=>{
            rows=rows.filter(row=>row.id!==id);card.remove();updateStatus();onChange();
        });
        const span=(node)=>{node.classList.add('electronic-field-wide');return node;};
        grid.append(span(field('DOS 算例',sourcePick)),field('DOS 类型',kind),field('DOS 自旋',spin),
            elements,orbitalField,span(atomField),field('曲线颜色',color),field('显示曲线',visible),
            span(field('曲线名称',name)),remove);
        card.append(head,grid);list.append(card);

        function updateControls() {
            const row=datasets.find(x=>x.path===sourcePick.value);
            const keys=row?.data.keys || [], elementsInFile=[...new Set(knownElements(row) || [])];
            setOptions(element,[['','全部元素'],...elementsInFile.map(x=>[x,x])]);
            const groups=[...new Set(keys.map(key=>key[0]))].filter(group=>!keys.includes(group));
            setOptions(orbital,[['tot','全部轨道'],...[...groups,...keys].map(key=>[key,key])]);
            if (row?.data.spin!==2) spin.value='all';
            spin.disabled=row?.data.spin!==2;
            elements.hidden=atomField.hidden=orbitalField.hidden=kind.value!=='projected';
            const picked=kind.value==='projected' ? ' · '+(element.value || atoms.value || '投影')+' '+orbital.value :
                kind.value==='integral' ? ' · 积分 DOS' : ' · 总 DOS';
            label.textContent=(visible.checked ? '' : '已隐藏 · ')+(name.value.trim() || labelFor(sourcePick.value)+picked);
            swatch.style.background=color.value;
            card.classList.toggle('is-hidden-curve',!visible.checked);
        }
        for (const node of [sourcePick,kind,element,atoms,orbital,spin,color,visible,name])
            node.addEventListener('change',()=>{updateControls();onChange();});
        rows.push({id,path:sourcePick,kind,element,atoms,orbital,spin,color,visible,name,updateControls});
        updateControls();
        if (definition) {
            kind.value=['total','projected','integral'].includes(definition.kind) ? definition.kind : 'total';
            if ([...element.options].some(option=>option.value===definition.element)) element.value=definition.element;
            if ([...orbital.options].some(option=>option.value===definition.orbital)) orbital.value=definition.orbital;
            if (['all','up','down'].includes(definition.spin)) spin.value=definition.spin;
            atoms.value=String(definition.atoms || '').slice(0,140);
            name.value=String(definition.name || '').slice(0,80);
            if (/^#[0-9a-f]{6}$/i.test(definition.color)) color.value=definition.color;
            visible.checked=definition.visible!==false;
            updateControls();
        }
        updateStatus();
    }

    function labelFor(path) {
        return path.split('/').filter(Boolean).slice(-2).join('/');
    }
    function setOptions(control,options) {
        const previous=control.value;
        control.replaceChildren(...options.map(([value,label])=>Object.assign(el('option','',label),{value})));
        if (options.some(([value])=>value===previous)) control.value=previous;
    }
    function updateStatus() {
        add.disabled=!datasets.length || rows.length>=12;
        status.textContent=!datasets.length ? '读取 DOSCAR 后可在这里配置曲线。' : !rows.length ? '添加一条曲线即可绘制 DOS。' : '';
    }
    return {
        panel,basis,mirror,
        setDatasets(next) {
            const before=new Set(datasets.map(row=>row.path));
            datasets=next;
            for (const row of rows) {
                const path=row.path.value;
                const choices=datasets.map(x=>[x.path,labelFor(x.path)]);
                if (path && !choices.some(([value])=>value===path)) choices.push([path,labelFor(path)+'（未加载）']);
                setOptions(row.path,choices);
                row.updateControls();
            }
            for (const row of datasets) if (!before.has(row.path) && !rows.some(item=>item.path.value===row.path))
                addRow(row.path,rows.length===0);
            updateStatus();
        },
        values:()=>rows.map(row=>({path:row.path.value,kind:row.kind.value,element:row.element.value,atoms:row.atoms.value,
            orbital:row.orbital.value,spin:row.spin.value,color:row.color.value,visible:row.visible.checked,name:row.name.value})),
        capture:()=>({normalization:basis.value,mirror:mirror.checked,dosKind:rows[0]?.kind.value,orbital:rows[0]?.orbital.value}),
        restoreRows(definitions) {
            if (!Array.isArray(definitions)) return;
            rows=[];serial=0;list.replaceChildren();
            for (const definition of definitions.slice(0,12))
                if (datasets.some(row=>row.path===definition?.path)) addRow(definition.path,rows.length===0,definition);
            updateStatus();
        },
        apply(value) {
            if ([...basis.options].some(option=>option.value===value.normalization)) basis.value=value.normalization;
            if (typeof value.mirror==='boolean') mirror.checked=value.mirror;
            const row=rows[0];
            if (!row) return;
            if ([...row.kind.options].some(option=>option.value===value.dosKind)) row.kind.value=value.dosKind;
            if ([...row.orbital.options].some(option=>option.value===value.orbital)) row.orbital.value=value.orbital;
            row.updateControls();
        }
    };
}
