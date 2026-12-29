import {researchUI,setNote,prettyNumber as fmt} from './research-ui.mjs';
import {blankBoard,draftBoard,plotPanel,composeBoard,gridCount,boardGrids,nearestSample,suggestInset,boardRangeEdits,panelMarker} from './figure-board.mjs';
import {clippingButton} from './plot-clipping.mjs';
import {reviewSeriesUnits} from './plot-ordinate-controls.mjs';
import {compactColumn} from './plot-column-labels.mjs';
import {plotFonts,withinPlot} from './publication-plot.mjs';
import {figureSaveReceipt,makeFigure} from './analysis-figure.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {findBonds} from './visual/bonds.mjs';

function snapshot(doc,view,label){
    const canvas=doc.createElement('canvas');
    const scale=Math.min(1700/view.w,1320/view.h);
    canvas.width=Math.max(80,Math.round(view.w*scale));canvas.height=Math.max(80,Math.round(view.h*scale));
    view.draw(canvas,{transparent:true,contain:true});
    return {label,png:canvas.toDataURL('image/png')};
}
function frameShot(doc,host,{frame,label,angstrom=true}){
    if(!frame?.atoms?.length)throw Error('missing');
    if(frame.atoms.length>20000)throw Error('large');
    const canvas=doc.createElement('canvas');canvas.className='swb-canvas fb-hidden';
    host.append(canvas);
    let view;
    try{
        view=mountViewport(canvas,{});
        view.update(frame,-1,[],{angstrom,renderMode:'ball-stick',projection:'orthographic',
            bonds:angstrom?findBonds(frame,new Map(),true).bonds:[],lighting:{material:'satin',direction:'left',intensity:.9}});
        view.fit();
        return snapshot(doc,view.publicationView(),label);
    }finally{view?.dispose();canvas.remove();}
}
export function openBoard(doc,parent,source,save){
    const ui=researchUI(doc);
    const {win,el,ref,btn,select,input,field,row,tr,text,dialog}=ui;
    const {panel,actions,main,signal}=dialog('sc-board',tr('科研组图','Figure layout'),
        {label:tr('组图操作','Layout tips'),sections:[
            {label:tr('取点和定位','Samples and insets'),text:tr('单击曲线选点，拖动插图调整位置。','Click a curve to pick a sample. Drag insets to reposition them.')},
            {label:tr('继续组图','Continue a figure'),text:tr('保存本机草稿后，可从其他结构或图表继续组图。草稿保留数据、标签和快照，不保留源文件连接。','Save a local draft to continue from another structure or plot. Drafts hold chart data, labels and snapshots without links to source files.')},
            {label:tr('共享坐标与导出','Shared axes and export'),text:tr('共享坐标不换算单位。SVG 和 PDF 中曲线为矢量，结构插图为 PNG。','Shared axes do not convert units. SVG and PDF retain vector curves and embed structures as PNG images.')}
        ]},parent);
    const note=s=>el('p','rs-sub',s),card=(s,...children)=>{
        const c=el('section','rs-card fb-card');c.append(el('h3','',s),...children);return c;
    };
    const status=ref(el('p','rs-note'),'board-status'),problem=ref(el('p','rs-note'),'board-error');
    const describe=e=>({
        labelLength:tr('轴、刻度或图例名称过长，请缩短至 500 个字符以内。','Shorten axis, tick or series labels to at most 500 characters.'),
        markerSize:tr('散点大小与数据行数不一致。','Marker sizes must match the number of samples.'),
        space:tr('子图过小，请增加尺寸或缩小字号。','Enlarge the panel or reduce the type size.'),
        ticks:tr('刻度重叠，请增大宽度或调整原图刻度。','Ticks overlap. Widen panels or change tick spacing in Plot Studio.'),
        pathTicks:tr('X 轴标签重叠。请加宽子图、减小字号，或在原图「X 轴比例与格式」中改用数字刻度。','X labels overlap. Widen panels, reduce the font or choose Use numbers under X scale and format in Plot Studio.'),
        xLabel:tr('共用 X 需要相同且非空的横轴标题。','Share X requires matching, nonempty X titles.'),
        xUnit:tr('共用 X 轴时，各子图的横坐标单位需一致。','Match X units before sharing the horizontal axis.'),
        yLabel:tr('共用 Y 需要相同且非空的左轴标题。','Share Y requires matching, nonempty left Y titles.'),
        ySides:tr('共用 Y 要求各子图都启用相同的左轴和右轴。','Share Y requires the same active left and right axes in every panel.'),
        yUnit:tr('共用 Y 的同一侧不能混用不同单位。','A shared Y side cannot mix different units.'),
        rLabel:tr('共用右轴需要相同且非空的右轴标题。','Shared right axes require matching, nonempty right Y titles.'),
        rUnit:tr('共用右轴不能混用不同单位。','A shared right axis cannot mix different units.'),
        rScale:tr('请先统一各图的右轴比例和方向，或关闭共用 Y。','Match right-axis scales and directions or turn off Share Y.'),
        xScale:tr('请先统一各图的 X 轴比例和方向，或关闭共用 X。','Match X scales and directions or turn off Share X.'),
        yScale:tr('请先统一各图的 Y 轴比例和方向，或关闭共用 Y。','Match Y scales and directions or turn off Share Y.'),
        xPrecision:tr('请在原图增加 X 轴小数位数，或改用自动格式。','Increase X decimals or switch to Auto in Plot Studio.'),
        yPrecision:tr('请在原图增加 Y 轴小数位数，或改用自动格式。','Increase Y decimals or switch to Auto in Plot Studio.'),
        rPrecision:tr('请在原图增加右 Y 轴小数位数，或改用自动格式。','Increase right Y decimals or switch to Auto in Plot Studio.'),
        logNoTicks:tr('对数范围内没有指定的主刻度，请在原图改用自动间隔。','No major ticks in the log range. Set the interval to Auto in Plot Studio.'),
        capacity:tr('子图数超出网格。请扩大网格或移除子图。','Choose a larger grid or remove a panel.'),
        dimensions:tr('单图边长至少 400 px，整图边长最多 5000 px，最多 1600 万像素。','Panel edges must be at least 400 px. The sheet is limited to 5000 px per side and 16 MP.'),
        sizes:tr('字号范围为 8 至 80。','Choose a type size from 8 to 80.'),
        stale:tr('其他窗口已更改草稿。请先导出当前图片，再重开组图。','Another window changed this draft. Export this image first, then reopen Figure layout.'),
        storage:tr('本机草稿不可用。仍可导出图片。','Local draft unavailable. You can still export an image.'),
        limit:tr('每个子图最多 100 万点、96 条曲线、8 张插图。请缩小范围或减少插图。','Limit each panel to 1M samples, 96 curves and 8 insets. Reduce data or images.'),
        missing:tr('此点没有可核实的结构。可从结构工作台添加手动插图。','No verified structure at this point. Add a manual inset from the structure viewer.'),
        large:tr('超过 2 万原子，请从结构工作台调整画面后插入。','Above 20,000 atoms, prepare a view in the structure viewer first.'),
        point:tr('此点缺失或在轴范围外，请选择其他数据点。','Sample is missing or outside the axes. Pick another point.'),
        image:tr('结构缩略图无效或过大。','Invalid or oversized structure thumbnail.'),
        anchor:tr('位置需在 0–100%，大小需在 12–65%。','Use 0–100% for position and 12–65% for size.')
    }[e?.reason==='pathTicks'?e.reason:e?.message]||text(e?.message||''))+
        (Array.isArray(e?.units)&&e.units.length>1?' '+compactColumn(e.units.join(' / '),72):'');
    const active=()=>panel.open&&panel.isConnected&&!signal.aborted;
    status.setAttribute('role','status');
    const alert=e=>setNote(status,describe(e),true);
    const format=select('board-format',[['svg','SVG'],...(win.rdtNative?.saveAnalysisPdf?[['pdf','PDF']]:[]),['png','PNG']]);
    format.setAttribute('aria-label',tr('组图导出格式','Layout export format'));
    format.onchange=()=>setNote(status,'');
    const exportBtn=btn(tr('导出组图','Export figure'),'board-export',exportBoard);
    const store=btn(tr('保存本机草稿','Save local draft'),'board-save',()=>write(false),'plain');
    const erase=btn(tr('清除本机草稿','Erase local draft'),'board-erase',()=>write(true),'plain');
    actions.prepend(store,format,exportBtn);
    const stage=el('section','fb-stage'),rail=el('aside','fb-rail'),view=el('div','fb-paper');
    const img=ref(el('img'),'board-image');img.alt=tr('组合图预览','Layout preview');img.draggable=false;
    const meta=note(''),tabs=el('div','fb-tabs');
    const checks=ref(el('div','rs-note'),'board-preflight');checks.setAttribute('role','status');checks.hidden=true;
    const undoFit=btn(tr('撤销范围调整','Undo fit'),'board-fit-undo',()=>changeRange(()=>ranges.undo()),'plain');
    undoFit.hidden=true;
    const footer=row(meta,undoFit);footer.classList.add('fb-meta');
    view.append(img);stage.append(tabs,view,problem,checks,footer,status);main.append(stage,rail);
    let board=blankBoard(),index=0,revision,rendered,url,frozen=true,pending,arm=false,timer,version=0;
    const ranges=boardRangeEdits(board);
    const readers=new WeakMap();
    const capture=()=>{
        if(source.view)return {panel:{kind:'structure',shot:snapshot(doc,source.view,source.label||'')}};
        return plotPanel(source.data,source.config);
    };
    const current=()=>board.panels[index],settings=board.settings;
    const num=(id,n,min,max)=>input('number','board-'+id,{value:n,min,max,step:1});
    const controls={
        layout:select('board-layout',boardGrids.map(x=>[x,x.replace('x',' × ')])),
        font:select('board-font',plotFonts.map(x=>[x,x])),size:num('size',20,8,80),width:num('width',1024,400,5000),height:num('height',740,400,5000),
        legend:select('board-legend',[['top',tr('顶部','Top')],['bottom',tr('底部','Bottom')],['upper-left',tr('图内左上','Inside left')],
            ['upper-right',tr('图内右上','Inside right')],['none',tr('隐藏','None')]]),
        legendOrder:select('board-legend-order',[
            ['panel',tr('各子图原顺序','Keep each panel’s order')],
            ['shared',tr('按首次出现统一顺序','Match order by first appearance')]]),
        labels:select('board-labels',[['abc','(a) (b) (c)'],['123','(1) (2) (3)'],['none',tr('无','None')]]),
        ...Object.fromEntries(['shareX','shareY','grid','transparent','notes'].map(k=>[k,input('checkbox','board-'+k)]))
    };
    function apply(){
        for(const [k,node] of Object.entries(controls))node[node.type==='checkbox'?'checked':'value']=settings[k];
    }
    for(const [k,node] of Object.entries(controls))node.oninput=()=>{
        settings[k]=node.type==='checkbox'?node.checked:node.type==='number'?node.valueAsNumber:node.value;
        schedule();
    };
    const add=btn(tr('加入当前图','Add current view'),'board-add',()=>{try{append(capture());}catch(e){alert(e);}});
    const earlier=btn(tr('前移','Earlier'),'board-prev',()=>move(-1),'plain');
    const later=btn(tr('后移','Later'),'board-next',()=>move(1),'plain');
    const remove=btn(tr('移除子图','Remove panel'),'board-remove',()=>{
        board.panels.splice(index,1);selectPanel(Math.max(0,index-1));
    },'plain');
    const title=input('text','board-title',{maxLength:160});
    title.oninput=()=>{
        const p=current();
        if(p.kind==='plot')p.model.title=title.value;else p.shot.label=title.value;
        schedule();showTabs();
    };
    const slots=card(tr('子图','Panels'),row(add,earlier,later,remove),field(tr('当前标题','Selected title'),title));
    const grid=card(tr('版式与标尺','Layout and axes'),
        row(field(tr('行 × 列','Rows × columns'),controls.layout),field(tr('编号','Labels'),controls.labels)),
        row(field(tr('单图宽 px','Panel width'),controls.width),field(tr('单图高 px','Panel height'),controls.height)),
        row(field(tr('字体','Font'),controls.font),field(tr('字号','Size'),controls.size)),
        row(field(tr('图例','Legends'),controls.legend),field(tr('网格','Grid'),controls.grid),field(tr('注释','Notes'),controls.notes)),
        field(tr('图例顺序','Legend order'),controls.legendOrder,tr('按完整曲线名匹配顺序，图例短名不参与匹配。','Match by full series name. Legend aliases do not affect the order.')),
        note(tr('共用轴须同名、同单位。未声明时请自行核对。','Shared axes need matching titles and units. Check undeclared units manually.')),
        row(field(tr('共用 X','Share X'),controls.shareX),field(tr('共用 Y','Share Y'),controls.shareY),field(tr('透明','Transparent'),controls.transparent)));
    const choose=select('board-curve',[]),point=num('point',1,1,1),values=ref(note(''),'board-values');
    const auto=btn(tr('读取对应结构','Read linked structure'),'board-auto',loadFrame);
    const manual=select('board-shot',[]);
    const attach=btn(tr('插入所选快照','Insert snapshot'),'board-attach',()=>{
        const shot=manual.value==='source'?pending?.panel.shot:board.panels[Number(manual.value)]?.shot;
        if(shot)insert(shot,false);
    },'plain');
    const inserts=el('div','fb-inserts');
    const inset=card(tr('数据点与结构插图','Sample and structure'),
        row(field(tr('曲线','Series'),choose),field(tr('数据行','Row'),point)),values,auto,
        row(field(tr('手动快照','Manual snapshot'),manual),attach),
        note(tr('手动插图请核对结构与数据行。','Check that the snapshot matches the selected row.')),inserts);
    rail.append(slots,inset,grid,card(tr('本机草稿','Local draft'),note(tr('保存时写入数据、标签和快照。','Saves data, labels and snapshots.')),erase));
    function busy(on){
        frozen=on;rail.inert=on;tabs.inert=on;store.disabled=on||revision===undefined;erase.disabled=store.disabled;
        checks.inert=on;undoFit.disabled=on||!rendered;
        format.disabled=on;
        exportBtn.disabled=on||!save||!rendered;
    }
    function changeRange(edit){
        if(frozen||!rendered||!active())return;
        try{
            const preview=edit();
            if(!preview)return;
            setNote(status,'');draw(preview);
            (undoFit.hidden?tabs.querySelector('[aria-pressed=true]'):undoFit)?.focus({preventScroll:true});
        }catch(e){alert(e);}
    }
    function showPreflight(items=[]) {
        checks.replaceChildren();
        checks.hidden=!items.length;
        if(!items.length)return;
        const groups=new Map(),unitChecks=new Set();
        for(const {panel:idx,code,count,axis,unit} of items) {
            const row=groups.get(idx)??[];
            groups.set(idx,row);
            if(code==='unitMissing'||code==='xUnitMixed')unitChecks.add(idx);
            const help={
                unitMissing:()=>{
                    const side=axis==='x'?'X':axis==='r'?tr('右 Y','right Y'):tr('左 Y','left Y');
                    const known=compactColumn(unit,20);
                    return tr('共用 '+side+' · '+count+' 条未声明单位，请核对 '+known,
                        'Shared '+side+' · '+count+' series without units. Check against '+known);
                },
                xUnitMixed:()=>tr('X 轴混用 '+count+' 种单位，未换算',count+' X units on one scale without conversion'),
                skippedMarkers:()=>tr(count+' 组散点的取点间隔跳过了范围内全部有效点',
                    'Marker intervals skip all in-range points in '+count+' scatter series'),
                samples:()=>tr(count+' 个样本超出坐标范围',count+(count===1?' sample':' samples')+' outside the displayed limits'),
                bars:()=>tr(count+' 组误差棒超出坐标范围',count+(count===1?' clipped error set':' clipped error sets')),
                referenceOutside:()=>tr(count+' 项参考标记在图外',count+(count===1?' reference':' references')+' outside the plot'),
                referenceCut:()=>tr(count+' 个区间仅部分可见',count+(count===1?' band':' bands')+' partially visible'),
                referenceShort:()=>tr(count+' 条参考标签缩略',count+(count===1?' reference label':' reference labels')+' shortened'),
                referenceHidden:()=>tr(count+' 条参考标签空间不足',count+(count===1?' reference label':' reference labels')+' hidden for lack of space'),
                title:()=>tr('标题缩略','title shortened'),
                xLabel:()=>tr('X 轴标签缩略','X-axis label shortened'),
                yLabel:()=>tr('Y 轴标签缩略','Y-axis label shortened'),
                rLabel:()=>tr('右 Y 轴标签缩略','Right Y label shortened'),
                legendTitle:()=>tr('图例标题缩略','legend title shortened'),
                legendDuplicate:()=>tr(count+' 条图例显示名称重复',count+' legend entries look identical'),
                legend:()=>tr(count+' 条图例文字缩略',count+(count===1?' legend entry':' legend entries')+' shortened'),
                note:()=>tr('注释缩略','note shortened')
            };
            if(help[code]) row.push(help[code]());
        }
        checks.append(el('strong','',tr('导出前检查','Export preflight')));
        const list=el('ul');
        const sheet=rendered;
        for(const [idx,row] of groups){
            const name=tr('子图 ','Panel ')+(panelMarker(settings.labels,idx)||idx+1);
            const item=el('li');
            const p=board.panels[idx],label=p.model?.title||p.shot?.label;
            const heading=el('strong','',name+(label?' · '+label:''));
            heading.title=heading.textContent;
            item.append(heading,el('span','',row.join(tr('，',', '))));
            if(unitChecks.has(idx)){
                const trigger=btn(tr('核对单位','Review units'),'board-units-'+idx,()=>{
                    if(!active()||frozen||rendered!==sheet)return;
                    reviewSeriesUnits(ui,panel,trigger,{curves:p.model.curves,
                        title:name+tr(' · 曲线单位',' · Series units'),
                        hint:tr('只显示曲线声明的单位。请回原数据核对，或关闭对应轴的共用。数值未换算。',
                            'Only declared units are shown. Check the source or uncheck the shared axis. Values are unchanged.')});
                },'plain');
                trigger.setAttribute('aria-haspopup','dialog');
                trigger.setAttribute('aria-label',name+' · '+trigger.textContent);
                item.append(trigger);
            }
            const summary=sheet.positions[idx].plot?.clipping;
            if(summary){
                const trigger=clippingButton(ui,panel,summary,axes=>changeRange(()=>ranges.fit(idx,axes)),{
                    panelLabel:name,shared:ranges.sharedAxes(summary.axes),
                    isCurrent:()=>active()&&!frozen&&rendered===sheet
                });
                trigger.dataset.rs='board-review-'+idx;
                item.append(trigger);
            }
            list.append(item);
        }
        checks.append(list);
    }
    function schedule(){
        win.clearTimeout(timer);rendered=undefined;exportBtn.disabled=true;
        checks.inert=true;undoFit.disabled=true;
        setNote(status,'');timer=win.setTimeout(draw,100);
    }
    function draw(preview){
        win.clearTimeout(timer);
        rendered=undefined;exportBtn.disabled=true;
        undoFit.hidden=!ranges.canUndo();undoFit.disabled=true;
        if(url)URL.revokeObjectURL(url);url=undefined;img.hidden=true;meta.textContent='';showPreflight();
        try{
            if(!current()){setNote(problem,tr('添加一张图开始排版。','Add a panel to start.'));return;}
            rendered=preview??composeBoard(board,{preview:true});
            checks.inert=frozen;undoFit.disabled=frozen;
            showPreflight(rendered.preflight);
            url=URL.createObjectURL(new Blob([rendered.svg],{type:'image/svg+xml;charset=utf-8'}));
            img.src=url;img.hidden=false;exportBtn.disabled=frozen||!save;
            meta.textContent=rendered.width+' × '+rendered.height+' px · '+board.panels.length+' / '+gridCount(settings.layout)+
                tr(' 张子图 · 导出时空格留白',' panels · Unused slots export blank');
            setNote(problem,'');
        }catch(e){setNote(problem,describe(e),true);}
    }
    function showTabs(){
        tabs.replaceChildren(...board.panels.map((p,i)=>{
            const name=p.kind==='plot'?p.model.title:p.shot.label;
            const b=btn((i+1)+' · '+(name||(p.kind==='plot'?tr('图表','Plot'):tr('结构','Structure'))),'board-panel-'+i,()=>selectPanel(i),'plain');
            b.setAttribute('aria-pressed',String(i===index));b.title=b.textContent;return b;
        }));
    }
    function move(d){
        const a=board.panels;
        if(!a[index+d])return;
        [a[index],a[index+d]]=[a[index+d],a[index]];selectPanel(index+d);
    }
    function append({panel:p,getFrame}){
        if(board.panels.length>=6)return alert(Error('capacity'));
        if(board.panels.length>=gridCount(settings.layout)){
            settings.layout=board.panels.length<2?'1x2':board.panels.length<4?'2x2':'2x3';apply();
        }
        if(getFrame)readers.set(p,getFrame);
        board.panels.push(p);selectPanel(board.panels.length-1);
    }
    function selectPanel(i){
        version++;index=i;const p=current();
        earlier.disabled=i===0;later.disabled=i>=board.panels.length-1;remove.disabled=title.disabled=!p;
        add.disabled=board.panels.length>=6;
        title.value=p?.model?.title??p?.shot?.label??'';
        inset.hidden=p?.kind!=='plot';
        if(!inset.hidden){
            choose.replaceChildren(...p.model.curves.map((c,j)=>new win.Option(c.label||'Y'+(j+1),j)));
            manual.replaceChildren();
            if(pending?.panel.shot)manual.add(new win.Option(tr('当前结构','Current view'),'source'));
            board.panels.forEach((q,j)=>{if(q.shot)manual.add(new win.Option((j+1)+' · '+q.shot.label,j));});
            attach.disabled=manual.disabled=!manual.options.length;
            auto.hidden=!readers.has(p);
            const last=p.insets.at(-1);
            if(last){choose.value=last.curve;point.value=last.index+1;updatePoint();}else choose.onchange();
            editInsets();
        }
        showTabs();draw();
    }
    function chosen(){
        const curve=+choose.value,index=point.valueAsNumber-1,c=current()?.model?.curves[curve];
        return {curve,index,c,x:c?.x[index],y:c?.y[index]};
    }
    function updatePoint(){
        const {c,x,y}=chosen();point.max=c?.x.length||1;
        values.textContent='X = '+fmt(x)+'   ·   Y = '+fmt(y)+'   ·   n = '+(c?.x.length||0);
        auto.disabled=!Number.isFinite(x)||!Number.isFinite(y);
    }
    choose.onchange=()=>{
        const c=chosen().c;
        point.value=Math.max(1,1+(c?.x.findIndex((x,i)=>Number.isFinite(x)&&Number.isFinite(c.y[i]))??-1));
        updatePoint();
    };
    point.oninput=updatePoint;
    function locate(e){
        if(!rendered||frozen)return;
        const r=img.getBoundingClientRect(),x=(e.clientX-r.left)*rendered.width/r.width,y=(e.clientY-r.top)*rendered.height/r.height;
        const i=rendered.positions.findIndex(p=>x>=p.left&&x<p.left+p.w&&y>=p.top&&y<p.top+p.h);
        if(!board.panels[i])return;
        const rec=rendered.positions[i];
        const k=rec.boxes?.findLastIndex(b=>x>=rec.left+b.x&&x<=rec.left+b.x+b.w&&y>=rec.top+b.y&&y<=rec.top+b.y+b.h)??-1;
        return {r,x,y,i,rec,k};
    }
    let dragging,handled=false;
    const cancelMove=()=>{
        if(!dragging)return;
        const {ghost,id}=dragging;
        dragging=undefined;ghost.remove();img.style.cursor='';
        if(img.hasPointerCapture(id))img.releasePointerCapture(id);
    };
    img.onpointerdown=e=>{
        if(e.button!==0||!e.isPrimary||dragging)return;
        handled=false;
        const hit=locate(e);if(!hit||hit.k<0)return;
        const {i,k,rec,r}=hit,box=rec.boxes[k],item=board.panels[i].insets[k];
        const ghost=el('div','fb-ghost'),preview=el('img');
        preview.src=item.shot.png;preview.alt='';ghost.hidden=true;ghost.append(preview);view.append(ghost);
        const area=view.getBoundingClientRect(),sx=r.width/rendered.width,sy=r.height/rendered.height;
        Object.assign(ghost.style,{width:box.w*sx+'px',height:box.h*sy+'px'});
        dragging={ghost,item,i,k,id:e.pointerId,layout:rendered,move(evt){
            const dx=evt.clientX-e.clientX,dy=evt.clientY-e.clientY;
            const spanX=(rec.plot.w-box.w)*sx,spanY=(rec.plot.h-box.h)*sy;
            const clamp=n=>Math.max(0,Math.min(100,Math.round(n)));
            this.x=spanX>0?clamp(item.x+dx*100/spanX):item.x;
            this.y=spanY>0?clamp(item.y+dy*100/spanY):item.y;
            if(Math.hypot(dx,dy)>=3)ghost.hidden=false;
            ghost.style.left=(r.left-area.left-view.clientLeft+(rec.left+rec.plot.left)*sx+spanX*this.x/100)+'px';
            ghost.style.top=(r.top-area.top-view.clientTop+(rec.top+rec.plot.top)*sy+spanY*this.y/100)+'px';
        }};
        handled=true;img.setPointerCapture(e.pointerId);img.style.cursor='grabbing';
    };
    img.onpointermove=e=>{
        if(!dragging){img.style.cursor=locate(e)?.k>=0?'grab':'';return;}
        if(e.pointerId===dragging.id)dragging.move(e);
    };
    img.onpointerup=e=>{
        const drag=dragging;
        if(!drag||e.pointerId!==drag.id)return;
        if(!frozen&&drag.layout===rendered){
            drag.move(e);
            if(!drag.ghost.hidden){drag.item.x=drag.x;drag.item.y=drag.y;}
            if(drag.i!==index)selectPanel(drag.i);else{editInsets();draw();}
            choose.value=drag.item.curve;point.value=drag.item.index+1;updatePoint();
            inserts.children[drag.k]?.scrollIntoView({block:'nearest'});
        }
        cancelMove();
    };
    img.onlostpointercapture=img.onpointercancel=cancelMove;
    panel.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&dragging){e.preventDefault();e.stopPropagation();cancelMove();}
    },true);
    img.onclick=e=>{
        if(handled){handled=false;return;}
        const hit=locate(e);if(!hit||hit.k>=0)return;
        const {rec,i,x,y}=hit;
        const sample=rec.plot&&nearestSample(board.panels[i],rec.plot,x-rec.left,y-rec.top);
        if(i!==index)selectPanel(i);
        if(sample){choose.value=sample.curve;point.value=sample.index+1;updatePoint();inset.scrollIntoView({block:'nearest'});}
    };
    function checked(){
        const q=chosen(),plot=rendered?.positions[index]?.plot;
        if(!plot||!withinPlot(plot,q.c,q.x,q.y))throw Error('point');
        if(current().insets.length>=8)throw Error('limit');
        return q;
    }
    async function loadFrame(){
        try{
            const {curve,index:i}=checked(),v=version;
            busy(true);setNote(status,tr('正在核对所选行的实际坐标…','Checking the source coordinates for this row…'));
            const record=await readers.get(current())(curve,i,signal);
            if(v!==version||signal.aborted)return;
            if(!record?.frame)throw Error('missing');
            insert(frameShot(doc,panel,record),true);
        }catch(e){if(!signal.aborted)alert(e);}
        finally{busy(false);}
    }
    function insert(shot,linked){
        try{
            const {curve,index:i,x}=checked(),p=current(),plot=rendered.positions[index].plot;
            const item={curve,index:i,shot,label:shot.label||'X = '+fmt(x),linked,size:34};
            p.insets.push({...item,...suggestInset(p,plot,item,settings.size)});
            editInsets();draw();setNote(status,(linked?tr('已核对来源','Source checked'):tr('手动快照','Manual snapshot'))+' · '+shot.label);
            inserts.lastElementChild?.scrollIntoView({block:'nearest'});
        }catch(e){alert(e);}
    }
    function editInsets(){
        const p=current();inserts.replaceChildren();
        p.insets.forEach((a,k)=>{
            const label=input('text','board-caption-'+k,{maxLength:160,value:a.label});
            label.oninput=()=>{a.label=label.value;schedule();};
            const group=el('div','fb-item'),coords=row();
            for(const [key,s,min,max] of [['x','X %',0,100],['y','Y %',0,100],['size',tr('大小 %','Size %'),12,65]]){
                const n=num(key+'-'+k,a[key],min,max);
                n.oninput=()=>{a[key]=n.valueAsNumber;schedule();};coords.append(field(s,n));
            }
            const c=p.model.curves[a.curve];
            const arrange=btn(tr('避开曲线','Find space'),'board-place-'+k,()=>{
                if(timer&&!rendered)draw();
                const plot=rendered?.positions[index]?.plot;
                if(!plot)return;
                Object.assign(a,suggestInset(p,plot,a,settings.size));editInsets();draw();
            },'plain');
            group.append(row(note((a.linked?tr('来源已核对','Source checked'):tr('手动快照','Manual snapshot'))+' · '+c.label+' · #'+(a.index+1)+' · X = '+fmt(c.x[a.index])),arrange),
                row(field(tr('图注','Caption'),label),btn(tr('移除','Remove'),'board-detach-'+k,()=>{p.insets.splice(k,1);editInsets();draw();},'plain')),coords);
            inserts.append(group);
        });
    }
    async function write(remove){
        if(remove&&!arm){
            arm=true;erase.textContent=tr('确认清除本机草稿','Confirm erase draft');
            win.setTimeout(()=>{arm=false;erase.textContent=tr('清除本机草稿','Erase local draft');},4000);return;
        }
        try{
            busy(true);
            if(!remove){if(!current())throw Error('capacity');composeBoard(board);}
            const saved=await draftBoard(win.indexedDB,{revision,board:remove?undefined:board});
            erase.textContent=tr('清除本机草稿','Erase local draft');
            revision=saved.revision;arm=false;
            setNote(status,remove?tr('已清除本机草稿，当前窗口的预览仍保留。','Local draft erased. The preview remains open.'):
                tr('草稿已存至本机。可从其他图表或结构窗口继续。','Draft saved on this computer. Continue from another plot or structure.'));
        }catch(e){alert(e);}finally{busy(false);}
    }
    async function exportBoard(){
        if(frozen||!save||!rendered||!active())return;
        setNote(status,'');
        busy(true);
        try{
            const {svg,width,height,preflight}=composeBoard(board);
            if (preflight.some(({code})=>code==='samples'||code==='bars') && !win.confirm(tr('部分数值或误差棒超出当前坐标范围。保留此范围并导出？','Some samples or error bars are outside the displayed limits. Export with these limits?'))){
                if(active())setNote(status,tr('已取消组图导出。','Figure export cancelled.'));
                return;
            }
            const data=await makeFigure({renderSvg:()=>svg},{format:format.value,width,height},doc);
            if(!active())return;
            const saved=await save({...data,kind:'figure-layout'});
            if(!active())return;
            const messages={
                cancelled:tr('已取消组图导出。','Figure export cancelled.'),
                saved:tr('已导出组图。','Figure exported.'),
                requested:tr('已提交组图导出请求。','Figure export requested.'),
                download:tr('已请求下载，请在浏览器中确认。','Download requested. Check your browser.')
            };
            setNote(status,messages[figureSaveReceipt(saved,tr)]);
        }catch(e){if(active())alert(e);}
        finally{if(active())busy(false);}
    }
    signal.addEventListener('abort',()=>{cancelMove();win.clearTimeout(timer);if(url)URL.revokeObjectURL(url);});
    panel.showModal();busy(true);apply();
    (async()=>{
        try{
            const saved=await draftBoard(win.indexedDB);
            if(signal.aborted)return;
            revision=saved.revision;
            if(saved.board){
                if(saved.board.panels.length>6)throw Error('capacity');
                composeBoard(saved.board);board.panels=saved.board.panels;Object.assign(settings,saved.board.settings);apply();
            }else if(source.view){settings.layout='1x1';apply();}
        }catch(e){alert(e);}
        if(signal.aborted)return;
        try{
            pending=capture();
            if(board.panels.length<6)append(pending);
            else {selectPanel(0);setNote(status,tr('子图已满。移除一张后再加入当前图，或手动插入当前结构。','All slots filled. Remove a panel to add this view, or insert a manual snapshot.'));}
        }catch(e){selectPanel(0);alert(e);}
        busy(false);
    })();
    return panel;
}
