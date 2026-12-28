import {elasticProperties} from './elastic-tensor.mjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const bilinear=(v,S)=>S.reduce((sum,row,i)=>sum+v[i]*dot(row,v),0);

/** Directional Young modulus for a unit Cartesian direction and engineering Voigt order. */
export function directionalYoungModulus(S,direction){
    if(!Array.isArray(S)||S.length!==6||!S.every(row=>Array.isArray(row)&&row.length===6&&row.every(Number.isFinite)))
        throw new RangeError('compliance must be a finite 6 × 6 matrix');
    if(!Array.isArray(direction)||direction.length!==3||!direction.every(Number.isFinite))
        throw new RangeError('direction must have three finite components');
    const norm=Math.hypot(...direction);
    if(!(norm>0))throw new RangeError('direction must be nonzero');
    const [x,y,z]=direction.map(q=>q/norm),v=[x*x,y*y,z*z,y*z,x*z,x*y],denominator=bilinear(v,S);
    if(!(denominator>0&&Number.isFinite(denominator)))throw new RangeError('directional compliance must be positive');
    return 1/denominator;
}

/** Validate stability and sample E(n); sample extrema are explicitly labeled as sampled. */
export function anisotropySurface(stiffness,{latitude=18,longitude=36}={}){
    if(!Number.isInteger(latitude)||latitude<4||latitude>64||!Number.isInteger(longitude)||longitude<8||longitude>128)
        throw new RangeError('surface resolution is outside supported limits');
    if(!Array.isArray(stiffness)||stiffness.length!==6||!stiffness.every(row=>Array.isArray(row)&&row.length===6&&row.every(Number.isFinite)))
        throw new RangeError('stiffness must be a finite 6 × 6 matrix');
    const elastic=elasticProperties(stiffness);
    if(elastic.ratio>1e-8)return {state:'asymmetric',values:elastic.values??[],message:'stiffness matrix must be symmetric'};
    if(elastic.state!=='positive')return {state:elastic.state,values:elastic.values??[],message:'stiffness matrix is not positive definite'};
    const vertices=[];
    for(let i=0;i<=latitude;i++){
        const theta=Math.PI*i/latitude;
        for(let j=0;j<longitude;j++){
            const phi=2*Math.PI*j/longitude,n=[Math.sin(theta)*Math.cos(phi),Math.sin(theta)*Math.sin(phi),Math.cos(theta)];
            vertices.push({n,E:directionalYoungModulus(elastic.S,n)});
        }
    }
    const triangles=[];
    for(let i=0;i<latitude;i++)for(let j=0;j<longitude;j++){
        const a=i*longitude+j,b=i*longitude+(j+1)%longitude,c=(i+1)*longitude+j,d=(i+1)*longitude+(j+1)%longitude;
        triangles.push([vertices[a],vertices[c],vertices[b]],[vertices[b],vertices[c],vertices[d]]);
    }
    let min=Infinity,max=-Infinity;
    for(const point of vertices){min=Math.min(min,point.E);max=Math.max(max,point.E);}
    return {state:'positive',S:elastic.S,vertices,triangles,min,max,unit:'GPa',sampled:true};
}

