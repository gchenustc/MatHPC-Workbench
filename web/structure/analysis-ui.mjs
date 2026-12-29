// Analysis screens build their own controls with stable action labels/keys.
// Decorate only those controls, leaving filenames, curve labels and imported
// text untouched. Unknown actions remain fully usable as labeled buttons.
const glyphs=new Map([
    ['folderOpen',['打开远程目录']],
    ['pin',['置顶到首页','取消首页置顶']],
    ['jobs',['查看作业']],
    ['play',['继续上次分析','scan']],
    ['chart',['plot','多算例汇总','Read data','读取数据']],
    ['cube',['在工作台打开结构']],
    ['compare',['查看改动']],
    ['fileCode',['编辑该区块原文','配置 NEB 输入']],
    ['check',['暂存参数改动','暂存原文改动','apply-style']],
    ['history',['撤销上一次暂存','恢复到暂存版本','reset-plot']],
    ['undo',['plot-undo']],['redo',['plot-redo']],
    ['archive',['保存项目副本 ZIP','复用本机 CP2K 模板']],
    ['upload',['导出到远程…']],
    ['sliders',['open-styles']],
    ['save',['save-figure','save-style','保存图表']],
    ['trash',['delete-style']],
    ['stop',['cancel']],
    ['shield',['结果可信度检查','检查当前输入','review']],
    ['chart',['能带与态密度','单步 SCF 曲线','投影态密度','绘制此原子曲线','NEB 能量剖面']],
    ['cube',['查看该步结构','在结构工作台查看此步','打开输入中的结构','open-reference','open-frame','打开结构工作台']],
    ['compare',['多算例对比','续跑与算例对比','对比输入','对比原始输入']],
    ['refresh',['刷新','更新数据','刷新日志','重新读取','重新加载','refresh-log','refresh-dump']],
    ['fileCode',['核对原文','编辑输入文件','完整重读','reread-log','在项目编辑器中定制']],
    ['table',['原子力与磁矩表','读取原子数据','读取配套文件','dump-columns']],
    ['link',['关联到结构','choose-structure','定位到轨迹','读取日志列出的文件']],
    ['stop',['停止读取','取消读取','取消扫描','cancel-read']],
    ['close',['关闭','关闭分析','关闭电子结构','返回目录','close']],
    ['download',['导出 DAT','导出当前曲线 DAT','导出全部列 DAT','导出可见区间 DAT','导出 .inp','导出完整项目 ZIP','导出扫描项目 ZIP','export']],
    ['image',['导出图表 PNG','导出 PNG','导出 SVG']],
    ['trash',['删除已保存会话','删除会话']],
    ['copy',['复制','复制输入','复制到剪贴板']],
    ['save',['保存分析会话','保存会话','保存到本机','保存模板']],
    ['sliders',['打开扩展分析','打开项目编辑器','apply-metadata']],
    ['left',['previous']],['right',['next']]
].flatMap(([icon,names])=>names.map(name=>[name,icon])));

export function actionIcon(control,key){
    const icon=glyphs.get(key);
    if(icon && control.dataset)control.dataset.glyph=icon;
    return control;
}

// Change only the width allocated to the existing plot. Keeping the same DOM
// preserves hovered records, file mappings, axes, comparison and plot state.
export function plotWidthControl(layout,toolbar,tr=zh=>zh) {
    const button=layout.ownerDocument.createElement('button');
    button.type='button';button.className='rdt-plot-width';
    const apply=wide=>{
        layout.classList.toggle('rdt-plot-wide',wide);
        button.textContent=wide?tr('显示侧栏','Show sidebar'):tr('加宽图表','Widen plot');
        button.title=wide?tr('恢复图表侧栏 (Esc)','Restore the plot sidebar (Esc)'):tr('暂时收起图表侧栏','Temporarily hide the plot sidebar');
        button.dataset.glyph=wide?'expandRail':'panel';
        button.setAttribute('aria-pressed',String(wide));
    };
    button.onclick=()=>apply(!layout.classList.contains('rdt-plot-wide'));
    layout.addEventListener('keydown',event=>{
        if(event.key==='Escape' && !event.defaultPrevented && !event.isComposing &&
           layout.classList.contains('rdt-plot-wide') && !event.target.closest('dialog')){
            event.preventDefault();apply(false);button.focus({preventScroll:true});
        }
    });
    apply(false);toolbar.append(button);
    return button;
}
