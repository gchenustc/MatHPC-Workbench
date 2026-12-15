import {add,sub,norm,knownPeriodicAxes,nearestImageSolver,imagesWithinSolver,nearbyPairs} from './visual/bonds.mjs';
import {continuityPlan,requireIdentityMode} from './trajectory-continuity.mjs';
import {coordinationDelta,coordinationLimit} from './periodic-distance.mjs';

const pause = () => new Promise(resolve => setTimeout(resolve,0));
const keys = atoms => new Map(atoms.map((atom,i) => [String(atom.id),i]));
const isImages = frame => ['unwrapped','image'].includes(frame.coordinateKind);
const isPoint = position => Array.isArray(position) && position.length === 3 && position.every(Number.isFinite);

function sameUnits(a,b) {
    return a.units === b.units && (a.units === 'angstrom' || a.sourceUnits === b.sourceUnits);
}
const lengthUnit=frame=>frame.units==='angstrom' ? 'Å' : frame.sourceUnits || '原始长度单位';

export function measuredAtomProperty(frame,property,component='norm') {
    const force=property==='force',key=force ? 'force' : 'moment',index=['x','y','z'].indexOf(component);
    const values=Float64Array.from(frame.atoms,atom=>{
        const value=atom[key];
        if (Array.isArray(value) && value.length===3 && value.every(Number.isFinite))
            return index<0 ? Math.hypot(...value) : value[index];
        if (!force && Number.isFinite(value)) return index<0 ? Math.abs(value) : index===0 ? value : NaN;
        return NaN;
    });
    return {values,units:(force ? frame.forceUnit : frame.momentUnit) || (force ? '原始力单位' : '原始磁矩单位'),
        provenance:frame.propertySource};
}

function periodicAxes(frame) {
    if (frame.cell && (frame.lammps || frame.pbcKnown) && ![0,1,2].every(i => frame.pbcKnown?.[i] === true))
        throw Error('请先确认每个方向的周期边界，或选择原始笛卡尔坐标。');
    return knownPeriodicAxes(frame);
}

function sameCell(a,b) {
    if (!a?.length || !b?.length) return false;
    const magnitude = Math.max(...a.flat().map(Math.abs),...b.flat().map(Math.abs));
    return a.every((row,i) => row.every((value,j) => Math.abs(value-b[i][j]) <= 1e-10*magnitude));
}
function positionMode(reference,mode) {
    if (mode === 'raw') return 'raw';
    if (mode === 'file') {
        if (!isImages(reference)) throw Error('起始帧缺少解缠坐标或镜像标志。');
        return 'file';
    }
    if (mode !== 'auto' && mode !== 'mic') throw Error('未知的坐标模式。');
    if (mode === 'auto' && isImages(reference)) return 'file';
    return periodicAxes(reference).some(Boolean) ? 'mic' : 'raw';
}
function validateCoordinates(reference,frame,mode,requested) {
    if (!sameUnits(reference,frame)) throw Error('参与比较的帧使用不同长度单位。');
    if (mode === 'file' && !isImages(frame)) throw Error('所选范围内有帧缺少解缠坐标或镜像标志。');
    if (mode === 'mic' && (periodicAxes(reference).some((value,i) => value !== periodicAxes(frame)[i]) ||
        !sameCell(reference.cell,frame.cell))) throw Error('变胞轨迹需使用文件的解缠坐标或镜像标志。');
    if (mode==='raw' && requested!=='raw' && periodicAxes(frame).some(Boolean))
        throw Error('变胞轨迹需使用文件的解缠坐标或镜像标志。');
}
function point(atom,frame,mode) {
    const position = mode === 'file' && frame.coordinateKind === 'image' ? atom.unwrappedPosition : atom.position;
    if (!isPoint(position)) throw Error('轨迹中缺少有效的原子坐标。');
    return position;
}
function matchById(reference,frame,order) {
    if (reference.explicitIds && frame.explicitIds) {
        const index = keys(frame.atoms);
        if (index.size !== frame.atoms.length || keys(reference.atoms).size !== reference.atoms.length)
            throw Error('轨迹中含重复的原子 ID。');
        return atom => index.get(String(atom.id));
    }
    if (!order || reference.atoms.length !== frame.atoms.length)
        throw Error('没有可匹配的显式原子 ID。若原子数和顺序始终一致，请勾选确认。');
    return (_atom,i) => i;
}

