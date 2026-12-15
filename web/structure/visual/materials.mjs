// The sphere, cylinder, large-system sprites and preview swatches sample the
// same camera-space light rig. Directions have screen Y pointing down.
export const materialOptions=[
  ['resin','柔光树脂'],['ceramic','缎面陶瓷'],['pearl','珍珠釉'],['lacquer','亮漆'],['gloss','光泽'],
  ['matte','哑光'],['velvet','丝绒'],['metal','金属感'],['alloy','镜面合金'],['flat','平面原色'],
  ['soft','柔哑光'],['ink','线稿']
];
export const renderStyles=[
  ['studio','影棚柔光'],['daylight','自然漫射'],['dramatic','侧逆光'],['illustration','轮廓插画'],['classic','经典光照']
];
export const lightDirections=[['left','左上'],['right','右上'],['top','上方'],['front','正面'],['lowerLeft','左下'],['lowerRight','右下']];
export const lamps={left:[-.34,-.38],right:[.34,-.38],top:[0,-.42],front:[0,0],lowerLeft:[-.34,.38],lowerRight:[.34,.38]};
export const defaultSurface=Object.freeze({material:'resin',renderStyle:'studio',light:'left',intensity:.82,ambient:.31,
  highlights:1,rim:.45,contact:.42});
export const surfaceKeys=Object.keys(defaultSurface);
const classic={matte:[.13,12,.64],gloss:[.44,29,.44],ceramic:[.34,24,.66],metal:[.59,54,.36]};
// peak, sharpness, softbox, edge response, reflected environment, pearlescence, diffuse wrap
const finishes={
  resin:  [.44, 62,.24,.53,0,0,.045],
  matte:  [.03, 12,.02,.16,0,0,.16],
  soft:   [.02,  7,.07,.27,0,0,.52],
  ceramic:[.20, 18,.28,.31,0,0,.24],
  pearl:  [.42, 70,.32,.86,0,.60,.25],
  gloss:  [.64, 48,.025,.29,0,0,.02],
  lacquer:[.85,208,.58,.67,0,0,0],
  velvet: [.02,  6,.01,1.6,0,0,.08],
  metal:  [.53, 66,.24,.66,.50,0,.01],
  alloy:  [.74,162,.48,.96,.87,0,.02]
};
const clamp=n=>n<0 ? 0 : n>1 ? 1 : n;
const byte=n=>n<0 ? 0 : n>255 ? 255 : n+.5|0;
export const surfaceRGB=color=>/^#[0-9a-f]{6}$/i.test(color)
  ? [parseInt(color.slice(1,3),16),parseInt(color.slice(3,5),16),parseInt(color.slice(5,7),16)] : [100,131,158];