const text=(english,zh,en)=>english?en:zh;
export function mountAnisotropy(host,stiffness,{english=false,signal}={}){
    if(!host||typeof host.replaceChildren!=='function')throw new TypeError('host must be an Element');
    const document=host.ownerDocument,window=document.defaultView;
    const model=anisotropySurface(stiffness);
    const root=document.createElement('section');root.className='pa-view';root.dataset.rs='potential-anisotropy';
    root.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) minmax(190px,250px);gap:12px;align-items:start;color:var(--text-color,inherit);font:inherit;min-width:0';
    const style=document.createElement('style');style.textContent='.pa-view canvas{display:block;width:100%;height:min(58vw,440px);min-height:220px;max-height:440px;touch-action:none;border-radius:10px;background:var(--surface-color,transparent);outline-offset:3px}.pa-view .pa-controls{display:flex;gap:6px;flex-wrap:wrap}.pa-view button{font:inherit;color:inherit;background:var(--control-bg,transparent);border:1px solid var(--border-color,currentColor);border-radius:6px;padding:6px 10px;cursor:pointer}.pa-view button:focus-visible,.pa-view canvas:focus-visible{outline:2px solid var(--accent-color,#4b9cff)}.pa-view output{font-variant-numeric:tabular-nums}.pa-view .pa-error{padding:12px;border:1px solid var(--border-color,currentColor);border-radius:8px}@media(max-width:620px){.pa-view{grid-template-columns:minmax(0,1fr)!important}.pa-view canvas{height:68vw;min-height:190px}}';
    root.append(style);
    if(model.state!=='positive'){
        const error=document.createElement('p');error.className='pa-error';error.setAttribute('role','status');
        error.textContent=text(english,'刚度矩阵不是正定矩阵，无法绘制方向杨氏模量。','The stiffness matrix is not positive definite; directional Young modulus cannot be plotted.');
        root.append(error);host.replaceChildren(root);return ()=>{root.remove();};
    }
    const canvas=document.createElement('canvas');canvas.tabIndex=0;canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',text(english,'方向杨氏模量三维球面；可拖动旋转，方向键旋转，Home 复位。','3D directional Young modulus surface; drag or use arrow keys to rotate, Home to reset.'));
    const panel=document.createElement('div'),heading=document.createElement('h3');heading.textContent=text(english,'方向杨氏模量','Directional Young modulus');
    const stats=document.createElement('p');stats.innerHTML=text(english,'采样最小值：','Sampled minimum:')+' <output data-rs="pa-min"></output> GPa<br>'+text(english,'采样最大值：','Sampled maximum:')+' <output data-rs="pa-max"></output> GPa';
    const legend=document.createElement('div');legend.setAttribute('aria-label',text(english,'杨氏模量颜色范围','Young modulus color scale'));
    legend.style.cssText='height:12px;border-radius:6px;background:linear-gradient(90deg,#235ebe,#27b8ae,#f7c44c,#d43e53);margin:8px 0 4px';
    const controls=document.createElement('div');controls.className='pa-controls';
    const reset=document.createElement('button');reset.type='button';reset.textContent=text(english,'复位','Reset');
    const hint=document.createElement('p');hint.textContent=text(english,'拖动旋转 · 方向键微调 · X / Y / Z 为结构笛卡尔轴。','Drag to rotate · arrow keys to adjust · X / Y / Z are Cartesian axes.');
    panel.className='pa-panel';panel.append(heading,stats,legend,controls,reset,hint);root.append(canvas,panel);
    root.querySelector('[data-rs="pa-min"]').textContent=model.min.toFixed(2);
    root.querySelector('[data-rs="pa-max"]').textContent=model.max.toFixed(2);
    host.replaceChildren(root);
    const ctx=canvas.getContext('2d');let yaw=-.55,pitch=.42,drag=null,raf=0;
    const color=(t)=>{const stops=[[35,94,190],[39,184,174],[247,196,76],[212,62,83]],q=clamp(t,0,1)*3,k=Math.min(2,Math.floor(q)),f=q-k,a=stops[k],b=stops[k+1];return `rgb(${a.map((v,i)=>Math.round(v+(b[i]-v)*f)).join(',')})`;};
    function draw(){
        raf=0;const rect=canvas.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1),w=Math.max(1,rect.width),h=Math.max(1,rect.height);
        if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
        ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
        const radius=Math.max(65,Math.min(w,h)*.36),cx=w/2,cy=h/2,span=model.max-model.min||model.max;
        const project=({n,E})=>{let [x,y,z]=n;const X=x*Math.cos(yaw)-y*Math.sin(yaw),Y=x*Math.sin(yaw)+y*Math.cos(yaw),Z=z;const yy=Y*Math.cos(pitch)-Z*Math.sin(pitch),zz=Y*Math.sin(pitch)+Z*Math.cos(pitch),r=radius*E/model.max;return {x:cx+r*X,y:cy-r*yy,z:zz,E};};
        const faces=model.triangles.map(tri=>{const p=tri.map(project);return {p,z:p.reduce((s,q)=>s+q.z,0)/3,E:p.reduce((s,q)=>s+q.E,0)/3};}).sort((a,b)=>a.z-b.z);
        for(const face of faces){const t=(face.E-model.min)/span;ctx.beginPath();ctx.moveTo(face.p[0].x,face.p[0].y);ctx.lineTo(face.p[1].x,face.p[1].y);ctx.lineTo(face.p[2].x,face.p[2].y);ctx.closePath();ctx.fillStyle=color(t);ctx.globalAlpha=.68+.3*(face.z+1)/2;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle='rgba(30,40,55,.10)';ctx.lineWidth=.45;ctx.stroke();}
        const axes=[{v:[1,0,0],label:'X',c:'#e65151'},{v:[0,1,0],label:'Y',c:'#35a75a'},{v:[0,0,1],label:'Z',c:'#3978df'}];
        for(const axis of axes){const p=project({n:axis.v,E:model.max}),o=project({n:[0,0,0],E:model.min});ctx.beginPath();ctx.moveTo(o.x,o.y);ctx.lineTo(p.x,p.y);ctx.strokeStyle=axis.c;ctx.lineWidth=2;ctx.stroke();ctx.fillStyle=axis.c;ctx.font='bold 14px system-ui';ctx.fillText(axis.label,p.x+4,p.y-4);}
    }
    const schedule=()=>{if(!raf)raf=requestAnimationFrame(draw);};
    const down=e=>{drag={x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId);};
    const move=e=>{if(!drag)return;yaw+=(e.clientX-drag.x)*.008;pitch=clamp(pitch+(e.clientY-drag.y)*.008,-1.48,1.48);drag={x:e.clientX,y:e.clientY};schedule();};
    const up=()=>{drag=null;};
    const key=e=>{const step=.12;if(e.key==='ArrowLeft')yaw-=step;else if(e.key==='ArrowRight')yaw+=step;else if(e.key==='ArrowUp')pitch=clamp(pitch-step,-1.48,1.48);else if(e.key==='ArrowDown')pitch=clamp(pitch+step,-1.48,1.48);else if(e.key==='Home'){yaw=-.55;pitch=.42;}else return;e.preventDefault();schedule();};
    const resize=()=>schedule();canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);canvas.addEventListener('keydown',key);reset.addEventListener('click',()=>{yaw=-.55;pitch=.42;canvas.focus();schedule();});window.addEventListener('resize',resize);schedule();
    const dispose=()=>{cancelAnimationFrame(raf);canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',up);canvas.removeEventListener('keydown',key);window.removeEventListener('resize',resize);root.remove();};
    if(signal?.aborted)dispose();else signal?.addEventListener('abort',dispose,{once:true});return dispose;
}
