import {coordinateTransform, knownPeriodicAxes} from './geometry-edit.mjs';
import {cross, dot, norm, nearbyPairs, nearbyPairBlocks, isAngstrom} from './visual/bonds.mjs';
import {lammpsAtomGroup} from './lammps-columns.mjs';
import {coordinationDistanceSolver,coordinationLimit,coordinationSearchRadius} from './periodic-distance.mjs';
import {createDistanceKernel,distanceBox,tryDistanceKernel,tiltedHeader,slabWords} from './trajectory-kernel.mjs';
import {scanInput} from './trajectory-scan-input.mjs';

const pause = () => new Promise(resolve => setTimeout(resolve,0));

export function rdfRadiusLimit(frame) {
    const axes = knownPeriodicAxes(frame);
    if (!frame?.cell || !axes.some(Boolean)) return null;
    const reach = coordinateTransform(frame.cell).fractionalReach(1);
    return Math.min(...reach.filter((_,i) => axes[i]).map(value => .5/value));
}

export function rdfRadiusSettings(limit,cutoff) {
    // Keep the same margin below the half-cell limit for both input fields.
    const range = limit*(1-1e-8);
    return {range,cutoff:Math.min(cutoff,range)};
}

export async function computeRdf(source,settings,options) {
    return collectRdf(source,settings,[{start:settings.start,end:settings.end}],false,options);
}

// Partition neighboring buckets by species. One 90 x 90 tile fits the
// bounded output buffer. A diagonal tile visits its upper triangle only.
function* rdfTiles(atoms,axes,cell,searchRadius,atomGroups,byGroups) {
    const cache=new WeakMap();
    function partitions(bucket) {
        let parts=cache.get(bucket);
        if (!parts) {
            const map=new Map();
            for (const i of bucket) {
                const label=atomGroups[i];
                if (!map.has(label)) map.set(label,[]);
                map.get(label).push(i);
            }
            parts=[...map];
            cache.set(bucket,parts);
        }
        return parts;
    }
    let blocks=0;
    for (const [left,right] of nearbyPairBlocks(atoms,axes,cell,searchRadius)) {
        // Sparse or disjoint species may have no matching tiles for a long time.
        if (++blocks%256===0) yield null;
        const A=partitions(left), B=partitions(right);
        for (const [a,from] of A) for (const [b,to] of B) {
            if (left===right && a>b) continue;
            const matching=a<=b ? byGroups.get(a)?.get(b) : byGroups.get(b)?.get(a);
            if (!matching) continue;
            for (let x=0;x<from.length;x+=90) for (let y=from===to?x:0;y<to.length;y+=90) {
                const diagonal=from===to && x===y;
                const rows=Math.min(90,from.length-x), cols=Math.min(90,to.length-y);
                if (diagonal && rows===1) continue;
                yield {from,to,x,y,rows,cols,diagonal,matching};
            }
        }
    }
}

// Validate the entire compacted tile BEFORE changing any histogram.
// Rows are emitted in strict row-major order. Discard a bad result even
// if the invalid record is last, then replay all pairs in this tile.
function validTile(codes,count,pairs,rows,cols,diagonal,bins,split) {
    if (!Number.isInteger(count) || count<0 || count>pairs || count>codes.length) return false;
    let previous=-1;
    for (let k=0;k<count;k++) {
        const word=codes[k], position=word>>>16, i=position>>>8, j=position&255;
        if (position<=previous || i>=rows || j>=cols || (diagonal && i>=j)) return false;
        previous=position;
        const code=word&0xffff;
        if (code===0xffff) continue;
        const half=code&0x7ff;
        if (code>=0x1000 || half>=bins*2) return false;
        // A cutoff straddling a half-bin permits either flag there.
        if (code&0x800 ? half>=split : half+1<=split) return false;
    }
    return true;
}

