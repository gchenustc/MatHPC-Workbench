import {curvePoint,pointOnCurve} from './case-ledger.mjs';
import {prettyNumber} from './research-ui.mjs';
import {distinctTickLabels} from './vasp-output-plot.mjs';

export function showCaseTrace(ui,host,run,{open,mark,initial,signal}){
    const {tr,el,row,input,btn,ref,win}=ui;
    const c=run.curve;
    if(!c?.locator || !c.y.length)return;
    const root=el('section','rs-trace'), canvas=ref(el('canvas'),'trace-chart');
    const title=el('h3','',c.quantity+' ('+c.unit+')');
    const label=el('strong','rs-point-value');
    const n=c.y.length;
    const seek=input('range','trace-cursor',{min:0,max:n-1,step:1});
    const xStep=c.byStep && c.x.every((x,i)=>!i || x>c.x[i-1]);
    const times=c.locator.times;
    const timed=!!c.timeUnit && n>1 && times.every((t,i)=>Number.isFinite(t) && (!i || t>times[i-1]));
    const coord=i=>timed?times[i]:xStep?c.x[i]:i+1;
    const left=coord(0),right=coord(n-1);
    const caption=timed?tr('时间','Time')+' ('+c.timeUnit+')':xStep ? tr('原始步号','Step') : tr('记录序号','Record');
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label',title.textContent+' / '+caption);
    seek.setAttribute('aria-label',tr('曲线记录','Chart record'));
    const linked=pointOnCurve(run,initial);
    let pick=linked ?? n-1;
    while(pick>0 && !Number.isFinite(c.y[pick]))pick--;
    const point=()=>curvePoint(run,pick);
    const note=el('p','rs-note');
    note.setAttribute('role','status');
    const changed=linked==null && initial?.run===run.segment;
    const mismatch=el('p','rs-alert rs-trace-mismatch',tr('书签与这条曲线无法核对，现显示最后一个有效点。','Bookmark could not be verified on this curve. Showing the last valid point.'));
    mismatch.hidden=!changed;
    function locate(action){
        const ref=point();
        if(ref)open({...ref,action});
    }
    const actions=[
        btn(tr('查看原文','View source'),'trace-raw',()=>locate('raw')),
        btn(tr('定位结构','Locate structure'),'trace-frame',()=>locate('frame'),'primary'),
        btn(tr('标记此点','Bookmark point'),'trace-pin',()=>{
            if(point())note.textContent=mark(point())?tr('已记入时间线','Added to timeline'):tr('本机记录不可写','Cannot save to this profile');
        },'plain')
    ];
    let min=Infinity,max=-Infinity;
    for(let i=0;i<n;i++)if(Number.isFinite(c.y[i])){min=Math.min(min,c.y[i]);max=Math.max(max,c.y[i]);}
    if(!Number.isFinite(min))return;
    const x0=74,x1=18;
    const ticks=max===min?[.5]:[0,.5,1];
    const tickValues=distinctTickLabels(ticks.map(f=>max-(max-min)*f));
    const plot=el('div','rs-cursor-chart'),tip=el('span','rs-chart-tooltip');tip.hidden=true;
    plot.append(canvas,tip);
    const xPos=(i,width)=>x0+(right===left?.5:(coord(i)-left)/(right-left))*(width-x0-x1);
    // Reduce only screen drawing. The navigator and source lookup use all
    // original records, including repeated step numbers and explicit gaps.
    let layer,drawnWidth,drawnHeight,ratio;
    function draw(){
        const w=canvas.clientWidth,h=canvas.clientHeight,dpr=win.devicePixelRatio || 1;
        if(!w || !h)return;
        const style=win.getComputedStyle(canvas);
        const ink=style.color,accent=style.getPropertyValue('--rdt-focus') || '#3158cf';
        const top=14,bottom=h-32;
        const yPos=v=>top+(max===min?.5:(max-v)/(max-min))*(bottom-top);
        if(!layer || w!==drawnWidth || h!==drawnHeight || ratio!==dpr){
            drawnWidth=w;drawnHeight=h;ratio=dpr;
            layer=canvas.ownerDocument.createElement('canvas');
            canvas.width=layer.width=Math.round(w*dpr);canvas.height=layer.height=Math.round(h*dpr);
            const g=layer.getContext('2d');g.scale(dpr,dpr);
            g.font='11px system-ui';g.fillStyle=ink;g.strokeStyle=ink;g.lineWidth=.7;g.textAlign='right';
            for(const [index,f] of ticks.entries()){
                const y=top+(bottom-top)*f;
                g.fillText(tickValues[index],x0-9,y+4,x0-12);
                g.globalAlpha=.22;g.beginPath();g.moveTo(x0,y);g.lineTo(w-x1,y);g.stroke();g.globalAlpha=1;
            }
            g.textAlign='left';g.fillText(String(left),x0,bottom+21,Math.max(35,(w-x0-20)/3));
            if(n>1){g.textAlign='right';g.fillText(String(right),w-x1,bottom+21,Math.max(35,(w-x0-20)/3));}
            g.textAlign='center';g.fillText(caption,(x0+w-x1)/2,bottom+21,Math.max(35,(w-x0-20)/3));
            g.strokeStyle=accent;g.lineWidth=1.6;g.lineJoin=g.lineCap='round';g.lineCap='round';g.beginPath();
            let open=false,bucket=null;
            function flush(){
                if(bucket==null)return;
                const ids=[...new Set([bucket.first,bucket.lo,bucket.hi,bucket.last])].sort((a,b)=>a-b);
                for(const i of ids){
                    const x=xPos(i,w),y=yPos(c.y[i]);
                    if(!open){g.moveTo(x,y);g.lineTo(x+.01,y);open=true;}else g.lineTo(x,y);
                }
                bucket=null;
            }
            for(let i=0;i<n;i++){
                const v=c.y[i],px=Math.floor(xPos(i,w));
                if(c.gaps[i] || !Number.isFinite(v)){flush();open=false;}
                if(!Number.isFinite(v))continue;
                if(bucket?.px!==px){flush();bucket={px,first:i,lo:i,hi:i};}
                if(v<c.y[bucket.lo])bucket.lo=i;
                if(v>c.y[bucket.hi])bucket.hi=i;
                bucket.last=i;
            }
            flush();g.stroke();
            // Distinguish isolated points from missing data without bridging gaps.
            const sparse=n<=Math.max(6,(w-x0-x1)/11);
            let dots=0;
            g.fillStyle=accent;g.beginPath();
            for(let i=0;i<n;i++)if(Number.isFinite(c.y[i]) && (sparse ||
                ((!i || c.gaps[i] || !Number.isFinite(c.y[i-1])) &&
                (i===n-1 || c.gaps[i+1] || !Number.isFinite(c.y[i+1]))))){
                const x=xPos(i,w),y=yPos(c.y[i]);
                g.moveTo(x+2.7,y);g.arc(x,y,2.7,0,2*Math.PI);
                if(++dots%2048===0){g.fill();g.beginPath();}
            }
            g.fill();
        }
        const ctx=canvas.getContext('2d');
        ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(layer,0,0);
        ctx.scale(dpr,dpr);
        const px=xPos(pick,w);
        ctx.strokeStyle=accent;ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(px,top);ctx.lineTo(px,bottom);ctx.stroke();ctx.setLineDash([]);
        if(Number.isFinite(c.y[pick])){
            ctx.beginPath();ctx.arc(px,yPos(c.y[pick]),4.7,0,2*Math.PI);ctx.fillStyle=accent;ctx.fill();
            ctx.strokeStyle=style.getPropertyValue('--card') || '#fff';ctx.lineWidth=1.5;ctx.stroke();ctx.lineWidth=1;
        }
    }
    function update(i){
        pick=Math.max(0,Math.min(n-1,i));seek.value=String(pick);
        const p=point();
        label.textContent=[(pick+1)+' / '+n,p?.step!=null?tr('步 ','Step ')+p.step:'',
            timed?prettyNumber(times[pick])+' '+c.timeUnit:p?.time!=null?p.time+' fs':'',p?.line?tr('行 ','Line ')+p.line:'',p?prettyNumber(p.value,13)+' '+c.unit:tr('缺值','Missing')].filter(Boolean).join(' · ');
        seek.setAttribute('aria-valuetext',label.textContent);
        for(const action of actions)action.disabled=!p;
        note.textContent='';draw();
    }
    function nearest(event){
        const box=canvas.getBoundingClientRect();
        const ratio=(event.clientX-box.left-x0)/(box.width-x0-x1);
        const target=left+ratio*(right-left);
        let lo=0,hi=n-1;
        while(lo<hi){const mid=(lo+hi)>>1;if(coord(mid)<target)lo=mid+1;else hi=mid;}
        return lo>0 && target-coord(lo-1)<coord(lo)-target?lo-1:lo;
    }
    canvas.addEventListener('click',event=>{tip.hidden=true;update(nearest(event));});
    let hover=-1;
    canvas.addEventListener('pointermove',event=>{
        if(event.pointerType==='touch')return;
        const i=nearest(event);
        if(i===hover && !tip.hidden)return;
        hover=i;
        const x=xPos(i,canvas.clientWidth);
        const t=timed?prettyNumber(coord(i))+' '+c.timeUnit:caption+' '+coord(i);
        tip.textContent=t+' · '+(Number.isFinite(c.y[i])?prettyNumber(c.y[i],13)+' '+c.unit:tr('缺值','Missing'));
        tip.hidden=false;
        tip.style.left=Math.round(Math.max(2,Math.min(x-tip.offsetWidth/2,canvas.clientWidth-tip.offsetWidth-2)))+'px';
        tip.style.top=c.y[i]>(max+min)/2?'55%':'12%';
    });
    canvas.addEventListener('pointerleave',()=>{tip.hidden=true;});
    seek.oninput=()=>update(seek.valueAsNumber);
    actions[0].dataset.glyph='file';actions[1].dataset.glyph='cube';actions[2].dataset.glyph='pin';
    root.append(mismatch,row(title,label),plot,seek,row(...actions),note);
    host.append(root);update(pick);
    const resize=new win.ResizeObserver(()=>{tip.hidden=true;draw();});resize.observe(canvas);
    const theme=new win.MutationObserver(()=>{layer=undefined;draw();});
    theme.observe(ui.doc.documentElement,{attributeFilter:['data-theme']});
    signal.addEventListener('abort',()=>{resize.disconnect();theme.disconnect();layer=null;},{once:true});
    return point;
}
