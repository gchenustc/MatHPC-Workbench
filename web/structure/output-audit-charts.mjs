import {prettyNumber} from './research-ui.mjs';
import {finite} from './output-audit.mjs';

const fmt=n=>prettyNumber(n,5);
function range(rows,get){
    let min=Infinity,max=-Infinity;
    for(const row of rows){
        const v=get(row);
        if(finite(v)){min=Math.min(min,v);max=Math.max(max,v);}
    }
    return {min,max};
}
function scale(v,low,high){
    if(low===high)return .5;
    if(!finite(high-low))return (v/2-low/2)/(high/2-low/2);
    return (v-low)/(high-low);
}
function lower(array,value,read){
    let low=0,high=array.length;
    while(low<high){
        const i=(low+high)>>1;
        if(read(array[i],i)<value)low=i+1;
        else high=i;
    }
    return Math.min(low,array.length-1);
}
function axes(ui,label,y,x,heat=false){
    const {el,ref}=ui,box=el('section','oa-chart');
    const canvas=ref(el('canvas'),heat?'oa-heat':'oa-curve');
    canvas.width=1500;canvas.height=heat?420:230;
    canvas.setAttribute('aria-label',label);canvas.setAttribute('role','img');
    const labels=(cls,vals)=>{
        const div=el('div',cls);
        for(const s of vals)div.append(el('span','',s));
        return div;
    };
    box.append(el('strong','oa-chart-label',label),labels('oa-y',y),canvas,labels('oa-x',x));
    return {box,canvas,ctx:canvas.getContext('2d')};
}

// Break the line at every missing sample. Only connect adjacent records.
// The numeric table remains available for every plotted sample.
export function curve(ui,rows,{label,get,axis,index,color='#168877',log=false}){
    const y=r=>log?(get(r)>0?Math.log10(get(r)):null):get(r);
    const {min,max}=range(rows,y);
    if(!finite(min))return null;
    const x=(r,i)=>index?index(r):i+1;
    const start=x(rows[0],0),end=x(rows.at(-1),rows.length-1);
    const axisY=n=>fmt(log?10**n:n);
    const {box,ctx}=axes(ui,label,[axisY(max),max===min?'':axisY(min)],[start,axis,end]);
    ctx.strokeStyle='#8697ac55';ctx.lineWidth=1.5;
    for(let i=0;i<=4;i++){
        const p=14+i*50;
        ctx.beginPath();ctx.moveTo(0,p);ctx.lineTo(1500,p);ctx.stroke();
    }
    ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=4;ctx.lineJoin='round';ctx.lineCap='round';
    let prev=false;
    ctx.beginPath();
    rows.forEach((r,i)=>{
        const v=y(r);
        if(!finite(v)){prev=false;return;}
        const px=12+1476*scale(x(r,i),start,end),py=214-200*scale(v,min,max);
        if(prev)ctx.lineTo(px,py);
        else ctx.moveTo(px,py);
        if(rows.length<=100||!prev){
            ctx.fillRect(px-5,py-5,10,10);
        }
        prev=true;
    });
    ctx.stroke();
    return box;
}

const colors=['#373074','#3569a1','#238d97','#40b57c','#abd64e','#f5e547'];
const rgb=colors.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
const ramp=Array.from({length:256},(_,i)=>{
    const step=i*(colors.length-1)/255,l=Math.min(rgb.length-2,Math.floor(step));
    const channels=rgb[l].map((v,k)=>Math.round(v+(rgb[l+1][k]-v)*(step-l)));
    return 'rgb('+channels.join(',')+')';
});
// The edges illustrate midpoints of printed centers, not reconstructed
// physical bin boundaries. Each column is computed from its own grid.
function edge(rows,i,field){
    const n=rows.length;
    const x=j=>rows[j][field];
    if(n===1)return x(0)+(i ? .5 : -.5);
    if(i===0)return x(0)-(x(1)-x(0))/2;
    if(i===n)return x(n-1)+(x(n-1)-x(n-2))/2;
    return x(i)/2+x(i-1)/2;
}

