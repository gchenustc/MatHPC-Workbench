import {elementStyle} from './visual/elements.mjs';
import {isAngstrom,knownPeriodicAxes,nearbyPairs,nearestImageSolver,sub} from './visual/bonds.mjs';
import {cubeRange,cubeSurface,sameCubeGrid} from './cube-field.mjs';

const bohr=.529177210903;
const number=text=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[ed][+-]?\d+)?$/i.test(text ?? '') ? Number(text.replace(/[dD]/,'e')) : NaN;
const split=text=>text.trim().split(/\s+/);
const lines=text=>text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/);
const finite=Number.isFinite;
const atomPair=/\s*(\d+)\(\s*([a-z]{1,3})\s*\)/gi;
const cpTypes=new Map([[-3,'NCP'],[-1,'BCP'],[1,'RCP'],[3,'CCP']]);
export const cpColors={NCP:'#1dabb8',BCP:'#fbbf24',RCP:'#bb70e8',CCP:'#ef7474'};

export function parseCharges(text,{format='chg'}={}) {
  const entries=[];
  for (const [i,raw] of lines(text).entries()) {
    const line=raw.trim();
    if (!line || /^[#!]/.test(line)) continue;
    if (format==='pqr') {
      if (/^(?:REMARK|TER|END|HEADER|TITLE|CRYST1)\b/i.test(line)) continue;
      const tokens=split(line);
      const [x,y,z,charge,radius]=tokens.slice(-5).map(number);
      const element=elementStyle(tokens[2]).symbol;
      if (!/^(?:ATOM|HETATM)$/.test(tokens[0]) || ![10,11].includes(tokens.length) ||
          element==='X' || ![x,y,z,charge,radius].every(finite) || radius<0)
        throw Error('PQR 第 '+(i+1)+' 行未识别到元素、XYZ（Å）、电荷和半径。请使用 Multiwfn 导出的 PQR。');
      entries.push({element,position:[x,y,z],charge});
      continue;
    }
    const [symbol,...rest]=split(line),element=elementStyle(symbol).symbol;
    const [x,y,z,charge]=rest.map(number);
    if (element==='X' || rest.length!==4 || ![x,y,z,charge].every(finite))
      throw Error('电荷文件第 '+(i+1)+' 行应为元素、XYZ（Å）与电荷。');
    entries.push({element,position:[x,y,z],charge});
  }
  if (!entries.length) throw Error('没有读到逐原子电荷。');
  return entries;
}

export function assertMatchedAtoms(frame,entries,{tolerance=.04,periodic=false}={}) {
  if (!frame?.atoms || !isAngstrom(frame) || frame.atoms.length!==entries.length)
    throw Error('结果与当前结构的原子数或坐标单位不一致。');
  const solve=nearestImageSolver(frame.cell,periodic ? knownPeriodicAxes(frame) : [false,false,false]);
  for (const [i,entry] of entries.entries()) {
    const atom=frame.atoms[i];
    if (atom.element!==entry.element) throw Error('第 '+(i+1)+' 个原子的元素不一致，请核对原子顺序。');
    if ((solve(sub(atom.position,entry.position))?.length ?? Infinity)>tolerance)
      throw Error('第 '+(i+1)+' 个原子的坐标与结果不同，请核对原始结构或轨迹帧。');
  }
}

/** Maps result rows to current atom indices using an unambiguous one-to-one geometry match. */
export function matchResultAtoms(frame,entries,{periodic=false,tolerance=.04}={}) {
  if (!frame?.atoms || !isAngstrom(frame) || frame.atoms.length!==entries.length)
    throw Error('结果与当前结构的原子数或坐标单位不一致。');
  if (!finite(tolerance) || tolerance<=0) throw Error('坐标匹配容差无效。');
  const axes=periodic ? knownPeriodicAxes(frame) : [false,false,false];
  const count=entries.length,known=new Int32Array(count).fill(-1),used=new Set();
  const both=[...entries,...frame.atoms];
  const solve=nearestImageSolver(frame.cell,axes);
  let checks=0;
  for (const [i,j] of nearbyPairs(both,axes,frame.cell,tolerance*(1+1e-10))) {
    if (i>=count || j<count || entries[i].element && entries[i].element!==both[j].element) continue;
    if (++checks>1_000_000) throw Error('可匹配的结果原子过多，请检查坐标或重叠原子。');
    if ((solve(sub(both[i].position,both[j].position))?.length ?? Infinity)>tolerance) continue;
    const index=j-count;
    if (known[i]!==-1 || used.has(index)) throw Error('有重叠或过近的原子，结果无法唯一匹配到当前结构。');
    used.add(index);known[i]=index;
  }
  const missing=known.indexOf(-1);
  if (missing>=0) throw Error('结果第 '+(missing+1)+' 个原子的元素或坐标与当前结构不一致。');
  return known;
}

function taggedAtoms(text) {
  return [...text.matchAll(atomPair)].map(([,id,symbol])=>({index:Number(id)-1,element:elementStyle(symbol).symbol}));
}

export function readCriticalPoints(text,{summaryUnit='bohr'}={}) {
  const records=lines(text),nonempty=records.map(line=>line.trim()).filter(Boolean);
  const cpKinds=['NCP','BCP','RCP','CCP'];
  const cpCount=/^\d+$/.test(nonempty[0] ?? '') ? Number(nonempty[0]) : 0;
  if (cpCount) {
    if (cpCount!==nonempty.length-1) throw Error('CPs.txt 的临界点数与文件头不一致。');
    return nonempty.slice(1).map((line,i)=>{
      const [id,x,y,z,kind,...extra]=split(line).map(number);
      if (id!==i+1 || ![x,y,z].every(finite) || !Number.isInteger(kind) || !cpKinds[kind-1] || extra.length)
        throw Error('CPs.txt 第 '+(i+2)+' 行内容无效。');
      return {id,type:cpKinds[kind-1],position:[x*bohr,y*bohr,z*bohr]};
    });
  }
  // Multiwfn uses C/N/O/F as type markers in the special CPS residue.
  if (records.some(line=>/^HETATM/.test(line) && line.slice(17,20)==='CPS')) {
    const ids=new Set(),pdb=[];
    for (const line of records.filter(line=>/^(?:ATOM  |HETATM)/.test(line))) {
      const id=number(line.slice(6,11).trim()),kind=['C','N','O','F'].indexOf(line.slice(12,16).trim());
      const position=[30,38,46].map(i=>number(line.slice(i,i+8).trim()));
      if (line.slice(17,20)!=='CPS' || !cpKinds[kind] || !Number.isSafeInteger(id) || id<=0 ||
          !position.every(finite) || ids.has(id)) throw Error('CPs.pdb 的临界点编号、类型或坐标无效。');
      ids.add(id);pdb.push({id,type:cpKinds[kind],position});
    }
    return pdb;
  }
  const result=[],ids=new Set(),summaryPoints=new Map();
  let point,summaryScale,summaryRows;
  function add(entry) {
    if (!entry) return;
    if (!entry.position?.every(finite) || ids.has(entry.id)) throw Error('拓扑临界点坐标不完整或编号重复。');
    ids.add(entry.id);result.push(entry);
  }
  const properties=[
    [/^Density of all electrons:/i,'density'],[/^Laplacian of electron density:/i,'laplacian'],
    [/^Lagrangian kinetic energy G\(r\):/i,'G'],[/^Potential energy density V\(r\):/i,'V'],
    [/^Energy density E\(r\) or H\(r\):/i,'H'],[/^Ellipticity(?: of electron density)?\s*:/i,'ellipticity'],
    [/^Sign\(lambda2\)\*rho:/i,'signedDensity'],[/^Electron localization function \(ELF\):/i,'elf']
  ];
  for (const raw of records) {
    const line=raw.trim();
    const title=/^-+\s*CP\s+(\d+)\s*,\s*Type\s*\(\s*3\s*,\s*([+-]?[13])\s*\)/i.exec(line);
    if (title) {add(point);point={id:+title[1],type:cpTypes.get(+title[2])};continue;}
    if (point) {
      const pos=/^Position\s*\((Bohr|Angstrom)\)\s*:\s*(.+)$/i.exec(line);
      if (pos) {
        const scale=pos[1].toLowerCase()==='bohr' ? bohr : 1;
        const position=split(pos[2]).map(number);
        if (position.length!==3 || !position.every(finite)) throw Error('CP '+point.id+' 坐标无效。');
        point.position=position.map(value=>value*scale);
      }
      if (/^Connected atoms:/i.test(line)) point.connected=taggedAtoms(line);
      if (/^Corresponding (?:atom|nucleus)|^Nuc:/i.test(line)) point.nucleus=taggedAtoms(line)[0];
      for (const [pattern,key] of properties) if (pattern.test(line)) {
        const value=number(split(line.replace(pattern,'').trim())[0]);
        if (finite(value)) point[key]=value;
      }
    } else {
      if (/^Summary of found CPs/i.test(line)) {
        summaryRows=new Map();
        summaryScale=/Angstrom|Å/i.test(line) || !/\bBohr\b/i.test(line) && summaryUnit==='angstrom' ? 1 : bohr;
        continue;
      }
      if (/^Index\s+Coordinate\s+Type/i.test(line)) {
        if (!summaryRows) {summaryRows=summaryPoints;summaryScale=bohr;}
        continue;
      }
      if (!summaryRows) continue;
      const row=/^(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+\(\s*3\s*,\s*([+-]?[13])\s*\)(.*)$/.exec(line);
      if (row) {
        const [id,x,y,z,sign]=row.slice(1,6).map(number);
        summaryRows.set(id,{id,type:cpTypes.get(sign),position:[x,y,z].map(value=>value*summaryScale),nucleus:taggedAtoms(row[6])[0]});
      } else if (!/^Index\b/i.test(line) && summaryRows.size && summaryRows!==summaryPoints) {
        summaryPoints.clear();
        for (const entry of summaryRows) summaryPoints.set(...entry);
        summaryRows=undefined;
      } else if (line && !/^Index\b/i.test(line)) summaryRows=undefined;
    }
  }
  add(point);
  if (summaryRows && summaryRows!==summaryPoints && summaryRows.size) {
    summaryPoints.clear();
    for (const entry of summaryRows) summaryPoints.set(...entry);
  }
  if (!result.length) for (const entry of summaryPoints.values()) add(entry);
  if (!result.length) throw Error('未识别到 Multiwfn CPprop 属性块或带坐标的临界点摘要。');
  return result;
}

export function linkCriticalPointAtoms(frame,points,{confirmed=false,tolerance=.05}={}) {
  const nuclei=points.filter(point=>point.type==='NCP');
  const tagged=nuclei.filter(point=>point.nucleus);
  const map=new Map();
  for (const point of tagged) {
    const {index}=point.nucleus;
    if (!frame.atoms[index] || map.has(index)) throw Error('核临界点报告含越界或重复的原子编号。');
    map.set(index,point);
  }
  let targetIndices;
  const nucleusTargets=new Map();
  if (nuclei.length===frame.atoms.length) {
    const indices=matchResultAtoms(frame,nuclei.map(point=>({position:point.position,element:point.nucleus?.element})),{tolerance});
    nuclei.forEach((point,i)=>nucleusTargets.set(point.id,indices[i]));
    targetIndices=new Map(nuclei.flatMap((point,i)=>point.nucleus ? [[point.nucleus.index,indices[i]]] : []));
  } else {
    if (!confirmed) throw Error('核点不足以核对全体原子，请确认结构帧、顺序和坐标系。');
    for (const [index,point] of map) {
      const atom=frame.atoms[index];
      if (atom.element!==point.nucleus.element || Math.hypot(...sub(atom.position,point.position))>tolerance)
        throw Error('核临界点 '+point.id+' 与当前结构坐标或元素不符。');
      nucleusTargets.set(point.id,index);
    }
  }
  const linked=points.map(point=>{
    if (!point.connected?.length) return nucleusTargets.has(point.id) ? {...point,anchor:nucleusTargets.get(point.id)} : point;
    const connected=point.connected.map(atom=>{
      const index=targetIndices?.get(atom.index) ?? atom.index;
      if (frame.atoms[index]?.element!==atom.element) throw Error('拓扑报告的连接原子与当前结构编号或元素不符。');
      return {...atom,targetIndex:index};
    });
    return {...point,connected};
  });
  return {points:linked,matched:nuclei.length===frame.atoms.length,
    reordered:targetIndices && [...targetIndices].some(([index,target])=>index!==target)};
}

export function readTopologyPaths(text) {
  const positions=new Map(),edges=[],pairs=new Set();
  let previous;
  const connect=(from,to)=>{
    const key=Math.min(from,to)+','+Math.max(from,to);
    if (!pairs.has(key)) {edges.push([from,to]);pairs.add(key);}
  };
  for (const line of lines(text)) {
    if (/^(?:ATOM  |HETATM)/.test(line)) {
      const id=number(line.slice(6,11).trim());
      const point=[30,38,46].map(i=>number(line.slice(i,i+8).trim()));
      if (!Number.isSafeInteger(id) || id<=0 || positions.has(id) || !point.every(finite))
        throw Error('paths.pdb 的记录编号或坐标无效。');
      positions.set(id,point);
      const branch=line.slice(17,27).trim();
      if (/^PTH\b/.test(branch) && previous?.branch===branch && previous.id+1===id) connect(previous.id,id);
      previous={id,branch};
    } else if (line.startsWith('TER')) {
      previous=undefined;
    } else if (line.startsWith('CONECT')) {
      const ids=[];
      for (let at=6;at<line.length;at+=5) {
        const token=line.slice(at,at+5).trim();
        if (token) ids.push(number(token));
      }
      const [from,...neighbors]=ids;
      for (const to of neighbors) {
        if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from===to) continue;
        connect(from,to);
      }
    }
  }
  if (!positions.size) throw Error('未读到 paths.pdb 的采样点。');
  const stride=Math.max(1,Math.ceil(positions.size/16000));
  if (edges.some(([a,b])=>!positions.has(a) || !positions.has(b))) throw Error('paths.pdb 连接指向文件中不存在的编号。');
  return {points:[...positions.values()].filter((_,i)=>i%stride===0),
    edges:edges.length<=16000 ? edges.map(([a,b])=>[positions.get(a),positions.get(b)]) : [],count:positions.size,stride};
}

export function parseBondOrderPairs(text,atomCount,method='自选') {
  const blocks=[];
  let rows=[],nextMethod=method,caption;
  function flush() {if (rows.length) blocks.push({name:nextMethod,caption,rows});rows=[];caption=undefined;}
  for (const raw of lines(text)) {
    const line=raw.trim();
    if (/^Bond orders with absolute value/i.test(line)) {flush();caption=line;continue;}
    const named=/^(?:Total valences and free valences defined by|Method:)\s+(.+?)(?::|$)/i.exec(line);
    if (named) {nextMethod=named[1];flush();nextMethod=method;continue;}
    const match=/^#\s*\d+:\s*(\d+)\(\s*([a-z]{1,3})\s*\)\s+(\d+)\(\s*([a-z]{1,3})\s*\)\s+(\S+)\s*$/i.exec(line);
    if (!match) continue;
    const [a,b]=[+match[1]-1,+match[3]-1],value=number(match[5]);
    if (a<0 || b<0 || a===b || a>=atomCount || b>=atomCount || !finite(value))
      throw Error('键级列表有超出当前结构的原子编号或无效数值。');
    rows.push({a,b,first:elementStyle(match[2]).symbol,second:elementStyle(match[4]).symbol,value});
  }
  flush();
  return blocks;
}

export function parseBondOrderMatrix(text,atomCount,method='自选') {
  if (!Number.isSafeInteger(atomCount) || atomCount<2 || atomCount>1600)
    throw Error('矩阵导入支持含 2–1600 个原子的结构。');
  const blocks=[];
  let title,matrix,cols,filled;
  function flush() {
    if (!matrix || !filled) return;
    const rows=[];
    for (let i=0;i<atomCount;i++) for (let j=i+1;j<atomCount;j++) {
      const a=matrix[i*atomCount+j],b=matrix[j*atomCount+i];
      if (!finite(a) && !finite(b)) throw Error('键级矩阵不完整，请核对原子数与各分块。');
      if (finite(a) && finite(b) && Math.abs(a-b)>1e-5) throw Error('键级矩阵上下三角数值不一致。');
      const value=finite(a) ? a : b;
      if (value!==0) rows.push({a:i,b:j,value});
    }
    blocks.push({name:method,caption:title,rows});
  }
  for (const raw of lines(text)) {
    const line=raw.trim();
    if (!line) continue;
    if (/^(?:.*?\s)?Bond order matrix\b/i.test(line)) {
      flush();title=line;matrix=new Float64Array(atomCount**2).fill(NaN);filled=0;cols=undefined;continue;
    }
    if (!matrix) continue;
    const tokens=split(line);
    if ((!cols || tokens.length!==cols.length+1) && tokens.every(token=>/^\d+$/.test(token))) {
      cols=tokens.map(n=>+n-1);
      if (cols.some((i,j)=>i<0 || i>=atomCount || j>0 && i<=cols[j-1])) throw Error('键级矩阵的列编号与结构不符。');
      continue;
    }
    if (!cols || !/^\d+$/.test(tokens[0])) continue;
    const row=+tokens.shift()-1;
    if (row<0 || row>=atomCount || tokens.length>cols.length) throw Error('键级矩阵的行编号或分块不符。');
    for (const [i,token] of tokens.entries()) {
      const index=row*atomCount+cols[i];
      const value=number(token);
      if (!finite(value) || finite(matrix[index])) throw Error('键级矩阵包含无效或重复的单元。');
      matrix[index]=value;filled++;
    }
  }
  flush();
  if (!blocks.length) throw Error('未识别到 Multiwfn 键级列表或 bndmat.txt 分块矩阵。');
  return blocks;
}

export function weakGridRole(name) {
  const stem=name.split(/[/\\]/).at(-1).replace(/\.cub(?:e)?$/i,'').toLowerCase();
  if (/^(?:func1|sl2r|sign[_-]?lambda2[_-]?rho)$/.test(stem)) return 'sign';
  if (/^(?:func2|rdg)$/.test(stem)) return 'RDG';
  if (/^dg[_-]inter$/.test(stem)) return 'δg_inter';
  if (/^dg[_-]intra$/.test(stem)) return 'δg_intra';
  if (/^dg$/.test(stem)) return 'δg';
}

export function weakInteractionSurface(metric,sign,threshold,limit,{opacity=.6,resolution=44}={}) {
  if (metric.nFields!==1 || sign.nFields!==1 || !sameCubeGrid(metric,sign)) throw Error('弱相互作用的两个 CUBE 需使用同一原点和网格。');
  if (!finite(threshold) || threshold<=0 || !finite(limit) || limit<=0) throw Error('请选择正的等值面阈值和着色范围。');
  if (!finite(opacity) || opacity<0 || opacity>1) throw Error('等值面不透明度应在 0 到 1 之间。');
  const range=cubeRange(metric,0);
  if (range[0]<-1e-5) throw Error('等值面场包含明显负值，请核对 RDG 或 δg 与 sign(λ₂)ρ 是否选反。');
  const mesh=threshold>range[0] && threshold<=range[1] ? cubeSurface(metric,0,[{value:threshold}],{colorGrid:sign,resolution}) :
    {faces:[],stride:1};
  return {...mesh,range,faces:mesh.faces.map(face=>({...face,color:interactionColor(face.scalar,limit),opacity}))};
}

export function interactionColor(value,limit) {
  const fraction=Math.max(-1,Math.min(1,value/limit));
  const center=[61,194,112],end=fraction<0 ? [30,88,245] : [237,60,54];
  return '#'+end.map((rgb,i)=>Math.round(center[i]+Math.abs(fraction)*(rgb-center[i])).toString(16).padStart(2,'0')).join('');
}

export function interactionScatter(metric,sign,{maximum=2,limit=.075,n=70000}={}) {
  if (metric.nFields!==1 || sign.nFields!==1 || !sameCubeGrid(metric,sign)) throw Error('二维图要求同网格的两个单标量 CUBE。');
  if (![maximum,limit].every(value=>finite(value) && value>0) || !Number.isSafeInteger(n) || n<1)
    throw Error('请检查二维图的数值范围。');
  const rows=[];
  let observed=0;
  const inView=(x,y)=>Math.abs(x)<=limit && y>=0 && y<=maximum && (x!==0 || y!==0);
  for (let i=0;i<metric.values.length;i++) {
    const x=sign.values[i],y=metric.values[i];
    if (inView(x,y)) observed++;
  }
  const sample=Math.min(observed,n);
  let index=0,next=0;
  for (let i=0;i<metric.values.length;i++) {
    const x=sign.values[i],y=metric.values[i];
    if (!inView(x,y) || index++!==next) continue;
    rows.push({x,y});
    next=Math.floor(rows.length*observed/sample);
  }
  return {rows,observed,maximum,limit};
}
