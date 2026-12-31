import {requireOrderedOccupancy} from './site-occupancy.mjs';
import {coordinateTransform,knownPeriodicAxes} from './geometry-edit.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {detectStructure,exportWorkbenchStructure,parseStructure} from './index.mjs';
import {isAngstrom,nearestImageSolver,sub} from './visual/bonds.mjs';
import {batchArchive,batchStem} from './batch.mjs';

const fullMask=[true,true,true];
const unitAxes=[[1,0,0],[0,1,0],[0,0,1]];
const neighbors=[-1,0,1];
const cap=20000;
const budget=4_000_000;
const archiveLimit=63*1024*1024;
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
const sorted=indexes=>indexes.sort((a,b)=>a-b);
const wrap=n=>n-Math.floor(n);

export function canDeduplicateDoping(frame) {
    return Boolean(frame?.cell && isAngstrom(frame) && knownPeriodicAxes(frame).every(Boolean));
}

export function dopingElements(host,dopant) {
    const from=normalizeElementSymbol(host),to=normalizeElementSymbol(dopant);
    if (!from || !to || from===to) throw Error('请填写两个不同的有效元素符号。');
    return {from,to};
}

export function substituteSites(frame,from,to,indexes) {
    ({from,to}=dopingElements(from,to));
    return replaceSites(frame,from,to,indexes);
}

// An unidentified input site can be assigned its actual element. Removing
// the identity of a known element, even temporarily, invalidates chemistry.
export function editSiteElement(frame,index,to) {
    const atom=frame.atoms[index];
    if (atom.element===to) return frame;
    if (atom.element && normalizeElementSymbol(atom.element)===atom.element)
        return replaceSites(frame,atom.element,to,[index]);
    const atoms=frame.atoms.slice();
    atoms[index]={...atom,element:to};
    return {...frame,atoms};
}

function replaceSites(frame,from,to,indexes) {
    const chosen=new Set(indexes);
    if (!chosen.size || [...chosen].some(i=>!Number.isInteger(i) || frame.atoms[i]?.element!==from))
        throw Error('所选位点须属于待替换元素。');
    const atoms=frame.atoms.map((atom,i)=>{
        const {force,moment,...site}=atom;
        if (!chosen.has(i)) return site;
        const {type,typeLabel,label,mass,charge,velocity,cp2kVelocity,temperature,...replacement}=site;
        if (replacement.pdb) {
            const {name,charge,chargeOccupancy,...pdb}=replacement.pdb;
            replacement.pdb=pdb;
        }
        return {...replacement,element:to};
    });
    const {forceUnit,momentUnit,symmetry,standardization,...structure}=frame;
    const losses=new Set(frame.losses ?? []);
    if (frame.atoms.some(atom=>atom.force || atom.moment!==undefined)) losses.add('结构成分变化后，原计算的力和磁矩已清除。');
    if ([...chosen].some(i=>{
        const atom=frame.atoms[i];
        return atom.pdb?.charge || atom.pdb?.chargeOccupancy!=null ||
            ['type','typeLabel','mass','charge','velocity','cp2kVelocity'].some(key=>atom[key]!==undefined);
    }))
        losses.add('被替换位点的类型、质量、电荷和速度已清除。');
    return {...structure,atoms,speciesChanged:true,losses:[...losses]};
}

