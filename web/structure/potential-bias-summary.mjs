import {appendUmbrellaSummary} from './potential-umbrella-summary.mjs';
import {biasUnits} from './potential-bias-units.mjs';
import {bounded,recorded,columnsOf} from './potential-summary-values.mjs';

const adaptive=new Set(['biasMeta','biasOpes','biasReference','biasLearned']);
const radial=new Set(['coordination','order','similarity','entropy','tica']);
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const components=v=>vector(v)?v.map(x=>Number(x.toPrecision(8))).join(' · '):null;

function coordinates(s,{tr,group,frame,measure,range}){
  if(!Array.isArray(s.cvs)||s.cvs.length<1||s.cvs.length>2)return;
  const names={
    band:tr('弹性带路径进度','Band progress'),
    distance:tr('两原子距离','Pair distance'),difference:tr('距离差 AB − AC','Distance AB − AC'),
    volume:tr('单原子体积','Volume per atom'),coordination:tr('平均平滑配位数','Mean smooth coordination'),
    order:tr('平均局部 q₄²','Mean local q₄²'),progress:tr('位点路径进度','Site path progress'),
    projection:tr('位点位移投影','Projected displacement'),similarity:tr('端点相似度','Endpoint similarity'),
    tica:tr('线性 tICA','Linear tICA'),entropy:tr('局部信息熵均值','Mean local information entropy')
  };
  const atoms=Array.isArray(frame?.atoms)?frame.atoms:[];
  const species=x=>x===''?tr('全部','All'):typeof x==='string'&&/^[A-Z][a-z]?$/.test(x)&&atoms.some(a=>a.element===x)?x:null;
  const inFrame=i=>bounded(i,0,atoms.length-1)!=null;
  for(const [i,cv] of s.cvs.entries()){
    if(typeof cv?.kind!=='string'||!Object.hasOwn(names,cv.kind))continue;
    const add=group(tr('集体变量 ','CV ')+(i+1)+' · '+names[cv.kind]);
    const {unit,stiffness}=biasUnits(cv.kind,tr);
    if(cv.kind==='distance'||cv.kind==='difference'){
      const ids=cv.indices,diff=cv.kind==='difference';
      if(Array.isArray(ids)&&ids.length===(diff?3:2)&&ids.every(inFrame)&&new Set(ids).size===ids.length)
        add(diff?tr('原子行号（A、B、C）','Atom rows (A, B, C)'):tr('原子行号（A、B）','Atom rows (A, B)'),ids.map(j=>j+1).join(' · '));
    }
    if(cv.kind==='progress'||cv.kind==='projection'){
      if(inFrame(cv.i))add(tr('移动原子行号','Moving atom row'),cv.i+1);
      if(cv.kind==='projection'&&vector(cv.direction)&&Math.abs(Math.hypot(...cv.direction)-1)<1e-8)
        add(tr('单位方向','Unit direction'),components(cv.direction));
      if(cv.kind==='progress'){
        add(tr('平滑宽度','Smoothing width'),measure(cv.width,'Å'));
        if(Array.isArray(cv.nodes)&&bounded(cv.nodes.length,2,64)&&cv.nodes.every(vector))
          add(tr('路径节点数','Path nodes'),cv.nodes.length);
      }
    }
    if(radial.has(cv.kind)){
      const center=species(cv.central),neighbor=species(cv.neighbor);
      if(center&&neighbor)add(tr('中心 → 邻居','Center → neighbor'),center+' → '+neighbor);
      if(cv.outer>cv.inner&&Number.isFinite(cv.outer))
        add(tr('满权重 → 截止','Full weight → cutoff'),range(cv.inner,cv.outer,'Å'));
      if(cv.kind==='similarity')add(tr('参考端点','Reference endpoint'),i===0?tr('首帧','First frame'):tr('末帧','Last frame'));
      if(cv.kind==='similarity'||cv.kind==='entropy')
        add(tr('描述符核宽度','Descriptor bandwidth'),measure(cv.bandwidth));
    }
    if(s.mode==='biasUmbrella'||s.mode==='biasBand'){
      if(cv.kind==='band')add(tr('平滑宽度','Smoothing width'),measure(cv.width,'Å'));
      const first=i?s.first2:s.first,last=i?s.last2:s.last,spring=i?s.spring2:s.spring;
      if(Number.isFinite(first)&&Number.isFinite(last))
        add(tr('窗口中心','Window centers'),[first,last].map(x=>Number(x.toPrecision(10))).join(' → ')+(unit?' '+unit:''));
      if(spring>0)add(tr('弹簧刚度','Spring constant'),measure(spring,stiffness));
      continue;
    }
    if(Array.isArray(s.sigma)&&s.sigma.length===s.cvs.length&&s.sigma[i]>0)
      add(tr('核宽度','Kernel width'),measure(s.sigma[i],unit));
    // Walls act on the first coordinate only. A distance and a volume CV
    // cannot share the same numerical stiffness unit.
    if(!i&&s.walls===true&&Number.isFinite(s.lower)&&Number.isFinite(s.upper)&&s.upper>s.lower){
      add(tr('墙区间','Wall interval'),(s.lower+' → '+s.upper)+(unit?' '+unit:''));
      add(tr('墙刚度','Wall stiffness'),measure(s.wallK,stiffness));
    }
  }
}

