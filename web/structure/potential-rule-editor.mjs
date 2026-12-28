import {ruleLabels,ruleText,springUnit} from './potential-constraint-text.mjs';
import {describeRule} from './potential-rules.mjs';

// Row numbers in a rule are one-based. Only the two callbacks that communicate
// with the structure viewport use zero-based indices.
export function createRuleEditor(ui,{changed=()=>{},highlight=()=>{}}={}){
  const {tr,el,ref,btn,select,input}=ui;
  const root=ref(el('div','pw-rule-editor'),'ruleEditor'),list=ref(el('div','pw-rule-list'),'ruleList');
  const draft=ref(el('section','pw-rule-edit'),'ruleDraft'),rules=[],paused=new Set();
  const enabled=()=>rules.filter(rule=>!paused.has(rule));
  let frame,mode='relax',editing=-1,active='ids',initial=[],draftUnit='';
  const {kinds,modes}=ruleLabels(tr);
  const kind=select('ruleKind',kinds,'position'),action=select('ruleMode',modes,'hold');
  const basis=select('ruleBasis',[['cartesian',tr('结构 XYZ','Cartesian XYZ')],['lattice',tr('分数坐标 abc','Fractional abc')]],'cartesian');
  const axis=select('ruleAxis',[]),text=(id,placeholder='')=>input('text',id,{placeholder,maxLength:1024});
  const groups={ids:text('ruleRows','1, 3-5'),other:text('ruleOther'),refs:text('ruleRefs')};
  const vector=text('ruleVector','0, 0, 1'),formula=text('ruleFormula','d(1,2)-d(2,3)');
  const number=id=>input('number',id,{step:'any'});
  const target=number('ruleTarget'),lo=number('ruleLo'),hi=number('ruleHi'),k=number('ruleK');
  const points=input('number','rulePoints',{value:9,step:1,min:2,max:101});
  const field=(label,node)=>{
    node.classList.add('pw-rule-control');
    const f=el('label','pw-rule-field');
    f.append(el('span','',label),node);
    return f;
  };
  const fields={kind:field(tr('约束内容','Coordinate'),kind),action:field(tr('方式','Mode'),action),
    ...Object.fromEntries(Object.entries(groups).map(([key,x])=>[key,field('',x)])),
    basis:field(tr('坐标系','Coordinates'),basis),axis:field(tr('方向','Axes'),axis),
    vector:field(tr('XYZ 向量','XYZ vector'),vector),formula:field(tr('表达式','Expression'),formula),
    target:field('',target),lo:field('',lo),hi:field('',hi),k:field('',k),points:field(tr('点数','Points'),points)};
  const pickers=el('div','pw-rule-pickers'),picks={};
  for(const [key,id,name] of [['ids','rulePickA',tr('选原子','Pick sites')],['other','rulePickOther',tr('选 B 组','Pick B')],
    ['refs','rulePickRefs',tr('选参考原子','Pick references')]]){
    picks[key]=btn(name,id,()=>{active=key;sync();},'pw-rule-pick plain');
    pickers.append(picks[key]);
    groups[key].onfocus=()=>{active=key;sync();};
  }
  const note=el('div','pw-rule-note'),status=ref(el('p','pw-rule-status'),'ruleValue');
  const error=ref(el('p','pw-rule-error'),'ruleError');error.setAttribute('role','alert');
  const actions=el('div','pw-rule-actions'),save=btn('','ruleSave',()=>submit(false),'primary');
  const another=btn(tr('加入并继续','Add another'),'ruleContinue',()=>submit(true),'plain');
  actions.append(btn(tr('取消','Cancel'),'ruleCancel',close,'plain'),another,save);
  const add=btn(tr('添加约束','Add constraint'),'ruleAdd',()=>open(-1),'plain pw-rule-add');
  const grammar=el('details','pw-rule-help');
  grammar.append(el('summary','',tr('组合式写法','Expression help')),
    el('p','',tr('同量纲的项可相加减，也可乘以数字。行号从 1 起。','Add or subtract terms with matching units. Multiply by numbers. Rows start at 1.')));
  for(const [example,label] of [
    ['d(1,2)-d(2,3)',tr('两个键长之差','Difference of two lengths')],
    ['angle(1,2,3)',tr('第 2 行是顶点','Row 2 is the vertex')],
    ['phi(1,2,3,4)',tr('有向二面角','Signed dihedral')],
    ['x(1)+2*z(2)',tr('结构坐标 x、y、z','Cartesian x, y, z')],
    ['p(1,1,0,0)',tr('第 1 行沿向量 (1,0,0) 的投影','Row 1 projected onto (1,0,0)')],
    ['h(4,1,2,3)',tr('到初始 1、2、3 平面的高度','Height above the initial 1,2,3 plane')],
    ['comy(1,2)',tr('质心分量 comx、comy、comz','Center components comx, comy, comz')],
    ['g(1,2|3,4)',tr('两组质心距离','Distance between centers')]]){
    const line=el('p');line.append(el('code','',example),' '+label);grammar.append(line);
  }
  draft.append(fields.kind,fields.action,fields.basis,fields.axis,pickers,fields.ids,fields.other,
    fields.vector,fields.refs,fields.formula,grammar,note,status,fields.target,fields.lo,fields.hi,fields.k,fields.points,error,actions);
  draft.hidden=true;
  const capacity=ref(el('p','pw-sub'),'ruleCount');
  capacity.setAttribute('aria-live','polite');capacity.hidden=true;
  root.append(list,capacity,add,draft);
  const noIds=t=>['length','cellAngle','ratio','volume','symmetry','combo'].includes(t);
  const motion=t=>t==='line'||t==='plane';
  const held=t=>motion(t)||t==='symmetry'||t==='rigid';
  const coord=t=>t==='position'||t==='center';
  const parsed=key=>{
    const out=new Set(),s=groups[key].value.trim().replace(/\s*[-–—~至]\s*/g,'-');
    for(const item of s.split(/[，,；;、\s]+/).filter(Boolean)){
      const m=item.match(/^(\d+)(?:-(\d+))?$/),a=Number(m?.[1]),b=Number(m?.[2]??a);
      if(!m||a<1||b<a||b>(frame?.atoms.length??0)||!Number.isSafeInteger(b))
        throw Error(tr('请检查原子行号和范围。','Check atom row numbers and ranges.'));
      for(let i=a;i<=b;i++){
        if(out.has(i))throw Error(tr('同一组内行号不能重复。','Do not repeat rows within a group.'));
        out.add(i);
      }
    }
    return [...out];
  };
  const picked=key=>{try{return parsed(key);}catch{return [];}};
  const currentRows=()=>[...new Set(Object.keys(groups).filter(key=>!fields[key].hidden).flatMap(picked))];
  const message=e=>ui.english&&e.english?e.english:e.message;
  function build(preview=false){
    const t=kind.value,m=preview?'hold':action.value,r={kind:t,mode:m};
    if(!noIds(t))r.ids=parsed('ids');
    if(t==='groupGap')r.other=parsed('other');
    if(coord(t))r.basis=basis.value;
    if(!fields.axis.hidden)r.axis=axis.value;
    if(motion(t)&&vector.value.trim()){
      if(groups.refs.value.trim())throw Error(tr('请只填写方向向量或参考原子中的一项。','Choose either a vector or reference sites.'));
      r.vector=vector.value.trim().split(/[\s,，]+/).map(x=>Number(x));
    }else if(t==='height'||motion(t))r.refs=parsed('refs');
    if(t==='combo')r.formula=formula.value.trim();
    if(m==='target'||m==='spring')r.target=target.valueAsNumber;
    if(m==='spring'||m==='range')r.k=k.valueAsNumber;
    if(m==='range'||m==='scan'){r.lo=lo.valueAsNumber;r.hi=hi.valueAsNumber;}
    if(m==='scan')r.points=points.valueAsNumber;
    return r;
  }
  function units(u){
    if(u==='fraction')return tr('分数','fraction');
    return u==='ratio'||u==='symmetry'?'':u;
  }
  function preview(){
    const t=kind.value;
    draftUnit=['angle','torsion','cellAngle'].includes(t)?'°':t==='volume'?'Å³':t==='ratio'?'ratio':
      coord(t)&&basis.value==='lattice'?'fraction':'Å';
    status.textContent='';
    try{
      const d=describeRule(frame,build(true));
      draftUnit=d.unit;
      status.textContent=t==='symmetry'?tr('已识别的对称操作数 ','Symmetry operations ')+d.value:
        d.value==null?tr('分别保持各分量的初值','Hold each initial component'):
        tr('当前值 ','Current ')+Number(d.value.toPrecision(7))+' '+units(d.unit);
    }catch{/* Show incomplete selections on submit, not on every keystroke. */}
    const suffix=units(draftUnit)?' ('+units(draftUnit)+')':'',scan=action.value==='scan';
    fields.target.firstChild.textContent=tr('目标','Target')+suffix;
    fields.lo.firstChild.textContent=(scan?tr('起点','Start'):tr('下限','Minimum'))+suffix;
    fields.hi.firstChild.textContent=(scan?tr('终点','End'):tr('上限','Maximum'))+suffix;
    const kUnit=springUnit(draftUnit);
    fields.k.firstChild.textContent='k ('+kUnit+')';
  }
  function sync(){
    if(draft.hidden)return;
    error.textContent='';
    for(const [key,b] of Object.entries(picks)){
      b.hidden=fields[key].hidden;
      b.setAttribute('aria-pressed',String(active===key));
    }
    highlight(currentRows().map(i=>i-1));preview();
  }
  function refresh(wantAxis=axis.value){
    const t=kind.value;
    for(const opt of action.options)opt.disabled=opt.value==='scan'&&mode!=='relax';
    for(const opt of kind.options)opt.disabled=mode==='md'&&['length','cellAngle','ratio','volume'].includes(opt.value);
    if(held(t)||action.value==='scan'&&mode!=='relax')action.value='hold';
    const m=action.value;
    fields.action.hidden=held(t);
    const axes=coord(t)?(m==='hold'?['xyz','x','y','z','xy','xz','yz']:['x','y','z']):
      t==='length'?['a','b','c']:t==='ratio'?['ab','bc','ca']:t==='cellAngle'?['alpha','beta','gamma']:[];
    const label=x=>coord(t)?[...x].map(k=>basis.value==='lattice'?'abc'['xyz'.indexOf(k)]:k.toUpperCase()).join(''):
      t==='ratio'?x.split('').join('/'):({alpha:'α (b,c)',beta:'β (a,c)',gamma:'γ (a,b)'})[x]??x;
    axis.replaceChildren(...axes.map(x=>new ui.win.Option(label(x),x)));
    if(axes.includes(wantAxis))axis.value=wantAxis;
    fields.axis.hidden=!axes.length;fields.basis.hidden=!coord(t);
    fields.ids.hidden=noIds(t);fields.other.hidden=t!=='groupGap';
    fields.vector.hidden=!motion(t);fields.refs.hidden=t!=='height'&&!motion(t);
    fields.formula.hidden=grammar.hidden=t!=='combo';
    fields.target.hidden=!['target','spring'].includes(m);
    fields.lo.hidden=fields.hi.hidden=!['range','scan'].includes(m);
    fields.points.hidden=m!=='scan';fields.k.hidden=!['spring','range'].includes(m);
    fields.ids.firstChild.textContent=t==='groupGap'?tr('A 组行号','Group A'):tr('原子行号','Atom rows');
    fields.other.firstChild.textContent=tr('B 组行号','Group B');
    fields.refs.firstChild.textContent=tr('参考行号','Reference rows');
    picks.ids.textContent=t==='groupGap'?tr('选 A 组','Pick A'):tr('选原子','Pick sites');
    pickers.hidden=fields.ids.hidden||fields.other.hidden&&fields.refs.hidden;
    if(fields[active].hidden)active='ids';
    const info={
      distance:tr('依次选 2 个原子。起始最近周期像在本次计算中保持不变。','Pick 2 sites. The nearest starting image is retained.'),
      angle:tr('依次选 3 个原子，第二个是顶点。','Pick 3 sites. The second is the vertex.'),
      torsion:tr('依次选 4 个原子，绕中间两点定义的轴取有向角。','Pick 4 sites. The central pair defines the signed rotation axis.'),
      line:tr('通过各点。方向可填 XYZ 向量，或选 2 个参考原子。','Through each site. Use a vector or 2 reference sites.'),
      plane:tr('通过各点。法向可填 XYZ 向量，或选 3 个参考原子。','Through each site. Use a normal or 3 reference sites.'),
      height:tr('选 1 个原子。参考面的法向取初始 3 点的右手方向。','Pick 1 site. Three initial references set the plane by the right-hand rule.'),
      center:tr('按元素质量加权。跨边界时从组内首个原子取最近像。','Mass weighted. Images refer to the first site in the group.'),
      groupGap:tr('两组不能有共同原子。组内以首个原子为周期参照。','Use disjoint groups. Their first sites set the periodic reference.'),
      rigid:tr('保持相对位置，允许整体平移和转动。','Keep the shape and allow rigid rotation and translation.'),
      symmetry:tr('保留初始晶体中识别到的对称操作。','Preserve the identified symmetries of the starting crystal.'),
      position:tr('选中要固定的分量。可直接点选或填写行号，行号从 1 开始。','Choose the components to lock. Pick sites or enter rows, starting at 1.')
    };
    note.textContent=info[t]??'';
    if(m==='range')note.textContent+=' '+tr('区间内无附加力。','No added force inside the range.');
    if(m==='scan')note.textContent+=' '+tr('每点沿用上一点的终态。多条扫描用相同点数同步变化。','Continue from the preceding endpoint. Multiple scans advance together with the same number of points.');
    sync();
  }
  function markEnabled(){
    const rows=enabled().flatMap(r=>[...r.ids??[],...r.other??[],...r.refs??[]]);
    highlight([...new Set(rows)].map(i=>i-1));
  }
  function renderList(){
    let order=0;
    const used=enabled().length;
    add.disabled=rules.length>=64;
    add.textContent=add.disabled?tr('已达 64 条上限','Limit of 64 rules'):rules.length?
      tr('继续添加约束','Add another constraint'):tr('添加约束','Add constraint');
    capacity.hidden=!rules.length;
    capacity.textContent=tr('已启用 ','Enabled ')+used+' / '+rules.length+
      tr('　勾选的约束会一起生效。',' · Checked rules apply together.');
    list.replaceChildren();
    rules.forEach((r,i)=>{
      const item=el('div','pw-rule-item'),text=el('div','pw-rule-itemtext');
      const {name,description}=ruleText(r,tr);
      const on=!paused.has(r),number=on?'#'+(++order):tr('暂停','Off');
      const check=input('checkbox','ruleEnabled',{checked:on,disabled:!draft.hidden});
      check.setAttribute('aria-label',tr('启用约束 ','Enable rule ')+(i+1)+' · '+name);
      item.classList.toggle('pw-rule-off',!on);
      check.onchange=()=>{
        if(check.checked)paused.delete(r);else paused.add(r);
        renderList();markEnabled();changed();
        list.children[i]?.querySelector('input')?.focus({preventScroll:true});
      };
      const openBtn=btn(tr('修改','Edit'),'ruleEdit',()=>open(i),'plain pw-rule-editbtn');
      const del=btn(tr('删除','Delete'),'ruleDelete',()=>{paused.delete(r);rules.splice(i,1);renderList();markEnabled();changed();},'plain pw-rule-del');
      openBtn.disabled=del.disabled=!draft.hidden;
      text.append(el('strong','',number+'　'+name),el('div','',description));
      item.append(check,text,openBtn,del);list.append(item);
    });
    list.hidden=!rules.length;
  }
  function open(i){
    if(i<0&&rules.length>=64)return;
    editing=i;
    another.hidden=i>=0||rules.length>=63;
    const r=rules[i]??{kind:'position',mode:'hold',ids:rules.length?[]:initial};
    kind.value=r.kind;action.value=r.mode;basis.value=r.basis??'cartesian';
    for(const [key,control] of Object.entries(groups))control.value=r[key]?.join(', ')??'';
    vector.value=r.vector?.join(', ')??'';formula.value=r.formula??'';
    target.value=r.target??'';lo.value=r.lo??'';hi.value=r.hi??'';k.value=r.k??'';points.value=r.points??9;
    active='ids';draft.hidden=false;add.hidden=true;
    save.textContent=i<0?tr('加入约束','Add rule'):tr('保存修改','Save changes');
    refresh(r.axis??'xyz');renderList();changed();kind.focus({preventScroll:true});
  }
  function close(){
    editing=-1;draft.hidden=true;add.hidden=false;
    markEnabled();renderList();changed();
  }
  function submit(more){
    try{
      const r=build();
      if(r.mode==='scan'&&mode!=='relax')throw Error(tr('请在独立优化中使用扫描。','Use scans in standalone relaxation.'));
      describeRule(frame,r);
      if(rules.some((other,i)=>i!==editing&&JSON.stringify(r)===JSON.stringify(other)))
        throw Error(tr('这条约束已在列表中。','This rule is already in the list.'));
      if(editing<0)rules.push(r);
      else{
        if(paused.delete(rules[editing]))paused.add(r);
        rules[editing]=r;
      }
      if(more)open(-1);else close();
    }catch(e){error.textContent=message(e);}
  }
  for(const n of [kind,basis,action])n.onchange=()=>refresh();
  axis.onchange=sync;
  for(const n of [...Object.values(groups),vector,formula,target,lo,hi,k,points])n.oninput=sync;
  kind.addEventListener('change',()=>{active='ids';sync();});
  const focus=()=>{if(draft.hidden)open(-1);else kind.focus({preventScroll:true});};
  return {element:root,focus,get drafting(){return !draft.hidden;},get count(){return rules.length;},read:()=>structuredClone(enabled()),
    setSource(next,indices=[]){
      frame=next;rules.length=0;paused.clear();draft.hidden=true;add.hidden=false;editing=-1;
      initial=[...new Set(indices.filter(i=>Number.isInteger(i)&&i>=0&&i<(frame?.atoms.length??0)))].map(i=>i+1);
      highlight(initial.map(n=>n-1));renderList();
    },
    pick(i){
      if(draft.hidden||!Number.isSafeInteger(i)||i<0||i>=frame.atoms.length||fields[active].hidden)return;
      const ids=picked(active),index=ids.indexOf(i+1);
      if(index<0)ids.push(i+1);else ids.splice(index,1);
      groups[active].value=ids.join(', ');sync();
    },
    setMode(v){if(mode===v)return;mode=v;if(!draft.hidden)refresh();}
  };
}
