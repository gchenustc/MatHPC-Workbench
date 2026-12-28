import {createDistanceKernel,motionBatch,tryDistanceKernel} from './trajectory-kernel.mjs';
import {knownPeriodicAxes, nearestImageSolver, sub} from './visual/bonds.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {makeLagAccumulator} from './msd-fft.mjs';
import {lammpsClock} from './lammps-timeline.mjs';
import {continuityPlan,indexExplicitAtoms} from './trajectory-continuity.mjs';
import {clockInterval,scaledTime} from './trajectory-clock.mjs';
import {lammpsAtomGroup} from './lammps-columns.mjs';

export const MSD_DIRECTIONS = Object.freeze({total:'总 MSD', x:'X', y:'Y', z:'Z'});
const PAUSE = () => new Promise(resolve => setTimeout(resolve, 0));
const vector = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const imageCoordinates = frame => ['unwrapped','image'].includes(frame.coordinateKind);

function periodicAxes(frame) {
    if (frame.cell && (frame.pbcKnown || frame.lammps) && ![0,1,2].every(i => frame.pbcKnown?.[i] === true)) {
        throw new Error('请先在 LAMMPS 补充信息中确认周期边界，或选择已解缠坐标。');
    }
    return knownPeriodicAxes(frame);
}

function sameCell(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 3 || b.length !== 3 || !a.every(vector) || !b.every(vector)) return false;
    const scale = Math.max(...a.flat().map(Math.abs), ...b.flat().map(Math.abs));
    return a.every((row,i) => row.every((v,j) => Math.abs(v-b[i][j]) <= 1e-10*scale));
}

function channelsFor(frame, settings, length, drift) {
    const requestedElements = new Map(settings.elements.map(e => [e.toLowerCase(),e]));
    const requestedIds = new Set(settings.ids.map(String));
    const requestedTypes = new Set(settings.types?.map(String));
    const requestedMolecules = new Set(settings.molecules?.map(String));
    const checkType=requestedTypes.size>0 || settings.groups.includes('type');
    const checkMolecule=requestedMolecules.size>0 || settings.groups.includes('molecule');
    const groups = new Map(), tracked = [];
    const add = (key,label) => {
        if (!groups.has(key)) groups.set(key,{key,label,count:0,channels:[]});
        const group = groups.get(key);
        group.count++;
        return group;
    };
    for (const [index,atom] of frame.atoms.entries()) {
        const label = atom.element || 'X', id = String(atom.id);
        const type=checkType ? lammpsAtomGroup(atom,'type') : undefined;
        const molecule=checkMolecule ? lammpsAtomGroup(atom,'molecule') : undefined;
        const chosen = (!requestedElements.size || requestedElements.has(label.toLowerCase())) &&
            (!requestedIds.size || requestedIds.has(id)) && (!requestedTypes.size || requestedTypes.has(type)) &&
            (!requestedMolecules.size || requestedMolecules.has(molecule));
        const memberOf = [];
        if (chosen) {
            if (settings.groups.includes('all')) memberOf.push(add('all','全部选中原子'));
            if (settings.groups.includes('element')) memberOf.push(add('element:'+label,label));
            if (settings.groups.includes('atom')) memberOf.push(add('atom:'+id,`${label} #${id}`));
            if (type!==undefined && settings.groups.includes('type')) memberOf.push(add('type:'+type,'类型 '+type));
            if (molecule!==undefined && settings.groups.includes('molecule')) memberOf.push(add('molecule:'+molecule,'分子 '+molecule));
        }
        if (memberOf.length || drift !== 'none') tracked.push({index,id,element:label,type,molecule,
            checkType:checkType && memberOf.length>0,checkMolecule:checkMolecule && memberOf.length>0,groups:memberOf});
    }
    const members=tracked.filter(atom=>atom.groups.length);
    const elementCounts = new Map();
    for (const atom of members) elementCounts.set(atom.element,(elementCounts.get(atom.element) ?? 0)+1);
    for (const label of elementCounts.keys()) requestedElements.delete(label.toLowerCase());
    if (requestedElements.size) {
        throw new Error('MSD 筛选中未匹配的元素 · '+[...requestedElements.values()].join(', '));
    }
    if (!groups.size || [[requestedIds,'id'],[requestedTypes,'type'],[requestedMolecules,'molecule']].some(([requested,field])=>
        requested.size && new Set(members.map(atom=>atom[field])).size<requested.size))
        throw new Error('选定范围内没有匹配原子，或部分原子 ID、类型、分子与筛选条件不匹配。');
    if (groups.size * settings.directions.length > 64 || groups.size * settings.directions.length * length > 1_000_000) {
        throw new RangeError('MSD 数据过多，请缩小帧范围、选择更少的原子或方向。');
    }
    const selection = {atoms:members.length,elements:[...elementCounts],ids:[...requestedIds],
        types:[...requestedTypes],molecules:[...requestedMolecules]};
    // Keep the actual population of each exported group, independent of which
    // other groups are selected and whether unselected atoms correct drift.
    for (const group of groups.values()) group.elements = new Map();
    for (const {element,groups:membership} of members) for (const group of membership) {
        group.elements.set(element,(group.elements.get(element) ?? 0)+1);
    }
    const channels = [];
    for (const group of groups.values()) for (const direction of settings.directions) {
        const channel = {key:`${group.key}:${direction}`,label:`${group.label} · ${MSD_DIRECTIONS[direction]}`,direction,
            atoms:group.count,elements:[...group.elements],values:new Float64Array(length)};
        group.channels.push(channel);
        channels.push(channel);
    }
    return {tracked,groups,channels,selection,selectedAtoms:members};
}

