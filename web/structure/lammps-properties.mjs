import {lammpsAtomGroup} from './lammps-columns.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {lammpsClock} from './lammps-timeline.mjs';

const vectors={force:{label:'力的大小',columns:['fx','fy','fz']},velocity:{label:'速率',columns:['vx','vy','vz']}};
const units={metal:{force:'eV/Å',velocity:'Å/ps',q:'e',mass:'g/mol'},
    real:{force:'kcal/(mol·Å)',velocity:'Å/fs',q:'e',mass:'g/mol'},
    lj:{force:'ε/σ',velocity:'σ/τ',q:'q*',mass:'m'}};
const maxCurves=24;
const maxValues=1_000_000;
const yieldTask=()=>new Promise(resolve=>setTimeout(resolve,0));
const increasing=values=>values.every((value,index)=>Number.isFinite(value) && (!index || value>values[index-1]));
const identity=atom=>[lammpsAtomGroup(atom,'type'),atom.element==='X' ? undefined : atom.element];

export function lammpsPropertyChoices(columns=[]) {
    return [
        ...Object.entries(vectors).filter(([,item])=>item.columns.every(name=>columns.includes(name)))
            .map(([key,item])=>[`vector:${key}`,item.label]),
        ...columns.map(name=>[`column:${name}`,name])
    ];
}

function property(key) {
    if (key?.startsWith('column:') && /^\S+$/.test(key.slice(7))) {
        const name=key.slice(7);
        const kind=Object.keys(vectors).find(kind=>vectors[kind].columns.includes(name)) ?? name;
        return {name,kind,columns:[name]};
    }
    if (key?.startsWith('vector:') && Object.hasOwn(vectors,key.slice(7))) {
        const kind=key.slice(7);
        return {name:`|${vectors[kind].columns.join(',')}|`,kind,columns:vectors[kind].columns};
    }
    throw Error('请选择 dump 中的原子属性。');
}

function makeSeries(keys, mode, total) {
    return (mode==='selection' ? ['selection'] : keys).map(key=>({key,
        values:new Float64Array(total).fill(NaN),valid:new Uint32Array(total),members:new Uint32Array(total)}));
}

function addValue(curve,row,value,statistic) {
    const n=++curve.valid[row];
    const previous=curve.values[row];
    if (statistic==='rms') {
        curve.values[row]=n===1 ? Math.abs(value) : Math.hypot(previous*Math.sqrt(1-1/n),value/Math.sqrt(n));
    } else if (n===1) curve.values[row]=value;
    else if (statistic==='min') curve.values[row]=Math.min(previous,value);
    else if (statistic==='max') curve.values[row]=Math.max(previous,value);
    else curve.values[row]=previous*(1-1/n)+value/n;
}

function timeAxis(values,style,source) {
    const clock=lammpsClock(style);
    if (!clock || !increasing(values)) return null;
    const origin=values[0];
    const x=values.map(value=>(value-origin)*clock.factor);
    return increasing(x) ? {x,xSource:source,xUnit:clock.unit,xOrigin:origin,xStyle:style} : null;
}