const softPeak=(cosine,sharpness)=>{
  const k=1+sharpness*Math.max(0,1-cosine);
  return 1/(k*k);
};
export function createSurfaceLighting({lamp=lamps.left,intensity=defaultSurface.intensity,ambient=defaultSurface.ambient,
    renderStyle='studio',highlights=1,rim=defaultSurface.rim}={}) {
  const original=renderStyle==='classic',day=renderStyle==='daylight',low=renderStyle==='dramatic',
    illustration=renderStyle==='illustration';
  const [x,y]=lamp, length=Math.hypot(x,y);
  const gain=length && !original ? (low ? .976 : day ? .605 : .79)/length : 1;
  const lx=x*gain,ly=y*gain,lz=Math.sqrt(Math.max(0,1-lx*lx-ly*ly));
  const halfLength=Math.hypot(lx,ly,lz+1);
  const hx=lx/halfLength,hy=ly/halfLength,hz=(1+lz)/halfLength;
  const sideX=length ? x/length : 0,sideY=length ? y/length : -1;
  const glossScale=highlights*(day ? .50 : 1);
  const edgeScale=rim*(low ? 1.56 : day ? .66 : 1);
  function colorOf(base,nx,ny,nz,key,visibility=1) {
    if (!intensity || key==='flat') return base[0]|base[1]<<8|base[2]<<16;
    // Screen-space ink: retain the element tint and darken only grazing edges.
    // This is a finish, independent of the chosen representation and light rig.
    if (key==='ink') {
      const contour=clamp((.39-nz)*14), body=1-.86*intensity*contour;
      const paper=.24*intensity*(1-contour);
      return byte(base[0]*(body-paper)+255*paper) | byte(base[1]*(body-paper)+255*paper)<<8 |
        byte(base[2]*(body-paper)+255*paper)<<16;
    }
    const light=nx*lx+ny*ly+nz*lz,half=nx*hx+ny*hy+nz*hz;
    const edge=1-nz;
    if (original && Object.hasOwn(classic,key)) {
      const preset=classic[key];
      const level=Math.max(preset[2],1-intensity*(1-ambient)*(1-Math.max(0,light)))+intensity*rim*.2*edge*edge;
      const spec=intensity*highlights*preset[0]*Math.pow(Math.max(0,half),preset[1]);
      return byte(base[0]*(level-spec)+255*spec) | byte(base[1]*(level-spec)+255*spec)<<8 |
        byte(base[2]*(level-spec)+255*spec)<<16;
    }
    const f=finishes[key] ?? finishes.resin;
    const wrap=f[6]+(day ? .34 : .06);
    // A finite light source softens the transition at grazing incidence.
    const t=(light+wrap)/(1+wrap);
    const dot=clamp(.49*(t+Math.sqrt(t*t+.08)));
    const across=nx*sideX+ny*sideY,along=ny*sideX-nx*sideY;
    // Soft key and a broad bounce from the opposite side. Keep even very
    // saturated colors legible without flattening the shaded hemisphere.
    const fill=(day ? .14 : low ? -.085 : -.045)+.076*clamp(-across)*nz;
    let level=ambient+(1-ambient)*(fill+(1.10-fill)*dot*visibility);
    const reflectionY=2*ny*nz;
    if (f[4]) {
      const horizon=clamp(.5-reflectionY*(key==='alloy' ? 9 : 3));
      const strip=clamp(1-Math.abs(reflectionY-.63)*3.7);
      const env=(.24+.75*horizon+.42*strip*strip+.16*dot)*(.40+.60*visibility);
      level+=(env-level)*f[4];
    }
    // An elongated studio reflection, a compact highlight and a narrow
    // kick light describe curvature even on white atoms and dark elements.
    const tight=key==='lacquer' || key==='alloy';
    const distance=across-hx*sideX-hy*sideY;
    const width2=distance*distance*(tight ? 133 : 51);
    const height2=along*along*(tight ? 21 : 8);
    const shape=1+width2*width2+height2*height2;
    const shoulder=clamp(2*half-1)/(tight ? shape*shape : shape+width2+height2);
    const glint=softPeak(half,f[1]);
    const rimLight=clamp(-across*.79+along*.24+.25);
    const kickOffset=(nz-.36)*(tight ? 8 : 4.8);
    const kick=rimLight*rimLight/(1+kickOffset*kickOffset);
    let edgeLight=edgeScale*f[3]*(.43*edge*edge+.83*kick);
    let spec=glossScale*visibility*(f[0]*glint+f[2]*shoulder+f[4]*.22*clamp(-reflectionY));
    if (key==='velvet') {
      edgeLight+=edgeScale*.22*edge;
      level*=.90;
    }
    if (illustration) {
      level=.49+.23*clamp(dot*16-2)+.24*clamp(dot*16-9);
      spec=glossScale*clamp(spec*6-1.5)*.26;
      const outline=clamp((.34-nz)*11);
      level*=1-.72*outline;
      edgeLight*=.22*(1-outline);
    }
    const pearl=f[5]*(edge+.3*along*along)*(.51+.49*dot);
    const glow=clamp(spec+edgeLight+pearl);
    const body=(1-intensity)+intensity*(1-glow)*level;
    const white=intensity*255*glow;
    return byte(base[0]*body+white-intensity*(edgeLight*46+pearl*(47-45*along))) |
      byte(base[1]*body+white-intensity*(edgeLight*12+pearl*77))<<8 |
      byte(base[2]*body+white)<<16;
  }
  return {direction:[lx,ly,lz],colorOf,cssOf(color,nx,ny,nz,key) {
    const value=colorOf(surfaceRGB(color),nx,ny,nz,key);
    return 'rgb('+(value&255)+','+(value>>>8&255)+','+(value>>>16&255)+')';
  }};
}

// Pre-shaded sprites for large systems and the live material picker.
export function paintSwatch(canvas,color,material,lighting) {
  const ctx=canvas.getContext('2d');
  if (!ctx?.createImageData || !ctx.putImageData) return false;
  const w=canvas.width,h=canvas.height,base=surfaceRGB(color);
  const image=ctx.createImageData(w,h),data=image.data;
  const {colorOf}=createSurfaceLighting(lighting);
  for (let y=0,i=0;y<h;y++) for (let x=0;x<w;x++,i+=4) {
    const nx=(2*x+1)/w-1,ny=(2*y+1)/h-1,d=nx*nx+ny*ny;
    const alpha=clamp(.5+(1-Math.sqrt(d))*Math.min(w,h)/2);
    if (!alpha) continue;
    const p=colorOf(base,nx,ny,Math.sqrt(Math.max(0,1-d)),material);
    data[i]=p&255;data[i+1]=p>>>8&255;data[i+2]=p>>>16&255;data[i+3]=alpha*255;
  }
  ctx.putImageData(image,0,0);
  return true;
}
