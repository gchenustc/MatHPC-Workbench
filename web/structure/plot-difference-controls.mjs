import {pinSample} from './plot-interval.mjs';

// Only the latest selection can report a copy or show the manual fallback.
export function copyControl(ui,key,label,description,result){
    const {win,input,tr,btn}=ui;
    const manual=input('text',key+'-manual',{readOnly:true,hidden:true});
    manual.setAttribute('aria-label',tr('按 Ctrl+C 手动复制','Press Ctrl+C to copy')+' · '+label);
    const button=btn(label,key+'-copy',write,'plain');
    button.title=description;
    let value,timer,revision=0;
    function set(text){
        revision++;value=text;
        win.clearTimeout(timer);button.textContent=label;button.disabled=!value;
        manual.hidden=true;manual.value='';result.hidden=false;
    }
    async function write(){
        if(!value)return;
        const id=revision;
        button.disabled=true;
        try{
            await win.navigator.clipboard.writeText(value);
            if(id!==revision)return;
            button.textContent=tr('已复制','Copied');
            timer=win.setTimeout(()=>{button.textContent=label;},1400);
        }catch{
            if(id!==revision)return;
            manual.value=value;manual.hidden=false;result.hidden=true;
            button.textContent='Ctrl+C';manual.focus();manual.select();
        }finally{if(id===revision)button.disabled=false;}
    }
    set();
    return {manual,button,set};
}

export const unit=s=>s&&!/^(?:index|line|unknown)$/i.test(s)?' '+s:'';

export function differenceControls(ui,{layer,bar,scope,selection,paint}){
    const {btn,ref,el,tr}=ui;
    const label=tr('固定 A','Pin A'),release=tr('取消固定','Unpin A');
    const pin=btn(label,'probe-pin',toggle,'plain');
    const mark=ref(el('i','rs-probe-pin'),'probe-anchor');
    const tag=ref(el('i','rs-probe-b','B'),'probe-b');
    for(const n of [mark,tag]){n.setAttribute('aria-hidden','true');layer.append(n);}
    const strip=ref(el('div','rs-probe-bar rs-difference'),'probe-difference');
    const origin=ref(el('strong','rs-probe-origin'),'probe-origin');
    const result=ref(el('output','rs-probe-values'),'probe-deltas');
    const copy=copyControl(ui,'delta',tr('复制差值','Copy deltas'),
        tr('依次复制 ΔX、ΔY、割线斜率。用制表符分隔，无法计算的列留空。',
            'Copy ΔX, ΔY and secant slope, tab-separated. Unavailable columns stay empty.'),result);
    strip.append(origin,result,copy.manual,copy.button);
    bar.after(strip);
    const limits={
        missing:tr('有缺测','Missing data'),gap:tr('跨断点','Data break'),
        repeat:tr('跨重复 X','Repeated X'),turn:tr('跨回扫','Sweep reversal'),
        vertical:tr('同一 X','Same X'),precision:tr('超出精度','Out of range')
    };
    let anchor;
    function reset(){
        if(anchor)scope.value=anchor.scope;
        scope.disabled=false;
        anchor=undefined;tag.hidden=mark.hidden=strip.hidden=true;
        pin.textContent=label;pin.setAttribute('aria-pressed','false');
        pin.title=tr('固定当前样本，再在同一条曲线上选择 B 点。快捷键 A。','Fix this sample and choose B on the same series. Shortcut A.');
        pin.disabled=!selection()?.current;
        copy.set();result.replaceChildren();origin.textContent='';
    }
    function toggle(){
        const {current,state}=selection();
        if(anchor)reset();
        else if(current&&state){
            const c=state.data.curves[current.curve],run=pinSample(c,current.index);
            if(!run)return;
            anchor={current,run,scope:scope.value};
            scope.value=String(current.curve);scope.disabled=true;
            pin.textContent=release;pin.setAttribute('aria-pressed','true');
            pin.title=tr('解除曲线锁定，保留当前读数。快捷键 A。','Unlock the series and keep the current readout. Shortcut A.');
            strip.hidden=false;
            origin.title='A · X = '+c.x[current.index]+unit(c.xUnit)+' · Y = '+c.y[current.index]+unit(c.unit);
            update(current);
        }else return;
        paint();layer.focus({preventScroll:true});
    }
    function update(current){
        pin.disabled=!current&&!anchor;
        if(!anchor)return;
        const a=anchor.current;
        tag.hidden=true;
        origin.textContent='A '+tr('第 ','row ')+(a.index+1)+tr(' 行','')+'  →  B '+
            (current&&current.index!==a.index?tr('第 ','row ')+(current.index+1)+tr(' 行',''):'—');
        result.replaceChildren();copy.set();
        if(!current||current.curve!==a.curve||current.index===a.index){
            result.textContent=tr('点选同一曲线的另一点，或用 ← → 移动 B','Pick another point on this series or use ← → to move B');
            return;
        }
        const c=selection().state.data.curves[a.curve];
        const {dx,dy,slope,reason}=anchor.run.compare(current.index);
        const ux=unit(c.xUnit),uy=unit(c.unit);
        const number=(key,title,n,suffix,why)=>{
            const text=n===null?'— '+(why||limits.precision):Number(n.toPrecision(8))+suffix;
            const v=ref(el('strong','',title+' = '+text),'probe-'+key);
            v.title=(n===null?text:title+' = '+n+suffix)+' · '+
                tr('用原始数据计算 B − A，斜率为 ΔY / ΔX。两点须在同一连续扫描段内才能计算斜率。',
                   'B − A in raw coordinates. Secant slope ΔY / ΔX needs two points in one continuous sweep.');
            if(n===null)v.className='rs-probe-absent';
            result.append(v);
        };
        number('dx','ΔX',dx,ux);
        number('dy','ΔY',dy,uy);
        number('slope',tr('割线斜率','Secant slope'),slope,ux&&uy?uy+' /'+ux:'',limits[reason]);
        if(dx!==null||dy!==null)copy.set([dx,dy,slope].join('\t'));
    }
    function position(map){
        const p=anchor&&map?.guide(anchor.current);
        const b=selection().current;
        const q=p&&b&&b.index!==anchor.current.index&&map.guide(b);
        mark.hidden=!p;tag.hidden=!q;
        if(!p)return;
        mark.style.left=p.x+'px';mark.style.top=p.y+'px';
        // Place labels on opposite sides when the two samples are adjacent.
        const left=q?q.x>=p.x:p.x>p.left+p.w/2;
        mark.classList.toggle('right',left);
        if(q){
            tag.style.left=q.x+(left?20:-20)+'px';
            tag.style.top=q.y+'px';
        }
    }
    reset();
    return {pin,reset,update,position,toggle};
}