/** MSD relative to one reference frame, accumulated in Cartesian laboratory coordinates. */
export async function computeMsd(source, settings, {signal, progress, loadKernel=createDistanceKernel} = {}) {
    const {start,end,dt,stepsPerFrame} = settings;
    const drift = settings.drift ?? 'none';
    const averageOrigins = settings.averageOrigins === true;
    const length = end-start+1;
    if (![start,end].every(Number.isInteger) || start < 0 || length < 2 || end >= source.count) {
        throw new RangeError('请选择至少两个已索引的连续帧。');
    }
    if (!Number.isSafeInteger(stepsPerFrame) || stepsPerFrame < 1) {
        throw new RangeError('时间步长须为正数，每帧间隔须为正整数。');
    }
    if (!['auto','raw','mic'].includes(settings.coordinates) || !['auto','steps','frames','log'].includes(settings.timeBasis) ||
        !['none','mean','mass'].includes(drift) ||
        !settings.groups.length || !settings.groups.every(key => ['all','element','atom','type','molecule'].includes(key)) ||
        !settings.directions.length || !settings.directions.every(key => Object.hasOwn(MSD_DIRECTIONS,key))) {
        throw new Error('请至少选择一种 MSD 分组和方向。');
    }
    signal?.throwIfAborted();
    const reference = await scanInput(signal,()=>source.getFrame(start));
    signal?.throwIfAborted();
    const lammps = reference.lammps === true || source.format === 'lammps-dump';
    if (!lammps && (settings.types?.length || settings.molecules?.length || settings.groups.some(key=>['type','molecule'].includes(key))))
        throw new Error('类型和分子分组需要带对应原子属性的 LAMMPS 轨迹。');
    const segments=lammps ? await scanInput(signal,()=>source.getLammpsSegments?.()) : undefined;
    signal?.throwIfAborted();
    if (segments && !segments.some(run=>run.start<=start && end<=run.end)) {
        throw new Error('请选择同一 LAMMPS 轨迹段内的帧。续算前后的位移分别计算。');
    }
    const continuity=continuityPlan({start,end,segments});
    const firstStamp=continuity.requireContinuous(reference,start);
    const auto = settings.timeBasis==='auto', logOnly=settings.timeBasis==='log';
    // Pick a single clock for the selected interval. A frame without a
    // timestamp is a hole, even if the parser can supply its step number.
    const autoFs=auto && !lammps;
    const fileClock=autoFs && Number.isFinite(firstStamp.fs)
        ? {origin:firstStamp.origin,startFs:firstStamp.fs} : null;
    const nativeTime=lammps && auto && Number.isFinite(reference.time);
    const useLog=(logOnly || lammps && auto && !nativeTime) && Number.isFinite(reference.lammpsLogTime);
    if (logOnly && !useLog) throw new Error('所选起始帧没有已核对的日志时间。');
    const timeStyle=nativeTime ? reference.sourceUnits ?? reference.lammpsTimeUnits ?? settings.lammpsTimeStyle : useLog ? reference.lammpsLogUnits : undefined;
    const clock=nativeTime || useLog ? lammpsClock(timeStyle) : null;
    if ((nativeTime || useLog) && !clock) throw new Error('请先确认 LAMMPS 时间的单位制。');
    const manual=!clock && !fileClock;
    if (manual && (!Number.isFinite(dt) || dt <= 0 || lammps && settings.defaultDt)) {
        throw new Error(lammps ? '轨迹缺少已核对的时间。若确认步长恒定，请填写实际步长。' : '时间步长须为正数。');
    }
    const withSteps=manual && settings.timeBasis!=='frames' && Number.isSafeInteger(reference.step);
    if (settings.timeBasis==='steps' && !withSteps) throw new Error('所选起始帧没有可靠步号。');
    const timeOf=frame=>nativeTime ? frame.time : frame.lammpsLogTime;
    const timeOrigin=clock ? timeOf(reference) : null;
    const timeUnit=clock?.unit ?? 'fs';
    const timeSource=fileClock ? fileClock.origin.toLowerCase() : nativeTime ? 'dump' : useLog ? 'log' : withSteps ? 'step' : 'frames';
    const hasIds = reference.explicitIds === true;
    if (!hasIds && source.format !== 'xdatcar' && !settings.assumeOrder) {
        throw new Error('轨迹缺少显式原子 ID。若确认各帧的原子顺序一致，请勾选后再计算。');
    }
    if (hasIds) indexExplicitAtoms(reference,start+1);
    const {tracked,groups,channels,selection,selectedAtoms} = channelsFor(reference,settings,length,drift);
    if (averageOrigins && (length*selectedAtoms.length > 9_000_000 ||
        length*selectedAtoms.length*Math.ceil(Math.log2(2*length)) > 150_000_000))
        throw new Error('多时间起点计算量较大，请缩短帧范围或减少选中的原子。');
    if (averageOrigins) for (const atom of selectedAtoms) atom.history = new Float64Array(length*3);
    const positions = settings.coordinates === 'raw' ? 'raw'
        : settings.coordinates === 'auto' && imageCoordinates(reference) ? 'unwrapped' : 'mic';
    const axes = positions === 'mic' ? periodicAxes(reference) : [];
    const periodic = axes.some(Boolean);
    const nearest = periodic ? nearestImageSolver(reference.cell,axes) : null;
    const steps=tracked.length*(length-1);
    const useImages=nearest && tracked.length>=64 && steps>=512;
    const kernel=useImages && loadKernel ? await tryDistanceKernel(loadKernel,signal) : null;
    const batch=useImages ? motionBatch(kernel,reference.cell,axes) : null;
    const times = new Float64Array(length);
    const coord = (atom,frame) => {
        const point = positions === 'unwrapped' && frame.coordinateKind === 'image' ? atom.unwrappedPosition : atom.position;
        if (!vector(point)) throw new Error('帧中缺少可用的原子坐标。');
        return point;
    };
    let maxWeight = 0;
    for (const atom of tracked) {
        const sourceAtom = reference.atoms[atom.index];
        atom.previous = atom.initial = coord(sourceAtom,reference);
        atom.displacement = [0,0,0];
        atom.weight = drift === 'mass' ? sourceAtom.mass ?? atomicWeight.get(atom.element) : 1;
        if (!Number.isFinite(atom.weight) || atom.weight <= 0)
            throw new Error(`原子 ${atom.id} 缺少有效质量。可明确提供质量，或改用等权整体位移修正。`);
        maxWeight = Math.max(maxWeight,atom.weight);
    }
    const total = tracked.reduce((sum,atom) => sum+atom.weight/maxWeight,0);
    const work = averageOrigins ? length+selectedAtoms.length : length;
    progress?.(1,work);
    let lastStep = reference.step;
    let yieldAt = performance.now()+25;
    for (let row=1; row<length; row++) {
        signal?.throwIfAborted();
        const frame = await scanInput(signal,()=>source.getFrame(start+row));
        signal?.throwIfAborted();
        const number = start+row+1;
        const stamp=continuity.requireContinuous(frame,start+row);
        if (frame.units !== reference.units || (frame.units !== 'angstrom' && frame.sourceUnits !== reference.sourceUnits)) {
            throw new Error(`第 ${number} 帧的长度单位发生变化。`);
        }
        if (frame.atoms.length !== reference.atoms.length || (frame.explicitIds === true) !== hasIds) {
            throw new Error(`第 ${number} 帧的原子数量或 ID 信息发生变化。`);
        }
        if (positions === 'unwrapped' && !imageCoordinates(frame)) throw new Error(`第 ${number} 帧缺少解缠坐标或镜像标志。`);
        if (positions === 'mic' && (periodicAxes(frame).some((value,i) => value !== axes[i]) ||
            periodic && !sameCell(reference.cell,frame.cell))) {
            throw new Error(`第 ${number} 帧的周期边界或晶胞发生变化。变胞轨迹请使用解缠坐标或同时输出 ix/iy/iz。`);
        }
        if (autoFs && !fileClock && Number.isFinite(stamp.fs))
            throw new Error('第 '+(start+1)+' 帧缺少记录时间。请调整起始帧，或按步号或帧间隔计时。');
        if (fileClock) {
            if (!Number.isFinite(stamp.fs) || stamp.origin!==fileClock.origin)
                throw new Error('第 '+number+' 帧缺少同一来源的记录时间。请分段计算，或按步号或帧间隔计时。');
            times[row]=clockInterval(fileClock.startFs,stamp.fs);
        } else if (clock) {
            const units=nativeTime ? frame.sourceUnits ?? frame.lammpsTimeUnits ?? settings.lammpsTimeStyle : frame.lammpsLogUnits;
            const value=timeOf(frame);
            if (units!==timeStyle || !Number.isFinite(value)) throw new Error(`第 ${number} 帧缺少同一单位制下已核对的时间。`);
            times[row]=scaledTime(clockInterval(timeOrigin,value),clock.factor);
        } else if (withSteps) {
            if (!Number.isSafeInteger(frame.step) || frame.step <= lastStep) {
                throw new Error(`第 ${number} 帧缺少递增的步号。若各帧间隔相同，可改用“按帧间隔”。`);
            }
            times[row] = (frame.step - reference.step)*dt;
            lastStep = frame.step;
        } else times[row] = row*stepsPerFrame*dt;
        if (!Number.isFinite(times[row]) || times[row] <= times[row-1]) throw new Error('时间未严格递增或超过可表示范围。');
        const byId = hasIds ? indexExplicitAtoms(frame,number) : null;
        for (const group of groups.values()) group.sum = [0,0,0];
        const translation = [0,0,0];
        const lookup=atom=>hasIds ? byId.get(atom.id) : frame.atoms[atom.index];
        let first=0,next=0;
        for (let i=0; i<tracked.length; i++) {
            const atom=tracked[i],current=lookup(atom);
            if (!current || (current.element || 'X') !== atom.element) throw new Error(`第 ${number} 帧的原子 ${atom.id} 缺失或元素改变。`);
            if (atom.checkType && lammpsAtomGroup(current,'type')!==atom.type ||
                atom.checkMolecule && lammpsAtomGroup(current,'molecule')!==atom.molecule)
                throw new Error(`第 ${number} 帧的原子 ${atom.id} 类型或分子归属变化。请选择归属稳定的帧范围。`);
            if (drift === 'mass' && current.mass != null && current.mass !== atom.weight)
                throw new Error(`第 ${number} 帧的原子 ${atom.id} 质量发生变化。`);
            const point = coord(current,frame);
            if (nearest) {
                if (batch && i===next) {
                    signal?.throwIfAborted();
                    first=i;
                    next=Math.min(tracked.length,first+batch.capacity);
                    batch.prepare(tracked,lookup,first,next);
                }
                const delta=sub(point,atom.previous);
                const step=batch?.step(delta,i-first) ?? nearest(delta)?.delta;
                if (!step) throw new Error(`第 ${number} 帧无法可靠确定原子 ${atom.id} 的最小镜像。`);
                for (let k=0;k<3;k++) atom.displacement[k]+=step[k];
                atom.previous = point;
            } else atom.displacement = sub(point,atom.initial);
            if (drift !== 'none') {
                const fraction = atom.weight/maxWeight/total;
                for (let i=0;i<3;i++) translation[i] += atom.displacement[i]*fraction;
            }
        }
        for (const atom of tracked) {
            if (!atom.groups.length) continue;
            const corrected = atom.displacement.map((d,i) => d-translation[i]);
            if (averageOrigins) atom.history.set(corrected,row*3);
            const squared = corrected.map(d => d*d);
            if (!squared.every(Number.isFinite)) throw new Error('计算位移平方时溢出。');
            for (const group of atom.groups) for (let i=0;i<3;i++) group.sum[i] += squared[i]/group.count;
        }
        for (const group of groups.values()) for (const channel of group.channels) {
            const value = channel.direction === 'total' ? group.sum[0]+group.sum[1]+group.sum[2] : group.sum['xyz'.indexOf(channel.direction)];
            if (!Number.isFinite(value)) throw new Error('计算均方位移时溢出。');
            channel.values[row] = value;
        }
        progress?.(row+1,work);
        // Yield to the worker message queue even for an in-memory trajectory.
        if (performance.now() >= yieldAt) { await PAUSE(); yieldAt = performance.now()+25; }
    }
    let fft;
    if (averageOrigins) {
        const frameTime = times[1];
        if (times.some((time,i) => Math.abs(time/frameTime-i) > 1e-8*Math.max(1,i)))
            throw new Error('多时间起点平均需要等间隔帧；变步长轨迹可使用单一参考帧。');
        for (const channel of channels) channel.values.fill(0);
        const axes = settings.directions.includes('total') ? [0,1,2] : [...new Set(settings.directions.map(d=>'xyz'.indexOf(d)))];
        const count=axes.length*selectedAtoms.length;
        // Reuse the private instance only after the last periodic displacement.
        // At most 4096 frames fit after zero padding. Skip startup for small jobs.
        const useFft=length>=96 && length<=4096 && length*count>=8192;
        let fftKernel;
        if (useFft && loadKernel) {
            fftKernel=useImages ? kernel : await tryDistanceKernel(loadKernel,signal);
            if (fftKernel) fft={accelerated:0,total:count};
        }
        const accumulate = length >= 96 ? makeLagAccumulator(length,{kernel:fftKernel,metrics:fft}) : undefined;
        const moved = new Float64Array(length);
        for (const [number,atom] of selectedAtoms.entries()) {
            signal?.throwIfAborted();
            const history = atom.history;
            for (const axis of axes) {
                if (accumulate) accumulate(history,axis,moved);
                else for (let lag=1;lag<length;lag++) {
                    let square = 0;
                    for (let i=0;i<length-lag;i++) square += (history[(i+lag)*3+axis]-history[i*3+axis])**2;
                    moved[lag] = square/(length-lag);
                }
                for (const group of atom.groups) for (const channel of group.channels) {
                    if (channel.direction !== 'total' && 'xyz'.indexOf(channel.direction) !== axis) continue;
                    for (let lag=1;lag<length;lag++) channel.values[lag] += moved[lag]/group.count;
                }
            }
            progress?.(length+number+1,work);
            if (performance.now() >= yieldAt) { await PAUSE(); yieldAt = performance.now()+25; }
        }
        if (channels.some(channel => channel.values.some(value => !Number.isFinite(value)))) throw new Error('计算均方位移时溢出。');
    }
    signal?.throwIfAborted();
    const unit = reference.units === 'angstrom' ? 'Å²' : reference.sourceUnits==='lj' ? 'σ²' : `${reference.sourceUnits || '原始长度单位'}²`;
    return {times,channels,selection,unit,start,end,dt,stepsPerFrame,withSteps,timeSource,timeStyle,timeUnit,fileClock,defaultDt:manual && Boolean(settings.defaultDt),drift,averageOrigins,
        ...(fft?.accelerated ? {fft} : {}),
        ...(batch ? {images:{classified:batch.classified,total:steps}} : {}),
        positions:periodic ? 'mic' : positions === 'mic' ? 'raw' : positions};
}

