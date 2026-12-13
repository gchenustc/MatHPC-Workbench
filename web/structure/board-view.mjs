import {researchUI,setNote,prettyNumber as fmt} from './research-ui.mjs';
import {blankBoard,draftBoard,plotPanel,composeBoard,gridCount,boardGrids,nearestSample} from './figure-board.mjs';
import {plotFonts} from './publication-plot.mjs';
import {makeFigure} from './analysis-figure.mjs';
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
    const {win,el,ref,btn,select,input,field,row,tr,text,dialog}=researchUI(doc);
    const {panel,actions,main,signal}=dialog('sc-board',tr('科研组图','Figure layout'),
        tr('单击曲线选点。将草稿存到本机后，可从其他结构或图表继续组图。','Click a curve to pick a sample. Save a local draft to continue from another structure or plot.'),parent);
    const note=s=>el('p','rs-sub',s),card=(s,...children)=>{
        const c=el('section','rs-card fb-card');c.append(el('h3','',s),...children);return c;
    };
    const status=ref(el('p','rs-note'),'board-status'),problem=ref(el('p','rs-note'),'board-error');
    const describe=e=>({
        space:tr('子图过小，请增加尺寸或缩小字号。','Enlarge the panel or reduce the type size.'),
        ticks:tr('刻度重叠，请增大宽度或调整原图刻度。','Ticks overlap. Widen panels or change tick spacing in Plot Studio.'),
        xLabel:tr('共享 X 范围需要相同且非空的轴标题和单位。','Shared X limits require identical, nonempty labels and units.'),
        yLabel:tr('共享 Y 范围需要相同且非空的轴标题和单位。','Shared Y limits require identical, nonempty labels and units.'),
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
    }[e?.message]||text(e?.message||''));
    const alert=e=>setNote(status,describe(e),true);
    const format=select('board-format',[['svg','SVG'],['pdf','PDF'],['png','PNG']]);
    const exportBtn=btn(tr('导出组图','Export figure'),'board-export',exportBoard);
    const store=btn(tr('保存本机草稿','Save local draft'),'board-save',()=>write(false),'plain');
    const erase=btn(tr('清除本机草稿','Erase local draft'),'board-erase',()=>write(true),'plain');
    actions.prepend(store,format,exportBtn);
    const stage=el('section','fb-stage'),rail=el('aside','fb-rail'),view=el('div','fb-paper');
    const img=ref(el('img'),'board-image');img.alt=tr('组合图预览','Layout preview');img.draggable=false;
    const meta=note(''),tabs=el('div','fb-tabs');
    view.append(img);stage.append(tabs,view,problem,meta,status);main.append(stage,rail);
    let board=blankBoard(),index=0,revision,rendered,url,frozen=true,pending,arm=false,timer,version=0;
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
        note(tr('单击图中数据点选行。手动插图需自行核对结构，草稿不保存源文件连接。','Click the chart to pick a row. Verify manual snapshots yourself. Drafts do not retain source connections.')),inserts);
    rail.append(slots,inset,grid,card(tr('本机草稿','Local draft'),note(tr('仅在保存时写入图中数据、标签与结构位图。组图中的曲线保留矢量，结构为 PNG。','Save stores chart data, labels and structure images on this computer. Curves stay vector in SVG and PDF. Structures are PNG.')),erase));
    function busy(on){
        frozen=on;rail.inert=on;tabs.inert=on;store.disabled=on||revision===undefined;erase.disabled=store.disabled;
        exportBtn.disabled=on||!save||!rendered;
    }
    function schedule(){
        win.clearTimeout(timer);rendered=undefined;exportBtn.disabled=true;
        setNote(status,'');timer=win.setTimeout(draw,100);
    }
    function draw(){
        win.clearTimeout(timer);
        rendered=undefined;exportBtn.disabled=true;
        if(url)URL.revokeObjectURL(url);url=undefined;img.hidden=true;meta.textContent='';
        try{
            if(!current()){setNote(problem,tr('添加一张图开始排版。','Add a panel to start.'));return;}
            rendered=composeBoard(board,{preview:true});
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
    img.onclick=e=>{
        if(!rendered||frozen)return;
        const r=img.getBoundingClientRect(),x=(e.clientX-r.left)*rendered.width/r.width,y=(e.clientY-r.top)*rendered.height/r.height;
        const i=rendered.positions.findIndex(p=>x>=p.left&&x<p.left+p.w&&y>=p.top&&y<p.top+p.h);
        if(!board.panels[i])return;
        const rec=rendered.positions[i];
        const sample=rec.plot&&nearestSample(board.panels[i],rec.plot,x-rec.left,y-rec.top);
        if(i!==index)selectPanel(i);
        if(sample){choose.value=sample.curve;point.value=sample.index+1;updatePoint();inset.scrollIntoView({block:'nearest'});}
    };
    function checked(){
        const q=chosen(),plot=rendered?.positions[index]?.plot;
        if(!plot||!Number.isFinite(q.x)||!Number.isFinite(q.y)||q.x<plot.xmin||q.x>plot.xmax||q.y<plot.ymin||q.y>plot.ymax)throw Error('point');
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
            const {curve,index:i,x,y}=checked(),p=current(),plot=rendered.positions[index].plot;
            p.insets.push({curve,index:i,shot,label:shot.label||'X = '+fmt(x),linked,
                x:x<(plot.xmin+plot.xmax)/2?94:6,y:y>(plot.ymin+plot.ymax)/2?93:7,size:34});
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
            group.append(note((a.linked?tr('来源已核对','Source checked'):tr('手动快照','Manual snapshot'))+' · '+c.label+' · #'+(a.index+1)+' · X = '+fmt(c.x[a.index])),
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
        busy(true);
        try{
            const {svg,width,height}=composeBoard(board);
            const data=await makeFigure({renderSvg:()=>svg},{format:format.value,width,height},doc);
            if(signal.aborted)return;
            const saved=await save({...data,kind:'figure-layout'});
            setNote(status,saved===false||saved?.cancelled?tr('已取消。','Cancelled.'):tr('已导出组图。','Figure exported.'));
        }catch(e){alert(e);}finally{busy(false);}
    }
    signal.addEventListener('abort',()=>{win.clearTimeout(timer);if(url)URL.revokeObjectURL(url);});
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
