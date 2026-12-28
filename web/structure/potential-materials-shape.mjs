// Orthographic projection of the actual clipped Wulff polygons. All handlers
// are attached to the returned subtree, so replacing a packet drops them too.
import {catalogue,previewGeometry} from './potential-materials.mjs';
import {shapeTables} from './potential-materials-wulff.mjs';
import {norm} from './periodic-distance.mjs';

const format=x=>String(Number(x.toPrecision(5)));
const percent=x=>format(x*100)+'%';
const hkl=v=>'('+v.join(' ')+')';
function panel(ui,{s,geometry},preview){
  const {el,tr,win}=ui,doc=win.document;
  const root=el('section','pw-data'),top=el('div','pw-row');
  root.dataset.rs=preview?'wulffPreview':'wulffShape';
  root.style.cssText='display:grid;min-width:0;gap:8px;overflow-wrap:anywhere';
  top.style.cssText='display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px';
  const {faces,families,missing}=geometry,active=faces.filter(x=>x.area>0);
  const env=catalogue.wulffShape.fields.find(f=>f.key==='environment').options.find(v=>v[0]===s.environment);
  top.append(el('strong','',preview?tr('晶形预览','Shape preview'):tr('Wulff 晶形','Wulff shape')),
    el('span','pw-sub',[tr(env[1],env[2]),s.conditions,active.length+tr(' 个外露面',' exposed facets')].filter(Boolean).join(' · ')));
  const note=el('div','pw-sub',preview?
    tr('仅使用晶胞和输入面能。未调用模型，也没有创建结果包。','Cell and input surface energies only. No model was run or packet created.'):
    tr('晶形由输入面能确定。单点计算只提供晶胞参照。','Input surface energies determine the shape. The single point records the reference cell.'));
  const box=el('div',''),controls=el('div','pw-row');
  box.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,206px),1fr));align-items:center;gap:10px;min-width:0';
  const svg=(tag,attrs={})=>{
    const n=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
    return n;
  };
  const scene=svg('svg',{viewBox:'0 0 320 280',tabindex:0,role:'img','aria-label':
    tr('Wulff 晶形。拖动或按方向键旋转，Home 复位。','Wulff shape. Drag or use arrow keys to rotate. Home resets the view.')});
  scene.style.cssText='display:block;width:100%;max-height:330px;touch-action:none;cursor:grab;outline-offset:1px';
  const legend=el('div',''),info=el('output','pw-sub'),reset=el('button','plain',tr('复位','Reset'));
  controls.style.cssText='display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center';
  legend.style.cssText='display:grid;gap:4px;overflow:auto;max-height:300px;min-width:0';
  info.style.cssText='flex:1 1 170px;min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums';
  info.setAttribute('aria-live','polite');
  reset.type='button';
  reset.dataset.rs='wulffReset';
  const hue=n=>[201,34,158,273,350,63][n-1]??Math.round(137.5*n)%360;
  const radius=Math.max(...active.flatMap(p=>p.points.map(v=>norm(v)))),scale=121/radius;
  let azimuth=.62,tilt=.4,selected=null,drag=null;
  const keys=[];
  for(const x of families){
    const button=el('button','plain'),swatch=el('span','');
    button.type='button';button.dataset.family=String(x.family);
    button.style.cssText='display:flex;align-items:center;gap:7px;min-width:0;font-variant-numeric:tabular-nums;text-align:left;white-space:normal';
    swatch.style.cssText='flex:0 0 .75em;height:.75em;border-radius:3px;background:hsl('+hue(x.family)+' 66% 54%)';
    const label=el('span','',hkl(x.v)+' · '+percent(x.fraction)+' · '+format(x.gamma)+' J/m²');
    button.append(swatch,label);legend.append(button);keys.push(button);
    button.onclick=()=>{selected=selected===x.family?null:x.family;draw();};
  }
  function draw(){
    const a=Math.cos(azimuth),b=Math.sin(azimuth),c=Math.cos(tilt),d=Math.sin(tilt);
    const rotate=([x,y,z])=>[a*x-b*y,d*(b*x+a*y)-c*z,c*(b*x+a*y)+d*z];
    const point=(v,x,y,k)=>{const [u,w]=rotate(v);return [x+k*u,y+k*w];};
    scene.replaceChildren();
    for(const face of active){
      const depth=rotate(face.normal)[2];
      if(depth<=1e-9)continue;
      const faceName=hkl(face.index)+' · '+percent(face.fraction)+' · '+format(face.gamma)+' J/m²';
      const dim=selected!=null&&selected!==face.family;
      const polygon=svg('polygon',{
        points:face.points.map(v=>point(v,160,140,scale).join(',')).join(' '),
        fill:'hsl('+hue(face.family)+' '+(dim?12:63)+'% '+(dim?74:36+depth*25)+'%)',
        stroke:'var(--border-color,#c6d5dc)','stroke-width':1.1,'stroke-linejoin':'round','data-hkl':face.index.join(' ')
      });
      const title=svg('title');title.textContent=faceName;polygon.append(title);
      polygon.onpointerenter=()=>{if(!drag)info.textContent=faceName;};
      scene.append(polygon);
    }
    for(const [i,axis] of [[1,0,0],[0,1,0],[0,0,1]].entries()){
      const [x,y]=point(axis,34,245,19),[tx,ty]=point(axis,34,245,27);
      const p=svg('line',{x1:34,y1:245,x2:x,y2:y,stroke:'currentColor','stroke-width':1.3});
      const label=svg('text',{x:tx,y:ty+4,'text-anchor':'middle',fill:'currentColor','font-size':12});
      label.textContent='xyz'[i];scene.append(p,label);
    }
    for(const [i,key] of keys.entries())key.setAttribute('aria-pressed',String(selected===i+1));
    const family=selected&&families[selected-1];
    info.textContent=family?hkl(family.v)+' · '+family.active+' / '+family.total+tr(' 面外露',' exposed')+' · '+percent(family.fraction):
      tr('拖动或按方向键旋转，选择面族高亮。','Drag or use arrows to rotate. Select a family to highlight.');
  }
  function home(){azimuth=.62;tilt=.4;selected=null;draw();}
  reset.onclick=home;
  scene.onkeydown=e=>{
    if(e.key==='Home')home();
    else if(e.key==='ArrowRight')azimuth+=.18;
    else if(e.key==='ArrowLeft')azimuth-=.18;
    else if(e.key==='ArrowUp')tilt+=.18;
    else if(e.key==='ArrowDown')tilt-=.18;
    else return;
    e.preventDefault();e.stopPropagation();draw();
  };
  scene.onpointerdown=e=>{
    if(e.button!==0)return;
    drag=e;scene.setPointerCapture?.(e.pointerId);scene.style.cursor='grabbing';
  };
  scene.onpointermove=e=>{
    if(!drag||drag.pointerId!==e.pointerId)return;
    azimuth+=(e.clientX-drag.clientX)*.012;tilt+=(e.clientY-drag.clientY)*.012;drag=e;draw();
  };
  scene.onpointercancel=scene.onpointerup=scene.onlostpointercapture=()=>{drag=null;scene.style.cursor='grab';};
  box.append(scene,legend);controls.append(reset,info);
  root.append(top,note,box,controls);
  if(missing.length)root.append(el('div','pw-sub',tr('清单中尚缺 ','Missing from checklist ')+missing.map(hkl).join(' · ')));
  const guide=el('details','pw-fold');
  guide.append(el('summary','',tr('如何读图','Reading the shape')),
    el('p','pw-sub',tr('法向按当前晶胞的倒易基矢计算。图例按输入顺序列出面族面积占比和表面能。未外露的面占比为零。尺寸只表示相对比例。',
      'Normals use the reciprocal cell. The legend lists family area shares and surface energies in input order. Hidden families have zero share. Dimensions are relative.')),
    el('p','pw-sub',tr('只比较相同环境和化学势下的面能。缺失方向、表面重构和不等价终止面都可能改变晶形。','Use a consistent environment and chemical potentials. Missing orientations, reconstructions and inequivalent terminations can change the shape.')));
  root.append(guide);draw();
  return root;
}
export function wulffPreview(ui,frame,values){
  return panel(ui,previewGeometry(frame,values),true);
}
export function archivedShape(packet){
  // A valid generic result archive can still contain numeric tables for a
  // different crystal. Rebuild the polygons and check every recorded property.
  const data=previewGeometry(packet.initial,packet.settings);
  for(const [key,{columns,rows}] of Object.entries(shapeTables(data.geometry))){
    const stored=packet.tables?.[key];
    if(!Array.isArray(stored?.columns)||stored.columns.length!==columns.length||
      columns.some((name,i)=>stored.columns[i]!==name)||!Array.isArray(stored.rows)||stored.rows.length!==rows.length)
      return null;
    for(const [i,row] of rows.entries()){
      const values=stored.rows[i];
      if(!Array.isArray(values)||values.length!==row.length||row.some((x,j)=>
        !Number.isFinite(values[j])||Math.abs(values[j]-x)>1e-9*Math.max(1e-10,Math.abs(x))))return null;
    }
  }
  return data;
}
export function wulffView(ui,packet){
  const empty=ui.el('div','');
  if(packet?.settings?.mode!=='wulffShape'){empty.hidden=true;return empty;}
  try{
    const data=archivedShape(packet);
    if(!data)throw Error();
    return panel(ui,data,false);
  }catch{
    empty.className='pw-sub';
    empty.textContent=ui.tr('晶形数据不完整或与输入不一致，请检查结果表。','Shape data are missing or inconsistent with inputs. Check the tables.');
    return empty;
  }
}
