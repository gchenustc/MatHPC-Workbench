import {rescaleEvent,rescaleDat} from './vasp-md-evidence.mjs';

// A small window over the run. Keep both endpoints of a block visible and
// navigate the existing OUTCAR records without silently opening another file.
export function openRescaleTable(root,{plan,rows,active,el,button,fmt,exportData,select}) {
    const dialog=el('dialog','vout-dialog vout-scale-dialog');
    const heading=el('header','vout-chart-head'),title=el('h2','','缩放与轨迹');
    dialog.setAttribute('aria-label',title.textContent);
    heading.append(title,button('关闭详情',()=>dialog.close()));
    const info=el('div','vout-scale-info');
    for (const value of [fmt(plan.begin)+' → '+fmt(plan.end)+' K','NSW '+plan.steps,'NBLOCK '+plan.stride,'SMASS −1'])
        info.append(el('span','',value));
    const table=el('table'),head=el('thead'),labels=el('tr'),body=el('tbody');
    for (const label of ['缩放步','估算目标 (K)','瞬时温度 (K)','预期写帧步']) {
        const th=el('th','',label);th.scope='col';labels.append(th);
    }
    head.append(labels);table.append(head,body);
    const note=el('p','vout-caption','点击步号查看 OUTCAR 记录。写帧步按间隔推算，实际帧请在轨迹中核对。');
    const details=el('details');
    details.append(el('summary','','如何读表'),el('p','vout-caption',
        '按 VASP 5.4.4 的固定晶胞算例估算。每个区块首步缩放速度，末步预期写入 XDATCAR。温度取自缩放步，缺失时留空。'),
        el('code','','T = TEBEG + (TEEND − TEBEG) × i / NSW'),
        el('p','vout-caption','i 是从 1 开始的缩放步号。即使输入了终温，末次缩放也可能早于最后一步。'));
    const actions=el('div','vout-actions'),position=el('span','vout-caption'),status=el('p','vout-caption');
    position.setAttribute('aria-live','polite');status.setAttribute('role','status');
    const limit=8;
    let start=Math.floor(Math.max(0,(active?.step || 1)-1)/plan.stride/limit)*limit;
    const prev=button('上一页',()=>{start-=limit;render();}),next=button('下一页',()=>{start+=limit;render();});
    const save=button('导出整段 DAT',async()=>{
        save.disabled=true;status.textContent='';
        try {
            const result=await exportData('vasp-rescale',rescaleDat(plan,rows));
            if (dialog.open) status.textContent=result?.cancelled ? '已取消保存。' : '已保存 DAT。';
        } catch(error) {
            if (dialog.open) status.textContent=error.message;
        } finally {save.disabled=false;}
    });
    function link(step) {
        const td=el('td');
        const jump=button(String(step),()=>{dialog.close();select(rows[step-1]);});
        jump.dataset.ionicStep=String(step);
        if (active?.step===step) jump.setAttribute('aria-current','step');
        td.append(jump);
        return td;
    }
    function render() {
        const end=Math.min(start+limit,plan.count);
        body.replaceChildren();
        for (let i=start;i<end;i++) {
            const event=rescaleEvent(plan,rows,i);
            if (!event) {
                status.textContent='运行段已变化，请重新打开缩放表。';
                body.replaceChildren();prev.disabled=next.disabled=save.disabled=true;return;
            }
            const tr=el('tr'),temp=el('td','',fmt(event.actual));
            if (event.source) temp.title=event.source;
            if (event.source==='OSZICAR')temp.append(el('small','','OSZICAR'));
            tr.append(link(event.step),el('td','',fmt(event.target)),temp,link(event.planned));
            body.append(tr);
        }
        position.textContent=(start+1)+'–'+end+' / '+plan.count;
        prev.hidden=next.hidden=plan.count<=limit;
        prev.disabled=start===0;next.disabled=end===plan.count;
    }
    actions.append(prev,position,next,save);
    dialog.append(heading,info,table,note,details,actions,status);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    root.append(dialog);render();dialog.showModal();
    return dialog;
}