// One private buffer per scan. A failed tile is replayed in full before
// merging its counts. No changes to shell normalization or pair weights.
function rdfClassifier({radii,coordinationRadii,range,cutoff,distances,loadKernel,signal}) {
    const bins=radii.length, cutoffIndex=coordinationRadii.indexOf(cutoff);
    const split=cutoff/(.5*(range/bins));
    const index=new Map(coordinationRadii.map((r,i)=>[r,i]));
    const centers=[...radii,range].map(r=>index.get(r));
    let kernel,attempted=false;
    return async (atoms,cell,axes,magnitude,exact,accept)=>{
        if (!loadKernel || atoms.length<64 || range<1e-90 || range>1e90) return;
        const box=distanceBox(cell,axes);
        const header=box?null:tiltedHeader(cell,axes);
        if (!box && (!header || range/header.scale<1e-9 || range/header.scale>3)) return;
        const offset=header?slabWords:0;
        // The reference solver recovers decimal precision after translations.
        // Increase only the uncertainty band, never the physical cutoff.
        const guard=Math.max(2e-12*range,128*Number.EPSILON*Math.max(magnitude,header?header.scale:Math.max(...box)));
        if (!(guard<.25*(range/bins))) return;
        if (!attempted) {
            attempted=true;
            const lib=await tryDistanceKernel(loadKernel,signal);
            if (lib?.capacity>=8100 && lib.xyz instanceof Float64Array &&
                lib.rdfCodes instanceof Uint32Array && lib.rdfCodes.length>=8100 &&
                typeof lib.rdfBins==='function') kernel=lib;
        }
        if (!kernel) return;
        if (header && typeof kernel.tiltedRdfBins!=='function') return;
        const {xyz,rdfCodes}=kernel;
        header?.write(xyz);
        function pack(ids,start,n,offset) {
            for (let k=start;k<start+n;k++) {
                const p=atoms[ids[k]].position;
                xyz[offset++]=p[0];xyz[offset++]=p[1];xyz[offset++]=p[2];
            }
        }
        return ({from,to,x,y,rows,cols,diagonal,matching})=>{
            const pairs=diagonal ? rows*(rows-1)/2 : rows*cols;
            distances.total+=pairs;
            let count;
            if (kernel) {
                pack(from,x,rows,offset);
                pack(to,y,cols,offset+3*rows);
                try {
                    count=header ? kernel.tiltedRdfBins(rows,cols,diagonal,header.mask,bins,range,cutoff,guard)
                        : kernel.rdfBins(rows,cols,diagonal,box,bins,range,cutoff,guard);
                }
                catch { /* Trap: the output buffer may be partial. */ }
                signal?.throwIfAborted();
                if (!validTile(rdfCodes,count,pairs,rows,cols,diagonal,bins,split)) kernel=undefined;
            }
            if (!kernel) {
                for (let i=0;i<rows;i++) for (let j=diagonal?i+1:0;j<cols;j++) {
                    const a=from[x+i], b=to[y+j];
                    exact(Math.min(a,b),Math.max(a,b),matching);
                }
                return;
            }
            distances.classified+=pairs;
            for (let k=0;k<count;k++) {
                const word=rdfCodes[k], i=from[x+(word>>>24)], j=to[y+((word>>>16)&255)];
                if ((word&0xffff)===0xffff) {
                    distances.classified--;
                    exact(Math.min(i,j),Math.max(i,j),matching);
                    continue;
                }
                // Low 11 bits index half bins. The next center may follow the
                // extra cutoff, or be the inclusive outer endpoint.
                const half=word & 0x7ff, within=(word & 0x800)!==0;
                const first=centers[(half+1)>>1];
                accept(i,j,matching,half>>1,within ? Math.min(first,cutoffIndex) : first,within);
            }
        };
    };
}