function history(s,{group,tr,steps,packet}){
  const add=group(tr('偏置历史','Bias history'));
  add(tr('本段步数','Steps in this run'),steps(s.steps));
  add(tr('舍弃至累计步号','Discard through step'),bounded(s.burn,0,9999));
  add(tr('每轴分箱数','Bins per axis'),bounded(s.bins,4,80));
  const support=packet?.tables?.bias_support;
  if(!support)return;
  const [samples,total]=columnsOf(support,['samples','kernels_total']);
  const rows=Array.isArray(packet.rows)?packet.rows:[],start=rows[0]?.step,end=rows.at(-1)?.step;
  const kernels=packet.tables[s.mode==='biasOpes'?'opes_kernels':'hills'];
  const stepIndex=Array.isArray(kernels?.columns)?kernels.columns.indexOf('step'):-1;
  // A restart stores the connector at index 0 and the entire deposition
  // history. Only subsequent steps above the absolute burn cutoff count.
  if(bounded(start,0)==null||!bounded(end)||!bounded(s.steps,1,10000)||
      s.steps!==end-start||rows.length!==s.steps+1||s.startStep!=null&&start!==s.startStep||
      !rows.every((row,i)=>row?.step===start+i)||bounded(s.burn,0,9999)==null||
      !bounded(s.pace,1,10000)||samples!==end-Math.max(start,s.burn)||!bounded(samples)||
      total!==Math.floor(end/s.pace)||!Array.isArray(kernels?.rows)||kernels.rows.length!==total||
      stepIndex<0||!kernels.rows.every((row,i)=>row?.[stepIndex]===(i+1)*s.pace)){
    add(tr('历史数据','History data'),tr('记录不一致','Inconsistent record'));
    return;
  }
  add(tr('累计步号','Step range'),start+' → '+end);
  add(tr('参与统计的样本','Samples used'),samples);
  add(tr('累计沉积数','Deposits in history'),total);
  if(start>0)add(tr('本段新增沉积','New deposits'),total-Math.floor(start/s.pace));
}

function deposition(s,{group,tr,measure,steps}){
  const opes=s.mode==='biasOpes',bias=group(tr('偏置','Bias'));
  const methods=opes?{opes:'OPES',explore:'OPES Explore'}:{wt:'WT-MetaD',meta:'MetaD'};
  if(typeof s.method==='string'&&Object.hasOwn(methods,s.method)){
    bias(tr('方法','Method'),methods[s.method]);
    if(opes)bias(tr('目标能垒尺度','Barrier scale'),measure(s.barrier,'eV'));
    else bias(tr('初始高斯高度','Initial hill height'),measure(s.height,'eV'));
    if(s.method!=='meta')bias(tr('偏置因子','Bias factor'),measure(s.gamma));
  }
  bias(tr('沉积间隔','Deposit interval'),steps(s.pace));
}
export function appendBiasSummary(s,context){
  const umbrella=s.mode==='biasUmbrella'||s.mode==='biasBand';
  if(!umbrella&&!adaptive.has(s.mode))return;
  const {group,tr,measure,steps}=context;
  if(!umbrella)deposition(s,context);
  coordinates(s,context);
  const md=group(tr('采样动力学','Sampling dynamics'));
  const fixed=s.mode==='biasLearned'||s.mode==='biasBand',npt=s.ensemble==='npt'&&!fixed;
  md(tr('系综','Ensemble'),npt?'NPT':s.ensemble==='nvt'||fixed&&s.tauFs>0?'NVT':null);
  md(tr('目标温度','Target temperature'),measure(s.temperature,'K'));
  md(tr('时间步长','Time step'),measure(s.dt,'fs'));
  md(tr('Langevin 耦合时间','Langevin time'),measure(s.tauFs,'fs'));
  if(bounded(s.startStep))md(tr('随机状态','Random state'),tr('继承上一段','Continued from previous run'));
  else md(tr('随机种子','Random seed'),bounded(s.seed,0,0xffffffff));
  if(npt){
    md(tr('目标压力','Target pressure'),measure(s.pressureGPa,'GPa'));
    md(tr('体积试探间隔','Volume trial stride'),steps(s.interval));
    md(tr('初始体积试探半宽','Trial half-width'),measure(s.volumePercent,'%'));
    md(tr('试探半宽（绝对值）','Trial half-width (absolute)'),recorded(s.volumeWidth,'Å³'));
  }
  if(umbrella)appendUmbrellaSummary(s,context);
  else history(s,context);
}
