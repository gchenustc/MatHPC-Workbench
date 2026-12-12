// Project opaque atoms into a plane perpendicular to the key light. Look up
// neighboring casters once for the whole view, also when exporting in tiles.
// World distances are in orthographic pixels, before perspective scaling.
export function prepareShadows(items,lighting,direction) {
  const {scale,centerX=0,centerY=0,contact,renderStyle}=lighting;
  if (!(scale>0 && contact>0) || !lighting.intensity || renderStyle==='classic' ||
      renderStyle==='illustration' || items.length<2 || items.length>3200) return null;
  const [lx,ly,lz]=direction;
  const k=1/(1+lz),xx=1-lx*lx*k,yy=1-ly*ly*k,xy=-lx*ly*k;
  function project(p) {
    const x=(p.x-centerX)/(p.depth || 1),y=(p.y-centerY)/(p.depth || 1),z=p.z*scale;
    return {x,y,z,u:x*xx+y*xy-z*lx,v:x*xy+y*yy-z*ly,d:x*lx+y*ly+z*lz};
  }
  const casters=[];
  let size=4;
  for (const item of items) {
    if (item.kind!=='atom' || item.opacity!==1 || !item.dz || item.r<1.5) continue;
    const radius=item.r/(item.p.depth || 1);
    casters.push({...project(item.p),item,radius});
    size=Math.max(size,4*radius);
  }
  if (!casters.length) return null;
  const bins=new Map();
  for (const atom of casters) {
    const key=Math.floor(atom.u/size)+','+Math.floor(atom.v/size);
    if (!bins.has(key)) bins.set(key,[]);
    bins.get(key).push(atom);
  }
  const candidates=new Map();
  for (const item of items) {
    if (item.opacity!==1 || !item.dz || item.material==='flat' || item.kind!=='atom' && item.kind!=='bond') continue;
    const a=project(item.p || item.a),b=item.b ? project(item.b) : a;
    const u=(a.u+b.u)*.5,v=(a.v+b.v)*.5,d=(a.d+b.d)*.5;
    const bound=item.r/((item.p || item.a).depth || 1)+.5*Math.hypot(a.u-b.u,a.v-b.v,a.d-b.d);
    const extent=size+bound,near=[];
    function consider(caster) {
      if (caster.item===item || caster.d<d-bound || caster.d>d+bound+12*caster.radius) return;
      const range=bound+1.1*caster.radius+.20*(caster.d-d+bound);
      if ((u-caster.u)**2+(v-caster.v)**2<=range*range) near.push(caster);
    }
    // A very long, nearly end-on bond can cross thousands of small bins.
    if (extent>size*8 || Math.max(Math.abs(u),Math.abs(v))/size>1e8) casters.forEach(consider);
    else for (let i=Math.floor((u-extent)/size);i<=Math.floor((u+extent)/size);i++) {
      for (let j=Math.floor((v-extent)/size);j<=Math.floor((v+extent)/size);j++) {
        const bucket=bins.get(i+','+j);
        if (bucket) bucket.forEach(consider);
      }
    }
    if (near.length>8) {
      const score=c=>((u-c.u)**2+(v-c.v)**2+(d-c.d)**2)/c.radius**2;
      near.sort((c,e)=>score(c)-score(e));near.length=8;
    }
    if (near.length) candidates.set(item,near);
  }
  // Analytic penumbra from a finite source. Use the strongest occlusion to
  // avoid counting coincident period images or double-darkening a junction.
  function visibility(near,x,y,z,projection) {
    x=(x-centerX)/projection;y=(y-centerY)/projection;z*=scale;
    let blocked=0;
    for (let i=0;i<near.length;i++) {
      const c=near[i],dx=c.x-x,dy=c.y-y,dz=c.z-z;
      const forward=dx*lx+dy*ly+dz*lz;
      if (forward<=0 || forward>=12*c.radius) continue;
      const distance2=dx*dx+dy*dy+dz*dz-forward*forward;
      const feather=c.radius*.08+.20*forward;
      if (distance2>=(c.radius+feather)**2) continue;
      const t=Math.min(1,(c.radius+feather-Math.sqrt(Math.max(0,distance2)))/(2*feather));
      const ratio=forward/c.radius;
      blocked=Math.max(blocked,t*t*(3-2*t)*Math.min(1,ratio,(12-ratio)/5,4/(ratio+.5)));
    }
    return 1-.86*contact*blocked;
  }
  return {candidates,visibility};
}
