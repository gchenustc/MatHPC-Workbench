import {FIXED_LAYER_COLOR,immersionCoverage,mixImmersion} from './fixed-layer.mjs';
import {createSurfaceLighting,surfaceRGB as rgb} from './materials.mjs';
import {prepareShadows} from './soft-shadows.mjs';
import {wireDepth} from './cell-depth.mjs';
export {createSurfaceLighting} from './materials.mjs';

// View-space surfaces. Larger depth is nearer the camera.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const layers=4;

export const contactRadius=(lighting,pixelScale)=>Math.max(2,Math.round((lighting.contactRadius ?? 8)*pixelScale));

// Deterministic screen-space contact shading. Only opaque surfaces participate.
// A convex ball cannot occlude itself. Samples behind the local tangent plane,
// far from the surface, in the background or on a marker are ignored.
function shadeContacts(w,h,color,depth,normals,scale,strength,radius) {
  const taps=[];
  for (const [size,angle] of [[.46,0],[1,Math.PI/8]]) for (let j=0;j<8;j++) {
    const theta=angle+Math.PI*j/4,dx=Math.round(Math.cos(theta)*radius*size),dy=Math.round(Math.sin(theta)*radius*size);
    taps.push({dx,dy,di:dy*w+dx,r2:dx*dx+dy*dy});
  }
  const reach2=radius*radius*16;
  for (let i=0;i<w*h;i++) {
    const n=normals[i];
    if (!n) continue;
    const nx=((n&255)-127)/127,ny=((n>>>8&255)-127)/127,nz=(n>>>16&255)/255;
    const px=i%w,py=(i/w)|0,z=depth[i],zscale=scale*(n>>>24)/128;
    let shadow=0;
    for (let j=0;j<taps.length;j++) {
      const {dx,dy,di,r2}=taps[j];
      if (px+dx<0 || px+dx>=w || py+dy<0 || py+dy>=h || !normals[i+di]) continue;
      const dz=(depth[i+di]-z)*zscale;
      const projected=nx*dx+ny*dy+nz*dz;
      if (projected<=0) continue;
      const distance2=r2+dz*dz;
      if (distance2<reach2) shadow+=Math.max(0,projected/Math.sqrt(distance2)-.045)*(1-distance2/reach2);
    }
    if (shadow<=0) continue;
    const gain=1-Math.min(.64,strength*shadow*.16),c=color[i];
    color[i]=Math.round((c&255)*gain) | Math.round((c>>>8&255)*gain)<<8 |
      Math.round((c>>>16&255)*gain)<<16 | 0xff000000;
  }
}

export function bondCenterDepth(a,b,t) {
  const fromDepth=a.depth || 1,toDepth=b.depth || 1;
  const fraction=t*fromDepth/((1-t)*toDepth+t*fromDepth);
  return a.z+(b.z-a.z)*fraction;
}

// Resolve the view-facing part of a cylinder normal perpendicular to its axis.
// Calculate this once for the whole bond to keep all color and depth slices smooth.
export function bondTilt(a,b,scale=0) {
  const along=Math.hypot(b.x-a.x,b.y-a.y);
  const toward=(b.z-a.z)*scale*((a.depth || 1)+(b.depth || 1))*.5;
  const length=Math.hypot(along,toward);
  return length ? {sine:toward/length,cosine:along/length} : {sine:0,cosine:1};
}

export function bondDashVisible(dash,distance) {
  return !dash || distance%(dash[0]+dash[1])<dash[0];
}


