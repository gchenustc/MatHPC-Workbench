import {researchUI,prettyNumber,setNote} from './research-ui.mjs';
import {structureChanges,selectChanges,changesDat} from './structure-changes.mjs';

export function showStructureChanges(doc,source,{save,compare}={}) {
    const {el,ref,btn,row,select,input,field,tr,text,dialog}=researchUI(doc);
    const title=tr('结构差异报告','Structure changes');
    const labels={moved:tr('坐标变化','Moved'),constraint:tr('约束变化','Constraints'),element:tr('元素变化','Element'),
        replica:tr('扩胞副本','Replicas'),added:tr('其他新增','Other additions'),deleted:tr('已删除','Deleted'),absent:tr('仅原结构有','Only in original')};
    let report=structureChanges(source),page=0,all=[],writing=false;
    const {panel,actions,main}=dialog('rs-changes',title,tr('原始帧 → 工作副本 · 按 ID 配对','Original → working copy · By ID'));
    const summary=ref(el('div','rs-totals'),'totals');
    const cell=ref(el('details','rs-card rs-cell-compare'),'cell');
    const heading=el('summary'),cellGrid=el('div','rs-cell-grid');
    cell.append(heading,cellGrid);
    const type=select('type',[['changed',tr('全部有变化的原子','All changed atoms')],['all',tr('所有原子','All atoms')],...Object.entries(labels)]);
    const order=select('order',[['index',tr('原始顺序','Original order')],['distance',tr('位移从大到小','Largest displacement')]]);
    const search=input('search','query',{placeholder:tr('元素或 ID','Element or ID')});
    const min=input('number','min-distance',{min:0,step:'any',placeholder:'0'});
    const mic=input('checkbox','mic',{disabled:!report.canWrap});
    const controls=row(field(tr('筛选变化','Filter'),type),field(tr('搜索','Search'),search),field(tr('最小位移','Min. distance')+' ('+text(report.units)+')',min),
        field(tr('排序','Order'),order),field(tr('最小镜像位移','Minimum image'),mic,tr('仅在晶胞和已知周期边界一致时启用。原始坐标列保持不变。','Requires identical cells and known matching periodic axes. Original coordinates stay unchanged.')));
    const hint=el('div','rd-reading-line');
    hint.append(el('span','',tr('F 固定 · T 可动 · 格式转换前','F fixed · T free · Before conversion')),
        doc.defaultView.rdtReading.details(tr('变化判定','How changes are counted'),title,[
            {label:tr('移动与计数','Displacements and counts'),text:tr('位移超过 10⁻⁷ 计为移动。按原子计数，各项可重叠。','Displacements above 10⁻⁷ count as moves. Categories may overlap for a single atom.')},
            {label:tr('显示与导出','Display and export'),text:tr('隐藏、边缘镜像和画面样式不改变导出原子。','Hiding, edge images and display styles do not change the exported atoms.')}
        ]));
    const box=el('div','rs-table-box'),table=el('table','rs-table'),head=el('thead'),body=el('tbody');
    table.append(head,body);box.append(table);
    const headRow=el('tr');head.append(headRow);
    for (const name of ['ID',tr('变化','Changes'),tr('元素','Element'),tr('约束','Constraints'),tr('位移','Distance')+' ('+text(report.units)+')',
        'Δx, Δy, Δz',tr('原始笛卡尔坐标','Original XYZ'),tr('当前笛卡尔坐标','Current XYZ')]) headRow.append(el('th','',name));
    const note=ref(el('p','rs-note'),'status'),count=ref(el('span','rs-count'),'count');
    note.setAttribute('role','status');
    const size=80;
    const prev=btn(tr('上一页','Previous'),'previous',()=>{page--;draw();});
    const next=btn(tr('下一页','Next'),'next',()=>{page++;draw();});
    const pages=row(prev,count,next);
    pages.classList.add('rs-pages');
    const exportRows=btn(tr('导出筛选结果 DAT','Export filtered DAT'),'save-filtered',()=>write(true));
    const exportAll=btn(tr('导出完整报告 DAT','Export full DAT'),'save-changes',()=>write(false),'primary');
    if (save) {pages.append(exportRows);actions.prepend(exportAll);}
    if (compare) actions.prepend(btn(tr('三维对照','Compare in 3D'),'compare',()=>{panel.close();compare();},'plain'));
    main.append(summary,cell,controls,hint,box,pages,note);
    const fmt=x=>prettyNumber(x,10);
    const xyz=v=>v ? v.map(x=>prettyNumber(x,8)).join(', ') : '—';
    const change=(a,b)=>a===b ? a : (a ?? '—')+' → '+(b ?? '—');
    function totals() {
        const r=report,c=r.counts,unit=text(r.units);
        summary.replaceChildren();
        const stat=(title,value,kind)=>{
            const box=kind ? btn('',null,()=>{type.value=kind;search.value=min.value='';refresh();},'plain') : el('div');
            box.append(el('span','rs-sub',title),el('strong','',value));
            if (kind) box.dataset.kind=kind;
            summary.append(box);
        };
        stat(tr('原子数','Atoms'),r.nBefore+' → '+r.nAfter);
        for (const k of ['moved','element','constraint','deleted','replica','added','absent']) if (!['added','absent'].includes(k) || c[k]) stat(labels[k],String(c[k] || 0),k);
        stat('RMS ('+unit+')',fmt(r.rms));
        stat(tr('最大位移','Max. distance')+' ('+unit+')',fmt(r.max)+(r.maxId!=null ? ' · #'+r.maxId : ''));
        heading.textContent=tr('晶胞与边界','Cell and boundaries')+' · '+
            (r.latticeChanged || r.originChanged || r.boundaryChanged ? tr('有变化','Changed') : tr('无变化','Unchanged'))+
            '  ·  V ('+unit+'³) '+change(fmt(r.before.volume),fmt(r.after.volume))+'  ·  PBC '+change(r.before.pbc,r.after.pbc);
        cellGrid.replaceChildren();
        for (const [key,title] of [['before',tr('原始结构','Original')],['after',tr('工作副本','Working copy')]]) {
            const block=el('div');
            block.append(el('strong','',title+' ('+unit+')'));
            for (let i=0;i<3;i++) block.append(el('p','',('abc'[i])+' = ('+xyz(r[key].vectors?.[i])+')   |'+('abc'[i])+'| = '+fmt(r[key].lengths?.[i])));
            block.append(el('p','',tr('原点','Origin')+' = ('+xyz(r[key].origin)+')'));
            cellGrid.append(block);
        }
    }
    function draw() {
        body.replaceChildren();box.scrollTop=0;
        for (const atom of all.slice(page*size,(page+1)*size)) {
            const trNode=el('tr');
            const {before:a,after:b}=atom;
            for (const value of [atom.id,atom.changes.map(k=>labels[k]).join(' · ') || '—',change(a?.element,b?.element),change(a?.flags,b?.flags),
                fmt(atom.distance),xyz(atom.delta),xyz(a?.position),xyz(b?.position)]) {
                const td=el('td','',String(value));td.title=String(value);trNode.append(td);
            }
            body.append(trNode);
        }
        if (!all.length) {
            const empty=el('tr'),message=el('td','rs-sub',tr('没有符合筛选条件的原子。可选择“所有原子”。','No matching atoms. Choose All atoms to inspect every row.'));
            message.colSpan=8;empty.append(message);body.append(empty);
        }
        prev.hidden=next.hidden=all.length<=size;
        prev.disabled=!page;next.disabled=(page+1)*size>=all.length;
        count.textContent=(all.length>size ? (page*size+1)+'–'+Math.min((page+1)*size,all.length)+' / ' : '')+all.length+tr(' 个原子',' atoms');
        exportRows.disabled=writing || !all.length;exportAll.disabled=writing;
    }
    function refresh() {
        page=0;setNote(note,'');
        const valid=min.validity.valid;
        if (!valid) setNote(note,tr('最小位移必须是非负数。','Enter a non-negative distance.'),true);
        all=valid ? selectChanges(report,{type:type.value,query:search.value,min:min.valueAsNumber || 0,order:order.value}) : [];
        for (const card of summary.querySelectorAll('[data-kind]')) card.setAttribute('aria-pressed',String(type.value===card.dataset.kind));
        draw();
    }
    async function write(filtered) {
        if (writing) return;
        writing=true;exportRows.disabled=exportAll.disabled=true;
        try {
            const result=await save(filtered ? 'changes-filtered' : 'changes',changesDat(report,filtered ? all : selectChanges(report,{type:'all'})));
            setNote(note,result?.cancelled ? tr('已取消。','Cancelled.') : tr('已保存结构差异报告。','Structure report saved.'));
        } catch(e) {setNote(note,text(e.message),true);}
        finally {writing=false;exportRows.disabled=!all.length;exportAll.disabled=false;}
    }
    mic.onchange=()=>{
        try {report=structureChanges(source,{periodic:mic.checked});totals();refresh();}
        catch(e) {mic.checked=report.periodic;setNote(note,text(e.message),true);}
    };
    type.onchange=order.onchange=search.oninput=min.oninput=refresh;
    totals();refresh();panel.showModal();
    return panel;
}
