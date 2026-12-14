import {coordinateTransform,knownPeriodicAxes} from './geometry-edit.mjs';
import {add,sub,isAngstrom,imagesWithinSolver} from './periodic-distance.mjs';
import {elementStyle} from './visual/elements.mjs';

// Conservative, local correspondence, not atom tracking. Do not remove a winning
// pair and then promote another atom's second choice: vacancies and duplicates
// would turn into apparently certain displacements.
const MAX_ATOMS = 10000, MAX_PAIRS = 250000, MAX_IMAGE_STEPS = 1500000;
const axes = [0,1,2];
const valid = v => Array.isArray(v) && v.length === 3 && axes.every(i => Number.isFinite(v[i]));
const origin = frame => frame.origin ?? [0,0,0];

function inspect(frame) {
    if (!isAngstrom(frame)) throw Error('按元素配对需要两份结构都使用 Å。');
    if (!Array.isArray(frame.atoms) || !frame.atoms.length || frame.atoms.length > MAX_ATOMS)
        throw RangeError('按元素配对要求每份结构有 1 至 10000 个原子。');
    if (!valid(origin(frame))) throw Error('晶胞原点无效。');
    const groups = new Map(), sites = [];
    for (const [index,atom] of frame.atoms.entries()) {
        if (!valid(atom?.position)) throw Error('原子坐标必须是三个有限数。');
        const element = elementStyle(atom.element).symbol;
        sites.push({index,element});
        if (element === 'X') continue; // e.g., unmapped LAMMPS types
        if (!groups.has(element)) groups.set(element,[]);
        groups.get(element).push(index);
    }
    return {groups,sites};
}

function commonAxes(left,right,periodic) {
    const a = knownPeriodicAxes(left), b = knownPeriodicAxes(right);
    if (a.some((flag,k) => flag !== b[k]) || periodic && !a.some(Boolean))
        throw Error('两份结构需要相同且已确认的周期边界。');
    if (a.some(Boolean)) {
        // Even with well-defined individual images, two different lattices
        // cannot share image indices. Never infer a strain, rotation or rebase.
        coordinateTransform(left.cell);
        coordinateTransform(right.cell);
        if (left.cell.some((v,i) => v.some((x,j) => {
            const y = right.cell[i][j];
            return Math.abs(x-y) > 1e-8*Math.max(1,Math.abs(x),Math.abs(y));
        }))) throw Error('最小镜像位移需要相同的晶胞与周期边界。');
    }
    return periodic === false ? [false,false,false] : a;
}

function alignmentFor(left,right,a,b,mode,i,j) {
    if (mode === 'coordinates') return {translation:[0,0,0]};
    if (mode === 'origin') return {translation:sub(origin(left),origin(right))};
    if (mode !== 'anchor' || !Number.isSafeInteger(i) || !Number.isSafeInteger(j) ||
        !a.sites[i] || a.sites[i].element === 'X' || a.sites[i].element !== b.sites[j]?.element)
        throw Error('请分别指定 A 和 B 中已知且同元素的参考原子。');
    return {translation:sub(left.atoms[i].position,right.atoms[j].position),
        reference:{index:i+1,targetIndex:j+1,id:left.atoms[i].id}};
}

function offer(site,candidate) {
    if (!site.first || candidate.distance < site.first.distance) {
        site.second = site.first;
        site.first = candidate;
    } else if (!site.second || candidate.distance < site.second.distance) {
        site.second = candidate;
    }
}

