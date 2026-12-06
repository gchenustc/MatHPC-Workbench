import {mountViewport} from './visual/viewport.mjs';
import {valueColor} from './selection-panel.mjs';

const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(7))) : '—';
const MAX_RENDERED=6000;

export function mountVaspGeometry(root,{el,button,input,field,request,camera,onCamera,onLink}) {
    const dialog=el('dialog','vout-dialog vout-geometry-dialog'),head=el('header','vout-chart-head');
    const title=el('h2','');
    head.append(title,button('关闭结构预览',()=>dialog.close()));
    const controls=el('div','vout-actions');
    const color=input('checkbox',{checked:true}),arrow=input('checkbox',{checked:true});
    const reset=button('重置视图',()=>{viewport?.reset();if(viewport) onCamera?.(viewport.camera());});
    const link=button('定位此原子到轨迹',()=>void onLink?.(frame?.atoms[selected]?.id));
    link.hidden=!onLink;
    controls.append(field('按力模长着色',color),field('显示受力方向',arrow),reset,
        button('选中最大力原子',()=>select(maximum)),link);
    const notice=el('p','vout-caption'); notice.setAttribute('role','status');
    const canvas=el('canvas','swb-canvas vout-geometry'); canvas.tabIndex=0;
    canvas.setAttribute('aria-label','OUTCAR 坐标的三维预览，可旋转、缩放和选择原子');
    const legend=el('span','vout-caption vout-force-legend'),gradient=el('i'),labels=el('span');
    legend.append(gradient,labels);
    const selection=el('p','vout-atom-reading'); selection.setAttribute('role','status');
    dialog.append(head,notice,controls,canvas,legend,selection);
    root.append(dialog);

    let viewport,frame,maximum=-1,selected=-1,scale=0,maxForce=0,version=0,disposed=false;
    let visible,forces;
    function clearViewport() {
        viewport?.dispose(); viewport=frame=visible=forces=undefined;
    }
    function render() {
        if (!frame || !viewport) return;
        const atom=frame.atoms[selected];
        if (visible && atom) visible.add(selected);
        const vector=arrow.checked && atom && scale && forces[selected] > 0
            ? [{from:atom.position,to:atom.position.map((n,i)=>n+atom.force[i]*scale)}] : [];
        viewport.update(frame,selected,[],{renderMode:'ball-stick',visible,
            atomColor:color.checked && maxForce>0 ? (_atom,i)=>valueColor(forces[i]/maxForce) : null,
            vectors:vector,lighting:{material:'matte',direction:'left',intensity:.6},projection:'orthographic'});
        legend.hidden=!color.checked || !maxForce;
        labels.textContent='0 – '+fmt(maxForce)+' eV/Å';
        selection.textContent=atom ? '#'+atom.id+' '+atom.element+' · |F| '+fmt(forces[selected])+' eV/Å · Fx/Fy/Fz '+
            atom.force.map(fmt).join(' / ')+' eV/Å'+(selected===maximum ? ' · 最大力原子' : '') : '点击原子查看受力分量。';
    }
    function select(index) {
        if (!frame?.atoms[index]) return;
        selected=index;render();
    }
    color.addEventListener('change',render);
    arrow.addEventListener('change',render);
    dialog.addEventListener('close',()=>{if (!dialog.open) {version++;clearViewport();}});
    return {
        async open(row,atomId) {
            if (disposed || !row?.tables.includes('force')) return;
            const current=++version;
            clearViewport();controls.hidden=canvas.hidden=legend.hidden=true;selection.textContent='';
            title.textContent='第 '+row.step+' 步 · 结构与原子受力';
            notice.textContent='正在定位 OUTCAR 的位置和力表…';
            if (!dialog.open) dialog.showModal();
            try {
                const result=await request('geometry',{index:row.id});
                if (disposed || current!==version || !dialog.open) return;
                frame=result.frame;
                maximum=result.maximum-1;
                selected=frame.atoms[atomId-1] ? atomId-1 : maximum;
                forces=Float64Array.from(frame.atoms,atom=>Math.hypot(...atom.force));
                maxForce=forces[maximum] || 0;
                const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
                for (const {position} of frame.atoms) for (let i=0;i<3;i++) {
                    lo[i]=Math.min(lo[i],position[i]);hi[i]=Math.max(hi[i],position[i]);
                }
                const extent=frame.cell ? Math.max(...frame.cell.map(axis=>Math.hypot(...axis))) : Math.hypot(...hi.map((n,i)=>n-lo[i]));
                scale=maxForce>0 ? .22*(extent || 1)/maxForce : 0;
                const stride=Math.ceil(frame.atoms.length/MAX_RENDERED);
                if (stride>1) {
                    visible=new Set();
                    for (let i=0;i<frame.atoms.length;i+=stride) visible.add(i);
                    visible.add(maximum);visible.add(selected);
                }
                controls.hidden=canvas.hidden=false;
                viewport=mountViewport(canvas,{onPick:select,onCamera,onUnavailable:()=>{canvas.hidden=true;}});
                render();viewport.fit();viewport.setCamera(camera?.());
                notice.textContent=['OUTCAR 第 '+result.line+' 行',frame.atoms.length+' 个原子',
                    frame.cell ? '采用该步晶胞' : '当前步只有位置记录','箭头长度按本步最大力归一',
                    visible ? '画面采样显示原子，原子表保留全部数据' : ''].filter(Boolean).join(' · ');
            } catch (error) {
                if (!disposed && current===version) notice.textContent=error.message;
            }
        },
        dispose(){disposed=true;version++;clearViewport();if (dialog.open) dialog.close();}
    };
}
