import {cross,dot} from './bonds.mjs';

// Preset IDs are also used by the existing direction menu. Numeric 0–2 are
// direct lattice vectors, 3–5 positive normals. The sign denotes camera side.
const faces=[
  ['front','前方',2,1],['back','后方',2,-1],['left','左侧',0,-1],
  ['right','右侧',0,1],['top','上方',1,1],['bottom','下方',1,-1]
];
const presets=faces.flatMap(([face,,i,sign])=>{
  const a='abc'[i],x='XYZ'[i],prefix=sign<0?'-':'',symbol=sign<0?'−':'+';
  return [
    {face,i,sign,basis:'lattice',id:sign<0?'-'+a:String(i),label:symbol+a},
    {face,i,sign,basis:'normal',id:prefix+(i+3),label:symbol+a+'*'},
    {face,i,sign,basis:'cartesian',id:prefix+x,label:symbol+x}
  ];
});
export function facePreset(face,basis) {
  return presets.find(p=>p.face===face && p.basis===basis);
}
function unit(v) {
  if (!v || v.length!==3 || !v.every(Number.isFinite)) return;
  const scale=Math.max(...v.map(Math.abs));
  if (!scale) return;
  const scaled=v.map(n=>n/scale),length=Math.hypot(...scaled);
  return scaled.map(n=>n/length);
}
export function viewDirection(id,cell) {
  const preset=presets.find(p=>p.id===id);
  if (!preset) return;
  const {i,sign,basis}=preset;
  if (basis==='cartesian') return [0,1,2].map(j=>i===j?sign:0);
  if (!cell || cell.length!==3) return;
  const axis=unit(cell[i]);
  if (!axis) return;
  if (basis==='lattice') return axis.map(x=>sign*x);
  const a=unit(cell[(i+1)%3]),b=unit(cell[(i+2)%3]);
  const normal=a && b && unit(cross(a,b));
  if (!normal) return;
  // In a left-handed cell the positive side is opposite to the cross product.
  const side=Math.sign(dot(normal,axis));
  if (side) return normal.map(x=>x*side*sign);
}

// Camera rows describe screen right, screen up and the vector to the observer.
// Project the requested up axis into the image plane. A parallel axis cannot
// determine the roll. For an oblique cell the right vector need not be +a.
export function orientedAxes(side,up) {
  const eye=unit(side),vertical=unit(up);
  if (!eye || !vertical) return;
  const right=cross(vertical,eye);
  if(Math.hypot(...right)<1e-7)return;
  const x=unit(right);
  return [x,unit(cross(eye,x)),eye];
}
export function viewBasis(id,cell,upId='') {
  const p=presets.find(t=>t.id===id),side=viewDirection(id,cell);
  if(!p||!side)return;
  const cart=p.basis==='cartesian';
  const auto=p.i!==1?(cart?'Y':'1'):cart?(p.sign===1?'-Z':'Z'):(p.sign===1?'-c':'2');
  for(const key of [upId,auto,'Y','Z','X']){
    const orientation=orientedAxes(side,viewDirection(key,cell));
    if(orientation)return {orientation,upId:key,fallback:!!upId&&key!==upId};
  }
}
function draw(canvas,axes,names){
    const c=canvas.getContext('2d');
    if(!c)return;
    c.clearRect(0,0,canvas.width,canvas.height);
    c.save();c.translate(90,77);c.scale(1.78,1.78);c.lineWidth=1;
    const offsets=axes.map(([x,y])=>[x*31,-y*31]);
    const vertices=Array.from({length:8},(_,k)=>[0,1].map(j=>offsets.reduce((sum,v,i)=>sum+v[j]*(k&(1<<i)?.5:-.5),0)));
    c.strokeStyle='#8998ac88';
    for(let k=0;k<8;k++)for(let j=1;j<8;j*=2)if(!(k&j)){
      c.beginPath();c.moveTo(...vertices[k]);c.lineTo(...vertices[k|j]);c.stroke();
    }
    c.textAlign='center';c.textBaseline='middle';c.font='bold 10px system-ui';
    for(const [i,[x,y]] of offsets.entries()){
      const length=Math.hypot(x,y),angle=Math.atan2(y,x);
      c.fillStyle=c.strokeStyle=['#db6651','#17956e','#538be2'][i];
      if(length<1){
        c.beginPath();c.arc(0,0,3,0,2*Math.PI);c.stroke();
        if(axes[i][2]>0){c.beginPath();c.arc(0,0,1.4,0,2*Math.PI);c.fill();}
        else {c.beginPath();c.moveTo(-2,-2);c.lineTo(2,2);c.moveTo(2,-2);c.lineTo(-2,2);c.stroke();}
        c.fillText(names[i],-7,7);continue;
      }
      c.save();c.rotate(angle);c.lineWidth=1.6;
      c.beginPath();c.moveTo(0,0);c.lineTo(length,0);c.stroke();
      c.beginPath();c.moveTo(length,0);c.lineTo(length-5,-2.5);c.lineTo(length-5,2.5);c.fill();c.restore();
      c.fillText(names[i],x+6*x/length,y+5*y/length);
    }
    c.restore();
  }

