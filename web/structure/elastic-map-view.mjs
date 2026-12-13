import {surfaceDat,fields3D,divisions,transverseEnvelope} from './elastic-space.mjs';
import {globeGeometry,paintGlobe} from './elastic-globe.mjs';
import {fmt,infoFold,valuesTable} from './spectra-ui.mjs';
import {canvasPng} from './scientific-tools-ui.mjs';

const vector=v=>'('+v.map(x=>fmt(Math.abs(x)<1e-12?0:x)).join(', ')+')';
const degrees=Math.PI/180;
export function elasticMap(ctx,{apply,refresh,readAxis}){
    const {ui,api,signal,doc,status,errorOf}=ctx;
    const {el,row,select,btn,field,tr,ref,win}=ui;
    const box=el('section','rs-card sp-el-map'),info=el('section','rs-card sp-el-overview');
    const labels=[tr('杨氏模量 E','Young’s E'),tr('线压缩率 β','Compressibility β'),
        tr('剪切模量 G 最小值','Minimum shear G'),tr('剪切模量 G 最大值','Maximum shear G'),
        tr('泊松比 ν 最小值','Minimum Poisson ν'),tr('泊松比 ν 最大值','Maximum Poisson ν')];
    const metric=select('el-field',fields3D.map((k,i)=>[k,labels[i]]));
    const steps=select('el-steps',divisions.map(n=>[n,6*n*n+2+tr(' 个方向',' directions')]),24);
    const style=select('el-style',[['radial',tr('半径 ∝ 绝对值','Radius ∝ magnitude')],['unit',tr('等半径着色','Unit sphere')]]);
    const canvas=ref(el('canvas','sp-globe'),'el-globe');canvas.tabIndex=0;
    canvas.setAttribute('aria-label',tr('弹性方向响应。拖动或用方向键旋转，点选曲面读取。','Directional response. Drag or use arrow keys to rotate. Click a surface point to inspect.'));
    const scene=el('div','sp-el-scene'),hint=ref(el('p','rs-sub'),'el-map-status');
    const readout=ref(el('p','sp-readout'),'el-map-value'),table=el('div');
    const check=ref(el('p','rs-sub'),'el-check');
    const lo=btn('','el-low',()=>extreme('lo'),'plain'),hi=btn('','el-high',()=>extreme('hi'),'plain');
    const fit=btn(tr('复位','Reset'),'el-reset',()=>{yaw=-53*degrees;pitch=27*degrees;request();},'plain');
    const png=btn(tr('保存 PNG','Save PNG'),'el-png',saveImage,'plain');png.hidden=!api.saveChart;
    const use=btn(tr('写入指定方向','Copy n and m to inputs'),'el-apply',()=>apply(selected.n,transverse()),'plain');
    const from=btn(tr('查看手填 n','View entered n'),'el-from',()=>{
        try{selectAxis(readAxis(),true);status();}
        catch{status(errorOf({problem:'elasticVector'}),true);}
    },'plain');
    const choice=el('div','sp-el-controls');
    choice.append(field(tr('方向性质','Property'),metric),field(tr('半径','Radius'),style),field(tr('球面采样','Sampling'),steps));
    const actions=row(fit,png);actions.classList.add('sp-el-actions');
    const limits=row(lo,hi);limits.classList.add('sp-el-bounds');
    scene.append(canvas,actions);
    box.append(choice,scene,limits,check,hint);
    const text=el('p','rs-sub');
    info.append(el('h3','',tr('当前加载方向','Selected load direction')),readout,table,text,row(from,use),
        infoFold(ui,tr('如何读方向图','Reading the surface'),
        tr('拖动旋转，点选可见表面。每个方向的数值用柔度矩阵重新求得。采样极值按钮会转到对应方向，可加密网格检查变化。球面采样不保证覆盖全局极值。','Drag to rotate. Pick a visible point to evaluate its direction from the compliance. The bounds turn the model to the sampled directions. Refine the grid to check convergence. Global extrema can fall between samples.'),
        tr('n、m 是笛卡尔单位向量。固定 n 后，在垂直平面内分别求 G 和 ν 的极值。两种性质的最优 m 一般不同，简并时仅给出一个代表。E 与 β 无需 m，填入时附带 G 最小值对应的 m。','For each Cartesian unit load n, G and ν are extremized separately over perpendicular unit vectors m. Their extrema need not share m. Tied directions have one representative. For E and β the optional m comes from minimum G.'),
        tr('颜色表示带符号的数值，光影只用来显示起伏。跨零时固定球面半径。限三维体相、零初应力。','Color encodes signed values. Lighting indicates relief only. A range spanning zero uses the unit sphere. For 3D bulk at zero initial stress.')));
    let block,source,mesh,worker,geometry,selected,visible=false,scheduled=0,picking,drag;
    let radiusMode=style.value,yaw=-53*degrees,pitch=27*degrees;
    const key=()=>metric.value,transverse=()=>selected.directions[key()]||selected.directions.Gmin;
    const unit=()=>key()==='beta'?' TPa⁻¹':key().startsWith('nu')?'':' GPa';
    const title=()=>metric.selectedOptions[0].textContent+(unit()?' ('+unit().trim()+')':'');
    function request(){
        if(!visible||!geometry||scheduled||signal.aborted)return;
        scheduled=win.requestAnimationFrame(()=>{
            scheduled=0;
            if(!geometry||!visible||signal.aborted)return;
            picking=paintGlobe(canvas,geometry,{yaw,pitch,title:title(),format:fmt,marker:selected,density:Math.max(1.4,win.devicePixelRatio),drag:drag?.moved});
        });
    }
    const resize=new win.ResizeObserver(request);resize.observe(canvas);
    function rotate(x,y){
        yaw+=x;pitch=Math.max(-Math.PI/2,Math.min(Math.PI/2,pitch+y));request();
    }
    canvas.onpointerdown=e=>{
        if(e.button!==0||drag||!picking)return;
        canvas.setPointerCapture(e.pointerId);
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
    };
    canvas.onpointermove=e=>{
        if(!drag||drag.id!==e.pointerId)return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(!drag.moved&&Math.hypot(dx,dy)<4)return;
        drag.moved=true;drag.x=e.clientX;drag.y=e.clientY;rotate(-dx*.009,dy*.009);
    };
    canvas.onpointerup=e=>{
        if(!drag||drag.id!==e.pointerId)return;
        const {moved}=drag;drag=null;
        if(!moved&&picking){
            const r=canvas.getBoundingClientRect(),n=picking((e.clientX-r.left)*canvas.clientWidth/r.width,(e.clientY-r.top)*canvas.clientHeight/r.height);
            if(n)selectAxis(n);
        }
        request();
    };
    canvas.onlostpointercapture=canvas.onpointercancel=e=>{if(e.pointerId===drag?.id){drag=null;request();}};
    canvas.onkeydown=e=>{
        const d={ArrowLeft:[1,0],ArrowRight:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if(!d)return;e.preventDefault();rotate(d[0]*5*degrees,d[1]*5*degrees);
    };
    function selectAxis(n,face=false){
        selected=transverseEnvelope(block.result.S,n);
        if(face){
            const [x,y,z]=selected.n;
            yaw=Math.atan2(y,x);pitch=Math.atan2(z,Math.hypot(x,y));
        }
        readout.textContent='n = '+vector(selected.n)+'   ·   '+metric.selectedOptions[0].textContent+' = '+fmt(selected[key()])+unit();
        table.replaceChildren(valuesTable(ui,[
            ['E',fmt(selected.E)+' GPa'],['β',fmt(selected.beta)+' TPa⁻¹'],
            ['G',fmt(selected.Gmin)+' – '+fmt(selected.Gmax)+' GPa'],['ν',fmt(selected.numin)+' – '+fmt(selected.numax)]
        ],'el-envelope'));
        text.textContent=(selected.directions[key()]?tr('对应横向','Transverse'):tr('G 最小值对应横向','Transverse at minimum G'))+' m = '+vector(transverse());
        request();
    }
    function extreme(side){
        const i=mesh.bounds[key()][side];
        selectAxis(mesh.points.subarray(3*i,3*i+3),true);
    }
    function display(){
        if(!mesh)return;
        const {lo:l,hi:h}=mesh.bounds[key()],v=mesh.values[key()];
        const signed=v[l]<=0&&v[h]>=0;
        style.disabled=signed;
        style.value=signed?'unit':radiusMode;
        geometry=globeGeometry(mesh,key(),style.value==='radial');
        lo.textContent=tr('采样最小 ','Sample min ')+fmt(v[l])+unit();
        hi.textContent=tr('采样最大 ','Sample max ')+fmt(v[h])+unit();
        const {deltaLo,deltaHi}=mesh.check[key()];
        check.hidden=false;
        check.textContent=tr('网格加密 ','Refinement ')+mesh.check.size+' → '+mesh.size+
            tr(' 个方向，最小值变化 ',' directions. Δ min ')+fmt(deltaLo)+unit()+tr('，最大值变化 ',' · Δ max ')+fmt(deltaHi)+unit()+tr('。变化量不代表误差上限。','. Changes are not error bounds.');
        hint.textContent=tr('拖动旋转，点击取值。极值仅限采样方向。','Drag to rotate and click to inspect. Bounds are sampled.')+
            (signed?tr(' 含零值，已固定球面半径。',' Range includes zero. Radius fixed.'):'');
        hint.className='rs-sub';info.hidden=scene.hidden=limits.hidden=false;
        selectAxis(selected?.n||[1,0,0]);
        refresh();
    }
    function clear(){
        worker?.terminate();worker=null;drag=picking=geometry=mesh=null;
        info.hidden=scene.hidden=limits.hidden=check.hidden=true;
    }
    function sample(){
        clear();refresh();
        hint.textContent=tr('正在计算三维方向图…','Computing directional response…');hint.className='rs-sub';
        const error=issue=>{clear();hint.className='sp-caution';hint.textContent=errorOf(issue);};
        try{
            const running=worker=new win.Worker(new URL('./elastic-space-worker.mjs',import.meta.url),{type:'module'});
            worker.onmessage=({data})=>{
                if(running!==worker||signal.aborted)return;
                running.terminate();worker=null;
                if(data.problem)return error(data);
                mesh=data.mesh;display();
            };
            worker.onerror=()=>{if(worker===running)error({problem:'elasticScale'});};
            worker.postMessage({S:block.result.S,steps:+steps.value});
        }catch(e){error(e);}
    }
    async function saveImage(){
        if(!geometry)return;
        png.disabled=true;
        try{
            const tmp=doc.createElement('canvas');
            paintGlobe(tmp,geometry,{yaw,pitch,format:fmt,marker:selected,width:820,height:620,density:2,
                title:title()+'   ·   '+style.selectedOptions[0].textContent+'   ·   '+tr('采样方向 ','Sampled directions ')+mesh.size+'   ·   '+tr('零初应力体相','3D bulk at zero stress')});
            const blob=await canvasPng(tmp);
            if(signal.aborted)return;
            const result=await api.saveChart({kind:'elastic-surface',format:'png',blob,width:tmp.width,height:tmp.height});
            if(!signal.aborted)status(result?.cancelled?tr('已取消保存。','Save cancelled.'):tr('图片已保存到本机。','Image saved locally.'));
        }catch(e){if(!signal.aborted)status(errorOf(e),true);}
        finally{png.disabled=false;}
    }
    steps.onchange=sample;metric.onchange=display;
    style.onchange=()=>{radiusMode=style.value;display();};
    signal.addEventListener('abort',()=>{clear();resize.disconnect();win.cancelAnimationFrame(scheduled);},{once:true});
    box.hidden=info.hidden=true;
    return {box,info,
        show(active,b,name){
            if(b!==block){clear();selected=null;block=b;source=name;}
            visible=active&&!!block?.result?.S;
            box.hidden=!visible;info.hidden=!visible||!mesh;
            if(!visible){if(worker)clear();return;}
            if(!mesh&&!worker)sample();else request();
        },
        datasets(){
            if(!mesh||!visible)return [];
            return [['surface',tr('球面全部方向','Sampled directions')],['extrema',tr('各性质采样极值','Sampled extrema')],['sampling',tr('采样加密对照','Grid refinement')],['direction',tr('当前方向及横向极值','Selected direction and limits')]]
                .map(([type,label])=>({filename:'elastic-'+type,label,make:()=>surfaceDat(source,block,mesh,type,selected)}));
        }
    };
}
