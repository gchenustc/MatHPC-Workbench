// Perspective projects x,y by d=1/(1-z/4). A screen fraction t is
// therefore NOT the world fraction. Interpolate with reciprocal clip w,
// using the same per-endpoint projection factors as viewport.project().
export function wireDepth(a,b,t) {
  const d0=a.depth ?? 1,d1=b.depth ?? 1;
  const u=t*d1/((1-t)*d0+t*d1);
  return a.z+(b.z-a.z)*u;
}

// Vector exports and very large structures use the painter rather than a
// pixel buffer. Split a projected wire where its centerline crosses the
// *front hemisphere*, not the atom center or the midpoint of the edge.
export function sphereSpans(edge,p,spans=[]) {
  const {a,b}=edge,dx=b.x-a.x,dy=b.y-a.y,rr=p.r*p.r;
  const len2=dx*dx+dy*dy;
  if (!(len2>0) || p.surfaceRing || p.opacity===0) return spans;
  const cx=p.x-a.x,cy=p.y-a.y,t=(cx*dx+cy*dy)/len2;
  const chord2=rr-(cx*dy-cy*dx)**2/len2;
  if (!(chord2>0)) return spans;
  const delta=Math.sqrt(chord2/len2);
  const left=Math.max(0,t-delta),right=Math.min(1,t+delta);
  if (right<=left) return spans;
  const peak=p.depthRadius*Math.sqrt(chord2/rr);
  const z0=wireDepth(a,b,left),z1=wireDepth(a,b,right);
  if (Math.min(z0,z1)>p.z+peak) return spans;
  if (Math.max(z0,z1)<=p.z) {spans.push([left,right]);return spans;}
  // Perspective depth is monotonic, but its difference from a curved
  // hemisphere need not be. Only refine subintervals where the two depth
  // ranges overlap. This handles tangencies and more than one crossing.
  const front=u=>p.z+peak*Math.sqrt(Math.max(0,1-((u-t)/delta)**2));
  const eps=.01/Math.sqrt(len2);
  let previous;
  function visit(lo,hi,zl,zh,fl,fh) {
    const top=lo<t && t<hi ? p.z+peak : Math.max(fl,fh);
    if(Math.min(zl,zh)>top) return;
    if(Math.max(zl,zh)>Math.min(fl,fh)) {
      const mid=(lo+hi)*.5,zm=wireDepth(a,b,mid),fm=front(mid);
      if(hi-lo>eps && mid>lo && mid<hi) {
        visit(lo,mid,zl,zm,fl,fm);visit(mid,hi,zm,zh,fm,fh);
        return;
      }
      if(zm>fm) return;
    }
    if(previous && previous[1]===lo) previous[1]=hi;
    else spans.push(previous=[lo,hi]);
  }
  visit(left,right,z0,z1,front(left),front(right));
  return spans;
}

// Index the comparatively few wires, not the entire set of atoms. Clip
// tile walks to the output first so a zoomed-in periodic grid stays bounded.
export function splitCellWires(wires,objects,w,h) {
  const bins=new Map(),tile=48,cols=Math.ceil(w/tile)+1,rows=Math.ceil(h/tile)+1;
  const entries=[];
  for(const edge of wires) {
    const {a,b}=edge,dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
    if(!(length>0) || !Number.isFinite(length)) continue;
    let lo=0,hi=1;
    for(const [start,step,limit] of [[a.x,dx,w],[a.y,dy,h]]) {
      const pad=edge.r+1;
      if(!step) {if(start < -pad || start>limit+pad) hi=-1;continue;}
      const u=(-pad-start)/step,v=(limit+pad-start)/step;
      lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));
    }
    if(hi<=lo) continue;
    const entry={edge,length,lo,hi,spans:[]};
    entries.push(entry);
    const n=Math.max(1,Math.ceil((hi-lo)*length/tile));
    for(let i=0;i<n;i++) {
      const t0=lo+(hi-lo)*i/n,t1=lo+(hi-lo)*(i+1)/n;
      const x0=Math.max(0,Math.floor((a.x+dx*(dx>0?t0:t1))/tile));
      const x1=Math.min(cols-1,Math.floor((a.x+dx*(dx>0?t1:t0))/tile));
      const y0=Math.max(0,Math.floor((a.y+dy*(dy>0?t0:t1))/tile));
      const y1=Math.min(rows-1,Math.floor((a.y+dy*(dy>0?t1:t0))/tile));
      for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) {
        const key=y*cols+x,list=bins.get(key);
        if(!list) bins.set(key,[entry]);
        else if(list.at(-1)!==entry) list.push(entry);
      }
    }
  }
  for(const {sphere:p} of objects) {
    if(!p) continue;
    const x0=Math.max(0,Math.floor((p.x-p.r)/tile)),x1=Math.min(cols-1,Math.floor((p.x+p.r)/tile));
    const y0=Math.max(0,Math.floor((p.y-p.r)/tile)),y1=Math.min(rows-1,Math.floor((p.y+p.r)/tile));
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) {
      const list=bins.get(y*cols+x);
      if(!list) continue;
      for(const entry of list) {
        if(entry.last===p) continue;
        entry.last=p;
        sphereSpans(entry.edge,p,entry.spans);
      }
    }
  }
  const front=[],back=[];
  for(const {edge,length,lo,hi,spans} of entries) {
    let start=lo,end=lo;
    for(const [x,y] of spans.sort((a,b)=>a[0]-b[0])) {
      if(y<=end || x>=hi) continue;
      if(x>end) {
        if(end>start) back.push({edge,length,start,end});
        front.push({edge,length,start:end,end:x});
        start=x;
      }
      end=Math.min(hi,y);
    }
    if(end>start) back.push({edge,length,start,end});
    if(end<hi) front.push({edge,length,start:end,end:hi});
  }
  return {front,back};
}

// Put hidden fragments underneath the atoms rather than erasing them:
// translucent atoms still reveal the correctly phased dash or dot pattern.
export function paintCellWires(ctx,runs) {
  if(!runs.length) return;
  ctx.save();ctx.lineCap='butt';
  let previous;
  for(const {edge,length,start,end} of runs) {
    const {a,b,r,color,opacity,dash}=edge;
    // One stroke per solid edge, even across thousands of silhouettes.
    // A dashed subpath needs the phase measured from the uncut start.
    if(edge!==previous || dash) {
      if(previous) ctx.stroke();
      ctx.globalAlpha=opacity;ctx.strokeStyle=color;ctx.lineWidth=2*r;
      ctx.setLineDash(dash || []);
      ctx.lineDashOffset=dash ? start*length*(ctx.isVector===true?-1:1) : 0;
      ctx.beginPath();
      previous=edge;
    }
    ctx.moveTo(a.x+(b.x-a.x)*start,a.y+(b.y-a.y)*start);
    ctx.lineTo(a.x+(b.x-a.x)*end,a.y+(b.y-a.y)*end);
  }
  ctx.stroke();ctx.restore();
}