export function heatmap(ui,result,label,position,sourceLink){
    const {el,tr,row,ref}=ui,{rows,frames,metric}=result;
    const {min,max}=range(rows,b=>b[metric]);
    const times=i=>edge(frames,i,'step');
    const first=times(0),last=times(frames.length);
    let bottom=Infinity,top=-Infinity;
    for(const {bins} of frames){
        bottom=Math.min(bottom,edge(bins,0,'position'));
        top=Math.max(top,edge(bins,bins.length,'position'));
    }
    const {box,canvas,ctx}=axes(ui,position,[fmt(top),fmt(bottom)],
        [frames[0].step,tr('步号范围','Step range'),frames.at(-1).step],true);
    canvas.classList.add('oa-heat');
    const {width:w,height:h}=canvas;
    const x=i=>w*scale(times(i),first,last);
    const y=(f,j)=>h*(1-scale(edge(f.bins,j,'position'),bottom,top));
    const patch=el('canvas');
    patch.width=patch.height=16;
    const p=patch.getContext('2d');
    p.fillStyle='#9ba9bd44';p.fillRect(0,0,16,16);
    p.strokeStyle='#8292a7';p.lineWidth=2;p.moveTo(0,16);p.lineTo(16,0);p.stroke();
    const empty=ctx.createPattern(patch,'repeat');
    frames.forEach((f,i)=>{
        const x0=x(i),x1=x(i+1);
        f.bins.forEach((b,j)=>{
            const y0=y(f,j),y1=y(f,j+1);
            ctx.fillStyle=b.empty?empty:ramp[Math.round(255*scale(b[metric],min,max))];
            ctx.fillRect(x0,y1,Math.max(1,x1-x0),Math.max(1,y0-y1));
        });
        if(f.changed){
            ctx.fillStyle='#eb7236';ctx.fillRect(x0,0,Math.max(3,x1-x0),6);
        }
    });
    const legend=row(el('strong','',label));
    if(finite(min)){
        const bar=el('div','oa-ramp');
        bar.style.background='linear-gradient(to right,'+colors.join(',')+')';
        legend.append(el('span','',fmt(min)),bar,el('span','',fmt(max)));
    }else legend.append(el('span','',tr('全为空层','All layers empty')));
    if(result.empty)legend.append(el('span','oa-blank',tr('空层','Empty')));
    if(result.changes)legend.append(el('span','oa-changed',tr('分箱变化','Grid changed')));
    const probe=ref(row(),'oa-probe');
    let atStep=0,layer=0;
    function mark(i,j){
        atStep=i;layer=j;
        const f=frames[i],b=f.bins[j];
        const sample=b.empty?tr('空层','Empty'):prettyNumber(b[metric]);
        probe.replaceChildren(el('span','',tr('步','Step')+' '+f.step+' · '+tr('层','Layer')+' '+b.id+
            ' · '+prettyNumber(b.position)+' · Ncount '+prettyNumber(b.count)+' · '+sample),sourceLink(b.line));
    }
    mark(0,0);
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label',label+' · '+tr('方向键选择步和层','Arrow keys select step and layer'));
    canvas.onpointerdown=event=>{
        const rect=canvas.getBoundingClientRect();
        const px=w*(event.clientX-rect.left)/rect.width,py=h*(event.clientY-rect.top)/rect.height;
        const i=lower(frames,px,(_,j)=>x(j+1));
        const f=frames[i],j=lower(f.bins,-py,(_,k)=>-y(f,k+1));
        if(py>y(f,0)||py<y(f,f.bins.length)){
            probe.textContent=tr('当前步在这里没有层。','No layer here at this step.');
            return;
        }
        mark(i,j);
    };
    canvas.onkeydown=e=>{
        const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
        if(!move)return;
        e.preventDefault();
        const i=Math.min(frames.length-1,Math.max(0,atStep+move[0]));
        mark(i,Math.min(frames[i].bins.length-1,Math.max(0,layer+move[1])));
    };
    const wrap=el('section','rs-card oa-block');
    wrap.append(legend,box,probe,el('p','rs-note',tr('点击色块或用方向键选层。色块按相邻步号与层中心的中点分隔，窄层以表格为准。',
        'Click a cell or use the arrow keys. Display boundaries use step and layer midpoints. See the table for narrow layers.')));
    return wrap;
}