const tr=(zh,en)=>globalThis.rdtLocale?.language==='en'?en:zh;
export function mountViewCube({el,button,choices,input,turn}){
  const node=el('div','swb-view-cube'),actions=el('div','swb-face-actions');
  const toggle=button('转动',()=>{
    actions.hidden=!actions.hidden;
    toggle.setAttribute('aria-expanded',String(!actions.hidden));
    node.classList.toggle('is-collapsed',actions.hidden);
  },'swb-view-cube-toggle');
  toggle.setAttribute('aria-expanded','true');
  const angles=choices([['90','90°'],['45','45°'],['15','15°'],['custom','自定义']]);
  angles.setAttribute('aria-label','每次转动角度');
  const custom=input('number',{min:0.01,max:359.99,step:'any',required:true,value:'30',hidden:true});
  custom.setAttribute('aria-label','每次转动角度');
  const angleGroup=el('div','swb-turn-step');
  angleGroup.append(custom,angles);
  angles.addEventListener('change',()=>{
    custom.hidden=angles.value!=='custom';
    if(!custom.hidden){custom.focus();custom.select();}
  });
  // The arrows describe object motion, not observer motion. For a point
  // toward the viewer +Y rotation moves it right, -X rotation moves it up.
  const pairs=[
    ['左右看',1,[['‹',-1,'向左转，绕屏幕竖轴'],['›',1,'向右转，绕屏幕竖轴']]],
    ['上下看',0,[['↑',-1,'向上转，绕屏幕横轴'],['↓',1,'向下转，绕屏幕横轴']]],
    ['画面旋转',2,[['↶',1,'逆时针转动画面'],['↷',-1,'顺时针转动画面']]]
  ];
  for(const [name,axis,pair] of pairs){
    const group=el('div','swb-turn-pair');
    group.setAttribute('role','group');group.setAttribute('aria-label',name);
    const label=el('span','',name);
    const buttons=pair.map(([arrow,sign,title])=>{
      const control=button(arrow,()=>{
        if(angles.value==='custom'&&!custom.reportValidity())return;
        const deg=angles.value==='custom'?custom.valueAsNumber:Number(angles.value);
        turn(axis,sign*deg*Math.PI/180);
      });
      control.dataset.turnAxis=String(axis);control.dataset.turnSign=String(sign);
      control.title=title;control.setAttribute('aria-label',title);
      return control;
    });
    group.append(buttons[0],label,buttons[1]);actions.append(group);
  }
  actions.append(angleGroup);
  node.append(toggle,actions);
  function update(hasFrame){
    for(const control of actions.querySelectorAll('button,input,select'))control.disabled=!hasFrame;
  }
  update(false);
  return {node,update};
}