export function createSurfaceBuffer() {
  let width=0,height=0,opaque,depth,nearDepth,nearColor,pixels,normals;
  function prepare(w,h) {
    if (w!==width || h!==height) {
      width=w;height=h;
      normals=null;
      opaque=new Uint32Array(w*h);depth=new Float32Array(w*h);
      nearDepth=new Float32Array(w*h*layers);nearColor=new Uint32Array(w*h*layers);
      pixels=new Uint8ClampedArray(w*h*4);
    }
    opaque.fill(0);depth.fill(-Infinity);nearDepth.fill(-Infinity);nearColor.fill(0);pixels.fill(0);
  }
  return {paint(w,h,logicalWidth,logicalHeight,items,{lighting={},depthOutput,originX=0,originY=0,
      rig=createSurfaceLighting(lighting),shadows=prepareShadows(items,lighting,rig.direction)}={}) {
    prepare(w,h);
    const sx=w/logicalWidth,sy=h/logicalHeight;
    const edgeScale=Math.min(sx,sy),coverage=distance=>clamp(.5+distance*edgeScale,0,1);
    const {colorOf}=rig;
    const contact=lighting.contact*(lighting.intensity ?? 1);
    const occlude=contact>0 && lighting.scale>0 && items.length>1;
    if (occlude) {normals ??=new Uint32Array(w*h);normals.fill(0);}
    function fragment(index,z,color,alpha,nx=0,ny=0,nz=0,projection=0) {
      if (alpha<=0 || !(z>depth[index])) return;
      const packed=(Math.round(alpha*255)<<24)|color;
      if (alpha===1) {
        depth[index]=z;opaque[index]=packed;
        if (occlude) normals[index]=projection ? Math.round(127+nx*127) | Math.round(127+ny*127)<<8 |
          Math.round(255*nz)<<16 | Math.min(255,Math.round(128*projection))<<24 : 0;
        return;
      }
      const first=index*layers;
      for (let offset=first;offset<first+layers;offset++) {
        if (z<=nearDepth[offset]) continue;
        for (let j=first+layers-1;j>offset;j--) {
          nearDepth[j]=nearDepth[j-1];nearColor[j]=nearColor[j-1];
        }
        nearDepth[offset]=z;nearColor[offset]=packed;
        return;
      }
    }
    function raster(bounds,alpha,point) {
      const x0=Math.max(0,Math.floor((bounds[0]-originX)*sx)),y0=Math.max(0,Math.floor((bounds[1]-originY)*sy));
      const x1=Math.min(w,Math.ceil((bounds[2]-originX)*sx)),y1=Math.min(h,Math.ceil((bounds[3]-originY)*sy));
      for (let y=y0;y<y1;y++) for (let x=x0;x<x1;x++)
        point(originX+(x+.5)/sx,originY+(y+.5)/sy,y*w+x,alpha);
    }
    function tintColor(color,tint,amount) {
      return mixImmersion(color&255,tint[0],amount) | mixImmersion(color>>>8&255,tint[1],amount)<<8 |
        mixImmersion(color>>>16&255,tint[2],amount)<<16;
    }
    function sphere(item) {
      const {p,r,dz,opacity,kind}=item,base=rgb(item.color),ring=kind==='ring';
      const casters=shadows?.candidates.get(item);
      const wet=item.immersion;
      const tint=wet && rgb(wet.color ?? FIXED_LAYER_COLOR);
      const edge=ring ? (item.width ?? 1.6)/2 : 0;
      const extent=r+edge+.5/edgeScale;
      raster([p.x-extent,p.y-extent,p.x+extent,p.y+extent],opacity,(x,y,i,alpha)=>{
        const dx=(x-p.x)/r,dy=(y-p.y)/r,rr=dx*dx+dy*dy;
        const distance=(1-Math.sqrt(rr))*r;
        if (ring) {
          const mask=coverage(edge-Math.abs(distance));
          if (!mask || !item.solid && Math.floor((Math.atan2(dy,dx)+Math.PI)*r/3)%2) return;
          fragment(i,p.z,base[0]|base[1]<<8|base[2]<<16,alpha*mask);return;
        }
        const mask=coverage(distance);
        if (!mask) return;
        const nz=Math.sqrt(Math.max(0,1-rr));
        const z=p.z+dz*nz;
        const lit=casters ? shadows.visibility(casters,x,y,z,p.depth || 1) : 1;
        let color=colorOf(base,dx,dy,nz,item.material,lit);
        if (wet) color=tintColor(color,tint,immersionCoverage(wet,dx,dy,nz,1/(r*edgeScale)));
        fragment(i,z,color,alpha*mask,dx,dy,nz,item.material==='flat' ? 0 : p.depth ?? 1);
      });
    }
    // A cell edge is a flat screen-width stroke, not a lit cylinder.
    // Bound each scanline to the strip instead of scanning the full
    // bounding rectangle of a long diagonal (especially in tiled exports).
    function wire(item) {
      const {a,b,r,opacity,dash}=item,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      if(!(len>1e-9) || !Number.isFinite(len)) return;
      const base=rgb(item.color),color=base[0]|base[1]<<8|base[2]<<16;
      const pad=r+.5/edgeScale;
      const left=Math.min(a.x,b.x)-pad,right=Math.max(a.x,b.x)+pad;
      if(right<originX || left>originX+logicalWidth) return;
      const y0=Math.max(0,Math.floor((Math.min(a.y,b.y)-pad-originY)*sy));
      const y1=Math.min(h,Math.ceil((Math.max(a.y,b.y)+pad-originY)*sy));
      const reach=dy ? pad*len/Math.abs(dy) : Infinity;
      for(let y=y0;y<y1;y++) {
        const ty=originY+(y+.5)/sy-a.y,center=dy ? a.x+dx*(ty/dy) : a.x;
        const x0=Math.max(0,Math.floor((Math.max(left,center-reach)-originX)*sx));
        const x1=Math.min(w,Math.ceil((Math.min(right,center+reach)-originX)*sx));
        for(let x=x0;x<x1;x++) {
          const tx=originX+(x+.5)/sx-a.x,t=(tx*dx+ty*dy)/(len*len);
          if(t<0 || t>1 || !bondDashVisible(dash,t*len)) continue;
          const distance=Math.abs(ty*dx-tx*dy)/len;
          const mask=coverage(r-distance)-coverage(-r-distance);
          if(mask>0) fragment(y*w+x,wireDepth(a,b,t),color,opacity*mask);
        }
      }
    }
    function cylinder(item) {
      const {a,b,r,dz,opacity,immersion:wet}=item,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),base=rgb(item.color);
      if (len<1e-9) return;
      const tint=wet && rgb(wet.color);
      const sample=wet && {normal:wet.normal,offset:0};
      const casters=shadows?.candidates.get(item);
      const {sine,cosine}=item.tilt ?? bondTilt(a,b,lighting.scale);
      const extent=r+.5/edgeScale;
      raster([Math.min(a.x,b.x)-extent,Math.min(a.y,b.y)-extent,Math.max(a.x,b.x)+extent,Math.max(a.y,b.y)+extent],
        opacity,(x,y,i,alpha)=>{
          const tx=x-a.x,ty=y-a.y,t=(tx*dx+ty*dy)/(len*len);
          if (t<0 || t>1) return;
          if (!bondDashVisible(item.dash,(item.offset || 0)+t*len)) return;
          const n=(ty*dx-tx*dy)/(r*len);
          const mask=coverage((1-Math.abs(n))*r);
          if (!mask) return;
          const facing=Math.sqrt(Math.max(0,1-n*n));
          const nx=(-dy*n-dx*sine*facing)/len,ny=(dx*n-dy*sine*facing)/len,nz=cosine*facing;
          const z=bondCenterDepth(a,b,t)+dz*facing;
          const projection=(a.depth || 1)*(1-t)+(b.depth || 1)*t;
          const lit=casters ? shadows.visibility(casters,x,y,z,projection) : 1;
          let color=colorOf(base,nx,ny,nz,item.material,lit);
          if (wet) {
            const fraction=t*a.depth/((1-t)*b.depth+t*a.depth);
            sample.offset=wet.from+(wet.to-wet.from)*fraction;
            color=tintColor(color,tint,immersionCoverage(sample,nx,ny,nz,1/(r*edgeScale)));
          }
          fragment(i,z,color,alpha*mask,nx,ny,nz,item.material==='flat' ? 0 : projection);
        });
    }
    function face(item) {
      const [a,b,c]=item.points,base=rgb(item.color),color=base[0]|base[1]<<8|base[2]<<16;
      const den=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
      if (Math.abs(den)<1e-10) return;
      raster([Math.min(a.x,b.x,c.x),Math.min(a.y,b.y,c.y),Math.max(a.x,b.x,c.x),Math.max(a.y,b.y,c.y)],item.opacity,
        (x,y,i,alpha)=>{
          const s=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/den;
          const t=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/den;
          const q=1-s-t;
          if (s<0 || t<0 || q<=0) return;
          const u=s/(a.depth || 1),v=t/(b.depth || 1),z=q/(c.depth || 1);
          fragment(i,(a.z*u+b.z*v+c.z*z)/(u+v+z),color,alpha);
        });
    }
    for (const translucent of [false,true]) for (const item of items) {
      if (item.opacity<=0 || (item.opacity<1)!==translucent) continue;
      if (item.kind==='wire') wire(item);
      else if (item.kind==='bond') cylinder(item);else if (item.kind==='face') face(item);else sphere(item);
    }
    if (occlude) shadeContacts(w,h,opaque,depth,normals,lighting.scale*edgeScale,contact,contactRadius(lighting,edgeScale));
    for (let i=0;i<depth.length;i++) {
      const offset=i*4,base=opaque[i],first=i*layers;
      if (!base && !nearColor[first]) {if (depthOutput) depthOutput[i]=-Infinity;continue;}
      let a=base ? 1 : 0,r=base&255,g=base>>>8&255,b=base>>>16&255;
      let z=base ? depth[i] : 0;
      for (let layer=first+layers-1;layer>=first;layer--) {
        const color=nearColor[layer];
        if (!color || nearDepth[layer]<=depth[i]) continue;
        const alpha=(color>>>24)/255,back=1-alpha;
        r=(color&255)*alpha+back*r;g=(color>>>8&255)*alpha+back*g;
        b=(color>>>16&255)*alpha+back*b;a=alpha+back*a;
        if (depthOutput) z=nearDepth[layer]*alpha+back*z;
      }
      if (a) {pixels[offset]=r/a;pixels[offset+1]=g/a;pixels[offset+2]=b/a;pixels[offset+3]=a*255;}
      if (depthOutput) depthOutput[i]=a ? z/a : -Infinity;
    }
    return pixels;
  }};
}

export function mayRenderDepth(width,height,items) {
  if (items.length>3200 || width<2 || height<2) return false;
  let cost=0;
  for (const item of items) {
    if (item.kind==='bond' || item.kind==='wire') cost+=Math.hypot(item.b.x-item.a.x,item.b.y-item.a.y)*item.r*4;
    else if (item.kind==='face') {
      const [a,b,c]=item.points;
      cost+=(Math.max(a.x,b.x,c.x)-Math.min(a.x,b.x,c.x))*(Math.max(a.y,b.y,c.y)-Math.min(a.y,b.y,c.y));
    } else cost+=4*item.r*item.r;
    if (cost>3900000) return false;
  }
  return true;
}