export function atomDisplacements(frame,reference,{coordinates = 'auto',assumeOrder = false,reference:referenceIndex} = {}) {
    requireIdentityMode(frame.explicitIds,reference,referenceIndex);
    const mode = positionMode(reference,coordinates);
    validateCoordinates(reference,frame,mode,coordinates);
    const getReference = matchById(frame,reference,assumeOrder);
    const mic = mode === 'mic' && nearestImageSolver(reference.cell,periodicAxes(reference));
    const values = new Float64Array(frame.atoms.length);
    values.fill(NaN);
    for (const [i,atom] of frame.atoms.entries()) {
        const from = reference.atoms[getReference(atom,i)];
        if (!from || from.element !== atom.element) continue;
        const delta = sub(point(atom,frame,mode),point(from,reference,mode));
        values[i] = mic ? mic(delta)?.length ?? NaN : norm(delta);
    }
    return {values,units:lengthUnit(frame),mode};
}

export async function atomCoordination(frame,{cutoff,neighbor = ''},{signal} = {}) {
    if (!Number.isFinite(cutoff) || cutoff <= 0) throw Error('配位截断必须大于零。');
    const axes = periodicAxes(frame), enumerate = imagesWithinSolver(frame.cell,axes);
    const atoms = frame.atoms, values = new Float64Array(atoms.length);
    let nodes = 0;
    const spend = () => {
        if (++nodes > 16_000_000) throw Error('周期邻居搜索量过大，请缩小截断距离。');
    };
    let self = 0;
    const limit = coordinationLimit(cutoff);
    enumerate([0,0,0],limit,image => { if (image.length > 0) self++; },spend);
    for (const [i,atom] of atoms.entries()) if (!neighbor || neighbor === atom.element) values[i] = self;
    let checks = 0, yieldAt = performance.now()+25;
    for (const [i,j] of nearbyPairs(atoms,axes,frame.cell,cutoff*(1+1e-10))) {
        if (++checks > 8_000_000) throw Error('候选邻居过多，请使用更小的截断距离。');
        const a = atoms[i], b = atoms[j];
        if (!neighbor || a.element === neighbor || b.element === neighbor) {
            let count = 0;
            enumerate(coordinationDelta(a.position,b.position),limit,() => { count++; },spend);
            if (!neighbor || b.element === neighbor) values[i] += count;
            if (!neighbor || a.element === neighbor) values[j] += count;
        }
        if (performance.now() >= yieldAt) {
            await pause(); signal?.throwIfAborted(); yieldAt = performance.now()+25;
        }
    }
    signal?.throwIfAborted();
    return {values,units:'个'};
}

export function selectionKeys(atoms,indexes) {
    return indexes.map(i => ({id:String(atoms[i].id),element:atoms[i].element,index:i}));
}

export function matchSelection(atoms,selection,explicit = true) {
    const index = explicit ? keys(atoms) : undefined;
    const found = new Set();
    if (index && index.size !== atoms.length) return found;
    for (const entry of selection) {
        const i = index ? index.get(String(entry.id)) : entry.index;
        if (atoms[i]?.element === entry.element) found.add(i);
    }
    return found;
}