// Grid keys are fractional only when a cell is present. Final distances are Cartesian.
function siteLookup(frame,tolerance) {
    const axes=knownPeriodicAxes(frame);
    const convert=frame.cell ? coordinateTransform(frame.cell,frame.origin) : null;
    const direct=position=>convert ? convert.toFractional(position) : position;
    const nearest=nearestImageSolver(frame.cell,axes);
    const reach=convert ? convert.fractionalReach(tolerance) : [tolerance,tolerance,tolerance];
    const bins=reach.map((width,i)=>axes[i] ? Math.max(1,Math.min(1e9,Math.floor(1/width))) : 0);
    const width=reach.map((value,i)=>bins[i] ? 1/bins[i] : value);
    const cube=position=>direct(position).map((value,i)=>Math.floor((bins[i] ? wrap(value) : value)/width[i]));
    const keyOf=indices=>indices.map((n,i)=>bins[i] ? (n+bins[i])%bins[i] : n).join(',');
    const slots=new Map();
    for (const [index,atom] of frame.atoms.entries()) {
        const key=keyOf(cube(atom.position));
        if (!slots.has(key)) slots.set(key,[]);
        slots.get(key).push(index);
    }
    return position=>{
        const [a,b,c]=cube(position),visited=new Set();
        let match=-1;
        for (const i of neighbors) for (const j of neighbors) for (const k of neighbors) {
            const key=keyOf([a+i,b+j,c+k]);
            if (visited.has(key)) continue;
            visited.add(key);
            for (const index of slots.get(key) ?? []) if (nearest(sub(position,frame.atoms[index].position))?.length<=tolerance) {
                if (match!==-1) return -2;
                match=index;
            }
        }
        return match;
    };
}

// Moyo emits a column-major rotation in the parent cell's fractional basis.
const rotate=(r,[x,y,z])=>[0,1,2].map(i=>r[i]*x+r[i+3]*y+r[i+6]*z);
const siteKind=atom=>JSON.stringify([atom.element,atom.type,atom.typeLabel,atom.mass,atom.charge,atom.pdb?.charge || null,
    atom.pdb?.chargeOccupancy,atom.occupancy,atom.movable ?? fullMask]);

async function symmetryPermutations(frame,host,tolerance,basis,lookup,signal) {
    if (!canDeduplicateDoping(frame)) throw Error('晶体对称去重需要已确认的 Å 坐标及三个周期轴。');
    const {analyzeCrystalCell}=await import('./standardize.mjs');
    signal?.throwIfAborted();
    const keys=frame.atoms.map(siteKind);
    const {input,result}=await analyzeCrystalCell(frame,tolerance,keys);
    if (result.operations.length*frame.atoms.length>budget) throw Error('对称匹配工作量过大。请缩小模板，或改用位点编号去重。');
    const convert=coordinateTransform(frame.cell), absolute=coordinateTransform(frame.cell,frame.origin);
    const partial=[...new Map(frame.atoms.map(atom=>[String(atom.movable),atom.movable])).values()]
        .filter(mask=>mask?.some(Boolean) && mask.some(value=>!value));
    const directions=unitAxes.map(vector=>basis==='lattice' ? vector : convert.toFractional(vector));
    const maps=[];
    const known=new Set([host.join(',')]);
    let nextYield=performance.now()+20;
    for (const {rotation,translation} of result.operations) {
        signal?.throwIfAborted();
        const moved=directions.map(vector=>{
            const direction=rotate(rotation,vector);
            return basis==='lattice' ? direction : convert.toCartesian(direction);
        });
        if (partial.some(mask=>moved.some((vector,i)=>mask[i] && vector.some((value,j)=>!mask[j] && Math.abs(value)>1e-8)))) continue;
        const permutation=new Int32Array(frame.atoms.length);
        const covered=new Uint8Array(frame.atoms.length);
        for (const [index,position] of input.positions.entries()) {
            const target=absolute.toCartesian(rotate(rotation,position).map((x,i)=>wrap(x+translation[i])));
            const match=lookup(target);
            if (match<0 || covered[match] || keys[index]!==keys[match]) throw Error('当前容差无法唯一匹配对称位点。请调整容差，或改用位点编号去重。');
            permutation[index]=match; covered[match]=1;
        }
        const signature=host.map(index=>permutation[index]).join(',');
        if (!known.has(signature)) {
            known.add(signature);
            maps.push(permutation);
        }
        if (performance.now()>=nextYield) {await pause();nextYield=performance.now()+20;}
    }
    return maps;
}

function pattern(indexes,maps) {
    let key=indexes.join(',');
    for (const map of maps) {
        const image=sorted(indexes.map(i=>map[i])).join(',');
        if (image<key) key=image;
    }
    return key;
}

