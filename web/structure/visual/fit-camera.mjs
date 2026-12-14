import {displayRadius} from './elements.mjs';

// Keep the saved-camera projection and depth normalization unchanged. Fit selects
// the largest zoom fitting both screen axes, then balances the opposite margins.
export const VIEW_SCALE=.36;
export function fitCamera(width,height,orientation,bounds,options,visit){
  const fallback={zoom:1,panX:0,panY:0};
  if(!(width>0&&height>0))return fallback;
  const {center,extent}=bounds, [u,v,n]=orientation;
  const scale=Math.min(width,height)*VIEW_SCALE;
  const physical=options.angstrom?scale/extent:15;
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  // Lines and polygons need only their extreme coordinates. Cache sphere coefficients
  // once: a fit must not traverse a trajectory, the bond graph or user styles per trial.
  const disks=[];
  visit((point,atom,sampled=false)=>{
    const x=(point[0]-center[0])/extent,y=(point[1]-center[1])/extent,z=(point[2]-center[2])/extent;
    const depth=options.projection==='orthographic'?1:1/(1-Math.max(-.7,Math.min(.7,(n[0]*x+n[1]*y+n[2]*z)/4)));
    const px=scale*(u[0]*x+u[1]*y+u[2]*z)*depth,py=-scale*(v[0]*x+v[1]*y+v[2]*z)*depth;
    if(!Number.isFinite(px)||!Number.isFinite(py))return;
    left=Math.min(left,px);right=Math.max(right,px);top=Math.min(top,py);bottom=Math.max(bottom,py);
    if(atom){
      const multiplier=(options.size??1)*(options.styles?.get(atom.element)?.size??1)*(options.atomScale?.(atom)??1);
      const r=displayRadius(atom.element,options.renderMode??'ball-stick',options.radiusProfile);
      // Same scale, visible minimum, cap and sampled-image rule as paint().
      disks.push(px,py,2.6*multiplier,r*physical*depth*multiplier,sampled?1:0);
    }
  });
  if(!Number.isFinite(left))return fallback;
  const pad=Math.max(6,1+(options.cellStyle?.width??1)/2,5+(options.fixedRing?.width??1.5),
    options.bonds?.length?1+Math.min(20,6.5*(options.bondStyle?.width??1)):0);
  const interior=length=>length-2*Math.min(length*.24,Math.max(length*.05,pad));
  const targetWidth=interior(width),targetHeight=interior(height);
  function measure(zoom){
    let x0=left*zoom,x1=right*zoom,y0=top*zoom,y1=bottom*zoom;
    const growth=options.angstrom?zoom:Math.sqrt(zoom);
    const sample=Math.max(.7,Math.min(2,.7*Math.sqrt(zoom)));
    for(let i=0;i<disks.length;i+=5){
      const x=disks[i]*zoom,y=disks[i+1]*zoom;
      const r=Math.min(disks[i+4]?sample:150,Math.max(1,disks[i+2],disks[i+3]*growth));
      x0=Math.min(x0,x-r);x1=Math.max(x1,x+r);y0=Math.min(y0,y-r);y1=Math.max(y1,y+r);
    }
    return {panX:-(x0+x1)/2,panY:-(y0+y1)/2,zoom,fits:x1-x0<=targetWidth&&y1-y0<=targetHeight};
  }
  // Use the same limits as wheel zoom so zooming out after Fit never zooms in.
  let low=.12,high=Math.min(32,targetWidth/(right-left),targetHeight/(bottom-top));
  if(!disks.length&&left===right&&top===bottom)return fallback;
  // With growing radii the union's span is monotone in zoom, including the 150px cap.
  if(high>low&&!measure(high).fits){
    for(let i=0;i<19;i++){
      const mid=(low+high)/2;
      if(measure(mid).fits)low=mid;else high=mid;
    }
  }else low=Math.max(low,high);
  return measure(low);
}