function growthExponent(times,values,left,right) {
    // t=0 and MSD=0 define the reference, not a usable log-log endpoint.
    if (times[left]===0) left++;
    if (!(times[left]>0 && times[right]>times[left] && values[left]>0 && values[right]>0)) return null;
    return Math.log(values[right]/values[left])/Math.log(times[right]/times[left]);
}

function diffusiveWindow({slope,rSquared},exponent) {
    return slope>0 && rSquared>=.90 && exponent>=.70 && exponent<=1.30;
}

export function fitDiffusion(result, selected, start, end) {
    if (![start,end].every(Number.isFinite) || start < 0 || end <= start)
        throw new Error('请填写有效的拟合时间范围。');
    const left = fitBound(result.times,start), right = fitBound(result.times,end,true);
    const count = right-left+1;
    if (count < 3) throw new Error('拟合区间至少需要 3 个采样点。');
    const growth = Math.max(1,Math.round((right-left)*.1));
    const nearby = [[left+growth,right],[left,right-growth],[Math.max(0,left-growth),right],
        [left,Math.min(result.times.length-1,right+growth)]]
        .filter(([a,b]) => b-a >= 2 && (a !== left || b !== right));
    const fits = result.channels.filter(c => selected.has(c.key)).map(channel => {
        const fit = linearFit(result.times,channel.values,left,right);
        if (!fit) throw new RangeError('MSD 拟合超出数值范围。');
        const {slope,intercept,rSquared} = fit;
        const dimension = channel.direction === 'total' ? 3 : 1;
        const diffusion = slope/(2*dimension);
        const estimates = nearby.map(([a,b]) => linearFit(result.times,channel.values,a,b))
            .filter(Boolean).map(row => row.slope/(2*dimension));
        const exponent = growthExponent(result.times,channel.values,left,right);
        const review = !diffusiveWindow({slope,rSquared},exponent);
        return {key:channel.key,label:channel.label,slope,intercept,diffusion,rSquared,review,
            sensitivity:estimates.length ? [Math.min(...estimates),Math.max(...estimates)] : null,
            cmSquaredPerSecond:result.unit === 'Å²' && (result.timeUnit ?? 'fs')==='fs' ? diffusion*.1 : null};
    });
    if (!fits.length) throw new Error('请勾选至少一条曲线。');
    return {start:result.times[left],end:result.times[right],points:count,fits,
        origins:result.averageOrigins ? [result.times.length-right,result.times.length-left] : [1,1]};
}