function referenceSites(frame,source,lookup,from,to,count,tolerance) {
    const a=knownPeriodicAxes(frame),b=knownPeriodicAxes(source);
    if (!isAngstrom(source) || source.atoms.length!==frame.atoms.length || a.some((axis,i)=>axis!==b[i]) ||
        Boolean(source.cell)!==Boolean(frame.cell) || frame.cell?.some((row,i)=>row.some((n,j)=>Math.abs(n-source.cell[i][j])>tolerance)))
        throw Error('对照结构须采用同一晶胞基矢、周期边界和原子数量。');
    const shift=sub(frame.origin ?? [0,0,0],source.origin ?? [0,0,0]);
    const matched=new Set(), replaced=[];
    for (const atom of source.atoms) {
        const index=lookup(atom.position.map((n,i)=>n+shift[i]));
        if (index<0 || matched.has(index)) throw Error('对照结构的坐标无法与模板位点一一对应。');
        matched.add(index);
        const original=frame.atoms[index].element;
        if (atom.element===original) continue;
        if (original!==from || atom.element!==to) throw Error('对照结构的元素替换与当前方案不同。');
        replaced.push(index);
    }
    if (replaced.length!==count) throw Error('对照结构的替换数量与当前方案不同。');
    return sorted(replaced);
}

function combinationCount(n,k) {
    let total=1n;
    for (let i=1;i<=Math.min(k,n-k);i++) {
        total=total*BigInt(n-i+1)/BigInt(i);
        if (total>BigInt(cap)) return null;
    }
    return Number(total);
}

function randomGenerator(seed) {
    let state=seed>>>0;
    return ()=>{
        state=(state+0x6d2b79f5)>>>0;
        let value=Math.imul(state^(state>>>15),state|1);
        value^=value+Math.imul(value^(value>>>7),value|61);
        return ((value^(value>>>14))>>>0)/4294967296;
    };
}

