import {requireOrderedOccupancy} from './site-occupancy.mjs';
import {coordinateTransform, knownPeriodicAxes} from './geometry-edit.mjs';
import {cross,dot,isAngstrom,nearestImageSolver,nearbyPairs,sub} from './visual/bonds.mjs';
import {elementStyle} from './visual/elements.mjs';

let library;
const axes = [true,true,true];
const matrix = flat => [0,3,6].map(offset => flat.slice(offset,offset+3));
const volume = cell => Math.abs(dot(cell[0],cross(cell[1],cell[2])));
async function symmetryLibrary() {
    if (!library) library = (async () => {
        const moyo = await import('./vendor/moyo/moyo_wasm.mjs');
        const url = new URL('./vendor/moyo/moyo_wasm_bg.wasm',import.meta.url);
        // Supplying bytes works in the packaged Electron renderer and in Node regression tests.
        const bytes = url.protocol === 'file:'
            ? await (await import('node:fs/promises')).readFile(url)
            : await (await fetch(url)).arrayBuffer();
        await moyo.default({module_or_path:bytes});
        return moyo;
    })().catch(error => { library = undefined; throw error; });
    return library;
}

export async function analyzeCrystalCell(frame, tolerance, siteKeys) {
    if (!Number.isFinite(tolerance) || tolerance < .00001 || tolerance > .2)
        throw new Error('识别容差范围为 0.00001–0.2 Å。');
    if (!isAngstrom(frame) || !knownPeriodicAxes(frame).every(Boolean) || !frame.cell)
        throw new Error('空间群识别需要已确认的 Å 坐标及三个周期轴。');
    if (!frame.atoms.length || frame.atoms.length > 10000)
        throw new Error('请选择包含 1–10000 个原子的三维周期结构。');
    requireOrderedOccupancy(frame);
    const species = [...new Set(frame.atoms.map(atom => atom.element))];
    if (species.some(element => !element || elementStyle(element).covalent == null))
        throw new Error('空间群识别需要已知的元素，请先确认元素映射。');
    const transform = coordinateTransform(frame.cell,frame.origin);
    const moyo = await symmetryLibrary();
    const keys=siteKeys ?? frame.atoms.map(atom=>atom.element);
    const numbers=new Map([...new Set(keys)].map((key,i)=>[key,i+1]));
    const input = {
        lattice:{basis:frame.cell.flat()},
        positions:frame.atoms.map(atom => transform.toFractional(atom.position).map(x => x-Math.floor(x))),
        numbers:keys.map(key=>numbers.get(key))
    };
    const result = moyo.analyze_cell(JSON.stringify(input),tolerance,'Standard');
    return {input,result,species};
}

export async function standardizeCrystal(frame, tolerance) {
    const {input,result,species}=await analyzeCrystalCell(frame,tolerance);
    const primitive = result.prim_std_cell;
    const cell = matrix(primitive.lattice.basis), toPrimitive = coordinateTransform(matrix(result.prim_std_linear));
    const toCartesian = coordinateTransform(cell);
    const wrap = position => position.map(x => x-Math.floor(x));
    const offset = primitive.positions.length;
    const points = [...primitive.positions.map(position => ({position:toCartesian.toCartesian(position)})),
        ...input.positions.map(position => ({position:toCartesian.toCartesian(wrap(toPrimitive.toFractional(sub(position,result.prim_std_origin_shift))))}))];
    const reach = Math.max(1e-7,3*result.symprec);
    const nearest = nearestImageSolver(cell,axes);
    const matches = Array(frame.atoms.length).fill(-1);
    for (const [i,j] of nearbyPairs(points,axes,cell,reach*(1+1e-10))) {
        if (i >= offset || j < offset || input.numbers[j-offset] !== primitive.numbers[i]) continue;
        if (nearest(sub(points[i].position,points[j].position))?.length <= reach)
            matches[j-offset] = matches[j-offset] === -1 ? i : -2;
    }
    const groups = primitive.positions.map(() => []);
    matches.forEach((value,i) => { if (value >= 0) groups[value].push(frame.atoms[i]); });
    const mapped = matches.filter(index => index >= 0).length;
    const complete = mapped === frame.atoms.length && groups.every(group => group.length);
    const original = {atoms:frame.atoms.length,volume:volume(frame.cell)};
    const scalarFields = [['mass','质量'],['type','类型']];
    const sourceFields = [['movable','固定约束'],...scalarFields,['label','自定义标签'],['velocity','速度']];
    const asFrame = (standard, name, linear, originShift, related) => {
        const cell = matrix(standard.lattice.basis);
        const convert = coordinateTransform(cell);
        const annotations = sourceFields.map(([key,label]) => ({
            key,label,source:frame.atoms.filter(atom => atom[key] != null).length,preserved:0,review:0
        }));
        const mappedGroups = related?.length === standard.positions.length && related.every((n,i) =>
            Number.isInteger(n) && primitive.numbers[n] === standard.numbers[i]);
        const atoms = standard.positions.map((position,index) => {
            const atom = {id:index+1,element:species[standard.numbers[index]-1],position:convert.toCartesian(position)};
            const group = mappedGroups ? groups[related[index]] : [];
            const first = group[0];
            for (const entry of annotations) {
                const {key} = entry;
                if (!entry.source || (complete && mappedGroups && !group.some(atom => atom[key] != null))) continue;
                const value = first?.[key];
                let transferable = complete && mappedGroups && value != null;
                if (key === 'movable') transferable &&= Array.isArray(value) && value.length === 3 &&
                    value.every(flag => flag === value[0] && typeof flag === 'boolean') && group.every(source => source.movable?.every(flag => flag === value[0]));
                else if (key === 'type' || key === 'mass') transferable &&= group.every(source => source[key] === value);
                else if (key === 'label') transferable &&= group.length === 1 && standard.positions.length === primitive.positions.length;
                else transferable = false;
                if (transferable) {
                    atom[key] = Array.isArray(value) ? [...value] : value;
                    entry.preserved++;
                } else entry.review++;
            }
            return atom;
        });
        const details = {linear:matrix(linear),originShift:[...originShift],volume:volume(cell),mapped,annotations:annotations.filter(row=>row.source)};
        return {title:name,atoms,cell,origin:[0,0,0],units:'angstrom',pbc:axes,pbcKnown:axes,
            warnings:[],symmetry:{number:result.number,symbol:result.hm_symbol},standardization:details};
    };
    return {number:result.number,symbol:result.hm_symbol,operations:result.operations.length,pearson:result.pearson_symbol,
        tolerance:result.symprec,orbits:new Set(result.orbits).size,siteOrbits:Array.from(result.orbits),
        original,rotation:matrix(result.std_rotation_matrix),
        reindexed:frame.explicitIds === true,withStep:frame.step != null,
        primitive:asFrame(primitive,'Primitive cell '+result.hm_symbol,result.prim_std_linear,result.prim_std_origin_shift,
            primitive.positions.map((_,i)=>i)),
        conventional:asFrame(result.std_cell,'Conventional cell '+result.hm_symbol,result.std_linear,result.std_origin_shift,
            result.mapping_std_prim)};
}