export async function computePaths(source,settings,{signal,progress} = {}) {
    const {start,end,stride,items,explicit} = settings;
    if (![start,end,stride].every(Number.isSafeInteger) || start < 0 || end <= start || end >= source.count || stride < 1)
        throw Error('请选择两个以上已索引的帧，并填写有效的采样间隔。');
    if (!items?.length || items.length > 128) throw Error('请选择 1–128 个需要追踪的原子。');
    const samples = Math.floor((end-start)/stride)+1+Number((end-start)%stride !== 0);
    if (samples*items.length > 150000) throw Error('轨迹线采样点过多，请扩大采样间隔或减少跟踪原子。');
    if (!explicit && !settings.assumeOrder && source.format !== 'xdatcar')
        throw Error('从第 '+(start+1)+' 帧追踪需要原子 ID。若各帧的原子行顺序始终一致，请勾选确认。');
    signal?.throwIfAborted();
    const reference = await source.getFrame(start);
    requireIdentityMode(explicit,reference,start);
    const indexes = explicit ? keys(reference.atoms) : null;
    if (indexes && indexes.size !== reference.atoms.length) throw Error('参考帧存在重复的原子 ID。');
    let mode;
    try { mode = positionMode(reference,settings.coordinates); }
    catch (error) { throw Error('第 '+(start+1)+' 帧 · '+error.message); }
    const mic = mode === 'mic' && nearestImageSolver(reference.cell,periodicAxes(reference));
    const tracks = items.map(entry => {
        const index = indexes ? indexes.get(String(entry.id)) : entry.index;
        const atom = reference.atoms[index];
        if (!atom || atom.element !== entry.element) throw Error('第 '+(start+1)+' 帧找不到原子 '+entry.id+'。');
        const initial = point(atom,reference,mode);
        return {index,id:entry.id,element:entry.element,previous:initial,unwrapped:[...initial],points:new Float64Array(samples*3)};
    });
    const frames = [];
    const continuity=continuityPlan({start,end,stride:mic?1:stride,segments:await source.getLammpsSegments?.()});
    const readAll=mic || continuity.inspectGaps;
    const toRead = readAll ? end-start+1 : samples;
    let done = 0, yieldAt = performance.now()+25;
    for (let index=start;index<=end;index=readAll ? index+1 : Math.min(end,index+stride)) {
        signal?.throwIfAborted();
        const frame = index === start ? reference : await source.getFrame(index);
        signal?.throwIfAborted();
        continuity.requireContinuous(frame,index);
        try { validateCoordinates(reference,frame,mode,settings.coordinates); }
        catch (error) { throw Error('第 '+(index+1)+' 帧 · '+error.message); }
        requireIdentityMode(explicit,frame,index);
        if (!explicit && frame.atoms.length !== reference.atoms.length)
            throw Error('第 '+(index+1)+' 帧的原子 ID 或数量发生变化。');
        const byId = explicit && keys(frame.atoms);
        if (byId && byId.size !== frame.atoms.length) throw Error('第 '+(index+1)+' 帧存在重复原子 ID。');
        const sample = (index-start)%stride === 0 || index === end;
        for (const track of tracks) {
            const atom = frame.atoms[byId ? byId.get(String(track.id)) : track.index];
            if (!atom || atom.element !== track.element)
                throw Error('第 '+(index+1)+' 帧中原子 '+track.id+' 缺失或元素变化。');
            let position;
            try { position = point(atom,frame,mode); }
            catch (error) { throw Error('第 '+(index+1)+' 帧 · 原子 '+track.id+' · '+error.message); }
            if (mic) {
                const image = mic(sub(position,track.previous));
                if (!image) throw Error('第 '+(index+1)+' 帧无法确定连续的周期镜像。');
                track.unwrapped = add(track.unwrapped,image.delta); track.previous = position;
            } else track.unwrapped = position;
            if (sample) track.points.set(track.unwrapped,frames.length*3);
        }
        if (sample) frames.push({ordinal:index,step:frame.step});
        done++;
        progress?.(done,toRead);
        if (index === end) break;
        if (performance.now() >= yieldAt) { await pause(); yieldAt = performance.now()+25; }
    }
    signal?.throwIfAborted();
    return {frames,tracks:tracks.map(({id,element,index,points})=>({id,element,index,points})),mode,explicit,
        units:lengthUnit(reference),start,end,stride,readFrames:done};
}

export function pathData(result) {
    const rows = ['# Trajectory lines; coordinate method='+result.mode+'; length unit='+result.units,
        '# Frames '+(result.start+1)+'–'+(result.end+1)+'; stride='+result.stride+'; frames read='+result.readFrames+'; sampled frames='+result.frames.length,
        'frame\tstep\tatom_id\telement\tx\ty\tz'];
    for (const [i,frame] of result.frames.entries()) for (const track of result.tracks) {
        rows.push([frame.ordinal+1,frame.step ?? '',track.id,track.element,...track.points.subarray(i*3,i*3+3)].join('\t'));
    }
    return rows.join('\n')+'\n';
}
