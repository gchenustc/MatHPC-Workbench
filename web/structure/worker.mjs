import {nearestStep,stepCandidates,batchOrdinals} from './trajectory-steps.mjs';
import {parseStructure} from './index.mjs';
import {indexedXdatcarSampling} from './vasp-md-evidence.mjs';
import {decorateCp2kFrame,prepareCp2kReference,useCp2kXyzCell} from './cp2k-input.mjs';
import {readIndex,writeIndex,compareSnapshot,collectAnchorHashes} from './range-index-cache.mjs';
import {verifiedLammpsClock} from './lammps-session.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {readClockRange} from './trajectory-clock.mjs';

let source, nextChunk = 0, xdatcarIndex;
let analysis, indexJob, interruptedStream;
const chunks = new Map();
function describe(source, format, complete=true) {
    const {title, count, trajectory, warnings, units, sourceUnits, cellLayout, lammps, pbcKnown, explicitIds,constraintBasis,cp2kSettings} = source;
    return {title, format: source.format || format, count, trajectory, warnings, units, sourceUnits, cellLayout,
        lammps, pbcKnown, explicitIds,constraintBasis,cp2kSettings,indexMode:source.indexMode, indexedSteps: typeof source.findStep === 'function',
        ...(complete && format==='xdatcar' && {xdatcarSampling:indexedXdatcarSampling(source)}),
        ...(source.dumpColumns && {dumpColumns:source.dumpColumns,unmappedDumpColumns:source.unmappedDumpColumns,
            indexError:source.indexError,validatedPrefix:Boolean(source.indexError)})};
}
function readChunk(offset, length, generation, digestOnly=false) {
    return new Promise((resolve, reject) => {
        const chunk = ++nextChunk;
        chunks.set(chunk, {resolve, reject});
        self.postMessage({chunk, offset, length, generation, digestOnly});
    });
}
readChunk.prefixDigest=length=>readChunk(0,length,undefined,true);
async function saveXdatcarIndex(snapshot,scan,read,key) {
    const anchors=await collectAnchorHashes(read,snapshot.size,scan.checkpoint?.offset).catch(()=>[]);
    const entry={...snapshot,scan,anchors};
    if (key && anchors.length) await writeIndex(key,entry);
    return entry;
}
self.onmessage = async ({data}) => {
    if (data.chunk != null) {
        const pending = chunks.get(data.chunk);
        if (!pending) return;
        chunks.delete(data.chunk);
        if (data.error) pending.reject(new Error(data.error));
        else pending.resolve(new Uint8Array(data.buffer));
        return;
    }
    // Cancel only the sequential index scan. Random frame reads and any
    // analysis of already validated frames use the independent reader.
    if (data.action==='cancelIndex') {
        indexJob?.abort();
        self.postMessage({id:data.id,value:Boolean(indexJob)});
        return;
    }
    const restarting=data.action==='retryIndex';
    if (restarting) {
        if (indexJob || !source || !interruptedStream) {
            self.postMessage({id:data.id,error:'无法重新索引，请重新打开轨迹。'});
            return;
        }
        self.postMessage({id:data.id,value:true});
        data=interruptedStream;
    }
    const {id, action, text, format, index, step, size, reference} = data;
    let opened = restarting, scan;
    try {
        let value;
        if (action === 'open' || action === 'openStream') {
            if (!restarting) source = null;
            xdatcarIndex = interruptedStream = null;
            if (restarting) self.postMessage({indexing:{...describe(source,format,false),indexing:true,indexError:undefined}});
            const cp2k=reference?.cp2k && format!=='cp2k-input' ? prepareCp2kReference(reference.cp2k) : null;
            const cellFocus=format==='xyz' ? data.cellFocus : undefined;
            let firstElements;
            // Linked trajectories validate atom order and the reference on each frame.
            // A timestamp alone must not bypass that validation.
            const decorate=current=>cp2k || cellFocus ? {...current,clockAt:undefined,getNetworkSegments:undefined,...(cp2k && {constraintBasis:'lattice',cp2kSettings:cp2k.model.settings}),getFrame:async i=>{
                let frame=await current.getFrame(i);
                if (cellFocus) {
                    const matchedCell=i===cellFocus.ordinal && frame.step===cellFocus.step ? cellFocus.matchedCell : undefined;
                    const candidate=cellFocus.initialCell ?? (cp2k?.model.cell?.cell && {
                        vectors:cp2k.model.cell.cell,referenceOnly:cp2k.model.dynamicCell});
                    const initialCell=candidate && {...candidate,referenceOnly:candidate.referenceOnly || cp2k?.model.dynamicCell};
                    frame=useCp2kXyzCell(frame,{initialCell,matchedCell});
                }
                if (cp2k?.expectedFromFirst && !cp2k.expected) {
                    firstElements ??= Promise.resolve(i===0 ? frame : current.getFrame(0)).then(first=>first.atoms.map(atom=>atom.element));
                    cp2k.expected=await firstElements;
                }
                return cp2k ? decorateCp2kFrame(frame,cp2k) : frame;
            }} : current;
            if (action === 'open') source=decorate(parseStructure(text,format,{reference,dumpMappings:data.dumpMappings,readVelocities:true}));
            else {
                scan=indexJob=new AbortController();
                const scanRead=(offset,length)=>scanInput(scan.signal,()=>readChunk(offset,length,'index'));
                const args = {size, read: readChunk, scanRead, format, reference,coordinateUnit:data.coordinateUnit,requireTerminatedDump:data.requireTerminatedDump,
                    recoverDumpPrefix:data.recoverDumpPrefix,dumpMappings:data.dumpMappings,
                    progress: (loaded, total) => self.postMessage({progress: {loaded, total}}),
                    indexed(partial) {
                        // A retry scans from the beginning, never replacing a longer
                        // usable prefix with a shorter one.
                        if (restarting && partial.count<=source.count) return;
                        source=decorate(partial);
                        const info = {...describe(source, format, false), trajectory:true, indexing:true};
                        if (opened) self.postMessage({indexing:info});
                        else { opened = true; self.postMessage({id, value:info}); }
                    }};
                function install(next) {
                    scan.signal.throwIfAborted();
                    if (restarting && next.count<source.count) throw Error('轨迹源文件已变化，请重新打开后再读取。');
                    source=decorate(next);
                }
                if (format === 'xdatcar') {
                    const key=!reference && size>=2*1024*1024 ? data.cacheKey : null;
                    const previous=key ? await readIndex(key) : null;
                    const snapshot={size,mtime:data.mtime};
                    const mode=await compareSnapshot(previous,snapshot,readChunk);
                    const cached=mode==='cached' ? previous.scan : undefined;
                    const resume=mode==='append' && previous.scan?.checkpoint ? previous.scan : undefined;
                    install(await (await import('./vasp-stream.mjs')).openVaspStream({...args,cached,resume}));
                    source.indexMode=mode;
                    if (!reference && data.followable)
                        xdatcarIndex=cached ? Promise.resolve(previous) : saveXdatcarIndex(snapshot,source.scan,readChunk,key);
                    else if (key && !cached) void saveXdatcarIndex(snapshot,source.scan,readChunk,key);
                } else if (format==='cp2k-pdb') install(await (await import('./cp2k-pdb.mjs')).openCp2kPdbStream(args));
                else install(await (await import('./md-stream.mjs')).openMdStream(args));
            }
            value = describe(source, format);
            if (opened) { self.postMessage({indexing:{...value, indexing:false}}); return; }
        } else if (action==='refreshXdatcar' && xdatcarIndex && source) {
            const read=(offset,length)=>readChunk(offset,length,data.generation);
            read.prefixDigest=length=>readChunk(0,length,data.generation,true);
            const previous=await xdatcarIndex;
            const snapshot={size,mtime:data.mtime};
            const mode=await compareSnapshot(previous,snapshot,read);
            value={mode};
            if (mode==='append' && previous.scan.checkpoint) {
                const {openVaspStream}=await import('./vasp-stream.mjs');
                const next=await openVaspStream({size,read,resume:previous.scan});
                if (next.count<source.count) value={mode:'replace'};
                else {
                    source=next;
                    source.indexMode='append';
                    const key=size>=2*1024*1024 ? data.cacheKey : null;
                    xdatcarIndex=saveXdatcarIndex(snapshot,source.scan,read,key);
                    value={mode,info:{...describe(source,'xdatcar'),indexing:false}};
                }
            } else if (mode==='append') value={mode:'replace'};
        } else if (['msd','rdf','paths','solventShell','trajectoryEvents','particleProperties','lammpsProperties','doping','packDoping'].includes(action) && source) {
            if (analysis) throw Error('已有轨迹分析正在运行。');
            const current = source, job = new AbortController();
            const cancellableRead=['msd','paths','rdf','solventShell','trajectoryEvents','lammpsProperties'].includes(action) ||
                (action==='particleProperties' && data.settings?.property==='displacement');
            analysis = {action,job,cancellableRead,ticket:data.ticket};
            try {
                const {applyLammpsSettings} = await import('./lammps-settings.mjs');
                const clock=data.lammpsClock ? verifiedLammpsClock(current,data.lammpsClock,data.settings) : null;
                const read = async (index,options) => {
                    // Each trajectory scan already detaches its own wait via scanInput.
                    // Keep one listener per read; never abort I/O shared with the viewer.
                    job.signal.throwIfAborted();
                    let frame = await current.getFrame(index,options);
                    job.signal.throwIfAborted();
                    if ((action==='solventShell' || action==='trajectoryEvents') && frame.units==null && current.units) frame={...frame,units:current.units};
                    if (!frame.lammps) return frame;
                    const geometry=action==='lammpsProperties' ? frame : applyLammpsSettings(frame,data.lammpsSettings);
                    return clock ? {...geometry,lammpsLogTime:clock.times.get(index),lammpsLogUnits:clock.units,
                        lammpsTimeUnits:clock.trajectoryUnits} : geometry;
                };
                let shown = -1;
                const context = {
                    signal:job.signal,
                    progress(done,total) {
                        if (job.signal.aborted || analysis?.job!==job) return;
                        const percent = Math.floor(100*done/total);
                        if (percent !== shown) { shown = percent; self.postMessage({analysis:{id,done,total}}); }
                    }
                };
                let buffers;
                const trajectory = {count:current.count,format:current.format,getFrame:read,
                    getLammpsSegments:()=>current.getLammpsSegments?.()};
                if (action === 'msd') {
                    value = await (await import('./msd.mjs')).computeMsd(trajectory,data.settings,context);
                    buffers = [value.times.buffer,...value.channels.map(c=>c.values.buffer)];
                } else if (action === 'rdf') {
                    value = await (await import('./rdf.mjs')).computeRdfWindows(trajectory,data.settings,context);
                    buffers = value.series.flatMap(c => [c.values.buffer,c.integral.buffer]);
                } else if (action === 'paths') {
                    value = await (await import('./particle-analysis.mjs')).computePaths(trajectory,data.settings,context);
                    buffers = value.tracks.map(track => track.points.buffer);
                } else if (action==='solventShell' || action==='trajectoryEvents') {
                    const scan=action==='solventShell' ? (await import('./solvent-shell.mjs')).scanSolventShell :
                        (await import('./trajectory-events.mjs')).trajectoryEvents;
                    value=await scan(read,data.settings,{signal:job.signal,
                        segments:await scanInput(job.signal,trajectory.getLammpsSegments)??[],onProgress:context.progress});
                    buffers=[];
                } else if (action === 'lammpsProperties') {
                    value = await (await import('./lammps-properties.mjs')).computeLammpsProperties(trajectory,data.settings,context);
                    buffers = [value.x.buffer,value.steps.buffer,...value.series.flatMap(c=>[c.values.buffer,c.valid.buffer,c.members.buffer])];
                } else if (action === 'doping') {
                    value = await (await import('./doping.mjs')).generateDoping(data.frame,data.settings,context);
                    buffers = [];
                } else if (action === 'packDoping') {
                    value = await (await import('./doping.mjs')).packDopingVariants(data.frame,data.result,data.options,context);
                    buffers = [value.bytes];
                } else {
                    const {computeAtomDisplacements,atomCoordination,measuredAtomProperty}=await import('./particle-analysis.mjs');
                    const settings = data.settings;
                    if (settings.property==='displacement') {
                        const reference=await scanInput(job.signal,()=>read(settings.reference));
                        value=await computeAtomDisplacements(data.frame,reference,settings,context);
                        value.referenceStep=reference.step;
                    } else {
                        value=settings.property==='coordination' ? await atomCoordination(data.frame,settings,context) :
                            measuredAtomProperty(data.frame,settings.property,settings.component);
                    }
                    buffers = [value.values.buffer];
                }
                job.signal.throwIfAborted();
                self.postMessage({id,value},buffers);
                return;
            } finally { if (analysis?.job===job) analysis = null; }
        } else if (['cancelMsd','cancelRdf','cancelPaths','cancelSolventShell','cancelTrajectoryEvents','cancelParticleProperties','cancelLammpsProperties','cancelDoping','cancelPackDoping'].includes(action)) {
            value = analysis?.action.toLowerCase() === action.slice(6).toLowerCase() &&
                (!['cancelSolventShell','cancelTrajectoryEvents'].includes(action) || analysis.ticket===data.ticket);
            if (value) {
                const owner=analysis;
                owner.job.abort(new Error('已取消轨迹分析。'));
                if (owner.cancellableRead && analysis===owner) analysis=null;
            }
        } else if (action === 'symmetry') {
            const {standardizeCrystal} = await import('./standardize.mjs');
            value = await standardizeCrystal(data.frame,data.tolerance);
        } else if (action === 'lammpsThermo') {
            const {parseLammpsThermo}=await import('./lammps-thermo.mjs');
            value=parseLammpsThermo(text,{sourceName:data.sourceName,incompleteTail:data.incompleteTail});
        } else if (action === 'lammpsSegments' && source?.getLammpsSegments) {
            value = await source.getLammpsSegments();
        } else if (action === 'lammpsMatch' && source?.matchLammpsRecord) {
            value = source.matchLammpsRecord(data.segmentId, data.record);
        } else if (action === 'networkSegments' && source) {
            value = source.getNetworkSegments?.() ?? [];
        } else if (action === 'clockRange' && source) {
            value = readClockRange(source,data.start,data.length);
        } else if (action === 'stepAt' && source) {
            value = source.stepAt ? source.stepAt(index) : (await source.getFrame(index)).step;
        } else if (action === 'nearestStep' && source) {
            value = await nearestStep(source,step);
        } else if (action === 'stepCandidates' && source?.stepAt) {
            value = stepCandidates(source,data.steps);
        } else if (action === 'batchOrdinals' && source) {
            value = await batchOrdinals(source,data);
        } else if (action === 'frame' && source) value = await source.getFrame(index);
        else if (action === 'findStep' && source?.findStep) {
            const current = source, match = await current.findStep(step);
            value = match < current.count ? match : -1;
        }
        else throw Error('结构尚未打开或不支持该操作');
        self.postMessage({id, value});
    } catch (e) {
        const error = String(e.message || e);
        if (opened) {
            interruptedStream=data;
            self.postMessage({indexing:{...describe(source, format, false), indexing:false,
                indexError:scan?.signal.aborted ? '已取消索引。' : error,indexRetryable:true}});
        } else self.postMessage({id, error, cellLayout:e.cellLayout,dumpColumns:e.dumpColumns,
            ...(action==='solventShell'?{english:e.english,reason:e.reason}:{})});
    } finally {
        if (scan && indexJob===scan) indexJob=null;
    }
};