// Each site keeps its two closest candidates, including distinct images of the
// same atom. A near-tie just outside the cutoff also invalidates a match.
export function matchByElement(left,right,{cutoff=1,ambiguity=0.05,periodic,
    alignment='coordinates',anchor,targetAnchor}={}) {
    if (!(Number.isFinite(cutoff) && cutoff > 0 && cutoff <= 100 &&
        Number.isFinite(ambiguity) && ambiguity >= 0 && ambiguity <= 100))
        throw RangeError('最大配对距离须大于 0，歧义容差不能为负，两者均不得超过 100 Å。');
    const a = inspect(left), b = inspect(right), pbc = commonAxes(left,right,periodic);
    const {translation,reference} = alignmentFor(left,right,a,b,alignment,anchor,targetAnchor);
    const shifted = {...right,origin:add(origin(right),translation),
        atoms:right.atoms.map(atom => ({...atom,position:add(atom.position,translation)}))};
    if (!valid(shifted.origin) || shifted.atoms.some(atom => !valid(atom.position)))
        throw Error('对齐后的坐标超出范围。');
    let pairs = 0, budget = MAX_IMAGE_STEPS;
    for (const [element,group] of a.groups) pairs += group.length*(b.groups.get(element)?.length ?? 0);
    if (pairs > MAX_PAIRS) throw RangeError('同元素候选超过 25 万对，请缩小结构或按稳定 ID 配对。');
    const spend = () => {
        if (--budget < 0) throw RangeError('周期镜像过多，请减小配对距离或缩小结构。');
    };
    const search = imagesWithinSolver(left.cell,pbc);
    const eps = 1e-10, radius = cutoff+ambiguity+eps;
    for (const [element,group] of a.groups) {
        const others = b.groups.get(element);
        if (!others) continue;
        for (const i of group) for (const j of others) {
            const delta = sub(shifted.atoms[j].position,left.atoms[i].position);
            search(delta,radius,({delta,shift,length}) => {
                const candidate = {i,j,delta,shift,distance:length};
                offer(a.sites[i],candidate);
                offer(b.sites[j],candidate);
            },spend);
        }
    }
    const matches = [], unmatchedA = [], unmatchedB = [], ambiguousA = [], ambiguousB = [];
    const tied = s => s.second && s.second.distance-s.first.distance <= ambiguity+eps;
    function classify(sites,other,side,unmatched,ambiguous) {
        const key = side === 'A' ? 'j' : 'i';
        for (const s of sites) {
            const {index,element,first,second} = s;
            if (!first || first.distance > cutoff+eps) {
                const reason = element === 'X' ? 'unknown' : !other.groups.has(element) ? 'missing' : 'outside';
                unmatched.push({index,element,reason});
                continue;
            }
            const partner = other.sites[first[key]];
            if (tied(s) || tied(partner) || partner.first !== first) {
                const reason = tied(s) ? (first[key] === second[key] ? 'image' : 'tie') : 'contested';
                ambiguous.push({index,element,reason,candidate:first[key],distance:first.distance,
                    alternative:second?.[key],secondDistance:second?.distance});
            } else if (side === 'A') {
                const {i,j,delta} = first, atom = left.atoms[i], partnerAtom = shifted.atoms[j];
                const to = add(atom.position,delta);
                if (!valid(to)) throw Error('对齐后的坐标超出范围。');
                partnerAtom.position = to;
                matches.push({...first,element,id:atom.id,targetId:partnerAtom.id,from:atom.position,to});
            }
        }
    }
    classify(a.sites,b,'A',unmatchedA,ambiguousA);
    classify(b.sites,a,'B',unmatchedB,ambiguousB);
    return {left,right:shifted,vectors:matches,units:'Å',periodic:pbc.some(Boolean),alignment,translation,reference,
        correspondence:{matches,cutoff,ambiguity,pbc,unmatchedA,unmatchedB,ambiguousA,ambiguousB}};
}

export function correspondenceRows(result,ordered=result.vectors) {
    const c = result.correspondence;
    const rows = [
        '# Same-element reciprocal nearest; positions in angstrom; indices are 1-based; shifts apply to B after translation.',
        '# Alignment: '+result.alignment+(result.reference ? ' A'+result.reference.index+' B'+result.reference.targetIndex : '')+
            '; translation: '+result.translation.join(' ')+'; PBC: '+c.pbc.map(Number).join(' '),
        '# Cutoff: '+c.cutoff+'; ambiguity tolerance: '+c.ambiguity+'; matched: '+ordered.length+
            '; matched RMS: '+(result.rms ?? 'n/a'),
        'A_ordinal\tA_id\tB_ordinal\tB_id\telement\tdx\tdy\tdz\tdistance\tshift_a\tshift_b\tshift_c'
    ];
    const clean = id => String(id ?? '').replace(/[\t\n\r]/g,' ');
    for (const row of ordered) rows.push([row.i+1,clean(row.id),row.j+1,clean(row.targetId),
        row.element,...row.delta,row.distance,...row.shift].join('\t'));
    rows.push('# Excluded: side ordinal element status reason nearest_ordinal distance second_ordinal distance');
    for (const side of ['A','B']) for (const status of ['ambiguous','unmatched']) {
        for (const row of c[status+side]) rows.push(['#',side,row.index+1,row.element,status,row.reason,
            row.candidate == null ? '-' : row.candidate+1,row.distance ?? '-',
            row.alternative == null ? '-' : row.alternative+1,row.secondDistance ?? '-'].join('\t'));
    }
    return rows;
}
