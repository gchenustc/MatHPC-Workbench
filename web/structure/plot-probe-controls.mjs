import {differenceControls,copyControl,unit} from './plot-difference-controls.mjs';
import {adjacentRow,readableRow,sampleMap} from './plot-samples.mjs';

// Inspection state stays outside the figure. No crosshairs, selected rows
// or clipboard contents are included in exports, presets or plot packages.
export function probeControls(ui,{panel,image,holder,counts,signal,view,onArm}){
    const {win,doc,el,ref,btn,tr,input,select}=ui;
    const title=tr('读点','Read point'),exit=tr('结束读点','Exit readout');
    const help=tr('点选曲线上的原始样本。左右键按数据行移动，重叠时可指定曲线或行号。Esc 退出。',
        'Pick a measured point. Use ← → in row order. Choose a series or row for overlapping points. Esc exits.');
    const button=btn(title,'plot-probe',toggle),bar=ref(el('div','rs-probe-bar'),'probe-bar');
    const layer=ref(el('div','rs-probe-layer'),'probe-layer'),guide=el('div','rs-probe-guide');
    layer.tabIndex=0;layer.setAttribute('role','group');layer.setAttribute('aria-label',help);
    const point=ref(el('i','rs-probe-point'),'probe-point');
    guide.setAttribute('aria-hidden','true');guide.append(point);layer.append(guide);holder.append(layer);
    const auto=tr('自动选线','Auto series'),scope=select('probe-series',[]);
    scope.setAttribute('aria-label',tr('选择读点曲线','Series to inspect'));
    scope.title=tr('自动选线会查找离点击位置最近的样本。指定曲线可单独查看重叠的数据。','Auto finds the closest sample. Choose a single series to inspect overlaps.');
    const row=input('number','probe-row',{min:1,step:1,placeholder:'—'});
    row.title=tr('从 1 开始的曲线数据行，含缺测行，不含表头和注释。','One-based series row including missing samples, excluding headers and comments.');
    const label=el('label','rs-probe-row',tr('数据行','Data row'));label.title=row.title;label.append(row);
    const prev=btn('←','probe-prev',()=>move(-1),'plain'),next=btn('→','probe-next',()=>move(1),'plain');
    for(const [b,description] of [[prev,tr('上一个有效样本','Previous valid sample')],[next,tr('下一个有效样本','Next valid sample')]]){
        b.title=description;b.setAttribute('aria-label',description);
    }
    const result=ref(el('output','rs-probe-values'),'probe-values');
    let state,current,series;
    const copy=copyControl(ui,'probe',tr('复制 X、Y','Copy X, Y'),
        tr('复制原精度的 X 和 Y，用制表符分隔。','Copy full-precision X and Y separated by a tab.'),result);
    counts.before(bar);
    const diff=differenceControls(ui,{layer,bar,scope,selection:()=>({state,current}),paint});
    bar.append(scope,prev,label,next,result,copy.manual,diff.pin,copy.button);
    const axis=c=>c.yAxis==='right'?tr('右 Y','Right Y'):tr('左 Y','Left Y');
    const name=(c,i)=>String(c.label||tr('曲线 ','Series ')+(i+1));
    function clear(){
        current=undefined;guide.hidden=true;copy.set();diff.update();
        row.removeAttribute('aria-invalid');
        prev.disabled=next.disabled=true;
        result.replaceChildren();result.title='';
    }
    function stop(){
        if(state){
            clear();diff.reset();state=series=undefined;scope.replaceChildren();
            counts.hidden=false;image.tabIndex=0;image.removeAttribute('aria-hidden');
        }
        bar.hidden=layer.hidden=true;
        button.textContent=title;button.title=help;button.setAttribute('aria-pressed','false');
    }
    function sync(ready){
        stop();button.disabled=!ready;
    }
    function toggle(){
        if(state){stop();return;}
        if(!view())return;
        onArm();state=view();
        const curves=state.data.curves;
        scope.append(new win.Option(auto,''));
        curves.forEach((c,i)=>{
            if(c.visible===false)return;
            scope.append(new win.Option((i+1)+' · '+name(c,i)+' · '+axis(c),i));
        });
        series=Number(scope.options[1].value);
        if(scope.options.length===2)scope.selectedIndex=1;
        clear();row.value='';row.max=curves[series].x.length;
        result.textContent=tr('点选样本 · ← → 逐行查看 · Esc 退出','Pick a point · ← → step through rows · Esc exits');
        button.textContent=exit;button.title=exit;button.setAttribute('aria-pressed','true');
        counts.hidden=true;image.tabIndex=-1;image.setAttribute('aria-hidden','true');
        bar.hidden=layer.hidden=false;layer.focus({preventScroll:true});
    }
    function paint(){
        if(!state)return;
        const map=sampleMap(state,layer.getBoundingClientRect());
        diff.position(map);
        if(!current)return;
        const pos=map?.guide(current);
        guide.hidden=!pos;
        if(!pos)return;
        Object.assign(guide.style,{left:pos.left+'px',top:pos.top+'px',width:pos.w+'px',height:pos.h+'px'});
        guide.style.setProperty('--probe-x',pos.x-pos.left+'px');
        guide.style.setProperty('--probe-y',pos.y-pos.top+'px');
    }
    function missing(text){
        clear();row.value='';result.textContent=text;
        scope.options[0].text=auto;
        row.max=state.data.curves[series].x.length;
    }
    function show(curve,index){
        clear();series=curve;
        const c=state.data.curves[series],g=state.geometry;
        row.max=c.x.length;
        if(!readableRow(g,c,index)){
            row.value=index===undefined?'':index+1;
            row.setAttribute('aria-invalid','true');
            result.textContent=tr('这一行缺测、未显示或超出范围','Missing, hidden or out of range');
            return;
        }
        current={curve,index};
        row.value=index+1;
        scope.options[0].text=auto+' · '+name(c,series);
        prev.disabled=adjacentRow(g,c,index,-1)===undefined;
        next.disabled=adjacentRow(g,c,index,1)===undefined;
        copy.set(c.x[index]+'\t'+c.y[index]);diff.update(current);
        const describe=(key,unitName)=>{
            const n=c[key][index],error=c.errors?.[key];
            const exact=String(n),suffix=unit(unitName);
            const errorText=Number.isFinite(error?.minus?.[index])&&Number.isFinite(error.plus?.[index])?'  −'+error.minus[index]+' / +'+error.plus[index]:'';
            const text=(key==='x'?'X':axis(c))+' = '+exact+suffix;
            const node=ref(el('strong','',text),'probe-'+key);
            node.title=text+errorText;result.append(node);
            return node.title;
        };
        const x=describe('x',c.xUnit),y=describe('y',c.unit);
        result.title=[name(c,series),x,y].join(' · ');
        paint();
    }
    function move(step,end=false){
        if(!state)return;
        const c=state.data.curves[series];
        const start=end||!current?(step>0?-1:c.x.length):current.index;
        const i=adjacentRow(state.geometry,c,start,step);
        if(i!==undefined)show(series,i);
        else if(!current)missing(tr('范围内没有可读的样本','No visible samples in this range'));
    }
    function jump(){
        if(!state)return;
        const n=row.valueAsNumber;
        show(series,Number.isSafeInteger(n)?n-1:undefined);
    }
    scope.onchange=()=>{
        if(!state||scope.disabled)return;
        if(!scope.value){scope.options[0].text=current?auto+' · '+name(state.data.curves[series],series):auto;return;}
        const target=Number(scope.value),c=state.data.curves[target];
        const i=current?.index;
        if(current&&c.x[i]===state.data.curves[series].x[i]&&readableRow(state.geometry,c,i))show(target,i);
        else{series=target;clear();move(1);}
    };
    row.oninput=clear;row.onchange=jump;
    row.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();jump();}};
    layer.onclick=e=>{
        if(!state||view()!==state||!image.complete||!image.naturalWidth)return;
        const map=sampleMap(state,layer.getBoundingClientRect());
        const target=map?.pick(e.clientX,e.clientY,scope.value===''?undefined:Number(scope.value));
        if(target)show(target.curve,target.index);
        else missing(tr('请靠近实际数据点，或输入数据行号','Pick closer to a sample or enter its row number'));
        layer.focus({preventScroll:true});
    };
    layer.onkeydown=e=>{
        if(!state||e.altKey||e.ctrlKey||e.metaKey)return;
        if(e.key==='a'||e.key==='A'){
            e.preventDefault();e.stopPropagation();
            if(!e.repeat)diff.toggle();
            return;
        }
        if(!['ArrowLeft','ArrowRight','Home','End','Enter',' '].includes(e.key))return;
        e.preventDefault();e.stopPropagation();
        move(e.key==='ArrowLeft'||e.key==='End'?-1:1,e.key==='Home'||e.key==='End');
    };
    function escape(event){
        if(!state||event.target.closest('dialog')!==panel)return;
        event.preventDefault();event.stopPropagation();stop();button.focus({preventScroll:true});
    }
    panel.addEventListener('keydown',e=>{if(e.key==='Escape')escape(e);},{capture:true,signal});
    panel.addEventListener('cancel',escape,{signal});
    const observer=new win.ResizeObserver(paint);
    observer.observe(layer);signal.addEventListener('abort',()=>{observer.disconnect();stop();},{once:true});
    sync(false);
    return {button,stop,sync};
}