async function collectRdf(source, {stride,range,bins,cutoff,mode,pairs,basis='element'}, windows, multi,
    {signal,progress,loadKernel=createDistanceKernel} = {}) {
    if (![stride,bins].every(Number.isSafeInteger) ||
        stride < 1 || bins < 8 || bins > 1000 || !Number.isFinite(range) || range <= 0 ||
        !Number.isFinite(cutoff) || cutoff <= 0 || cutoff > range || !['bulk','plane','counts'].includes(mode))
        throw new Error('请检查帧范围、采样间隔、半径（须为正）、分箱数和配位截断。');
    if (!windows.every(({start,end}) => [start,end].every(Number.isSafeInteger) && start >= 0 && end >= start && end < source.count))
        throw new Error('请选择有效的已索引帧范围。');
    if (!['element','type'].includes(basis)) throw new Error('请选择 RDF 的分组依据。');
    const typeBasis=basis==='type';
    const validLabel=typeBasis ? /^\S+$/ : /^[A-Za-z]{1,3}$/;
    if (!pairs.length || pairs.length > 12 || pairs.some(p => p.length !== 2 || p.some(label => !validLabel.test(label))))
        throw new Error(typeBasis ? '请输入 1–12 对原子类型，例如 1/2, 1/1。' : '请输入 1–12 对元素，例如 Li-O, Li-Li。');
    const keys = new Set(pairs.map(pair => JSON.stringify(pair)));
    if (keys.size !== pairs.length) throw new Error(typeBasis ? '请移除重复的类型对。' : '请移除重复的元素对。');
    const groupOf=typeBasis ? atom=>lammpsAtomGroup(atom,'type') : atom=>atom.element;
    const width = range/bins;
    const radii = Array.from({length:bins},(_,i) => (i+.5)*width);
    // Histogram values belong to shell centers. Coordination instead counts all
    // distances <= each labeled radius, including the exact cutoff and endpoint.
    const coordinationRadii = [...new Set([...radii,cutoff,range])].sort((a,b)=>a-b);
    const limits = coordinationRadii.map(coordinationLimit);
    const distances = {classified:0,total:0};
    const classify = rdfClassifier({radii,coordinationRadii,cutoff,range,distances,loadKernel,signal});
    const rangeLimit = coordinationLimit(range), cutoffLimit = coordinationLimit(cutoff);
    const dimension = mode === 'plane' ? 2 : 3;
    const shell = radii.map((_,i) => (dimension === 2 ? Math.PI : 4*Math.PI/3) *
        (((i+1)*width)**dimension-(i*width)**dimension));
    const precisionError='RDF 分箱超出数值精度范围，请调整最大半径或减少分箱数。';
    if (width<2**-1022 || radii[bins-1]>=range ||
        (mode!=='counts' && shell.some(v=>!(v>0 && Number.isFinite(v))))) throw Error(precisionError);
    const series = pairs.map(([a,b]) => ({a,b,label:a+(typeBasis ? ' / ' : '–')+b,values:new Float64Array(bins),
        integral:new Float64Array(coordinationRadii.length),distribution:new Map(),samples:0,coordSamples:0,centers:0,average:0}));
    const groups = windows.map((window,i) => ({...window,total:Math.floor((window.end-window.start)/stride)+1,axesKey:null,
        series:i === 0 ? series : series.map(row => ({...row,values:new Float64Array(bins),integral:new Float64Array(coordinationRadii.length),distribution:new Map()}))}));
    const schedule = new Map();
    for (const group of groups) for (let i=group.start;i<=group.end;i+=stride) {
        if (!schedule.has(i)) schedule.set(i,[]);
        schedule.get(i).push(group);
    }
    const included = new Set(pairs.flat());
    const byGroups = new Map();
    for (const [i,row] of series.entries()) {
        const [a,b]=[row.a,row.b].sort();
        if (!byGroups.has(a)) byGroups.set(a,new Map());
        const pairs=byGroups.get(a);
        if (!pairs.has(b)) pairs.set(b,[]);
        pairs.get(b).push(i);
    }
    const uniqueFrames = schedule.size;
    const frameIndexes = [...schedule.keys()].sort((a,b) => a-b);
    let units, done = 0;
    let yieldAt = performance.now()+25;
    for (const frameIndex of frameIndexes) {
        signal?.throwIfAborted();
        const frame = await scanInput(signal,()=>source.getFrame(frameIndex));
        signal?.throwIfAborted();
        const label = '第 '+(frameIndex+1)+' 帧';
        const frameUnits = isAngstrom(frame) ? 'Å' : frame.sourceUnits || frame.units || '原始长度单位';
        const axes = knownPeriodicAxes(frame), periodic = frame.cell?.filter((_,i) => axes[i]) || [];
        if (frame.cell && frame.pbcKnown && frame.pbcKnown.some(known => known !== true))
            throw new Error(label+'的周期边界未知，请先确认 LAMMPS 补充信息。');
        if (done && frameUnits !== units) throw new Error(label+'的长度单位发生变化。');
        units = frameUnits;
        const assigned = schedule.get(frameIndex), axesKey = axes.join();
        for (const group of assigned) {
            if (group.axesKey !== null && group.axesKey !== axesKey) throw new Error(label+'的周期轴在同一统计区间内发生变化。');
            group.axesKey = axesKey;
        }
        if (mode !== 'counts' && periodic.length !== dimension)
            throw new Error(label+'需要 '+dimension+' 个已确认的周期轴。可改用其它统计方式。');
        let areaOrVolume = 1, normal;
        if (mode === 'bulk') {
            areaOrVolume = Math.abs(dot(frame.cell[0],cross(frame.cell[1],frame.cell[2])));
        } else if (mode === 'plane') {
            normal = cross(periodic[0],periodic[1]);
            areaOrVolume = norm(normal);
            normal = normal.map(x => x/areaOrVolume);
        }
        if (!(areaOrVolume > 0) || !Number.isFinite(areaOrVolume)) throw new Error(label+'的晶胞退化。');
        if (periodic.length) {
            const maximum = rdfRadiusLimit(frame);
            if (range > maximum*(1+2e-12))
                throw new Error(label+'的周期半径上限为 '+Number(maximum.toPrecision(5))+' '+units+'，请减小最大半径。');
        }
        const atoms = [], atomGroups=[];
        let magnitude=range;
        const indexes = new Map();
        for (const atom of frame.atoms) {
            const group=groupOf(atom);
            if (!included.has(group)) continue;
            if (!indexes.has(group)) indexes.set(group,[]);
            indexes.get(group).push(atoms.length);
            atomGroups.push(group);
            const p=atom.position;
            if (!p || p.length!==3 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2]))
                throw new Error(label+'原子坐标必须是三个有限数。');
            const height=normal ? dot(normal,p) : 0;
            const site=normal ? {...atom,position:p.map((x,i)=>x-height*normal[i])} : atom;
            const q=site.position;
            magnitude=Math.max(magnitude,Math.abs(q[0]),Math.abs(q[1]),Math.abs(q[2]));
            atoms.push(site);
        }
        const participating = new Map();
        for (const [i,row] of series.entries()) {
            const centers = indexes.get(row.a) || [];
            const neighbors = Math.max(0,(indexes.get(row.b)?.length || 0)-(row.a === row.b ? 1 : 0));
            if (centers.length) participating.set(i,{centers,neighbors,
                histogram:new Float64Array(bins),coordination:new Float64Array(coordinationRadii.length),nearest:new Uint32Array(atoms.length)});
        }
        const pairDistance = coordinationDistanceSolver(frame.cell,axes);
        function exact(i,j,matching) {
            const distance = pairDistance(atoms[i].position,atoms[j].position);
            if (!Number.isFinite(distance)) throw new Error(label+'无法确定最小镜像。');
            if (distance > rangeLimit) return;
            // [left, right), except the inclusive outer endpoint. A decimal
            // tie (e.g. 2.8 / 0.1) may otherwise round into the preceding bin.
            const bin = Math.min(bins-1,Math.floor(coordinationLimit(distance/width)));
            // Only the extra cutoff and the center of this shell can precede
            // the first applicable sample beyond the lower bound `bin`.
            let first = bin;
            while (distance > limits[first]) first++;
            accept(i,j,matching,bin,first,distance<=cutoffLimit);
        }
        function accept(i,j,matching,bin,first,withinCutoff) {
            for (const iRow of matching) {
                const row = series[iRow], data = participating.get(iRow);
                if (!data) continue;
                const identical = row.a === row.b;
                data.histogram[bin] += identical ? 2 : 1;
                data.coordination[first] += identical ? 2 : 1;
                if (withinCutoff) {
                    data.nearest[atomGroups[i] === row.a ? i : j]++;
                    if (identical) data.nearest[j]++;
                }
            }
        }
        const batch=participating.size && await classify(atoms,frame.cell,axes,magnitude,exact,accept);
        const searchRadius=coordinationSearchRadius(range,magnitude);
        let checked = 0;
        if (batch) {
            for (const tile of rdfTiles(atoms,axes,frame.cell,searchRadius,atomGroups,byGroups)) {
                if (tile) {
                    batch(tile);
                    checked+=tile.rows*tile.cols;
                }
                if (!tile || checked>=8192) {
                    checked=0;
                    if (performance.now()>=yieldAt) { await pause(); signal?.throwIfAborted(); yieldAt=performance.now()+25; }
                }
            }
        } else if (participating.size) for (const [i,j] of nearbyPairs(atoms,axes,frame.cell,searchRadius)) {
            if (++checked % 8192 === 0 && performance.now()>=yieldAt) {
                await pause(); signal?.throwIfAborted(); yieldAt=performance.now()+25;
            }
            const a=atomGroups[i], b=atomGroups[j];
            const matching=a<=b ? byGroups.get(a)?.get(b) : byGroups.get(b)?.get(a);
            if (!matching) continue;
            distances.total++;
            exact(i,j,matching);
        }
        for (const [i,{centers,neighbors,histogram,coordination,nearest:coord}] of participating) {
            const target = assigned.map(group => group.series[i]);
            const normalize=mode==='counts' || neighbors>0;
            for (let k=0;k<bins;k++) {
                const density = histogram[k]/centers.length;
                const value=mode==='counts' ? density : normalize ? density*areaOrVolume/(neighbors*shell[k]) : 0;
                if (normalize && mode!=='counts' && !Number.isFinite(neighbors*shell[k])) throw Error(precisionError);
                for (const row of target) {
                    row.values[k] += value;
                    if (!Number.isFinite(row.values[k])) throw Error(precisionError);
                }
            }
            const distribution = new Map();
            let sum = 0;
            for (const center of centers) {
                const number = coord[center];
                distribution.set(number,(distribution.get(number) || 0)+1);
                sum += number;
            }
            for (const row of target) {
                for (let k=0;k<coordination.length;k++) row.integral[k] += coordination[k];
                for (const [n,count] of distribution) row.distribution.set(n,(row.distribution.get(n) || 0)+count);
                row.average += sum;
                row.centers += centers.length;
                if (normalize) row.samples++;
                row.coordSamples++;
            }
        }
        done++;
        progress?.(done,uniqueFrames);
        if (done<uniqueFrames && performance.now() >= yieldAt) { await pause(); yieldAt = performance.now()+25; }
        signal?.throwIfAborted();
    }
    for (const group of groups) for (const row of group.series) {
        if (!row.samples) throw new Error((group.name ? '「'+group.name+'」' : '帧范围内')+'没有可统计的 '+row.label+' 原子对。');
        for (let k=0;k<bins;k++) row.values[k] /= row.samples;
        // Weight each center once, as in the exact coordination distribution,
        // even when atom counts change between sampled frames.
        let cumulative = 0;
        for (let k=0;k<row.integral.length;k++) {
            cumulative += row.integral[k];
            row.integral[k] = cumulative/row.centers;
        }
        row.average /= row.centers;
        row.distribution = [...row.distribution].sort(([a],[b]) => a-b);
    }
    const total = groups.reduce((sum,group) => sum+group.total,0);
    const start = Math.min(...groups.map(group => group.start)), end = Math.max(...groups.map(group => group.end));
    return {radii,coordinationRadii,units,mode,basis,start,end,stride,range,bins,cutoff,total,uniqueFrames,distances,
        ...(multi ? {windows:groups.map(({name,start,end,total})=>({name,start,end,total})),
            series:groups.flatMap(group => group.series.map(row => ({...row,window:group.name,label:group.name+' · '+row.label})))} : {series})};
}