function fitBound(values,target,upper = false) {
    let lo = 0, hi = values.length;
    while (lo < hi) {
        const mid = (lo+hi)>>>1;
        if (values[mid] < target || upper && values[mid] === target) lo = mid+1; else hi = mid;
    }
    // Manual decimal bounds need not round like i*dt. Include at most one
    // adjacent sample on either side, only for roundoff and never in
    // preference to an exact or closer match. Do not round the time axis.
    const inside = upper ? lo-1 : lo, outside = upper ? lo : lo-1;
    if (outside < 0 || outside >= values.length) return inside;
    const distance = Math.abs(values[outside]-target);
    return distance <= 2*Number.EPSILON*target &&
        (values[inside] == null || distance < Math.abs(values[inside]-target)) ? outside : inside;
}

function linearFit(times,values,left,right) {
    const n = right-left+1, start = times[left], initial = values[left];
    // Scaling elapsed time by a power of two keeps xx finite even when
    // squaring the requested time step would overflow or round to zero.
    const scale = 2**Math.min(1023,Math.floor(Math.log2(times[right]-start)));
    if (!(scale>0)) return null;
    let x = 0, y = 0;
    for (let i=left;i<=right;i++) { x += (times[i]-start)/scale/n; y += (values[i]-initial)/n; }
    let xx = 0, xy = 0, yy = 0;
    for (let i=left;i<=right;i++) {
        const a = (times[i]-start)/scale-x, b = values[i]-initial-y;
        xx += a*a; xy += a*b; yy += b*b;
    }
    const slope = (xy/xx)/scale, intercept = initial+y-slope*(start+x*scale);
    if (!Number.isFinite(slope) || !Number.isFinite(intercept) || !Number.isFinite(yy) ||
        (xy!==0 && !slope)) return null;
    const correlation = yy>0 ? xy/Math.sqrt(xx)/Math.sqrt(yy) : 0;
    return {slope,intercept,rSquared:yy > 0 ? Math.min(1,correlation*correlation) : null};
}

