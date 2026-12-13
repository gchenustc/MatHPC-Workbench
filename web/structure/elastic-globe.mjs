// Small orthographic software renderer. The front depth buffer is also the
// picking surface, so a folded lobe never selects a hidden triangle behind it.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sq=x=>x*x;
const clip=x=>Math.max(0,Math.min(1,x));
const ocean=[[32,72,169],[29,149,191],[22,185,157],[185,205,83],[244,151,55]];
const signed=[[39,87,193],[107,182,225],[240,246,252],[244,174,90],[204,67,48]];
function scaleOf(low,high){
    const span=high-low,peak=Math.max(Math.abs(low),Math.abs(high));
    const flat=span<1e-11*Math.max(1,peak),dual=low<0&&high>0;
    const colors=dual?signed:ocean;
    const start=dual?-peak:low,end=dual?peak:high;
    const stops=Array.from({length:257},(_,j)=>{
        const p=j/64,i=Math.min(3,Math.floor(p));
        return colors[i].map((c,k)=>c+(p-i)*(colors[i+1][k]-c));
    });
    return {start,end,flat,peak,stops,code:v=>flat?128:256*clip((v-start)/(end-start))};
}
export function globeGeometry(mesh,key,radial){
    const {points,triangles,size}=mesh,col=mesh.values[key],{lo,hi}=mesh.bounds[key];
    const scale=scaleOf(col[lo],col[hi]),pos=new Float64Array(points.length);
    const norm=new Float64Array(points.length),codes=new Float64Array(size);
    const radius=v=>!radial||!scale.peak?1:Math.abs(v)/scale.peak;
    for(let i=0;i<size;i++){
        codes[i]=scale.code(col[i]);
        const r=radius(col[i]);
        for(let k=i*3;k<i*3+3;k++)pos[k]=points[k]*r;
    }
    if(!radial)norm.set(points);
    else{
        for(let i=0;i<triangles.length;i+=3){
            const a=triangles[i]*3,b=triangles[i+1]*3,c=triangles[i+2]*3;
            const x=pos[b]-pos[a],y=pos[b+1]-pos[a+1],z=pos[b+2]-pos[a+2];
            const X=pos[c]-pos[a],Y=pos[c+1]-pos[a+1],Z=pos[c+2]-pos[a+2];
            for(const j of [a,b,c]){
                norm[j]+=y*Z-z*Y;norm[j+1]+=z*X-x*Z;norm[j+2]+=x*Y-y*X;
            }
        }
        for(let j=0;j<norm.length;j+=3){
            const d=Math.hypot(norm[j],norm[j+1],norm[j+2])||1;
            norm[j]/=d;norm[j+1]/=d;norm[j+2]/=d;
        }
    }
    return {size,pos,norm,triangles,codes,scale,radius,key};
}
export function cameraAxes(yaw,pitch){
    const a=Math.sin(yaw),b=Math.cos(yaw),c=Math.sin(pitch),d=Math.cos(pitch);
    return [[-a,b,0],[-b*c,-a*c,d],[b*d,a*d,c]];
}
export function rasterSurface(g,axes,r){
    const {size,pos,norm,triangles,codes,scale}=g;
    const w=r*2+4,mid=w/2;
    const depth=new Float32Array(w*w).fill(-Infinity),rgba=new Uint8ClampedArray(w*w*4);
    const x=new Float64Array(size),y=new Float64Array(size),z=new Float64Array(size);
    const bright=new Float64Array(size),gloss=new Float64Array(size);
    const mul=(p,i,k)=>p[i]*axes[k][0]+p[i+1]*axes[k][1]+p[i+2]*axes[k][2];
    for(let i=0;i<size;i++){
        const j=i*3;
        x[i]=mid+mul(pos,j,0)*r;y[i]=mid-mul(pos,j,1)*r;z[i]=mul(pos,j,2);
        const u=mul(norm,j,0),v=mul(norm,j,1),t=mul(norm,j,2);
        bright[i]=.69+.29*clip(-.45*u+.5*v+.74*t)+.06*clip(t);
        gloss[i]=Math.pow(clip(-.23*u+.25*v+.94*t),26)*40+sq(1-clip(t))*13;
    }
    for(let i=0;i<triangles.length;i+=3){
        const a=triangles[i],b=triangles[i+1],c=triangles[i+2];
        const u=x[b]-x[a],v=y[b]-y[a],U=x[c]-x[a],V=y[c]-y[a],det=u*V-v*U;
        if(det>=-1e-10)continue;
        const minX=Math.floor(Math.min(x[a],x[b],x[c])),maxX=Math.ceil(Math.max(x[a],x[b],x[c]));
        const minY=Math.floor(Math.min(y[a],y[b],y[c])),maxY=Math.ceil(Math.max(y[a],y[b],y[c]));
        for(let iy=minY;iy<maxY;iy++)for(let ix=minX;ix<maxX;ix++){
            const tx=ix+.5-x[a],ty=iy+.5-y[a];
            const B=(tx*V-ty*U)/det,C=(ty*u-tx*v)/det,A=1-B-C;
            if(A< -1e-8||B< -1e-8||C< -1e-8)continue;
            const p=iy*w+ix,dist=A*z[a]+B*z[b]+C*z[c];
            if(dist<=depth[p])continue;
            depth[p]=dist;
            const color=scale.stops[Math.round(A*codes[a]+B*codes[b]+C*codes[c])];
            const f=A*bright[a]+B*bright[b]+C*bright[c],light=A*gloss[a]+B*gloss[b]+C*gloss[c];
            for(let k=0;k<3;k++)rgba[p*4+k]=color[k]*f+light;
            rgba[p*4+3]=255;
        }
    }
    function pick(dx,dy){
        const ix=Math.floor(dx*r+mid),iy=Math.floor(dy*r+mid);
        if(ix<0||iy<0||ix>=w||iy>=w)return;
        const tz=depth[iy*w+ix];if(!Number.isFinite(tz))return;
        const tx=(ix+.5-mid)/r,ty=-(iy+.5-mid)/r;
        const d=Math.hypot(tx,ty,tz);
        if(d<1e-7)return;
        return axes[0].map((x,i)=>(tx*x+ty*axes[1][i]+tz*axes[2][i])/d);
    }
    return {w,rgba,pick};
}

