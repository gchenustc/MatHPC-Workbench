import {valuesTable,fmt,infoFold} from './spectra-ui.mjs';
import {norm} from './visual/bonds.mjs';

const ns='http://www.w3.org/2000/svg';
function node(doc,tag,attrs={},text){
    const v=doc.createElementNS(ns,tag);
    for(const [k,a] of Object.entries(attrs))v.setAttribute(k,a);
    if(text!==undefined)v.textContent=text;
    return v;
}
const label=(q,i)=>q.label||'k'+i;
const pathColor='#1a5ccd',hot='#d65d0e',ink='#1c334f';
function drawZone(doc,svg,faces,stat,axis,active,zoom){
    const c=Math.cos(axis.yaw),s=Math.sin(axis.yaw),a=Math.cos(axis.pitch),b=Math.sin(axis.pitch);
    const {segments,basis}=stat;
    const points=segments.flatMap(({start,end})=>[start,end]),all=[...points,...(faces||[]).flat()];
    const extent=Math.max(...all.map(norm)),scale=145*zoom/(extent||1);
    const rotate=([x,y,z])=>{
        const u=c*x-s*y,v=s*x+c*y;
        return [u,a*z-b*v,b*z+a*v];
    };
    const project=p=>{const [x,y,z]=rotate(p);return [300+x*scale,181-y*scale,z];};
    const path=d=>d.map(p=>p.slice(0,2).join(',')).join(' ');
    const frame=doc.createDocumentFragment();
    function add(...p){const n=node(doc,...p);frame.append(n);return n;}
    const font={'font-family':'Segoe UI, Arial, sans-serif','font-size':14,'font-weight':600,fill:ink};
    add('rect',{x:0,y:0,width:600,height:366,rx:10,fill:'#f6f9fd'});
    const polys=(faces||[]).map(face=>face.map(project)).map(v=>({v,z:v.reduce((t,p)=>t+p[2],0)/v.length})).sort((a,b)=>a.z-b.z);
    for(const {v,z} of polys)add('polygon',{points:path(v),fill:z>=0?'#70b8ea':'#90a5d6','fill-opacity':z>=0?.13:.07,
        stroke:z>=0?'#6387ad':'#9cb4cb','stroke-width':z>=0?1.45:.88,'stroke-dasharray':z>=0?'none':'3 4','stroke-linejoin':'round'});
    const markers=new Map();
    for(const row of [...segments].sort((l,r)=>Number(l.i===active)-Number(r.i===active))){
        const is=row.i===active,from=project(row.start),to=project(row.end);
        if(is)add('polyline',{points:path([from,to]),fill:'none',stroke:'#fff','stroke-width':7,'stroke-linecap':'round'});
        const line=add('polyline',{points:path([from,to]),fill:'none',stroke:is?hot:pathColor,'stroke-opacity':is?1:.77,
            'stroke-width':is?4:2.6,'stroke-linecap':'round','data-segment':row.i});
        line.append(node(doc,'title',{},(row.i+1)+' · '+fmt(row.length)+' Å⁻¹'));
        for(const [p,q] of [[from,row.a],[to,row.b]]){
            const key=q.k.map(v=>v.toFixed(8)).join(' ');
            const m=markers.get(key)||{p,labels:new Set(),active:false};
            m.active||=is;
            if(q.label)m.labels.add(q.label);
            markers.set(key,m);
        }
    }
    const boxes=[];
    for(const {p:[x,y],labels,active} of [...markers.values()].sort((l,r)=>Number(r.active)-Number(l.active))){
        add('circle',{cx:x,cy:y,r:active?5:3.5,fill:active?hot:pathColor,stroke:'white','stroke-width':1.6});
        if(!labels.size)continue;
        const text=[...labels].join(' / '),w=Math.min(245,8.7*text.length);
        for(const [dx,dy] of [[9,-9],[-9-w,-9],[10,19],[-9-w,19],[-w/2,-15],[-w/2,26]]){
            const u=x+dx,v=y+dy;
            if(u<4||u+w>597||v<17||v>361||boxes.some(([a,b,c])=>u+w+3>a&&u<a+c+3&&Math.abs(v-b)<17))continue;
            add('text',{...font,x:u,y:v,stroke:'#f6f9fd','stroke-width':3,'paint-order':'stroke',fill:active?hot:ink},text);
            boxes.push([u,v,w]);break;
        }
    }
    const anchor=[67,296];
    basis.forEach((v,i)=>{
        const [x,y]=rotate(v.map(k=>k/norm(v))),color=['#cf4774','#128a70','#3d62ca'][i];
        const end=[anchor[0]+x*38,anchor[1]-y*38];
        add('line',{x1:anchor[0],y1:anchor[1],x2:end[0],y2:end[1],stroke:color,'stroke-width':2.3,'stroke-linecap':'round'});
        add('text',{...font,x:end[0]+x*13,y:end[1]-y*11+5,'text-anchor':'middle',fill:color},'b'+['₁','₂','₃'][i]);
    });
    add('circle',{cx:anchor[0],cy:anchor[1],r:3,fill:ink});
    svg.replaceChildren(frame);
}