// For direct [uvw], use u a + v b + w c. For reciprocal (hkl), don't
// normalise the three basis vectors independently: that loses cell lengths.
export function specifiedDirection(mode,coefficients,cell,screen){
  if(!['uvw','hkl','xyz','screen'].includes(mode))return viewDirection(mode,cell);
  if(mode==='screen')return unit(screen);
  if(!unit(coefficients))return;
  if(mode==='xyz')return unit(coefficients);
  if(cell?.length!==3||!cell.every(row=>unit(row)))return;
  let rows=cell;
  if(mode==='hkl'){
    rows=cell.map((_,i)=>cross(cell[(i+1)%3],cell[(i+2)%3]));
    const signed=dot(cell[0],rows[0]);
    if(!signed||!Number.isFinite(signed))return;
    if(signed<0)rows=rows.map(v=>v.map(c=>-c));
  }
  return unit([0,1,2].map(i=>rows.reduce((sum,row,j)=>sum+row[i]*coefficients[j],0)));
}
// Use reciprocal basis vectors without 2π. A plane normal and the
// direct-lattice direction with the same indices need not coincide.
export function indexComparison(cell,indices,screen){
  if(!Array.isArray(indices)||indices.length!==3||!indices.every(Number.isSafeInteger)||
     !indices.some(Boolean)||cell?.length!==3||!cell.every(v=>unit(v)))return;
  const bases=cell.map((_,i)=>cross(cell[(i+1)%3],cell[(i+2)%3]));
  const det=dot(cell[0],bases[0]),volumeScale=cell.reduce((p,v)=>p*Math.hypot(...v),1);
  if(!Number.isFinite(det)||Math.abs(det)<=1e-12*volumeScale)return;
  const normal=[0,1,2].map(j=>bases.reduce((n,b,i)=>n+b[j]*indices[i],0)/det);
  const uvw=specifiedDirection('uvw',indices,cell),hkl=unit(normal),spacing=1/Math.hypot(...normal);
  if(!uvw||!hkl||!Number.isFinite(spacing)||!spacing)return;
  const project=v=>screen?.length===3?screen.map(axis=>dot(axis,v)):undefined;
  return {uvw,hkl,angle:Math.atan2(Math.hypot(...cross(uvw,hkl)),dot(uvw,hkl))*180/Math.PI,
    spacing,ray:project(uvw),plane:project(hkl)};
}

export function cameraRoll(axes,degrees){
  if(!axes||!Number.isFinite(degrees))return;
  const [x,y,z]=axes,r=(degrees%360)*Math.PI/180;
  const c=Math.cos(r),s=Math.sin(r);
  return [x.map((v,i)=>v*c-y[i]*s),y.map((v,i)=>v*c+x[i]*s),z.slice()];
}
const vectors=['uvw','hkl','xyz'];
function describeVector(axis,dirs,preferred){
  const label=p=>p.label+(dot(p.v,axis)>1-1e-9?'':tr(' 的投影',' (projection)'));
  if(preferred&&dot(preferred.v,axis)>0)return label(preferred);
  const p=dirs.find(d=>dot(d.v,axis)>1-1e-9)??dirs.find(d=>d.projected&&dot(d.projected,axis)>1-1e-9);
  return p?label(p):'XYZ ('+axis.map(n=>Math.abs(n)<.0005?'0':n.toFixed(3)).join(', ')+')';
}