function triad(ctx,axes,x,y,size){
    ctx.save();ctx.translate(x,y);ctx.lineCap='round';ctx.lineWidth=2;
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 12px Segoe UI, sans-serif';
    for(const i of [0,1,2].sort((a,b)=>axes[2][a]-axes[2][b])){
        const u=axes[0][i]*size,v=-axes[1][i]*size;
        ctx.fillStyle=ctx.strokeStyle=['#ff858a','#70dfb8','#84bfff'][i];
        ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(u,v);ctx.stroke();
        ctx.beginPath();ctx.arc(u,v,2.2,0,Math.PI*2);ctx.fill();
        const len=Math.hypot(u,v);
        ctx.fillText('XYZ'[i],len>5?u*(1+10/len):0,len>5?v*(1+10/len):-10);
    }
    ctx.restore();
}
export function paintGlobe(canvas,g,{yaw,pitch,title,format,marker,density=1.5,width,height,drag=false}){
    const w=width||canvas.clientWidth,h=height||canvas.clientHeight;
    if(!w||!h)return;
    const axes=cameraAxes(yaw,pitch),dpr=drag?1:Math.min(density,2.5);
    const cx=w/2,cy=h/2-2,R=Math.max(12,Math.min((h-68)*.49,(w-70)*.48));
    const pixels=Math.max(20,Math.round(R*dpr));
    const pixelMap=rasterSurface(g,axes,pixels);
    const ratio=pixels/R;
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const ctx=canvas.getContext('2d');
    ctx.scale(ratio,ratio);
    const grad=ctx.createRadialGradient(cx,cy,0,cx,cy,.72*Math.max(w,h));
    grad.addColorStop(0,'#213c58');grad.addColorStop(1,'#0e1b30');ctx.fillStyle=grad;ctx.fillRect(0,0,w+1,h+1);
    ctx.strokeStyle='rgba(172,205,227,.19)';ctx.setLineDash([3,4]);
    ctx.beginPath();ctx.arc(cx,cy,R+3,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    const img=new ImageData(pixelMap.rgba,pixelMap.w,pixelMap.w);
    const plane=canvas.ownerDocument.createElement('canvas');plane.width=plane.height=pixelMap.w;
    plane.getContext('2d').putImageData(img,0,0);
    ctx.drawImage(plane,cx-R-2/ratio,cy-R-2/ratio,pixelMap.w/ratio,pixelMap.w/ratio);
    if(marker){
        const n=marker.n,t=g.radius(marker[g.key]),dx=dot(n,axes[0])*t,dy=-dot(n,axes[1])*t;
        const X=cx+dx*R,Y=cy+dy*R,front=pixelMap.pick(dx,dy);
        if((!front&&dot(n,axes[2])>=0)||front&&dot(n,front)>.999){
            ctx.beginPath();ctx.arc(X,Y,5.5,0,Math.PI*2);ctx.lineWidth=3.8;ctx.strokeStyle='#10253b';ctx.stroke();
            ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
        }
    }
    triad(ctx,axes,43,h-56,23);
    ctx.fillStyle='#eef7ff';ctx.font='bold 13px "Segoe UI","Microsoft YaHei",sans-serif';ctx.textBaseline='middle';ctx.fillText(title,13,17,w-26);
    const {start,end,flat,stops}=g.scale;
    ctx.textAlign='center';ctx.font='12px "Segoe UI",sans-serif';
    if(flat)ctx.fillText(format((start+end)/2),cx,h-15,w-24);
    else{
        const length=Math.min(254,w-168),left=cx-length/2,bar=ctx.createLinearGradient(left,0,left+length,0);
        for(let j=0;j<=256;j+=64)bar.addColorStop(j/256,'rgb('+stops[j].join(',')+')');
        ctx.fillStyle=bar;ctx.fillRect(left,h-20,length,9);
        if(start<0&&end>0){ctx.fillStyle='#101b33';ctx.fillRect(cx-.65,h-20,1.3,9);}
        ctx.fillStyle='#ecf7ff';ctx.textAlign='right';ctx.fillText(format(start),left-8,h-15,69);
        ctx.textAlign='left';ctx.fillText(format(end),left+length+8,h-15,69);
    }
    return (x,y)=>pixelMap.pick((x-cx)/R,(y-cy)/R);
}