/** Samples a single restart segment. Only ID cohorts require persistent atom identity. */
export async function computeLammpsProperties(source,settings,{signal,progress}={}) {
    const {start,end,stride,mode,statistic='mean',timeBasis='auto',unit:unitInput=''}=settings;
    const keys=[...new Set(settings.keys?.map(String))];
    if (source.format!=='lammps-dump') throw Error('原子属性历史需要 LAMMPS dump 轨迹。');
    if (![start,end,stride].every(Number.isSafeInteger) || start<0 || end<start || end>=source.count || stride<1)
        throw Error('请选择有效的已索引帧范围和采样间隔。');
    const segments=await scanInput(signal,()=>source.getLammpsSegments?.());
    signal?.throwIfAborted();
    const segment=segments?.find(run=>run.start<=start && end<=run.end);
    if (!segment) throw Error('原子属性曲线一次计算一个 LAMMPS 轨迹段，请缩小帧范围。');
    if (!['atom','selection','type','molecule'].includes(mode) || !['mean','rms','min','max'].includes(statistic) ||
        !['auto','log','steps','frames'].includes(timeBasis)) throw Error('请选择有效的属性分组、统计量和横轴。');
    const byId=mode==='atom' || mode==='selection';
    if (!keys.length || keys.length>(mode==='selection' ? 100_000 : maxCurves) ||
        keys.some(key=>!/^\S+$/.test(key) || byId && !/^\d+$/.test(key)))
        throw Error('请填写有效的原子、类型或分子编号，每次最多 24 条曲线。');
    const total=Math.floor((end-start)/stride)+1;
    if (total*(mode==='selection' ? 1 : keys.length)>maxValues) throw Error('属性结果过大，请减少采样帧或曲线数量。');
    const series=makeSeries(keys,mode,total);
    const unit=unitInput.trim();
    if (unit.length>48 || /[\x00-\x1f\x7f]/.test(unit)) throw Error('属性单位须为一行，最多 48 个字符。');
    const {name,kind,columns}=property(settings.property);
    const steps=new Float64Array(total).fill(NaN), native=new Float64Array(total).fill(NaN), log=new Float64Array(total).fill(NaN);
    const cohorts=new Map(keys.map((key,i)=>[key,series[mode==='selection' ? 0 : i]]));
    const identities=new Map(),seenIds=byId && new Set();
    const selectedStatistic=mode==='atom' ? 'mean' : statistic;
    let logStyle,timeStyle,seenField=0,idFrames=0,identityConflicts=0,validValues=0;
    let yieldAt=performance.now()+25;
    for (let row=0;row<total;row++) {
        signal?.throwIfAborted();
        const frame=await scanInput(signal,()=>source.getFrame(start+row*stride,{dumpFields:columns}));
        signal?.throwIfAborted();
        if (!row) {
            timeStyle=frame.sourceUnits ?? frame.lammpsTimeUnits;
            logStyle=frame.lammpsLogUnits;
        }
        const hasField=columns.every(column=>frame.lammpsProperties?.includes(column));
        if (hasField) seenField++;
        if (Number.isSafeInteger(frame.step)) steps[row]=frame.step;
        if ((frame.sourceUnits ?? frame.lammpsTimeUnits)===timeStyle && Number.isFinite(frame.time)) native[row]=frame.time;
        if (frame.lammpsLogUnits===logStyle && Number.isFinite(frame.lammpsLogTime)) log[row]=frame.lammpsLogTime;
        if (frame.explicitIds) idFrames++;
        if (byId) seenIds.clear();
        if (!byId || frame.explicitIds) for (const atom of frame.atoms) {
            const key=byId ? String(atom.id) : lammpsAtomGroup(atom,mode);
            const curve=cohorts.get(key);
            if (!curve) continue;
            if (byId) {
                if (seenIds.has(key)) throw Error('第 '+(start+row*stride+1)+' 帧含有重复原子 ID（'+key+'）。');
                seenIds.add(key);
            }
            curve.members[row]++;
            if (byId) {
                const observed=identity(atom), previous=identities.get(key);
                if (previous?.some((value,i)=>value!==undefined && observed[i]!==undefined && value!==observed[i])) {
                    identityConflicts++;
                    continue;
                }
                identities.set(key,observed.map((value,i)=>value ?? previous?.[i]));
            }
            const values=atom.dumpValues;
            if (!hasField || values?.length!==columns.length || !values.every(Number.isFinite)) continue;
            const value=columns.length===1 ? values[0] : Math.hypot(...values);
            if (!Number.isFinite(value)) continue;
            addValue(curve,row,value,selectedStatistic);
            validValues++;
        }
        progress?.(row+1,total);
        if (performance.now()>=yieldAt) {await yieldTask();yieldAt=performance.now()+25;}
    }
    signal?.throwIfAborted();
    if (byId && !idFrames) throw Error('按原子跟踪需要 dump 的显式 id 列。可改按类型或分子分组。');
    if (!seenField) throw Error('该范围没有选中的属性列。请核对 ITEM: ATOMS 表头。');
    if (!validValues) throw Error('该范围和分组没有可用的数值。请核对编号、分子归属和输出列。');
    const elapsed=timeBasis==='log' ? timeAxis(log,logStyle,'log') : timeBasis==='auto' ? timeAxis(native,timeStyle,'dump') : null;
    if (timeBasis==='log' && !elapsed) throw Error('所选采样帧缺少完整且递增的已核对日志时间。');
    const frameAxis={x:Float64Array.from(steps,(_,row)=>start+row*stride+1),xSource:'frame'};
    const axis=elapsed ?? (timeBasis!=='frames' && increasing(steps) ? {x:steps.slice(),xSource:'step'} : frameAxis);
    const fileUnit=Object.hasOwn(units,timeStyle) && Object.hasOwn(units[timeStyle],kind) ? units[timeStyle][kind] : undefined;
    return {name,columns,mode,keys,statistic:selectedStatistic,start,end,stride,steps,...axis,
        unit:unit || fileUnit,unitSource:unit ? 'user' : fileUnit ? 'units-style' : 'raw',unitStyle:timeStyle,
        series,total,seenField,idFrames,identityConflicts};
}

export function lammpsPropertyData(result,selected) {
    const {name,columns,mode,keys,statistic,start,end,stride,steps,x,xSource,xUnit,xOrigin,xStyle,unit,unitSource,unitStyle,
        series,total,seenField,idFrames,identityConflicts}=result;
    const curves=series.filter(curve=>selected.has(curve.key));
    const rows=[`# LAMMPS dump per-atom property: ${name}; columns=${columns.join(' ')}`,
        `# frames=${start+1}-${end+1}; stride=${stride}; grouping=${mode}; statistic=${statistic}`,
        `# x_source=${xSource}; x_unit=${xUnit ?? 'none'}; value_unit=${unit ?? 'raw'}; value_unit_source=${unitSource}; units_style=${unitStyle ?? 'unknown'}`,
        `# sampled_frames=${total}; property_header_frames=${seenField}; explicit_id_frames=${idFrames}; identity_conflicts=${identityConflicts}`,
        '# NaN denotes unavailable values. n_members counts present atoms; n_valid counts values used in the statistic.'];
    if (xOrigin!==undefined) rows.push(`# elapsed_time_origin=${xOrigin}; origin_units_style=${xStyle}`);
    if (mode==='selection') rows.push(`# selection_atom_ids=${keys.join(' ')}`);
    const columnNames=curves.flatMap(({key})=>[`${mode}:${key}`,`${mode}:${key}:n_valid`,`${mode}:${key}:n_members`]);
    rows.push(['frame','step',xUnit ? `elapsed_time_${xUnit==='τ' ? 'tau' : xUnit}` : 'x',...columnNames].join('\t'));
    for (let row=0;row<total;row++) rows.push([start+row*stride+1,steps[row],x[row],
        ...curves.flatMap(curve=>[curve.values[row],curve.valid[row],curve.members[row]])].join('\t'));
    return rows.join('\n')+'\n';
}