function* choices(pool,count,random,enumerate) {
    const n=pool.length, inverted=count>n/2, k=inverted ? n-count : count;
    const subset=slots=>{
        if (!inverted) return sorted(slots.map(i=>pool[i]));
        const blocked=new Set(slots);
        return sorted(pool.filter((_,i)=>!blocked.has(i)));
    };
    if (enumerate) {
        for (let i=n-1;i>0;i--) {const j=Math.floor(random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
        const slots=Array.from({length:k},(_,i)=>i);
        for (;;) {
            yield subset(slots);
            let index=k-1;
            while (index>=0 && slots[index]===n-k+index) index--;
            if (index<0) return;
            slots[index]++;
            for (let j=index+1;j<k;j++) slots[j]=slots[j-1]+1;
        }
    }
    for (;;) {
        const slots=new Set();
        for (let i=n-k;i<n;i++) {
            const point=Math.floor(random()*(i+1));
            slots.add(slots.has(point) ? i : point);
        }
        yield subset([...slots]);
    }
}

export async function generateDoping(frame,settings,{signal,progress}={}) {
    const {from,to}=dopingElements(settings.from,settings.to);
    const {mode,count,requested,seed,symmetry,tolerance,basis,references=[]}=settings;
    if (!['manual','auto'].includes(mode) || !Number.isSafeInteger(seed) || seed<0 || seed>0xffffffff ||
        !Number.isInteger(requested) || requested<1 || requested>100 || !Number.isFinite(tolerance) || tolerance<.00001 || tolerance>.2)
        throw Error('请核对方案数量、随机种子和位点匹配容差。');
    const host=frame.atoms.flatMap((atom,i)=>atom.element===from ? [i] : []);
    const selected=new Set(settings.selected);
    const pool=settings.restrict || mode==='manual' ? host.filter(i=>selected.has(i)) : host.slice();
    const replacements=mode==='manual' ? pool.length : count;
    if (!Number.isInteger(replacements) || replacements<1 || replacements>pool.length)
        throw Error('替换数量须介于 1 和可用位点数之间。');
    requireOrderedOccupancy(frame);
    signal?.throwIfAborted();
    const match=symmetry || references.length ? siteLookup(frame,tolerance) : undefined;
    const maps=symmetry ? await symmetryPermutations(frame,host,tolerance,basis,match,signal) : [];
    const seen=new Set();
    if (references.length && !isAngstrom(frame)) throw Error('对照结构匹配需要已确认的 Å 坐标。');
    for (const file of references) {
        signal?.throwIfAborted();
        try {
            const parsed=parseStructure(file.text,detectStructure(file.name));
            if (parsed.count!==1 || parsed.trajectory) throw Error('请选择单帧结构作为对照。');
            seen.add(pattern(referenceSites(frame,parsed.getFrame(0),match,from,to,replacements,tolerance),maps));
        } catch (error) {throw Error(file.name+' · '+error.message);}
        await pause();
    }
    const excluded=seen.size, variants=[];
    const total=mode==='manual' ? 1 : combinationCount(pool.length,replacements);
    const limit=Math.max(1,Math.min(cap,Math.floor(budget/(replacements*Math.max(1,maps.length)))));
    const iterator=mode==='manual' ? [pool] : choices(pool,replacements,randomGenerator(seed),total!==null);
    let checked=0,nextYield=performance.now()+20;
    for (const sites of iterator) {
        signal?.throwIfAborted();
        const key=pattern(sites,maps);
        checked++;
        if (!seen.has(key)) {seen.add(key);variants.push(sites);}
        progress?.(checked,Math.min(total ?? limit,limit));
        if (variants.length===requested || checked>=limit) break;
        if (performance.now()>=nextYield) {await pause();nextYield=performance.now()+20;}
    }
    return {from,to,variants,replacements,hostCount:host.length,poolCount:pool.length,requested,seed,checked,excluded,
        symmetry,exhausted:total!==null && checked>=total,atomCount:frame.atoms.length};
}

export async function packDopingVariants(frame,result,{prefix,start,format,precision,constraintBasis},{signal,progress}={}) {
    const stem=batchStem(prefix);
    if (!Number.isSafeInteger(start) || start<0 || start>999999) throw Error('请填写有效的起始编号。');
    if (!['poscar','extxyz'].includes(format)) throw Error('请选择 POSCAR 或 ExtXYZ 作为掺杂方案格式。');
    const {variants,from,to,replacements,seed,symmetry,hostCount,poolCount,excluded,checked}=result;
    const warnings=new Set(), encoder=new TextEncoder(), entries=[], records=[];
    let size=22,yieldAt=performance.now()+20;
    const append=(name,text)=>{
        size+=encoder.encode(text).length+encoder.encode(name).length*2+76;
        if (size>archiveLimit) throw Error('掺杂 ZIP 过大，请减少方案数量后重新生成。');
        entries.push({name,text});
    };
    const total=variants.length+1;
    for (const [i,sites] of variants.entries()) {
        signal?.throwIfAborted();
        const model=substituteSites(frame,from,to,sites);
        const {text,extension,warnings:notes}=exportWorkbenchStructure(model,format,{precision,constraintBasis});
        const name=stem+'-'+(start+i)+extension;
        append(name,text);
        for (const note of notes ?? []) warnings.add(note);
        records.push(`${name}\t${JSON.stringify(sites.map(index=>frame.atoms[index].id))}`);
        progress?.(i+1,total);
        if (performance.now()>=yieldAt) {await pause();yieldAt=performance.now()+20;}
    }
    append('manifest.tsv',[`# ${from} -> ${to}; replacements=${replacements}; seed=${seed}; symmetry=${symmetry}`,
        `# host_sites=${hostCount}; allowed_sites=${poolCount}; excluded_patterns=${excluded}; checked=${checked}`,
        ...[...warnings].map(warning=>'# '+warning.replace(/\s+/g,' ')),'filename\tparent_atom_ids_json',...records,''].join('\n'));
    await pause();
    signal?.throwIfAborted();
    const bytes=await batchArchive(entries).arrayBuffer();
    signal?.throwIfAborted();
    progress?.(total,total);
    return {name:stem+'-doping.zip',bytes};
}