export function suggestDiffusionRange(result,selected) {
    const channels = result.channels.filter(row => selected.has(row.key));
    const {times} = result, length = times.length;
    if (!channels.length || length < 9) return null;
    let best;
    // A shared recommendation is only valid if every selected curve passes
    // the same checks. Rank by the weakest curve, not by selection order.
    for (const from of [.12,.20,.28,.35]) for (const to of [.48,.58,.68,.78]) {
        const left = Math.max(1,Math.round((length-1)*from)), right = Math.round((length-1)*to);
        if (right-left < 5 || right-left < .22*length) continue;
        let score=Infinity;
        const valid=channels.every(({values})=>{
            const exponent = growthExponent(times,values,left,right);
            if (exponent===null) return false;
            const fit = linearFit(times,values,left,right);
            if (!fit || !diffusiveWindow(fit,exponent)) return false;
            score=Math.min(score,fit.rSquared-.18*Math.abs(exponent-1)+.08*(right-left)/length);
            return true;
        });
        if (valid && (!best || score > best.score)) best = {start:times[left],end:times[right],label:channels.length===1 ? channels[0].label : null,score};
    }
    return best || null;
}

export function fitRecommendedDiffusion(result,selected) {
    const fits=[],skipped=[];
    for (const channel of result.channels) {
        const {key,label}=channel;
        if (!selected.has(key)) continue;
        const one={...result,channels:[channel]};
        const range=suggestDiffusionRange(one,selected);
        if (!range) {
            skipped.push({key,label,reason:result.times.length<9 ? 'short' : 'no-linear-window'});
            continue;
        }
        const {fits:[fit],start,end,points,origins}=fitDiffusion(one,selected,range.start,range.end);
        fits.push({...fit,start,end,points,origins});
    }
    if (!fits.length && !skipped.length) throw new Error('请勾选至少一条曲线。');
    return {perCurve:true,fits,skipped};
}

