import {defaultAppearance,legendOrder,sizeSyncPlan,strokes,symbols,symbolsOnly} from './plot-appearance.mjs';

// A draft that is still visible must report its error. When the user turns
// its feature off, restore only the unfinished field, keeping valid choices.
function rememberNumber(input,fallback,write){
    let last=fallback;
    const track=()=>{
        if(input.validity.valid&&(input.value!==''||fallback==='')){
            last=input.value===''?'':input.valueAsNumber;
            return true;
        }
        return false;
    };
    input.addEventListener('input',track);
    return hidden=>{
        if(!track()&&hidden){
            input.value=last;
            write?.(last);
        }
    };
}

// Editing the legend never reorders source data, error columns or inset anchors.
export function styleControls(ui,{cfg,block,check,number,grid,getCurves,render,onRemove,onRename,onSync,ordinates}){
    const {el,ref,field,row,btn,input,select,tr}=ui;
    const auto=tr('自动','Auto');
    const lineNames=[tr('实线','Solid'),tr('虚线','Dashed'),tr('点线','Dotted'),tr('点划线','Dash-dot')];
    const lines=strokes.map((key,i)=>[key,lineNames[i]]);
    const shapes=[tr('圆形','Circle'),tr('方形','Square'),tr('菱形','Diamond'),tr('三角形','Triangle'),tr('十字','Cross')];
    const color=name=>cfg[name]=input('color',name);
    const choice=(name,items)=>cfg[name]=select(name,items);
    const optional=n=>Object.assign(n,{placeholder:auto});
    const more=(id,title=tr('展开更多','More options'))=>{
        const d=ref(el('details','rs-more'),id);
        d.append(el('summary','',title));
        return d;
    };
    const lineControls=key=>{
        const c=el('div','rs-pen');
        c.append(field(tr('颜色','Color'),color(key+'Color')),field(tr('线型','Style'),choice(key+'Style',lines)),
            field(tr('线宽 (px)','Width (px)'),number(key+'Width',.25,24)));
        return c;
    };
    const channels=block(tr('曲线与叠加','Curves and overlays'),'series',true);
    const list=el('div','rs-series');
    const overlay=more('overlay',tr('叠加数据','Overlay data'));
    const width=field(tr('默认线宽 (px)','Default width (px)'),number('lineWidth',.25,24),
        tr('未单独指定线宽的曲线沿用此值。','Used by curves with no individual width.'));
    width.classList.add('rs-inline-setting');
    channels.append(width,ordinates.bar,list,overlay);
    const frame=block(tr('画框与网格','Frame and grid'),'frame',true);
    const frameMore=more('frame-more');
    const sides=key=>{
        const items=el('div','rs-sides');
        const links=[['Left',tr('左','Left')],['Right',tr('右','Right')],['Top',tr('上','Top')],['Bottom',tr('下','Bottom')]];
        for(const [side,label] of links){
            const box=check(key+side);
            box.setAttribute('aria-label',(key==='frame'?tr('画框','Frame'):tr('刻度','Ticks'))+' '+label);
            items.append(field(label,box));
        }
        return items;
    };
    frame.append(lineControls('frame'),field(tr('显示网格','Show grid'),check('grid')),frameMore);
    const sub=title=>el('strong','rs-style-sub',title);
    const divisions=tr('相邻主刻度之间的次刻度数，0 为关闭。十倍对数区间设为 8 可标出 2 至 9 倍。','Minor ticks between major ticks. Set 0 to disable or 8 for multiples 2–9 within a log decade.');
    frameMore.append(sub(tr('画框边线','Frame edges')),sides('frame'),sub(tr('刻度位置','Tick sides')),sides('tick'),
        field(tr('刻度方向','Tick direction'),choice('tickDirection',[['out',tr('向外','Out')],['in',tr('向内','In')],['both',tr('双向','Both')]])),
        grid(field(tr('主刻度长度 (px)','Major length (px)'),optional(number('tickLength',0,40))),
            field(tr('次刻度长度 (px)','Minor length (px)'),optional(number('minorLength',0,40))),
            field(tr('X 次刻度数','X minor ticks'),number('xMinor',0,9,1),divisions),
            field(tr('Y 次刻度数','Y minor ticks'),number('yMinor',0,9,1),divisions)));
    const gridGroups=[];
    for(const [key,title] of [['grid',tr('主网格','Major grid')],['minorGrid',tr('次网格','Minor grid')]]){
        const group=el('div','rs-grid-group');
        const x=check(key+'X'),y=check(key+'Y');
        group.append(row(sub(title),field(tr('竖线','Vertical'),x),field(tr('横线','Horizontal'),y)),lineControls(key));
        for(const [box,label] of [[x,tr('竖线','Vertical')],[y,tr('横线','Horizontal')]])box.setAttribute('aria-label',title+' '+label);
        gridGroups.push(group);
        frameMore.append(group);
    }
    const legend=block(tr('图例','Legend'),'legend-settings',true);
    const legendMore=more('legend-more'),legendList=el('div','rs-legend-list');
    const legendTitle=input('text','legend-title',{maxLength:180,placeholder:tr('可选，如温度 (K)','Optional, e.g. temperature (K)')});
    const location=choice('legend',[['top',tr('上方','Above')],['bottom',tr('下方','Below')],
        ['upper-left',tr('图内左上','Top left')],['upper-right',tr('图内右上','Top right')],['none',tr('隐藏','Off')]]);
    const place=field(tr('位置','Position'),location,tr('展开更多可单独设置图例标题和短名。','Expand for a legend title and short labels.'));
    place.classList.add('rs-inline-setting');
    const columns=choice('legendColumns',Array.from({length:9},(_,i)=>[String(i),i?String(i):auto]));
    function legendLayout(box){
        const n=box?.columns;
        columns.options[0].textContent=n&&columns.value==='0'?
            auto+' · '+tr(n+' 列',n===1?'1 col':n+' cols'):auto;
    }
    const border=grid(field(tr('边框颜色','Border color'),color('legendBorderColor')),
        field(tr('边框线宽 (px)','Width (px)'),number('legendBorderWidth',.25,24)));
    legend.append(place,legendMore);
    const restoreOrder=btn(tr('按曲线顺序','Use curve order'),'legend-reset',()=>{
        getCurves().forEach(c=>c.legendRank=0);order();render();
    },'plain');
    legendMore.append(field(tr('图例标题','Legend title'),legendTitle),
        grid(field(tr('列数','Columns'),columns,tr('图外图例可自动分列，为纵轴刻度留出空间。选择数字固定列数。',
            'Auto arranges an outside legend in columns to leave room for Y ticks. Choose a number to fix the column count.')),
        field(tr('字号 (px)','Font size (px)'),optional(number('legendSize',8,80))),
        field(tr('文字颜色','Text color'),color('legendColor')),field(tr('加粗','Bold'),check('legendBold'))),
        field(tr('显示边框','Show border'),check('legendBorder')),border,
        row(sub(tr('短名与顺序','Labels and order')),restoreOrder),legendList);
    const remember=key=>rememberNumber(cfg[key],defaultAppearance[key]);
    const gridWidths=['gridWidth','minorGridWidth'].map(remember);
    const legendSize=remember('legendSize'),borderWidth=remember('legendBorderWidth');
    function sync(){
        for(const group of gridGroups)group.hidden=!cfg.grid.checked;
        for(const restore of gridWidths)restore(!cfg.grid.checked);
        cfg.minorGridX.disabled=!(cfg.xMinor.valueAsNumber>0);
        cfg.minorGridY.disabled=!(cfg.yMinor.valueAsNumber>0);
        border.hidden=!cfg.legendBorder.checked;
        legendMore.hidden=location.value==='none';
        legendSize(legendMore.hidden);
        borderWidth(legendMore.hidden||border.hidden);
    }
    for(const n of [cfg.grid,cfg.xMinor,cfg.yMinor,cfg.legendBorder,location])n.oninput=sync;

    const entries=new Map();
    function order(focusCurve){
        const curves=getCurves(),indices=legendOrder(curves);
        const drawn=indices.filter(i=>curves[i].visible!==false);
        legendList.replaceChildren();
        function move(pos,delta){
            const at=drawn[pos],other=drawn[pos+delta];
            const a=indices.indexOf(at),b=indices.indexOf(other);
            [indices[a],indices[b]]=[other,at];
            indices.forEach((i,rank)=>curves[i].legendRank=rank+1);
            order(curves[at]);render();
        }
        for(const [pos,i] of drawn.entries()){
            const c=curves[i],entry=entries.get(c);
            const name=entry.legend;
            const up=btn('↑','legend-up',()=>move(pos,-1),'plain');
            const down=btn('↓','legend-down',()=>move(pos,1),'plain');
            up.disabled=!pos;down.disabled=pos===drawn.length-1;
            up.setAttribute('aria-label',tr('上移图例 ','Move legend up ')+(pos+1));
            down.setAttribute('aria-label',tr('下移图例 ','Move legend down ')+(pos+1));
            name.setAttribute('aria-label',tr('图例短名 ','Legend label ')+(pos+1));
            legendList.append(row(entry.swatch,name,up,down));
        }
        restoreOrder.disabled=!curves.some(c=>c.legendRank>0);
        if(focusCurve)entries.get(focusCurve)?.legend.focus({preventScroll:true});
    }

    let selected;
    const batch=more('sync-sizes',tr('同步到其他可见曲线','Apply to other visible series'));
    const sizes=[
        ['strokeWidth',tr('同步线宽','Copy width'),btn('','sync-width',()=>applySize('strokeWidth'))],
        ['pointSize',tr('同步点径','Copy size'),btn('','sync-size',()=>applySize('pointSize'))]
    ];
    const hint=el('span','rs-sub');
    batch.append(grid(...sizes.map(([,,button])=>button)),hint);
    function updateBatch(){
        let needsValue=false;
        for(const [key,name,button] of sizes){
            const {available,explicit,targets}=sizeSyncPlan(getCurves(),selected,key);
            if(available&&!explicit)needsValue=true;
            button.hidden=!available;
            button.disabled=!targets.length;
            button.textContent=name+' · '+targets.length+tr(' 条','');
            button.title=!explicit?
                tr('先为当前曲线填写有效数值。','Enter a valid value for this series first.'):
                !targets.length?tr('没有需要更新的曲线。','No other series need updating.'):
                tr('只同步这一项，可撤销。','Apply only this setting. You can undo this.');
        }
        batch.hidden=sizes.every(([,,button])=>button.hidden);
        if(batch.hidden)return;
        hint.textContent=needsValue?tr('先在上方填入要同步的数值。','Enter the size to copy above.'):
            sizes.every(([,,b])=>b.disabled)?tr('可同步的尺寸已一致。','All compatible sizes match.'):
            tr('只改连线或固定点径。可一步撤销。','Lines or fixed-size markers only. Undo in one step.');
    }
    function applySize(key){
        const {targets}=sizeSyncPlan(getCurves(),selected,key);
        if(!targets.length)return;
        for(const c of targets){
            const entry=entries.get(c);
            c[key]=selected[key];
            entry[key].value=String(c[key]);
            entry.update();
        }
        updateBatch();
        onSync(key,targets.length);
    }
    list.addEventListener('input',updateBatch);
    function expand(curve){
        selected=curve;
        for(const [c,entry] of entries){
            entry.options.hidden=c!==curve;
            entry.button.setAttribute('aria-expanded',String(c===curve));
        }
        const options=entries.get(curve)?.options;
        if(options)options.insertBefore(batch,options.querySelector('[data-rs=remove-series]'));
        updateBatch();
    }
    function series(){
        list.replaceChildren();entries.clear();ordinates.clear();
        const curves=getCurves();
        for(const [i,c] of curves.entries()){
            const card=el('div','rs-series-item'),options=el('div','rs-series-options');
            const active=input('checkbox','series-visible',{checked:c.visible!==false});
            const picker=input('color','series-color',{value:c.color});
            const name=input('text','series-name',{value:c.label,maxLength:180,title:c.label});
            const entryName=input('text','legend-name',{value:c.legendLabel||c.label,maxLength:180});
            const followName=()=>{
                entryName.placeholder=c.label;
                entryName.title=tr('留空跟随曲线名 · ','Clear to use series name · ')+c.label;
                if(!c.legendLabel)entryName.value=c.label;
            };
            followName();
            const swatch=el('span','rs-legend-swatch');
            swatch.style.backgroundColor=c.color;
            const button=btn(tr('样式','Style'),'series-style',()=>expand(selected===c?null:c),'plain');
            const line=row(active,picker,name,ordinates.button(c,i),button);line.classList.add('rs-curve-row');
            for(const [control,label] of [[active,tr('绘制','Plot')],[picker,tr('颜色','Color')],[name,tr('名称','Name')],[button,tr('曲线样式','Curve style')]])
                control.setAttribute('aria-label',label+' '+(i+1));
            name.oninput=()=>{c.label=name.title=name.value;followName();};
            name.onchange=onRename;
            entryName.oninput=()=>{
                const alias=entryName.value.trim();
                if(alias&&alias!==c.label)c.legendLabel=alias;
                else delete c.legendLabel;
            };
            entryName.onchange=()=>entryName.value=c.legendLabel||c.label;
            picker.oninput=()=>swatch.style.backgroundColor=c.color=picker.value;
            active.oninput=()=>{c.visible=active.checked;order();};
            const make=(key,n)=>{
                n.oninput=()=>{
                    c[key]=n.type==='number'?(n.validity.badInput?NaN:n.value===''?'':n.valueAsNumber):n.value;
                    if(key==='lineStyle')c.dash=n.value==='dashed';
                    update();
                };
                return n;
            };
            const num=(key,id,min,max,step='any')=>make(key,input('number','series-'+id,{min,max,step,value:c[key]??'',placeholder:auto}));
            const menu=(key,id,items,value)=>make(key,select('series-'+id,items,c[key]??value));
            const width=num('strokeWidth','width',.25,24);
            const lineStyle=menu('lineStyle','line',[...lines,['none',tr('仅散点','Points only')]],c.dash?'dashed':'solid');
            const points=input('checkbox','series-points');
            points.oninput=()=>{c.markers=points.checked;update();};
            const size=num('pointSize','size',1,64);
            const morePoints=more('series-more',tr('展开更多 · 数据点','More marker options'));
            const fill=menu('pointFill','fill',[['auto',auto],['series',tr('随曲线','Match curve')],['none',tr('空心','Hollow')],
                ['white',tr('白色','White')],['custom',tr('自定颜色','Custom')]],'auto');
            const outline=menu('pointStroke','stroke',[['auto',auto],['series',tr('随曲线','Match curve')],['custom',tr('自定颜色','Custom')]],'auto');
            const fillColor=field(tr('填充颜色','Fill color'),make('pointFillColor',input('color','series-fill-color',{value:c.pointFillColor||'#ffffff'})));
            const strokeColor=field(tr('描边颜色','Outline color'),make('pointStrokeColor',input('color','series-stroke-color',{value:c.pointStrokeColor||'#18283e'})));
            const shape=menu('pointShape','shape',symbols.map((key,j)=>[key,shapes[j]]),'circle');
            const stride=num('pointStride','stride',1,1000000,1);
            stride.value=c.pointStride??1;
            const outlineWidth=num('pointStrokeWidth','outline-width',.25,12);
            const rememberStyle=(n,key,fallback='')=>rememberNumber(n,fallback,value=>c[key]=value);
            const markerFields=[rememberStyle(stride,'pointStride',1),rememberStyle(size,'pointSize'),rememberStyle(outlineWidth,'pointStrokeWidth')];
            const lineWidth=rememberStyle(width,'strokeWidth');
            morePoints.append(grid(field(tr('点形','Shape'),shape),field(tr('每 N 行取点','Every N rows'),stride,
                tr('填 1 逐行标记，填 2 标记第 1、3、5… 行。跳过缺测值，保留所有原始数据。','Use 1 for every row or 2 for rows 1, 3, 5, … Missing values are skipped. All source rows are kept.')),
                field(tr('填充','Fill'),fill),field(tr('描边','Outline'),outline),fillColor,strokeColor,
                field(tr('描边宽度 (px)','Outline (px)'),outlineWidth)));
            const sizeLabel=c.radii?el('span','rs-sub',tr('点径随权重变化','Size follows weight')):
                field(tr('点直径 (px)','Diameter (px)'),size);
            if(!c.pointsOnly)options.append(grid(field(tr('线型','Line style'),lineStyle),field(tr('线宽 (px)','Width (px)'),width)));
            else line.append(el('span','rs-scatter-note',tr('独立散点，无连线','Scatter points, no connecting line')));
            const markerToggle=c.pointsOnly?el('strong','rs-style-sub',tr('数据点','Markers')):
                field(tr('显示数据点','Markers'),points,tr('仅散点时始终显示数据点，切回连线会恢复这里的选择。',
                    'Points only always shows markers. Switching back to a line restores your choice.'));
            options.append(grid(markerToggle,sizeLabel),morePoints);
            function update(){
                points.checked=!!c.markers||symbolsOnly(c);
                for(const restore of markerFields)restore(!points.checked);
                lineWidth(symbolsOnly(c));
                points.disabled=width.disabled=symbolsOnly(c);
                size.disabled=!points.checked;morePoints.hidden=!points.checked;
                fill.disabled=shape.value==='cross';
                fillColor.hidden=fill.disabled||fill.value!=='custom';
                strokeColor.hidden=outline.value!=='custom';
            }
            update();
            const axes=['x','y'].filter(a=>c.errors?.[a]).join(', ').toUpperCase();
            if(axes)line.append(el('span','rs-has-bars','± '+axes));
            if(c.imported)options.append(btn(tr('移除','Remove'),'remove-series',()=>onRemove(i),'plain'));
            card.append(line,options);list.append(card);
            entries.set(c,{active,button,name,swatch,options,stride,legend:entryName,strokeWidth:width,pointSize:size,update});
        }
        expand(entries.has(selected)?selected:curves.find(c=>c.visible!==false)??curves[0]);
        order();sync();ordinates.update();
    }
    function focusCurve(c,field='name'){
        expand(c);return entries.get(c)?.[field];
    }
    function editLegend(issues){
        const index=issues.duplicates[0]??issues.shortened[0];
        const curve=getCurves().filter(c=>c.visible!==false)[index];
        const control=issues.title?legendTitle:entries.get(curve)?.legend;
        if(!control)return;
        legend.open=legendMore.open=true;
        control.focus({preventScroll:true});control.select();
        control.scrollIntoView({block:'nearest'});
    }
    return {channels,overlay,series,focusCurve,legendTitle,legendLayout,editLegend,selectedIndex:()=>getCurves().indexOf(selected)};
}
