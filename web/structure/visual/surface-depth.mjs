import {FIXED_LAYER_COLOR,immersionCoverage,mixImmersion} from './fixed-layer.mjs';

// View-space surfaces. Larger depth is nearer the camera.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const rgb=color=>[1,3,5].map(i=>parseInt((/^#[0-9a-f]{6}$/i.test(color)?color:'#64839e').slice(i,i+2),16));
const material={flat:[0,1,0],matte:[.13,12,.64],gloss:[.44,29,.44],ceramic:[.34,24,.66],metal:[.59,54,.36]};
const layers=4;

export function bondCenterDepth(a,b,t) {
  const fromDepth=a.depth || 1,toDepth=b.depth || 1;
  const fraction=t*fromDepth/((1-t)*toDepth+t*fromDepth);
  return a.z+(b.z-a.z)*fraction;
}

export function bondDashVisible(dash,distance) {
  return !dash || distance%(dash[0]+dash[1])<dash[0];
}

export function createSurfaceLighting({lamp=[-.34,-.38],intensity=.72,ambient=.31}={}) {
  const [lx,ly]=lamp,lz=Math.sqrt(Math.max(0,1-lx*lx-ly*ly));
  const hz=1+lz,halfLength=Math.hypot(lx,ly,hz);
  const colorOf=(base,nx,ny,nz,key)=>{
    const [shine,exponent,minimum]=material[key] || material.gloss;
    if (key==='flat' || !intensity) return base[0]|base[1]<<8|base[2]<<16;
    const lit=Math.max(0,nx*lx+ny*ly+nz*lz);
    const diffuse=(1-intensity)+intensity*(ambient+(1-ambient)*lit);
    const reflection=intensity*shine*Math.pow(Math.max(0,(nx*lx+ny*ly+nz*hz)/halfLength),exponent);
    const rim=intensity*.09*(1-nz)*(1-nz), level=Math.max(minimum,diffuse)+rim;
    const channel=value=>Math.round(clamp(value*level+(255-value)*reflection,0,255));
    return channel(base[0])|channel(base[1])<<8|channel(base[2])<<16;
  };
  return {colorOf,cssOf(color,nx,ny,nz,key) {
    const value=colorOf(rgb(color),nx,ny,nz,key);
    return `rgb(${value&255},${value>>>8&255},${value>>>16&255})`;
  }};
}

export function createSurfaceBuffer() {
  let width=0,height=0,opaque,depth,nearDepth,nearColor,pixels;
  function prepare(w,h) {
    if (w!==width || h!==height) {
      width=w;height=h;
      opaque=new Uint32Array(w*h);depth=new Float32Array(w*h);
      nearDepth=new Float32Array(w*h*layers);nearColor=new Uint32Array(w*h*layers);
      pixels=new Uint8ClampedArray(w*h*4);
    }
    opaque.fill(0);depth.fill(-Infinity);nearDepth.fill(-Infinity);nearColor.fill(0);pixels.fill(0);
  }
  return {paint(w,h,logicalWidth,logicalHeight,items,{lighting={},depthOutput}={}) {
    prepare(w,h);
    const sx=w/logicalWidth,sy=h/logicalHeight;
    const edgeScale=Math.min(sx,sy),coverage=distance=>clamp(.5+distance*edgeScale,0,1);
    const {colorOf}=createSurfaceLighting(lighting);
    function fragment(index,z,color,alpha) {
      if (alpha<=0 || !(z>depth[index])) return;
      const packed=(Math.round(alpha*255)<<24)|color;
      if (alpha===1) {depth[index]=z;opaque[index]=packed;return;}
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
      const x0=Math.max(0,Math.floor(bounds[0]*sx)),y0=Math.max(0,Math.floor(bounds[1]*sy));
      const x1=Math.min(w,Math.ceil(bounds[2]*sx)),y1=Math.min(h,Math.ceil(bounds[3]*sy));
      for (let y=y0;y<y1;y++) for (let x=x0;x<x1;x++)
        point((x+.5)/sx,(y+.5)/sy,y*w+x,alpha);
    }
    function tintColor(color,tint,amount) {
      return mixImmersion(color&255,tint[0],amount) | mixImmersion(color>>>8&255,tint[1],amount)<<8 |
        mixImmersion(color>>>16&255,tint[2],amount)<<16;
    }
    function sphere(item) {
      const {p,r,dz,opacity,kind}=item,base=rgb(item.color),ring=kind==='ring';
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
        let color=colorOf(base,dx,dy,nz,item.material);
        if (wet) color=tintColor(color,tint,immersionCoverage(wet,dx,dy,nz,1/(r*edgeScale)));
        fragment(i,p.z+dz*nz,color,alpha*mask);
      });
    }
    function cylinder(item) {
      const {a,b,r,dz,opacity,immersion:wet}=item,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),base=rgb(item.color);
      if (len<1e-9) return;
      const tint=wet && rgb(wet.color);
      const sample=wet && {normal:wet.normal,offset:0};
      const extent=r+.5/edgeScale;
      raster([Math.min(a.x,b.x)-extent,Math.min(a.y,b.y)-extent,Math.max(a.x,b.x)+extent,Math.max(a.y,b.y)+extent],
        opacity,(x,y,i,alpha)=>{
          const tx=x-a.x,ty=y-a.y,t=(tx*dx+ty*dy)/(len*len);
          if (t<0 || t>1) return;
          if (!bondDashVisible(item.dash,(item.offset || 0)+t*len)) return;
          const n=(ty*dx-tx*dy)/(r*len);
          const mask=coverage((1-Math.abs(n))*r);
          if (!mask) return;
          const nz=Math.sqrt(Math.max(0,1-n*n));
          const nx=-dy/len*n,ny=dx/len*n;
          let color=colorOf(base,nx,ny,nz,item.material);
          if (wet) {
            const fraction=t*a.depth/((1-t)*b.depth+t*a.depth);
            sample.offset=wet.from+(wet.to-wet.from)*fraction;
            color=tintColor(color,tint,immersionCoverage(sample,nx,ny,nz,1/(r*edgeScale)));
          }
          fragment(i,bondCenterDepth(a,b,t)+dz*nz,color,alpha*mask);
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
      if (item.kind==='bond') cylinder(item);else if (item.kind==='face') face(item);else sphere(item);
    }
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
    if (item.kind==='bond') cost+=Math.hypot(item.b.x-item.a.x,item.b.y-item.a.y)*item.r*4;
    else if (item.kind==='face') {
      const [a,b,c]=item.points;
      cost+=(Math.max(a.x,b.x,c.x)-Math.min(a.x,b.x,c.x))*(Math.max(a.y,b.y,c.y)-Math.min(a.y,b.y,c.y));
    } else cost+=4*item.r*item.r;
    if (cost>3900000) return false;
  }
  return true;
}
