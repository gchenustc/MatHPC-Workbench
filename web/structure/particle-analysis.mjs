import {add,sub,norm,knownPeriodicAxes,nearestImageSolver,nearbyPairBlocks} from './visual/bonds.mjs';
import {coordinationPairBatch,createDistanceKernel,distanceMetric,motionBatch,tryDistanceKernel} from './trajectory-kernel.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {continuityPlan,indexExplicitAtoms,requireIdentityMode} from './trajectory-continuity.mjs';
import {coordinationImagesWithinSolver,coordinationLimit,coordinationSearchRadius} from './periodic-distance.mjs';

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
function matchById(current,reference,order,referenceIndex) {
    if (current.explicitIds && reference.explicitIds) {
        indexExplicitAtoms(current);
        const index = indexExplicitAtoms(reference,referenceIndex+1,{indices:true});
        return atom => index.get(String(atom.id));
    }
    if (!order || current.atoms.length !== reference.atoms.length)
        throw Error('没有可匹配的显式原子 ID。若原子数和顺序始终一致，请勾选确认。');
    return (_atom,i) => i;
}

function displacementPlan(frame,reference,{coordinates = 'auto',assumeOrder = false,reference:referenceIndex} = {}) {
    requireIdentityMode(frame.explicitIds,reference,referenceIndex);
    const mode = positionMode(reference,coordinates);
    validateCoordinates(reference,frame,mode,coordinates);
    const getReference = matchById(frame,reference,assumeOrder,referenceIndex);
    const axes=mode==='mic' && periodicAxes(reference);
    const mic=axes && nearestImageSolver(reference.cell,axes);
    const values = new Float64Array(frame.atoms.length);
    values.fill(NaN);
    function difference(i) {
        const atom=frame.atoms[i],from=reference.atoms[getReference(atom,i)];
        if (from && from.element===atom.element) return sub(point(atom,frame,mode),point(from,reference,mode));
    }
    function exact(start,end) {
        for(let i=start;i<end;i++){
            const delta=difference(i);
            if(delta) values[i]=mic ? mic(delta)?.length ?? NaN : norm(delta);
        }
    }
    return {axes,mic,difference,exact,result:{values,units:lengthUnit(frame),mode}};
}

// Preserve the synchronous single-frame API for callers that do not use a worker.
export function atomDisplacements(frame,reference,settings) {
    const plan=displacementPlan(frame,reference,settings);
    plan.exact(0,frame.atoms.length);
    return plan.result;
}

export async function computeAtomDisplacements(frame,reference,settings,{signal,loadKernel=createDistanceKernel}={}) {
    signal?.throwIfAborted();
    const {axes,mic,difference,exact,result}=displacementPlan(frame,reference,settings);
    const n=frame.atoms.length;
    const kernel=mic && n>=4096 && loadKernel ? await tryDistanceKernel(loadKernel,signal) : null;
    const batch=kernel && motionBatch(kernel,reference.cell,axes);
    // Only compact matching sites into the tile. Never substitute a zero
    // displacement for a missing ID, a changed species or an invalid image.
    const size=batch ? batch.capacity : 4096;
    const indices=batch && new Uint32Array(size),deltas=[];
    let total=0,yieldAt=performance.now()+20;
    for(let start=0;start<n;start+=size) {
        signal?.throwIfAborted();
        const end=Math.min(start+size,n);
        if (!batch) exact(start,end);
        else {
            deltas.length=0;
            for(let i=start;i<end;i++) {
                const delta=difference(i);
                if (!delta) continue;
                indices[deltas.length]=i;
                deltas.push(delta);
            }
            if (deltas.length) {
                batch.prepareDeltas(deltas);
                signal?.throwIfAborted();
                for(let j=0;j<deltas.length;j++) {
                    const delta=deltas[j],image=batch.step(delta,j);
                    result.values[indices[j]]=image ? norm(image) : mic(delta)?.length ?? NaN;
                }
                total+=deltas.length;
            }
        }
        if(end<n && performance.now()>=yieldAt){await pause();yieldAt=performance.now()+20;}
    }
    signal?.throwIfAborted();
    if(batch) result.images={classified:batch.classified,total};
    return result;
}