export function rdfData(result, coordination = false) {
    const {radii,series,units,mode,basis,start,end,stride,cutoff} = result;
    const rows = ['# Frames '+(start+1)+'–'+(end+1)+'; stride='+stride+'; mode='+mode+'; radius in '+units+'; coordination cutoff='+cutoff];
    if (basis==='type') rows.push('# Pair basis: LAMMPS atom type; center / neighbor');
    const pairLabel=row=>row.a+(basis==='type' ? ' / ' : '-')+row.b;
    if (Number.isFinite(result.range)) rows.push('# Maximum radius='+result.range+' '+units+'; bins='+result.bins);
    for (const window of result.windows || []) rows.push('# '+window.name+': frames '+(window.start+1)+'–'+(window.end+1)+'; sampled='+window.total);
    if (coordination) {
        rows.push('# Coordination cutoff='+cutoff,
            result.windows ? 'window\tpair\tcoordination\tsamples\tfraction' : 'pair\tcoordination\tsamples\tfraction');
        for (const row of series) for (const [number,count] of row.distribution) {
            rows.push([...(result.windows ? [row.window] : []),pairLabel(row),number,count,count/row.centers].join('\t'));
        }
    } else {
        rows.push('# Cumulative coordination counts distances <= r per sampled center. Histogram columns are blank outside bin centers.');
        rows.push(['r', ...series.flatMap(row => {
            const label = (row.window ? row.window.replace(/\s+/g,'_')+'_' : '')+pairLabel(row);
            return [label+(mode === 'counts' ? '_count_per_center' : '_g_r'),label+'_cumulative_coordination'];
        })].join('\t'));
        let bin = 0;
        (result.coordinationRadii ?? radii).forEach((r,i) => {
            const center = radii[bin] === r;
            rows.push([r,...series.flatMap(row => [center ? row.values[bin] : '',row.integral[i]])].join('\t'));
            if (center) bin++;
        });
    }
    return rows.join('\n')+'\n';
}

