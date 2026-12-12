import {contactRadius,createSurfaceBuffer,createSurfaceLighting} from './surface-depth.mjs';
import {prepareShadows} from './soft-shadows.mjs';
import {createLens,maxDefocus} from './lens.mjs';

// Keep the multi-layer depth buffer bounded. Render exports in output pixel
// coordinates (including custom aspect-ratio crops) instead of enlarging a
// viewport-sized bitmap. Overlap covers the support of both spatial filters.
export function createSurfaceRenderer(doc) {
  const raster=createSurfaceBuffer(),blur=createLens();
  let tile,brush,image,depth;
  return function draw(ctx,w,h,items,lighting,lens,live,dragging) {
    const t=ctx.getTransform();
    const sampling=live ? Math.min(1,Math.sqrt((dragging ? 650000 : 3600000)/(w*h*t.a*t.d))) : 1;
    const width=live ? Math.round(w*t.a*sampling) : ctx.canvas.width;
    const height=live ? Math.round(h*t.d*sampling) : ctx.canvas.height;
    const sx=live ? width/w : t.a,sy=live ? height/h : t.d;
    const px=Math.min(sx,sy);
    const radius=lens ? Math.min(192,lens.amount*maxDefocus*px) : 0;
    const contact=lighting.contact ? contactRadius(lighting,px) : 0;
    const rig=createSurfaceLighting(lighting);
    const shadows=prepareShadows(items,lighting,rig.direction);
    const border=Math.ceil(radius)+contact+2;
    const step=live && width*height<=1350000 ? Math.max(width,height) : Math.max(480,1024-2*border);
    const extraX=width>step || !live && width<w*sx-.01 ? border : 0;
    const extraY=height>step || !live && height<h*sy-.01 ? border : 0;
    const blockW=Math.min(step,width)+2*extraX,blockH=Math.min(step,height)+2*extraY;
    if (!tile) {
      tile=doc.createElement('canvas');brush=tile.getContext('2d');
    }
    if (!brush?.createImageData || !brush.putImageData) return false;
    if (tile.width!==blockW || tile.height!==blockH || !image) {
      tile.width=blockW;tile.height=blockH;
      image=brush.createImageData(blockW,blockH);
    }
    if (radius && depth?.length!==blockW*blockH) depth=new Float32Array(blockW*blockH);
    const tiled=width>step || height>step;
    // Commit to the target only after every tile succeeds, so a graphics
    // allocation failure can still use the lightweight painter cleanly.
    const layer=tiled ? doc.createElement('canvas') : null;
    if (tiled) {layer.width=width;layer.height=height;}
    const paste=tiled ? layer.getContext('2d') : null;
    if (tiled && !paste) return false;
    for (let y=0;y<height;y+=step) for (let x=0;x<width;x+=step) {
      const originX=(x-extraX)/sx-t.e/t.a,originY=(y-extraY)/sy-t.f/t.d;
      const pixels=raster.paint(blockW,blockH,blockW/sx,blockH/sy,items,
        {lighting,rig,shadows,originX,originY,depthOutput:radius ? depth : undefined});
      if (radius) blur(pixels,blockW,blockH,depth,{...lens,radius});
      image.data.set(pixels);
      brush.putImageData(image,0,0);
      if (tiled) {
        const tw=Math.min(width-x,step),th=Math.min(height-y,step);
        paste.drawImage(tile,extraX,extraY,tw,th,x,y,tw,th);
      }
    }
    ctx.save();
    try {
      ctx.resetTransform();
      ctx.drawImage(layer || tile,tiled ? 0 : extraX,tiled ? 0 : extraY,width,height,0,0,ctx.canvas.width,ctx.canvas.height);
    } finally {ctx.restore();}
    return true;
  };
}
