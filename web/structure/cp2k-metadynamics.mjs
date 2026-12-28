import {hartreeEv} from './cp2k-neb.mjs';
const real=value=>value?.trim() ? Number(value.replace(/[dD]/,'e')) : NaN;
const finite=Number.isFinite;

function table(text,width,columns,allowPartialTail=true) {
  const rows=[];
  const lines=text.split(/\r\n|\r|\n/);
  for (const [index,raw] of lines.entries()) {
    const line=raw.trim();
    if (!line || line.startsWith('#')) continue;
    const data=line.split(/\s+/).map(real);
    if (data.length!==width || !data.every(finite)) {
      if (allowPartialTail && index===lines.length-1) break;
      throw Error('第 '+(index+1)+' 行的列数或数值不符，应有 '+width+' 列。请核对输出类型和 CV 个数。');
    }
    if (rows.length>=500000) throw Error('记录超过 50 万行，请先选取所需时间区间。');
    rows.push(columns(data));
  }
  if (!rows.length) throw Error('文件没有完整可读的数据行。');
  return rows;
}

export function parseColvar(text,{mode,count,clock='fs'}={}) {
  const header=/^#!\s*FIELDS\s+(.+)$/m.exec(text)?.[1].trim().split(/\s+/);
  const scale=clock==='ps' ? 1000 : 1;
  let names,rows;
  if (mode==='plumed') {
    if (!header || header[0].toLowerCase()!=='time' || header.length<2 || new Set(header).size!==header.length)
      throw Error('PLUMED COLVAR 需要以 time 为首列的唯一 FIELDS 列名。');
    if ([...text.matchAll(/^#!\s*FIELDS\s+(.+)$/gm)].some(match=>match[1].trim().split(/\s+/).join(' ')!==header.join(' ')))
      throw Error('文件中途更改了 PLUMED 列定义，请分段读取。');
    names=header.slice(1);
    rows=table(text,header.length,([time,...values])=>({time:time*scale,values}));
  } else {
    if (header) throw Error('该文件带 PLUMED FIELDS，请选择 PLUMED 并确认时间单位。');
    if (!Number.isSafeInteger(count) || count<1 || count>12) throw Error('请输入 1–12 个 CV。');
    const extended=mode==='cp2k-extended',offset=extended ? count : 0;
    names=Array.from({length:count},(_,i)=>'CV '+(i+1));
    if (extended) names.push(...names.map(name=>name+' 扩展变量'));
    rows=table(text,1+(extended ? 6*count+4 : 3*count+2),([time,...values])=>
      ({time,values:values.slice(offset,offset+count).concat(values.slice(0,offset))}));
  }
  for (let i=1;i<rows.length;i++) if (rows[i].time<=rows[i-1].time) rows[i].breakBefore=true;
  return {names,rows};
}

export function parseCp2kHills(text,dimensions) {
  if (![1,2].includes(dimensions)) throw Error('第一版支持 1 或 2 个集体变量的原生 CP2K HILLS。');
  if (/^#!\s*FIELDS/m.test(text)) throw Error('该文件是 PLUMED HILLS，需使用相应的 PLUMED 重建流程。');
  const rows=table(text,2+2*dimensions,([time,...fields])=>({time,center:fields.slice(0,dimensions),
    width:fields.slice(dimensions,dimensions*2),height:fields.at(-1)}),false);
  if (rows.some((row,i)=>row.height<=0 || row.width.some(width=>width<0) || i && row.time<=rows[i-1].time))
    throw Error('HILLS 含重复或回卷时间、非法宽度或高度。请使用同一连续单 walker 的完整历史。');
  return rows;
}

const spanOf=(values)=>{
  let min=Infinity,max=-Infinity;
  for (const value of values) {min=Math.min(min,value);max=Math.max(max,value);}
  if (min===max) {const delta=Math.max(Math.abs(min)*.02,.02);min-=delta;max+=delta;}
  return [min,max];
};

export function cvHistogram(rows,x,y,bins=45) {
  const xr=spanOf(rows.map(row=>row.values[x])),yr=spanOf(rows.map(row=>row.values[y]));
  const values=new Uint32Array(bins*bins);
  const locate=(x,[min,max])=>Math.min(bins-1,Math.max(0,Math.floor((x-min)/(max-min)*bins)));
  for (const row of rows) values[locate(row.values[y],yr)*bins+locate(row.values[x],xr)]++;
  return {xr,yr,bins,values,quantity:'样本计数'};
}

// CP2K src/metadynamics.F (add_hill_single and dfunc) writes WT hills on
// the free-energy scale. The ratio converts the *bias* to that scale.
function biasToFesRatio({mode,temperature,deltaTemperature,wtGamma}) {
  if (mode==='standard') return 1;
  if (mode==='well-tempered') {
    if (wtGamma!==undefined) {
      if (deltaTemperature===undefined && finite(wtGamma) && wtGamma>1) {
        const ratio=1+1/(wtGamma-1);
        if (finite(ratio)) return ratio;
      }
      throw Error('WTGAMMA 须大于 1，且不能同时指定 DELTA_T。');
    }
    if (finite(temperature) && temperature>0 && finite(deltaTemperature) && deltaTemperature>0) {
      const ratio=1+temperature/deltaTemperature;
      if (finite(ratio)) return ratio;
    }
  }
  throw Error('请核对方法、体系温度和偏置温升。');
}

export function reconstructCp2kFes(hills,settings={}) {
  const {periods=[],counts=80,ranges}=settings;
  const dimensions=hills[0]?.center.length;
  if (![1,2].includes(dimensions) || !Number.isSafeInteger(counts) || counts<5 || counts>200 ||
      periods.some(period=>!finite(period) || period<0)) throw Error('自由能采样范围、维度或周期无效。');
  const factor=biasToFesRatio(settings);
  const range=Array.from({length:dimensions},(_,axis)=>{
    if (ranges?.[axis]) return ranges[axis];
    const [lo,hi]=spanOf(hills.map(row=>row.center[axis]));
    if (periods[axis]>0) return [-periods[axis]/2,periods[axis]/2];
    return [lo,hi];
  });
  if (range.some(bounds=>!bounds.every(finite) || bounds[1]<=bounds[0])) throw Error('CV 范围无效。');
  const size=dimensions===1 ? counts : counts*counts;
  if (size*hills.length>20_000_000) throw Error('重建计算量过大，请降低网格分辨率或缩小数据量。');
  const rows=[],values=new Float64Array(size);
  let minimum=Infinity,earlierMinimum=Infinity;
  const splits=Math.ceil(hills.length/2);
  for (let point=0;point<size;point++) {
    const n=[point%counts,Math.floor(point/counts)];
    const coords=range.map(([lo,hi],axis)=>lo+(hi-lo)*n[axis]/(counts-1));
    let hillSum=0,earlySum=0,support=0;
    for (const [index,hill] of hills.entries()) {
      let exponent=0;
      for (let axis=0;axis<dimensions;axis++) {
        const width=hill.width[axis],period=periods[axis];
        if (!width) continue;
        let distance=coords[axis]-hill.center[axis];
        if (period>0) distance-=period*Math.round(distance/period);
        exponent+=(distance/width)**2;
      }
      const energy=hill.height*hartreeEv*Math.exp(-.5*exponent);
      hillSum+=energy;if (index<splits) earlySum+=energy;
      if (exponent<=4) support++;
    }
    if (!finite(hillSum)) throw Error('高斯累加超出数值范围，请核对 HILLS 与周期。');
    const fes=-hillSum,early=-earlySum,bias=hillSum/factor;
    minimum=Math.min(minimum,fes);earlierMinimum=Math.min(earlierMinimum,early);
    rows.push({coords,fes,early,bias,hillSum,support});
  }
  let compared=0,sum=0;
  for (const [index,row] of rows.entries()) {
    row.fes-=minimum;row.early-=earlierMinimum;values[index]=row.fes;
    if (row.support>=2) {sum+=(row.fes-row.early)**2;compared++;}
  }
  return {rows,values,xr:range[0],yr:range[1],bins:counts,quantity:'相对自由能（eV）',factor,biasToFes:factor,
    nHills:hills.length,compared,rms:compared ? Math.sqrt(sum/compared) : undefined};
}

export function matchColvarFrame(runs,time,tolerance=.000501) {
  const candidates=runs.flatMap(run=>run.rows).filter(row=>Number.isSafeInteger(row.trajectoryIndex) &&
    finite(row.time) && Math.abs(row.time-time)<=tolerance);
  if (candidates.length!==1) throw Error(candidates.length ? '轨迹有多个相同时间的帧，请按运行段拆分后再核对。' :
    '坐标文件没有写出这个时间点，当前样本无法关联到帧。');
  return candidates[0];
}