export async function computeRdfWindows(source,settings,options) {
    const windows = settings.windows;
    if (!windows?.length) return computeRdf(source,settings,options);
    if (windows.length > 6 || windows.length*settings.pairs.length > 48 ||
        new Set(windows.map(window => window.name)).size !== windows.length ||
        windows.some(window => !/^[^\x00-\x1f]{1,24}$/.test(window.name) ||
            ![window.start,window.end].every(Number.isSafeInteger) || window.start < 0 || window.end < window.start || window.end >= source.count))
        throw Error('最多比较 6 个名称唯一的已索引帧区间，曲线合计最多 48 条。');
    return collectRdf(source,settings,windows,true,options);
}

export function rdfFirstShell(result,series) {
    const values = series.values;
    if (values.length < 8) return null;
    const smoothed = values.map((value,i) => ((values[i-1] ?? value)+2*value+(values[i+1] ?? value))/4);
    let maximum = 0;
    for (const n of smoothed) maximum = Math.max(maximum,n);
    if (maximum <= 0) return null;
    const peak = smoothed.findIndex((value,i) => i>0 && i<values.length-2 && value >= .12*maximum &&
        value > smoothed[i-1] && value >= smoothed[i+1]);
    if (peak < 0) return null;
    let valley = -1;
    for (let i=peak+1;i<values.length-2;i++) {
        if (smoothed[i] < smoothed[i-1] && smoothed[i] <= smoothed[i+1] &&
            smoothed[peak]-smoothed[i] > .15*smoothed[peak]) { valley = i; break; }
    }
    return {peak:result.radii[peak],valley:valley < 0 ? null : result.radii[valley]};
}