export function mountOrientationGuide({el,field,input,button,choices,current,apply}){
  const node=el('div','swb-orient-guide'),preview=el('div','swb-orientation-preview');
  const title=el('strong','','定向观察'),canvas=el('canvas'),summary=el('div');
  canvas.width=180;canvas.height=154;canvas.setAttribute('aria-hidden','true');
  summary.dataset.rdtVerbatim='';summary.setAttribute('aria-live','polite');
  summary.ownerDocument?.defaultView?.rdtReading?.bind(summary,()=>tr('XYZ 数值为笛卡尔单位向量。小图显示各轴在画面上的投影。','XYZ values are Cartesian unit vectors. The diagram shows the axes projected on screen.'));
  preview.append(canvas,summary);
  const sorted=['lattice','normal','cartesian'].flatMap(b=>presets.filter(p=>p.basis===b).sort((a,b)=>a.i-b.i||b.sign-a.sign));
  const entries=sorted.map(p=>{
    if(p.basis!=='normal')return [p.id,p.label];
    const hkl=[0,1,2].map(j=>j===p.i?p.sign===1?'1':'−1':'0').join('');
    return [p.id,p.label+'  ('+hkl+')'];
  });
  const extra=[['uvw','晶向 [uvw]'],['hkl','晶面法向 (hkl)'],['xyz','XYZ 向量']];
  const makeTarget=(vertical)=>{
    const head=vertical?[['','自动'],['screen','当前画面上方']]:[['','当前视线']];
    const selector=choices([...head,...entries,...extra]),box=el('div','swb-orient-vector');
    const label=field(vertical?'画面向上':'从哪边看',selector,vertical
      ?'将所选方向投影到画面，使投影朝上。平行于视线的方向无法朝上。'
      :'所选矢量从中心指向你。例如选 +c 时，视线沿 −c 看向结构。');
    selector.options[0].dataset.rdtVerbatim='';
    const values=[0,1,2].map(i=>input('number',{required:true,step:'any',value:String(Number(i===(vertical?1:2)))}));
    const caption=i=>(vertical?'↑ ':'◉ ')+i;
    const labels=values.map((v,i)=>field(caption('XYZ'[i]),v));
    box.setAttribute('role','group');
    box.setAttribute('aria-label',vertical?'画面向上':'从哪边看');
    box.append(...labels);box.hidden=true;
    for(const v of values)v.addEventListener('input',()=>sync(true));
    selector.addEventListener('change',()=>sync(true));
    const update=(cell,view,eye)=>{
      const mode=selector.value,manual=vectors.includes(mode);
      box.hidden=!manual;
      const names=mode==='xyz'?'XYZ':mode;
      for(const [i,label] of labels.entries()){
        if(manual)label.firstElementChild.textContent=caption(names[i]);
        values[i].disabled=!manual;
        values[i].step=mode==='xyz'?'any':'1';
      }
      for(const item of selector.options){
        const preset=presets.find(p=>p.id===item.value);
        const v=preset?viewDirection(item.value,cell):item.value==='screen'?view[1]:undefined;
        item.disabled=!!(preset&&!v||(!cell&&['uvw','hkl'].includes(item.value))||
          vertical&&v&&eye&&!orientedAxes(eye,v));
      }
      if(!mode)return vertical?undefined:view[2];
      if(mode==='screen')return view[1];
      if(manual&&values.some(v=>!v.validity.valid))return;
      return specifiedDirection(mode,values.map(v=>v.valueAsNumber),cell);
    };
    const indices=()=>{
      const p=presets.find(p=>p.id===selector.value);
      if(p&&p.basis!=='cartesian')return [0,1,2].map(i=>i===p.i?p.sign:0);
      if(['uvw','hkl'].includes(selector.value))return values.map(v=>v.valueAsNumber);
    };
    const use=(mode,code)=>{
      selector.value=mode;
      values.forEach((v,i)=>v.value=String(code[i]));
    };
    return {selector,label,box,update,indices,use};
  };
  const side=makeTarget(false),top=makeTarget(true),direction=side.selector,up=top.selector;
  direction.dataset.viewSide='';up.dataset.viewUp='';
  const angle=input('number',{value:'0',required:true,step:'any'});
  angle.dataset.viewRoll='';
  angle.addEventListener('input',()=>sync(true));
  const flip=button('翻转上下',()=>{
    const value=angle.valueAsNumber;
    angle.value=String(Number.isFinite(value)?(value+180)%360:180);
    sync(true);
  });
  flip.dataset.flipUp='';
  const submit=button('应用视角',()=>{
    const rows=sync(true);
    if(!rows)return;
    apply(rows);
    reset();
  }),cancel=button('取消',()=>{reset();});
  submit.dataset.applyView='';cancel.dataset.cancelView='';
  const roll=field('画面旋转 (°)',angle,'以预览为准，正角逆时针旋转。');
  const output=el('div','swb-orient-commands');
  output.append(cancel,submit);
  const compare=el('details','swb-index-compare'),heading=el('summary'),audit=el('div');
  compare.dataset.rdtVerbatim='';
  const aim=(mode)=>{
    const code=side.indices();
    if(!code)return;
    side.use(mode,code);
    sync(true);
  };
  const along=button('',()=>aim('uvw')),normal=button('',()=>aim('hkl'));
  along.dataset.aimUvw='';normal.dataset.aimHkl='';
  const choicesRow=el('div','swb-orient-commands');choicesRow.append(along,normal);
  compare.append(heading,audit,choicesRow);
  const comparison=(cell,rows)=>{
    const code=side.indices(),data=rows&&indexComparison(cell,code,rows);
    compare.hidden=!data;
    audit.replaceChildren();
    if(!data)return;
    const ids=code.join(' '),short=v=>Math.abs(v)<.0005?'0':v.toFixed(3);
    heading.textContent=tr('晶向与法向','Direction vs normal')+' · '+data.angle.toFixed(2)+'°';
    const describe=(name,vec)=>{
      const [dx,dy,dz]=vec;
      const axis=Math.abs(dz)>1-1e-8?(dz>0?tr('朝向你','Toward you'):tr('远离你','Away from you')):
        [Math.abs(dx)>.0005?(dx>0?'→ ':'← ')+short(Math.abs(dx)):'',
         Math.abs(dy)>.0005?(dy>0?'↑ ':'↓ ')+short(Math.abs(dy)):'',
         Math.abs(dz)>.0005?(dz>0?'⊙ ':'⊗ ')+short(Math.abs(dz)):''].filter(Boolean).join('  ');
      const line=el('div');line.append(el('b','',name),el('span','',axis));audit.append(line);
    };
    describe('['+ids+']',data.ray);
    describe('('+ids+')',data.plane);
    const d=Number(data.spacing.toPrecision(5));
    audit.append(el('p','',tr('晶面间距','Plane spacing')+' '+d+' Å · '+tr('⊙ 朝向你　⊗ 远离你','⊙ toward you　⊗ away')));
    along.textContent=tr('沿晶向看','Use direction');
    normal.textContent=tr('正对晶面','Face plane');
    along.setAttribute('aria-pressed',String(dot(rows[2],data.uvw)>1-1e-9));
    normal.setAttribute('aria-pressed',String(dot(rows[2],data.hkl)>1-1e-9));
    heading.title=tr('方括号是实空间晶向，圆括号是晶面法向。数值为单位向量在当前预览中的分量。切换后点应用视角。','[uvw] is a direct direction. (hkl) denotes a plane. Values are unit projections in this preview. Confirm with Apply view.');
  };
  node.append(title,side.label,top.label,side.box,top.box,preview,compare,roll,flip,output);
  node.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&event.target.matches('input')&&!event.isComposing){
      event.preventDefault();submit.click();
    }
  });
  let lastState='';
  function reset(){
    direction.value=up.value='';angle.value='0';
    sync(true);
  }
  function sync(force=false){
    const {orientation:view,cell,enabled}=current();
    const stamp=JSON.stringify([view,cell,enabled,tr('zh','en')]);
    if(!force&&stamp===lastState)return;
    lastState=stamp;
    for(const control of [flip,angle,direction,up,cancel,submit])control.disabled=!enabled;
    preview.hidden=!enabled;
    compare.hidden=true;
    if(!enabled)return;
    if(!cell)for(const target of [direction,up]){
      if(['uvw','hkl'].includes(target.value)||presets.some(p=>p.id===target.value&&p.basis!=='cartesian'))target.value='';
    }
    const z=side.update(cell,view),requested=top.update(cell,view,z);
    const auto=direction.value?viewBasis(direction.value,cell)?.orientation??
      (z&&(orientedAxes(z,view[1])??orientedAxes(z,view[0]))):view;
    const source=up.value?orientedAxes(z,requested):auto;
    const rows=cameraRoll(source,angle.valueAsNumber);
    const dirs=sorted.map(p=>({...p,v:viewDirection(p.id,cell)})).filter(p=>p.v);
    if(!cell||presets.find(p=>p.id===direction.value)?.basis==='cartesian'||direction.value==='xyz')
      dirs.sort((a,b)=>Number(b.basis==='cartesian')-Number(a.basis==='cartesian'));
    const known=dirs.find(p=>dot(p.v,view[2])>1-1e-9);
    direction.options[0].textContent=known?tr('当前 ','Current ')+known.label:tr('当前视线','Current view');
    up.options[0].textContent=tr('自动','Auto');
    submit.disabled=!rows;
    preview.classList.toggle('is-error',!rows);canvas.hidden=!rows;
    if(!rows){
      summary.textContent=!z||up.value&&!requested?
        tr('请填写非零方向。晶向和晶面指数请用整数。','Use a nonzero direction and integer crystal indices.'):
        !source?tr('两个方向平行，请换一个朝上方向。','Parallel directions. Choose a different up axis.'):
        tr('请填写有效的旋转角度。','Enter a valid angle.');
      return;
    }
    comparison(cell,rows);
    const [x,y,eye]=rows;
    for(const p of dirs)p.projected=orientedAxes(eye,p.v)?.[1];
    const above=dirs.find(p=>p.id===up.value&&p.projected&&dot(p.projected,y)>1-1e-9);
    const info=(label,value)=>{
      const line=el('div');line.append(el('span','',label),el('b','',value));return line;
    };
    const code=side.indices(),id=code?.join(' ');
    const sideLabel=direction.value==='uvw'?'['+id+']':direction.value==='hkl'?'('+id+') '+tr('法向','normal'):describeVector(eye,dirs,dirs.find(p=>p.id===direction.value));
    summary.replaceChildren(info(tr('观察侧','From'),sideLabel),
      info(tr('↑ 上','↑ Up'),describeVector(y,dirs,above)),info(tr('→ 右','→ Right'),describeVector(x,dirs)));
    const base=dirs[0].basis==='cartesian'?'cartesian':'lattice';
    const drawn=dirs.filter(p=>p.basis===base&&p.sign===1);
    draw(canvas,drawn.map(p=>rows.map(v=>dot(v,p.v))),drawn.map(p=>p.label.slice(1)));
    return rows;
  }
  return {node,sync,reset,direction,up};
}