export function msdData(result, selected, fit) {
    const channels = result.channels.filter(c => selected.has(c.key));
    if (!channels.length) throw new Error('请勾选要导出的曲线。');
    const timeUnit=result.timeUnit ?? 'fs';
    const time = result.fileClock ? result.fileClock.origin : result.timeSource==='dump' ? 'LAMMPS dump ITEM: TIME' : result.timeSource==='log' ? 'verified LAMMPS thermo Time'
        : result.withSteps ? 'file steps' : `frame interval ${result.stepsPerFrame} steps`;
    const clock=result.fileClock ? `elapsed time from ${result.fileClock.startFs} fs` : result.timeStyle ? `unit style: ${result.timeStyle}; displayed time: ${timeUnit}`
        : `dt = ${result.dt} fs/step${result.defaultDt ? ' (default)' : ''}`;
    const rows = [`# MSD relative to frame ${result.start+1}; length squared: ${result.unit}`,
        `# ${clock}; time source: ${time}; coordinate mode: ${result.positions}; system drift: ${result.drift ?? 'none'}`,
        [timeUnit==='τ' ? 'time_tau' : 'time_fs', ...channels.map(c => c.key.replace(/:/g,'_')+(result.unit === 'Å²' ? '_A2' : '_native2'))].join('\t')];
    if (result.averageOrigins) rows[0] = '# MSD averaged across all time origins in frames '+(result.start+1)+'–'+(result.end+1)+'; length squared: '+result.unit;
    if (result.averageOrigins) rows[2] += '\torigin_count';
    if (fit) {
        const notes = [fit.perCurve ? '# Diffusion fit: independently suggested windows; check each linear regime'
            : '# Diffusion fit: '+fit.start+'–'+fit.end+' '+timeUnit+'; '+fit.points+' points'];
        for (const row of fit.fits.filter(row => selected.has(row.key))) notes.push('# '+row.key+' D='+row.diffusion+' '+result.unit+
            '/'+timeUnit+'; R2='+(row.rSquared ?? 'n/a')+(row.cmSquaredPerSecond === null ? '' : '; D='+row.cmSquaredPerSecond+' cm^2/s')+
            (fit.perCurve ? '; window='+row.start+'–'+row.end+' '+timeUnit+'; '+row.points+' points; origins='+row.origins.join(' to ') : '')+
            (row.review ? '; review: weak or non-diffusive fit' : '')+
            (row.sensitivity ? '; neighbor-window D range='+row.sensitivity.join(' to ') : ''));
        for (const row of fit.skipped ?? []) if (selected.has(row.key)) notes.push('# '+row.key+' not fitted: '+row.reason);
        rows.splice(2,0,...notes);
    }
    if (!result.averageOrigins && Number.isSafeInteger(result.end)) rows[0] += '; frames '+(result.start+1)+'–'+(result.end+1);
    if (result.selection) {
        const describe = row => row.atoms+' ('+row.elements.map(([label,count])=>label+'='+count).join(', ')+')';
        const population = result.selection;
        rows[0] += '; matched atoms: '+describe(population);
        for (const filter of ['ids','types','molecules']) if (population[filter].length) {
            rows[0] += '; '+filter+'='+population[filter].join(',');
        }
        const groups = new Map(channels.map(channel=>[channel.key.slice(0,channel.key.lastIndexOf(':')),channel]));
        rows[1] += '; exported groups: '+[...groups].map(([key,row])=>key+'='+describe(row)).join(', ');
    }
    for (const [i,t] of result.times.entries()) rows.push([t,...channels.map(c => c.values[i]),
        ...(result.averageOrigins ? [result.times.length-i] : [])].join('\t'));
    return rows.join('\n')+'\n';
}