export function showZone(ctx,out,archiveButton){
    const {ui,primary,side,api,scene,note,tools,status,errorOf,signal}=ctx;
    const {tr,doc,el,row,btn,ref,win}=ui;
    const {faces,stat,path,archive,frame}=out;
    const box=el('section','rs-card sp-inspect'),chart=ref(node(doc,'svg',{viewBox:'0 0 600 366',role:'img',
        class:'sp-bz',tabindex:0,'aria-label':tr('拖动或按方向键旋转倒易路径','Rotate reciprocal path by dragging or pressing arrow keys')}),'calc-zone');
    const title=el('h3','',faces?tr('第一布里渊区','First Brillouin zone'):tr('倒易路径','Reciprocal path'));
    const save=btn(tr('保存 SVG','Save SVG'),'calc-zone-svg',async()=>{
        save.disabled=true;
        try{
            const copy=chart.cloneNode(true);
            for(const k of ['class','tabindex','data-rs'])copy.removeAttribute(k);
            copy.setAttribute('width',1200);copy.setAttribute('height',732);
            const text=new win.XMLSerializer().serializeToString(copy);
            const result=await api.saveChart({kind:'brillouin-zone',format:'svg',width:1200,height:732,text});
            if(!signal.aborted)status(result?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已保存到本机。','Saved locally.'));
        }catch(e){if(!signal.aborted)status(errorOf(e),true);}
        finally{save.disabled=false;}
    },'plain');
    save.hidden=!api.saveChart;
    const header=row(title,save,archiveButton(ctx,archive,'k-path',tr('保存路径包','Save path bundle')));
    header.classList.add('sp-computed');
    const active=ref(el('p','sp-readout'),'calc-path-line'),axis={yaw:-.56,pitch:.51};
    let choice=0,drag,zoom=1,render;
    function draw(){
        if(render||signal.aborted)return;
        render=win.requestAnimationFrame(()=>{render=0;if(!signal.aborted)drawZone(doc,chart,faces,stat,axis,choice,zoom);});
    }
    const rotate=(dx,dy)=>{
        axis.yaw+=dx;axis.pitch=Math.min(1.57,Math.max(-1.57,axis.pitch+dy));draw();
    };
    const bar=row(btn('−','calc-zone-out',()=>{zoom=Math.max(.35,zoom/1.25);draw();},'plain'),
        btn('+','calc-zone-in',()=>{zoom=Math.min(3,zoom*1.25);draw();},'plain'),
        btn(tr('重置视角','Reset view'),'calc-zone-reset',()=>{axis.yaw=-.56;axis.pitch=.51;zoom=1;draw();},'plain'),
        el('p','rs-sub',tr('拖动旋转，点选路径查看端点。','Drag to rotate. Select a segment to inspect endpoints.')));
    chart.onpointerdown=e=>{
        if(e.button!==0||drag)return;
        chart.setPointerCapture(e.pointerId);
        drag={x:e.clientX,y:e.clientY,id:e.pointerId,moved:0,segment:e.target.getAttribute('data-segment')};
    };
    chart.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        drag.moved+=Math.abs(dx)+Math.abs(dy);drag.x=e.clientX;drag.y=e.clientY;rotate(-dx*.009,dy*.009);
    };
    chart.onpointerup=e=>{
        if(drag?.id!==e.pointerId)return;
        if(drag.moved<5&&drag.segment!=null)pick(+drag.segment);
        drag=null;
    };
    chart.onlostpointercapture=chart.onpointercancel=()=>{drag=null;};
    chart.onkeydown=e=>{
        const delta={ArrowLeft:[.095,0],ArrowRight:[-.095,0],ArrowUp:[0,-.095],ArrowDown:[0,.095]}[e.key];
        if(delta){e.preventDefault();rotate(...delta);}
    };
    box.append(header,chart,bar,active);primary.append(box);
    const card=el('section','rs-card sp-inspect'),table=el('table'),head=el('thead'),columns=el('tr'),body=el('tbody');
    const list=el('div','sp-table');
    for(const t of ['#',tr('起点','Start'),tr('终点','End'),'Δk (Å⁻¹)','Σ (Å⁻¹)'])columns.append(el('th','',t));
    head.append(columns);table.append(head,body);list.append(table);
    function pick(i){
        choice=i;draw();
        const r=stat.segments[i],fmtQ=(q,k)=>label(q,k)+' ['+q.k.map(fmt).join(', ')+']';
        active.textContent='#'+(i+1)+' · '+fmtQ(r.a,i*2+1)+' → '+fmtQ(r.b,i*2+2)+' · '+fmt(r.length)+' Å⁻¹';
        Array.from(body.rows).forEach((tr,j)=>tr.classList.toggle('is-picked',j===i));
    }
    for(const {i,a,b,length,offset} of stat.segments){
        const line=el('tr'),id=el('td');id.append(btn(String(i+1),'calc-segment-'+i,()=>pick(i),'plain'));
        line.append(id,el('td','',label(a,2*i+1)),el('td','',label(b,2*i+2)),el('td','',fmt(length)),el('td','',fmt(offset+length)));
        line.onclick=e=>{if(!e.target.closest('button'))pick(i);};body.append(line);
    }
    card.append(el('h3','',tr('路径分段','Path segments')),list,valuesTable(ui,[
        [tr('线段数 × 点数','Segments × samples'),path.segments.length+' × '+path.samples],
        [tr('总长度','Total length'),fmt(stat.total)+' Å⁻¹'],
        ...stat.basis.map((v,i)=>['b'+(i+1)+' (Å⁻¹)',v.map(fmt).join(' ')])]),
        infoFold(ui,tr('路径与结构的对应','Path and structure'),
            tr('输入是相对 b₁、b₂、b₃ 的分数坐标。距离含 2π，断点不增加长度。这里没有把区外的路径折回。','Coordinates are relative to b₁, b₂ and b₃. Distances include 2π. Jumps add no distance. Points outside the zone are not folded.')));
    if(out.prepared)card.append(el('p','sp-caution',tr('输入模板仅适合非磁性、无 SOC 的常规半局域计算。先核对 POTCAR 顺序、收敛与 LMAXMIX。能带步骤需同一结构静态计算收敛的 CHGCAR。','Templates assume a nonmagnetic semilocal calculation without SOC. Check potential order, convergence and LMAXMIX. The bands step needs converged SCF CHGCAR for the same structure.')));
    side.append(card);
    if(path.kind)note(tr('按晶格度量提供路径示例，未根据原子装饰判断实际空间群。请核对原胞与对称性。','Example based on the lattice metric only. Check the primitive basis and the symmetry including the atomic sites.'));
    if(!faces)note(tr('晶胞倾斜度超出当前区域证明范围，只绘制路径。','Cannot certify this zone for the skewed cell. Showing the path only.'));
    scene.show({note:tr('与右侧倒易基矢对应的实空间结构。','Real-space cell corresponding to the reciprocal basis.')});
    tools([{label:tr('路径端点与距离','Path endpoints and distances'),filename:'k-path',make:()=>out.table}]);
    pick(0);
}
