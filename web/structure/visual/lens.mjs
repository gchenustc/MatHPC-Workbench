// Defocus from the *visible surface*, including the near side of a sphere.
// A pixel scatters light over a circular aperture. Horizontal difference rows
// give a cost proportional to the radius instead of the area of the disc.
export const maxDefocus=22;

export function depthBlurFraction(z,nearZ,depthSpan,slope=1,clear=.08) {
  const depth=(nearZ-z)/Math.max(.28,depthSpan);
  return Math.min(1,Math.max(0,(depth-clear)*slope/Math.max(.01,1-clear)));
}

// Fractional boundary pixels keep a smoothly growing circle of confusion.
// Store only one half of each scanline and normalize before clipping it to
// the image. Edge pixels do not become brighter near the image boundary.
function aperture(radius) {
  const half=Math.ceil(radius);
  const rows=[];
  let sum=0;
  for (let y=0;y<=half;y++) {
    const height=Math.min(1,Math.max(0,radius+.5-y));
    if (!height) break;
    const chord=Math.sqrt(Math.max(0,radius*radius-y*y));
    const x=Math.floor(chord+.5),part=chord+.5-x;
    const outer=x===0 ? height : part*height,inner=x===0 ? 0 : height-outer;
    rows.push({x,inner,outer});
    sum+=(inner*(2*x-1)+outer*(2*x+1))*(y ? 2 : 1);
  }
  for (const row of rows) {row.inner/=sum;row.outer/=sum;}
  return rows;
}

export function createLens() {
  let field,coverage;
  const kernels=new Map();
  return function blur(pixels,w,h,depth,{nearZ,span,slope=1,clear=.08,radius}) {
    if (!(radius>0 && slope>0 && span>1e-6)) return pixels;
    const stride=w+1,n=stride*h*4;
    if (!field || field.length<n) field=new Float32Array(n);
    else field.fill(0,0,n);
    // A variable aperture redistributes the density of samples. A patch
    // entirely covered by opaque material must not develop translucent
    // rings where the radius changes. Preserve the original support in
    // a summed-area table, without filling gaps at a silhouette.
    if (!coverage || coverage.length<stride*(h+1)) coverage=new Uint32Array(stride*(h+1));
    coverage.fill(0,0,stride);
    for (let y=0;y<h;y++) {
      const row=(y+1)*stride;
      let sum=0;
      coverage[row]=0;
      for (let x=0;x<w;x++) {
        sum+=pixels[(y*w+x)*4+3];
        coverage[row+x+1]=coverage[row+x+1-stride]+sum;
      }
    }
    const max=Math.min(192,radius);
    const radiusAt=i=>Number.isFinite(depth[i]) ? depthBlurFraction(depth[i],nearZ,span,slope,clear)*max : 0;
    function line(x,y,half,weight,r,g,b) {
      const lo=(y*stride+Math.max(0,x-half))*4,hi=(y*stride+Math.min(w,x+half+1))*4;
      field[lo]+=r*weight;field[lo+1]+=g*weight;field[lo+2]+=b*weight;field[lo+3]+=weight;
      field[hi]-=r*weight;field[hi+1]-=g*weight;field[hi+2]-=b*weight;field[hi+3]-=weight;
    }
    // Premultiply before spreading, including partially covered antialiased
    // edges. Keep in-focus foreground out of the blurred color accumulator.
    for (let i=0;i<w*h;i++) {
      const offset=4*i,a=pixels[offset+3];
      if (!a) continue;
      const blurRadius=radiusAt(i);
      if (blurRadius<=.5) continue;
      const key=Math.round(blurRadius*16);
      let kernel=kernels.get(key);
      if (!kernel) {kernel=aperture(key/16);kernels.set(key,kernel);}
      const x=i%w,y=i/w|0,r=pixels[offset],g=pixels[offset+1],b=pixels[offset+2];
      for (let j=-Math.min(kernel.length-1,y);j<=Math.min(kernel.length-1,h-1-y);j++) {
        const row=kernel[Math.abs(j)];
        if (row.inner) line(x,y+j,row.x-1,a*row.inner,r,g,b);
        if (row.outer) line(x,y+j,row.x,a*row.outer,r,g,b);
      }
    }
    for (let y=0;y<h;y++) {
      let r=0,g=0,b=0,a=0;
      for (let x=0,pos=y*stride*4,dst=y*w*4;x<w;x++,pos+=4,dst+=4) {
        r+=field[pos];g+=field[pos+1];b+=field[pos+2];a+=field[pos+3];
        const source=pixels[dst+3],local=source ? radiusAt(dst/4) : 0;
        const sharp=local<=.5 ? source : 0;
        if (sharp===255) continue;
        if (a<.5) {if (!sharp) pixels[dst]=pixels[dst+1]=pixels[dst+2]=pixels[dst+3]=0;continue;}
        const weight=(1-sharp/255)*Math.min(1,255/a);
        const alpha=sharp+a*weight;
        pixels[dst]=(sharp*pixels[dst]+r*weight)/alpha;
        pixels[dst+1]=(sharp*pixels[dst+1]+g*weight)/alpha;
        pixels[dst+2]=(sharp*pixels[dst+2]+b*weight)/alpha;
        if (source===255 && alpha<255) {
          const reach=Math.floor(local+.5);
          const x0=x-reach,x1=x+reach+1,y0=(y-reach)*stride,y1=(y+reach+1)*stride;
          if (x0>=0 && x1<=w && y0>=0 && y1<=h*stride) {
            const sum=coverage[y1+x1]-coverage[y0+x1]-coverage[y1+x0]+coverage[y0+x0];
            const mean=sum/((x1-x0)**2);
            pixels[dst+3]=Math.max(alpha,255-8*(255-mean));
            continue;
          }
        }
        pixels[dst+3]=alpha;
      }
    }
    return pixels;
  };
}
