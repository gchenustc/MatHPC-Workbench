import {visibilityAtomKey} from '../periodic-visibility.mjs';
import {dot,norm,sub} from './bonds.mjs';

export const pointCounts=Object.freeze({text:1,arrow:2,dash:2,scale:1,angle:3,lens:2});
export const maxNotes=64;
const inRange=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const pixel=(x,y)=>({x,y});
const tau=2*Math.PI;
const zero=[0,0,0];
export const screenAnchor=(x,y,w,h)=>({u:Math.max(0,Math.min(1,x/w)),v:Math.max(0,Math.min(1,y/h))});
export const atomAnchor=(a,shift=zero)=>({key:visibilityAtomKey(a),shift:[...shift]});
export const anchorCode=a=>a.key+'@'+a.shift.join(',');
export function checkedNote(item){
    if(!item||!Object.hasOwn(pointCounts,item.kind)||!Array.isArray(item.points)||item.points.length!==pointCounts[item.kind])return;
    const {kind,color,font,stroke,dx=0,dy=0,radius=62,zoom=2,length=1}=item;
    if(!/^#[0-9a-f]{6}$/i.test(color)||!inRange(font,8,84)||!inRange(stroke,.5,14)||
        !inRange(dx,-1500,1500)||!inRange(dy,-1500,1500)||!inRange(radius,12,320)||
        !inRange(zoom,1.1,10)||!inRange(length,1e-6,1e6))return;
    const label=String(item.label??'').slice(0,120).replace(/[\x00-\x1f]/g,' ');
    if(kind==='text'&&!label.trim())return;
    const points=[];
    for(const a of item.points){
        if(a&&typeof a.key==='string'&&a.key.length<=256&&Array.isArray(a.shift)&&a.shift.length===3&&
            a.shift.every(x=>Number.isInteger(x)&&Math.abs(x)<1e6)&&kind!=='scale')points.push({key:a.key,shift:[...a.shift]});
        else if(a&&inRange(a.u,0,1)&&inRange(a.v,0,1))points.push({u:a.u,v:a.v});
        else return;
    }
    return {kind,points,label,font,stroke,color,radius,zoom,length,dx,dy,visible:item.visible!==false};
}
export function noteTargets(items,preview,atoms){
    const keys=new Map();
    for(const item of items)if(item.visible)for(const p of item.points)if(p.key)keys.set(anchorCode(p),null);
    for(const p of preview||[])if(p.key)keys.set(anchorCode(p),null);
    return {keys,register:keys.size?(p,world)=>{
        const code=anchorCode(atomAnchor(atoms[p.index],p.shift));
        if(keys.has(code))keys.set(code,{x:p.x,y:p.y,world});
    }:null};
}
function unit(v){const size=norm(v);return size>1e-10?v.map(n=>n/size):null;}
// Attached angles use the three physical positions. Screen points describe a projected angle.
export function noteAngle(points,radius,project,pxPerUnit){
    const [a,o,b]=points;
    const world=points.every(p=>p.world);
    const p=world?o.world:[o.x,o.y,0];
    const ray=q=>unit(sub(world?q.world:[q.x,q.y,0],p));
    const x=ray(a),v=ray(b);
    if(!x||!v)return;
    const ct=Math.max(-1,Math.min(1,dot(x,v))),angle=Math.acos(ct);
    let y=unit(v.map((n,i)=>n-ct*x[i]));
    if(!y){
        const k=x.findIndex(t=>Math.abs(t)<.8);
        y=unit(x.map((a,i)=>+(i===k)-x[k]*a));
    }
    const at=(r,t)=>{
        const size=world?r/pxPerUnit:r;
        const xyz=p.map((n,i)=>n+size*(x[i]*Math.cos(t)+y[i]*Math.sin(t)));
        return world?project(xyz):pixel(xyz[0],xyz[1]);
    };
    return {degrees:angle*180/Math.PI,arc:Array.from({length:41},(_,i)=>at(radius,i/40*angle)),mid:at(radius+18,angle/2)};
}
function lens(ctx,a,b,r,zoom){
    const d=r/zoom;
    if(ctx.isVector)return ctx.lens(a,b,r,zoom);
    const t=ctx.getTransform();
    const sx=(a.x-d)*t.a+t.e,sy=(a.y-d)*t.d+t.f;
    ctx.save();
    ctx.beginPath();ctx.arc(b.x,b.y,r,0,tau);ctx.clip();
    ctx.drawImage(ctx.canvas,sx,sy,2*d*t.a,2*d*t.d,b.x-r,b.y-r,2*r,2*r);
    ctx.restore();
}
export function paintNotes(ctx,{items=[],preview=[],targets,w,h,project,pxPerUnit,unitName,angstrom,live,projection}){
    if(!items.length&&!preview.length)return;
    const point=a=>a.key?targets.keys.get(anchorCode(a)):pixel(a.u*w,a.v*h);
    const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
    const path=(a,b)=>{ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();};
    const disk=(p,r)=>{ctx.beginPath();ctx.arc(p.x,p.y,r,0,tau);ctx.stroke();};
    const mid=(a,b)=>pixel((a.x+b.x)/2,(a.y+b.y)/2);
    ctx.save();
    if(ctx.isVector&&items.some(i=>i.kind==='lens'&&i.visible))ctx.startLenses();
    for(const item of [...items].sort((a,b)=>+(b.kind==='lens')-+(a.kind==='lens'))){
        if(!item.visible)continue;
        const pts=item.points.map(point);
        if(!pts.every(finite))continue;
        const {kind,color,font,stroke,dx,dy,radius,label}=item;
        const [a,b,c]=pts;
        ctx.save();ctx.setLineDash([]);ctx.globalAlpha=1;ctx.font='600 '+font+'px "Segoe UI", sans-serif';
        ctx.lineCap='round';ctx.strokeStyle=ctx.fillStyle=color;ctx.lineWidth=stroke;ctx.textAlign='center';
        function caption(p,value=label){
            if(!value||!finite(p))return;
            const x=p.x+dx,y=p.y+dy+font*.34;
            const rgb=parseInt(color.slice(1),16);
            ctx.save();ctx.setLineDash([]);
            ctx.strokeStyle=((rgb>>16)*.22+((rgb>>8)&255)*.71+(rgb&255)*.07)>140?'rgba(9,21,36,.82)':'rgba(255,255,255,.9)';
            ctx.lineWidth=Math.max(2,font*.18);ctx.strokeText(value,x,y);ctx.fillText(value,x,y);ctx.restore();
        }
        if(kind==='text')caption(a);
        if(kind==='dash'||kind==='arrow'){
            if(kind==='dash')ctx.setLineDash([stroke*3.5,stroke*2.5]);
            path(a,b);
            const ux=b.x-a.x,uy=b.y-a.y,d=Math.hypot(ux,uy);
            if(kind==='arrow'&&d>1){
                const f=Math.min(.55,Math.max(8,4*stroke)/d);
                ctx.beginPath();ctx.moveTo(b.x,b.y);
                ctx.lineTo(b.x-f*(ux+.45*uy),b.y-f*(uy-.45*ux));
                ctx.lineTo(b.x-f*(ux-.45*uy),b.y-f*(uy+.45*ux));
                ctx.closePath();ctx.fill();
            }
            const m=mid(a,b);caption(pixel(m.x,m.y-font));
        }
        if(kind==='angle'){
            const angle=noteAngle(pts,radius,project,pxPerUnit);
            if(angle){
                path(b,a);path(b,c);
                ctx.beginPath();
                angle.arc.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
                ctx.stroke();
                caption(angle.mid,(label?label+' ':'')+Number(angle.degrees.toFixed(2))+'°');
            }
        }
        if(kind==='scale'){
            const half=item.length*pxPerUnit/2;
            const left=pixel(a.x-half,a.y),right=pixel(a.x+half,a.y);
            path(left,right);
            for(const p of [left,right])path(pixel(p.x,p.y-5),pixel(p.x,p.y+5));
            caption(pixel(a.x,a.y-font),[label,projection==='orthographic'?'':'≈',item.length,angstrom?'Å':unitName].filter(Boolean).join(' '));
        }
        if(kind==='lens'){
            const d=Math.hypot(b.x-a.x,b.y-a.y);
            if(d>radius*(1+1/item.zoom)){
                const v=pixel((b.x-a.x)/d,(b.y-a.y)/d);
                path(pixel(a.x+v.x*radius/item.zoom,a.y+v.y*radius/item.zoom),pixel(b.x-v.x*radius,b.y-v.y*radius));
            }
            lens(ctx,a,b,radius,item.zoom);
            disk(a,radius/item.zoom);disk(b,radius);
            caption(pixel(b.x,b.y+radius+font));
        }
        ctx.restore();
    }
    if(live){
        ctx.strokeStyle='#22d3ee';ctx.fillStyle='#071b33';ctx.lineWidth=2;ctx.font='600 12px system-ui';ctx.textAlign='center';
        for(const [i,v] of preview.entries()){
            const p=point(v);
            if(!finite(p))continue;
            disk(p,10);ctx.fill();ctx.save();ctx.fillStyle='#ffffff';ctx.fillText(String(i+1),p.x,p.y+4);ctx.restore();
        }
    }
    ctx.restore();
}