export async function atomCoordination(frame,{cutoff,neighbor = ''},{signal,loadKernel=createDistanceKernel} = {}) {
    signal?.throwIfAborted();
    if (!Number.isFinite(cutoff) || cutoff <= 0) throw Error('配位截断必须大于零。');
    const axes = periodicAxes(frame), enumerate = coordinationImagesWithinSolver(frame.cell,axes);
    const atoms = frame.atoms, values = new Float64Array(atoms.length);
    neighbor = (neighbor??'').trim();
    // Prefer an exact label (including custom atom types), then try the
    // capitalization used for chemical symbols. Never combine two labels.
    if (neighbor && !atoms.some(atom=>atom?.element===neighbor))
        neighbor = neighbor[0].toUpperCase()+neighbor.slice(1).toLowerCase();
    let neighborCount=0,magnitude=cutoff;
    for (const atom of atoms) {
        const p=atom?.position;
        if (!Array.isArray(p) || p.length!==3 || !Number.isFinite(p[0]) ||
            !Number.isFinite(p[1]) || !Number.isFinite(p[2]))
            throw Error('原子坐标缺失或无效，请检查当前帧。');
        magnitude=Math.max(magnitude,Math.abs(p[0]),Math.abs(p[1]),Math.abs(p[2]));
        if (!neighbor || atom.element===neighbor) neighborCount++;
    }
    const result={values,units:'个',cutoff,neighbor,neighborCount,axes,lengthUnit:lengthUnit(frame)};
    if (!neighborCount) return result;
    let nodes = 0;
    const spend = () => {
        if (++nodes > 16_000_000) throw Error('周期邻居搜索量过大，请缩小截断距离。');
    };
    let self = 0;
    const limit = coordinationLimit(cutoff);
    enumerate([0,0,0],[0,0,0],limit,image => { if (image.length > 0) self++; },spend);
    for (const [i,atom] of atoms.entries()) if (!neighbor || neighbor === atom.element) values[i] = self;
    const metrics=result.pairs={total:0,classified:0};
    const metric=atoms.length>=64 && loadKernel && distanceMetric(frame.cell,axes,limit);
    const kernel=metric && await tryDistanceKernel(loadKernel,signal);
    function hit(i,j,count) {
        if (!neighbor || atoms[j].element===neighbor) values[i]+=count;
        if (!neighbor || atoms[i].element===neighbor) values[j]+=count;
    }
    let multiplicity=0;
    const record=()=>{multiplicity++;};
    function exact(i,j) {
        multiplicity=0;
        enumerate(atoms[i].position,atoms[j].position,limit,record,spend);
        if (multiplicity) hit(i,j,multiplicity);
    }
    const batch=kernel ? coordinationPairBatch(kernel,metric,atoms,limit,magnitude,exact,hit,metrics) : undefined;
    const visit=batch ? batch.push : exact;
    let checks=0, blocks=0, yieldAt=performance.now()+25;
    const radius=coordinationSearchRadius(cutoff,magnitude);
    for (const [left,right] of nearbyPairBlocks(atoms,axes,frame.cell,radius)) {
        // A sparse grid can yield many singleton blocks without any pairs.
        if (!(++blocks%1024) && performance.now()>=yieldAt) {
            await pause(); signal?.throwIfAborted(); yieldAt=performance.now()+25;
        }
        for (let row=0;row<left.length;row++) {
            const i=left[row],eligible=!neighbor || atoms[i].element===neighbor;
            for (let col=left===right?row+1:0;col<right.length;col++) {
                if (++checks>8_000_000) throw Error('候选邻居过多，请使用更小的截断距离。');
                const j=right[col];
                if (eligible || atoms[j].element===neighbor) {
                    metrics.total++;
                    // Keep the original orientation even across distinct bins.
                    if (i<j) visit(i,j); else visit(j,i);
                }
                if (!(checks%1024) && performance.now()>=yieldAt) {
                    await pause(); signal?.throwIfAborted(); yieldAt=performance.now()+25;
                }
            }
        }
    }
    batch?.flush();
    signal?.throwIfAborted();
    return result;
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

export async function computePaths(source,settings,{signal,progress,loadKernel=createDistanceKernel} = {}) {
    const {start,end,stride,items,explicit} = settings;
    if (![start,end,stride].every(Number.isSafeInteger) || start < 0 || end <= start || end >= source.count || stride < 1)
        throw Error('请选择两个以上已索引的帧，并填写有效的采样间隔。');
    if (!items?.length || items.length > 128) throw Error('请选择 1–128 个需要追踪的原子。');
    const samples = Math.floor((end-start)/stride)+1+Number((end-start)%stride !== 0);
    if (samples*items.length > 150000) throw Error('轨迹线采样点过多，请扩大采样间隔或减少跟踪原子。');
    if (!explicit && !settings.assumeOrder && source.format !== 'xdatcar')
        throw Error('从第 '+(start+1)+' 帧追踪需要原子 ID。若各帧的原子行顺序始终一致，请勾选确认。');
    signal?.throwIfAborted();
    const reference = await scanInput(signal,()=>source.getFrame(start));
    signal?.throwIfAborted();
    requireIdentityMode(explicit,reference,start);
    const indexes = explicit ? indexExplicitAtoms(reference,start+1,{indices:true}) : null;
    let mode;
    try { mode = positionMode(reference,settings.coordinates); }
    catch (error) { throw Error('第 '+(start+1)+' 帧 · '+error.message); }
    const axes = mode === 'mic' && periodicAxes(reference);
    const mic = axes && nearestImageSolver(reference.cell,axes);
    const tracks = items.map(entry => {
        const index = indexes ? indexes.get(String(entry.id)) : entry.index;
        const atom = reference.atoms[index];
        if (!atom || atom.element !== entry.element) throw Error('第 '+(start+1)+' 帧找不到原子 '+entry.id+'。');
        const initial = point(atom,reference,mode);
        return {index,id:entry.id,element:entry.element,previous:initial,unwrapped:[...initial],points:new Float64Array(samples*3)};
    });
    const frames = [];
    const segments=await scanInput(signal,()=>source.getLammpsSegments?.());
    signal?.throwIfAborted();
    const continuity=continuityPlan({start,end,stride:mic?1:stride,segments});
    // Classify real increments only. A sparse output stride must never skip
    // a boundary crossing between two retained points.
    const steps=tracks.length*(end-start);
    const kernel=mic && tracks.length>=64 && steps>=4096 && loadKernel
        ? await tryDistanceKernel(loadKernel,signal) : null;
    const batch=kernel && motionBatch(kernel,reference.cell,axes);
    const useBatch=batch && batch.capacity>=tracks.length;
    const readAll=mic || continuity.inspectGaps;
    const toRead = readAll ? end-start+1 : samples;
    let done = 0, yieldAt = performance.now()+25;
    for (let index=start;index<=end;index=readAll ? index+1 : Math.min(end,index+stride)) {
        signal?.throwIfAborted();
        const frame = index === start ? reference : await scanInput(signal,()=>source.getFrame(index));
        signal?.throwIfAborted();
        continuity.requireContinuous(frame,index);
        try { validateCoordinates(reference,frame,mode,settings.coordinates); }
        catch (error) { throw Error('第 '+(index+1)+' 帧 · '+error.message); }
        requireIdentityMode(explicit,frame,index);
        if (!explicit && frame.atoms.length !== reference.atoms.length)
            throw Error('第 '+(index+1)+' 帧的原子 ID 或数量发生变化。');
        const byId = explicit && (index===start ? indexes : indexExplicitAtoms(frame,index+1,{indices:true}));
        const sample = (index-start)%stride === 0 || index === end;
        const lookup=track=>frame.atoms[byId ? byId.get(String(track.id)) : track.index];
        const images=useBatch && index!==start ? batch : null;
        if (images) images.prepare(tracks,lookup,0,tracks.length);
        for (let i=0;i<tracks.length;i++) {
            const track=tracks[i],atom=lookup(track);
            if (!atom || atom.element !== track.element)
                throw Error('第 '+(index+1)+' 帧中原子 '+track.id+' 缺失或元素变化。');
            let position;
            try { position = point(atom,frame,mode); }
            catch (error) { throw Error('第 '+(index+1)+' 帧 · 原子 '+track.id+' · '+error.message); }
            if (mic) {
                const delta=sub(position,track.previous);
                const image=images?.step(delta,i) ?? mic(delta)?.delta;
                if (!image) throw Error('第 '+(index+1)+' 帧无法确定连续的周期镜像。');
                track.unwrapped = add(track.unwrapped,image); track.previous = position;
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
        units:lengthUnit(reference),start,end,stride,readFrames:done,
        ...(useBatch ? {images:{classified:batch.classified,total:steps}} : {})};
}

const escapeField=value=>String(value).replaceAll('\\','\\\\').replaceAll('\t','\\t').replaceAll('\n','\\n').replaceAll('\r','\\r');
const savedStep=value=>value==null ? 'not_recorded' : escapeField(value);

// Preserve the current frame's order and text IDs even when the atom table
// is filtered. Frame ordinals start at one; simulation steps can be absent.
function propertyTable({frame,values},column,rows) {
    rows.push('atom_index\tatom_id\telement\t'+column+'\tstatus');
    for (let i=0;i<frame.atoms.length;i++) {
        const atom=frame.atoms[i],value=values[i],valid=Number.isFinite(value);
        rows.push([i+1,frame.explicitIds?escapeField(atom.id):'-',escapeField(atom.element),
            valid?value:'NaN',valid?'ok':'unavailable'].join('\t'));
    }
    return rows.join('\n')+'\n';
}

export function displacementData(result) {
    const {frame,ordinal,reference,referenceStep,mode,units,draft}=result;
    return propertyTable(result,'displacement',[
        '# Atomic displacement magnitudes (all current atoms); length_unit='+escapeField(units)+'; coordinates='+mode,
        '# reference_frame='+(reference+1)+'; reference_step='+savedStep(referenceStep)+
            '; current_frame='+(ordinal+1)+'; current_step='+savedStep(frame.step)+'; current_source='+(draft?'draft':'file'),
        '# matching='+(frame.explicitIds?'explicit_id':'row_order')+'; unavailable=NaN; text_escape=backslash'
    ]);
}

export function coordinationData(result) {
    const {frame,ordinal,draft,lengthUnit,cutoff,neighbor,neighborCount,axes}=result;
    return propertyTable(result,'coordination_number',[
        '# Local coordination (all current atoms); length_unit='+escapeField(lengthUnit)+'; cutoff='+cutoff+'; inclusive=yes',
        '# current_frame='+(ordinal+1)+'; current_step='+savedStep(frame.step)+'; current_source='+(draft?'draft':'file')+
            '; pbc='+axes.map(on=>on?'T':'F').join(' '),
        '# neighbor_element='+(neighbor?escapeField(neighbor):'*')+'; neighbor_atoms_in_frame='+neighborCount+
            '; periodic_images=all; zero_shift_self=excluded; text_escape=backslash'
    ]);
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
