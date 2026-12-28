// Wulff half spaces: n · x <= gamma, with reciprocal-cell normals. Input
// energies share one environment and scale. The constructed lengths have no
// direct physical unit. https://www.nature.com/articles/sdata201680
import {add,cross,dot,norm,sub} from './periodic-distance.mjs';
import {fail,number} from './potential-study.mjs';
import {scale} from './potential-finite-t-common.mjs';
import {lines,reciprocal,triple,valuesInLine,vector} from './potential-materials-common.mjs';

const unit=v=>scale(v,1/norm(v));
function expand(v,kind){
  if(kind==='explicit')return [v];
  if(kind==='opposite')return [v,v.map(x=>x?-x:0)];
  const unique=new Map();
  for(const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]){
    for(let mask=0;mask<8;mask++){
      const x=order.map((j,i)=>v[j]&&(mask>>i&1)?-v[j]:v[j]);
      unique.set(x.join(),x);
    }
  }
  return [...unique.values()];
}
function checkCubic(cell){
  const a=norm(cell[0]);
  if(cell.some((v,i)=>Math.abs(norm(v)-a)>a*1e-6||cell.slice(0,i).some(w=>Math.abs(dot(v,w))>a*a*1e-6)))
    fail('立方展开要求等长正交的常规晶胞。','Cubic expansion requires an orthogonal conventional cell with equal lengths.');
}
function inputs(f,s){
  if(s.symmetry==='cubic')checkCubic(f.cell);
  const faces=[],basis=reciprocal(f.cell),known=new Set(),missing=[],families=[];
  for(const line of lines(s.planes)){
    const row=valuesInLine(line,4),gamma=number(row[3],1e-8,1e5,'表面能','Surface energy');
    const v=triple(row.slice(0,3).join(' '));
    const family=families.length+1;
    families.push({v,gamma,family});
    for(const index of expand(v,s.symmetry)){
      const key=index.join();
      if(known.has(key))fail('展开后的有向晶面重复。相同取向只保留一种终止面及能量。',
        'Duplicate signed plane after expansion. Use one termination and energy per orientation.');
      known.add(key);
      faces.push({index,gamma,family,normal:unit(vector(basis,index))});
    }
  }
  if(faces.length<4||faces.length>96)
    fail('请提供能围成封闭体的表面能，展开后 4 至 96 个有向面。','Supply enough surface energies to enclose a solid with 4–96 signed faces after expansion.');
  const ref=Math.min(...faces.map(x=>x.gamma));
  if(faces.some(x=>x.gamma>ref*1e5))
    fail('最大与最小面能之比过大，请核对单位。','Check units. The surface energy ratio is too large.');
  for(const line of lines(s.checkPlanes)){
    const v=triple(line);
    if(!known.has(v.join())){
      missing.push(v);
      for(const x of expand(v,s.symmetry))known.add(x.join());
    }
  }
  return {faces,families,missing};
}
function invalid(){
  fail('这些方向无法可靠围成封闭晶形。请补充缺失方向并检查晶胞和面能。',
    'These planes do not reliably enclose a solid. Add missing directions and check the cell and surface energies.');
}
function intersect(faces){
  const vertices=[];
  const normals=faces.map(x=>x.normal),minimum=Math.min(...faces.map(x=>x.gamma));
  const close=(v,w)=>norm(sub(v,w))<1e-8*minimum;
  for(let i=0;i<faces.length;i++)for(let j=i+1;j<faces.length;j++){
    const a=normals[i],b=normals[j],ab=cross(a,b);
    if(norm(ab)<1e-12)continue;
    // A recession ray of a pointed polyhedral cone is parallel to the
    // intersection of two active planes. Includes one-sided and flat sets.
    const ray=unit(ab);
    if(!normals.some(n=>dot(n,ray)>1e-10)||!normals.some(n=>dot(n,ray)<-1e-10))invalid();
    for(let k=j+1;k<faces.length;k++){
      const c=normals[k],det=dot(c,ab);
      if(Math.abs(det)<1e-11)continue;
      const x=scale(vector([cross(b,c),cross(c,a),ab],[faces[i].gamma,faces[j].gamma,faces[k].gamma]),1/det);
      if(faces.some(p=>dot(p.normal,x)>p.gamma+1e-9*minimum))continue;
      if(!vertices.some(v=>close(v,x)))vertices.push(x);
      if(vertices.length>2*faces.length-4)invalid();
    }
  }
  if(vertices.length<4)invalid();
  return vertices;
}
function polygon(face,vertices){
  const {normal,gamma}=face;
  const points=vertices.filter(v=>Math.abs(dot(v,normal)-gamma)<=1e-8*gamma);
  if(points.length<3)return {points:[],area:0};
  const centre=scale(points.reduce(add),1/points.length);
  const x=unit(sub(points[0],centre)),y=cross(normal,x);
  const angle=v=>Math.atan2(dot(y,sub(v,centre)),dot(x,sub(v,centre)));
  points.sort((a,b)=>angle(a)-angle(b));
  const area=points.reduce((total,v,i)=>total+dot(normal,cross(sub(v,centre),sub(points[(i+1)%points.length],centre)))/2,0);
  return {points,area};
}
export function shapeGeometry(f,s){
  const {faces,families,missing}=inputs(f,s);
  const vertices=intersect(faces);
  let area=0,volume=0,closure=[0,0,0],edges=0;
  for(const face of faces){
    Object.assign(face,polygon(face,vertices));
    area+=face.area;
    volume+=face.area*face.gamma/3;
    closure=add(closure,scale(face.normal,face.area));
    edges+=face.points.length;
  }
  const visible=faces.filter(p=>p.area>0);
  if(!Number.isFinite(area+volume)||!(volume>0&&area>0)||norm(closure)>area*1e-7||
      vertices.length-edges/2+visible.length!==2||faces.some(p=>p.area<0))invalid();
  for(const face of faces)face.fraction=face.area/area;
  for(const family of families){
    const members=faces.filter(p=>p.family===family.family);
    family.fraction=members.reduce((total,p)=>total+p.fraction,0);
    family.active=members.filter(p=>p.area>0).length;
    family.total=members.length;
  }
  return {faces,families,area,volume,missing};
}
// Use the very same face ordering and labels when checking an offline packet.
export function shapeTables({faces,families,area,volume,missing},frame=0){
  const table=(columns,rows)=>({columns:['frame',...columns],rows:rows.map(row=>[frame,...row])});
  return {
    wulff_families:table(['family_index','h','k','l','surface_J_m2','active_faces','signed_faces','area_fraction'],
      families.map(x=>[x.family,...x.v,x.gamma,x.active,x.total,x.fraction])),
    wulff_faces:table(['face_index','family_index','h','k','l','surface_J_m2','nx','ny','nz','area_fraction'],
      faces.map((x,i)=>[i+1,x.family,...x.index,x.gamma,...x.normal,x.fraction])),
    wulff_vertices:table(['face_index','corner_index','x_scaled','y_scaled','z_scaled'],
      faces.flatMap((x,i)=>x.points.map((v,j)=>[i+1,j+1,...v]))),
    wulff_shape:table(['active_faces','area_scaled','volume_scaled','weighted_gamma_J_m2','missing_families'],
      [[faces.filter(x=>x.area>0).length,area,volume,3*volume/area,missing.length]]),
    wulff_missing:table(['h','k','l'],missing)
  };
}
export async function shape(ctx,f){
  const {api,s,warn}=ctx,geometry=shapeGeometry(f,s);
  const input=await api.predict(f);
  const frame=api.segment([input],[{step:0}]);
  warn('matSurfaceInputs');
  if(s.environment==='unspecified')warn('matNoEnvironment');
  if(geometry.missing.length)warn('matMissingPlanes');
  for(const [key,{columns,rows}] of Object.entries(shapeTables(geometry,frame)))api.table(key,columns).push(...rows);
}
