// Generate conventional or alternate-setting crystals from explicit spglib Hall operations.
import {validateCifOperations,expandCifSites} from './cif-symmetry.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {writePoscar} from './vasp.mjs';

import {HALL_ROWS} from './vendor/spglib/space-groups.mjs';

function crystalSystem(number) {
    if (number<=2) return 'triclinic';
    if (number<=15) return 'monoclinic';
    if (number<=74) return 'orthorhombic';
    if (number<=142) return 'tetragonal';
    if (number<=167) return 'trigonal';
    if (number<=194) return 'hexagonal';
    return 'cubic';
}
function metricKind(system,choice) {
    if (system==='monoclinic') {
        const axis=/^-?([abc])[123]?$/.exec(choice)?.[1];
        if (!axis) throw Error('Invalid monoclinic Hall choice');
        return 'monoclinic-'+axis;
    }
    if (system==='trigonal') return choice==='R' ? 'rhombohedral' : 'hexagonal';
    return system;
}

// Hall serials are spglib table indices, not International Tables group numbers.
// A group-only input selects its first spglib setting. An explicit incompatible
// setting is an error, never a reason to switch origins, axes or space groups.
const byNumber=new Map(),byHall=new Map(),expressionsByHall=new Map();
export const NEW_STRUCTURE_SETTINGS=Object.freeze(HALL_ROWS.map(row=>{
    const [number,hall,short,full,name,hallSymbol,choice,xyz]=row;
    const system=crystalSystem(number),metric=metricKind(system,choice);
    const expressions=Object.freeze(xyz.split(';'));
    const setting=Object.freeze({number,hall,short,full,name,hallSymbol,choice,count:expressions.length,system,metric});
    if (byHall.has(hall)) throw Error('Duplicate Hall serial');
    if (!byNumber.has(number)) byNumber.set(number,[]);
    byNumber.get(number).push(setting);
    byHall.set(hall,setting);expressionsByHall.set(hall,expressions);
    return setting;
}));
for (const items of byNumber.values()) Object.freeze(items);
export const NEW_STRUCTURE_GROUPS=Object.freeze([...byNumber.values()].map(items=>items[0]));
if (NEW_STRUCTURE_GROUPS.length!==230 || NEW_STRUCTURE_SETTINGS.length!==530)
    throw Error('Incomplete space-group database');
export function newStructureSettings(number) {
    if (!byNumber.has(number)) throw Error('Invalid space-group number');
    return byNumber.get(number);
}
function resolveSetting(group,hall,tr) {
    const setting=hall===undefined ? byNumber.get(group)?.[0] : byHall.get(hall);
    if (!setting || setting.number!==group)
        throw Error(tr('空间群编号须为 1–230，且 Hall 序号必须属于所选空间群。','Select an IT number from 1–230 and a matching Hall setting.'));
    return setting;
}
export const MAX_NEW_SITES=128;
const MAX_IMAGES=2048;
const axes=[0,1,2],rad=Math.PI/180,zh=s=>s;
const clean=x=>Math.abs(x)<1e-14 ? 0 : x;
const wrap=x=>{const u=x-Math.floor(x);return u<1e-13 || 1-u<1e-13 ? 0 : u;};
const close=(a,b)=>axes.every(i=>Math.abs((a[i]-b[i])-Math.round(a[i]-b[i]))<=2e-6);
const validVector=v=>Array.isArray(v) && v.length===3 && axes.every(i=>Number.isFinite(v[i]));
const number=n=>String(n===0 ? 0 : n);
const cache=new Map();

export function newStructureTemplate(name='blank') {
    const atom=(element,t=0)=>({element,position:[t,t,t],occupancy:1});
    const presets=new Map([
        ['blank',[5,1,[]]],['fcc',[3.615,225,[atom('Cu')]]],['bcc',[2.866,229,[atom('Fe')]]],
        ['nacl',[5.64,225,[atom('Na'),atom('Cl',.5)]]]
    ]);
    if (!presets.has(name)) throw Error('Unknown structure template.');
    const [a,group,sites]=presets.get(name);
    return {lengths:[a,a,a],angles:[90,90,90],group,basis:'fractional',sites};
}

export function parseSiteNumber(value) {
    if (typeof value==='number') return value;
    if (typeof value!=='string' || value.length>48) return NaN;
    const text=value.trim();
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return Number(text);
    const match=/^([+-]?\d{1,12})\s*\/\s*(\d{1,12})$/.exec(text);
    return match && Number(match[2])!==0 ? Number(match[1])/Number(match[2]) : NaN;
}

// Validate even if this Hall setting was previously used with a different cell.
// For monoclinic choices the free angle is opposite the *selected* unique axis.
// Rhombohedral axes and hexagonal axes of the same IT group have distinct metrics.
function checkMetric({metric},lengths,angles,tr) {
    const [a,b,c]=lengths,[alpha,beta,gamma]=angles;
    const equal=(x,y)=>Math.abs(x-y)<=1e-11*Math.max(x,y);
    const right=angles.every(v=>equal(v,90));
    if (metric==='triclinic') return;
    if (metric.startsWith('monoclinic-')) {
        const axis=metric.at(-1);
        if (angles.some((v,i)=>'abc'[i]!==axis && !equal(v,90)))
            throw Error(tr('单斜晶胞：仅独特轴 '+axis+' 对应的夹角可偏离 90°。',
                'Monoclinic: only the angle opposite unique axis '+axis+' may differ from 90°.'));
    } else if (metric==='orthorhombic') {
        if (!right) throw Error(tr('正交晶胞要求三个夹角为 90°。','Orthorhombic axes require three 90° angles.'));
    } else if (metric==='tetragonal') {
        if (!right||!equal(a,b)) throw Error(tr('四方晶胞要求 a = b，三个夹角为 90°。','Tetragonal axes require a = b and three 90° angles.'));
    } else if (metric==='hexagonal') {
        if (!equal(a,b)||!equal(alpha,90)||!equal(beta,90)||!equal(gamma,120))
            throw Error(tr('六方轴要求 a = b，α = β = 90°，γ = 120°。','Hexagonal axes require a = b, α = β = 90°, γ = 120°.'));
    } else if (metric==='rhombohedral') {
        if (!equal(a,b)||!equal(b,c)||!equal(alpha,beta)||!equal(beta,gamma))
            throw Error(tr('菱方轴要求 a = b = c，α = β = γ。','Rhombohedral axes require a = b = c and α = β = γ.'));
    } else if (metric==='cubic') {
        if (!right||!equal(a,b)||!equal(b,c))
            throw Error(tr('立方空间群要求 a = b = c，三个夹角均为 90°。','Cubic groups require a = b = c and three 90° angles.'));
    } else throw Error('Unknown lattice metric');
}
export function newStructureCell({lengths,angles,group=1,hall},tr=zh) {
    const spaceGroup=resolveSetting(group,hall,tr);
    if (!validVector(lengths) || !lengths.every(v=>v>0 && v<=10000) ||
        !validVector(angles) || !angles.every(v=>v>0 && v<180))
        throw Error(tr('晶轴长度须大于 0 且不超过 10,000 Å，夹角须在 0° 与 180° 之间。',
            'Lengths must be in (0, 10,000] Å and angles strictly between 0° and 180°.'));
    checkMetric(spaceGroup,lengths,angles,tr);
    const [a,b,c]=lengths;
    const [ca,cb,cg]=angles.map(v=>clean(Math.cos(v*rad)));
    const sg=Math.sin(angles[2]*rad), cy=(ca-cb*cg)/sg;
    const cz=Math.sqrt(1-cb*cb-cy*cy);
    if (!(sg*cz>1e-7)) throw Error(tr('三个夹角不能构成非退化晶胞。','These angles do not form a nondegenerate cell.'));
    const cell=[[a,0,0],[b*cg,b*sg,0],[c*cb,c*cy,c*cz]];
    const transform=coordinateTransform(cell);
    return {cell,volume:a*b*c*sg*cz,transform,spaceGroup};
}

function operationSet(group,cell) {
    // Validate the exact database operations, including fractional screw/glide
    // translations. Only reuse a completed closure check for the same metric.
    const cached=cache.get(group.hall),metric=cell.flat().join(',');
    if (cached?.metric===metric) return cached;
    const expressions=expressionsByHall.get(group.hall);
    const entries=expressions.map((value,i)=>({value,id:String(i+1)}));
    const centring=group.hallSymbol.replace(/^-/,'')[0];
    const operations=validateCifOperations(entries,cell,{count:group.count,centring,
        identity:group.number===1,nonIdentity:group.number>1,inversion:group.number===2});
    const set={operations,expressions,metric};
    cache.set(group.hall,set);
    return set;
}

function parsePosition(position,idx,tr) {
    const v=Array.isArray(position) ? position.map(parseSiteNumber) : null;
    if (!validVector(v) || v.some(n=>Math.abs(n)>1e6))
        throw Error(tr('第 '+idx+' 行坐标无效，请填写三个数值或分数。','Row '+idx+': enter three finite coordinates or fractions.'));
    return v;
}

// Changing units in the editor converts numbers; it never just relabels them.
export function convertNewStructureSites(model,target,tr=zh) {
    const {transform}=newStructureCell(model,tr);
    if (![model.basis,target].every(b=>['fractional','cartesian'].includes(b))) throw Error(tr('请选择坐标系。','Select a coordinate basis.'));
    return model.sites.map((row,i)=>{
        const v=parsePosition(row.position,i+1,tr);
        const position=model.basis===target ? v : target==='cartesian' ? transform.toCartesian(v) : transform.toFractional(v);
        return {...row,position:position.map(clean)};
    });
}

export function buildNewStructure(model,tr=zh) {
    const {lengths,angles,basis='fractional',sites}=model;
    const {cell,volume,transform,spaceGroup}=newStructureCell(model,tr);
    if (!['fractional','cartesian'].includes(basis)) throw Error(tr('请选择坐标系。','Select a coordinate basis.'));
    if (!Array.isArray(sites) || sites.length<1 || sites.length>MAX_NEW_SITES)
        throw Error(tr('请输入 1 至 128 行位点。','Enter 1–128 site rows.'));
    const {operations,expressions}=operationSet(spaceGroup,cell);
    const orbits=[], independent=[], atoms=[], previewAtoms=[], duplicates=[], totals=new Map();
    let partial=false, wrapped=0, count=0;
    for (const [index,input] of sites.entries()) {
        const row=index+1, element=normalizeElementSymbol(input?.element);
        const prefix=tr('第 '+row+' 行：','Row '+row+': ');
        if (!element) throw Error(prefix+tr('请填写有效元素符号。','Enter a valid element symbol.'));
        const position=parsePosition(input.position,row,tr);
        const occ=parseSiteNumber(input.occupancy===undefined ? 1 : input.occupancy);
        if (!Number.isFinite(occ) || occ<=0 || occ>1)
            throw Error(prefix+tr('占位率须大于 0 且不超过 1。','Occupancy must be greater than 0 and at most 1.'));
        const raw=basis==='cartesian' ? transform.toFractional(position) : position;
        if (raw.some(x=>Math.abs(x)>1e6)) throw Error(prefix+tr('坐标超出支持范围。','Position exceeds the supported range.'));
        if (raw.some(x=>x< -1e-12 || x>=1)) wrapped++;
        const fractional=raw.map(wrap);
        const site={name:element+row,element,row,occupancy:occ,fractional};
        const positions=expandCifSites([site],operations,MAX_IMAGES).map(image=>image.fractional.map(wrap));
        // Compare representatives against complete orbits, not just the entered
        // x/y/z. Do not silently turn a duplicate row into extra occupancy.
        let orbit=orbits.find(o=>o.positions.some(v=>close(v,fractional)));
        if (orbit) {
            if (positions.length!==orbit.positions.length || !positions.every(p=>orbit.positions.some(q=>close(p,q))))
                throw Error(prefix+tr('接近特殊位置但不一致，请提高坐标精度。','Ambiguous special position. Use more precise coordinates.'));
            const existing=orbit.occupants.find(s=>s.element===element);
            if (existing) {
                if (existing.occupancy!==occ)
                    throw Error(prefix+tr('等价位点的同种元素占位率不一致。','Conflicting occupancies for the same element on equivalent sites.'));
                duplicates.push({row,original:existing.row});continue;
            }
            if (orbit.total+occ>1+1e-12) throw Error(prefix+tr('该等价位点的占位率之和超过 1。','Occupancies at this equivalent site exceed 1.'));
            site.fractional=orbit.positions[0].slice();
        } else {
            orbit={positions,occupants:[],total:0};
            orbits.push(orbit);
        }
        count+=positions.length;
        if (count>MAX_IMAGES) throw Error(tr('展开后超过 2,048 个原子条目，请减少位点。','Expansion exceeds 2,048 atom entries. Reduce the number of sites.'));
        orbit.total+=occ;
        orbit.occupants.push(site);
        site.multiplicity=positions.length;
        independent.push(site);
        if (occ!==1 || orbit.occupants.length>1) partial=true;
        totals.set(element,(totals.get(element)??0)+occ*positions.length);
        for (const f of orbit.positions) atoms.push({id:atoms.length+1,element,occupancy:occ,position:transform.toCartesian(f),sourceRow:row});
    }
    for (const o of orbits) {
        const main=o.occupants.reduce((a,b)=>a.occupancy>=b.occupancy ? a : b);
        for (const f of o.positions) previewAtoms.push({id:previewAtoms.length+1,element:main.element,
            position:transform.toCartesian(f),fractional:f,occupancy:o.total,occupants:o.occupants});
    }
    const frame={cell,origin:[0,0,0],pbc:[true,true,true],pbcKnown:[true,true,true],units:'angstrom',atoms};
    return {frame,previewFrame:{...frame,atoms:previewAtoms},spaceGroup,expressions,lengths:[...lengths],angles:[...angles],
        volume,sites:independent,partial,duplicates,wrapped,composition:Object.fromEntries(totals)};
}

export function exportNewStructure(model,format,tr=zh) {
    if (format==='poscar') {
        if (model.partial || model.frame.atoms.some(a=>a.occupancy!==1) || model.sites.some(s=>s.occupancy!==1))
            throw Error(tr('POSCAR 不支持部分或混合占位，请改用 CIF。','POSCAR cannot represent partial or mixed occupancy. Save a CIF instead.'));
        return {name:'POSCAR',text:writePoscar(model.frame,{precision:14})};
    }
    if (format!=='cif') throw Error(tr('仅支持 CIF 和 POSCAR。','Only CIF and POSCAR are supported.'));
    const g=model.spaceGroup;
    const lines=['data_MatHPC',...['a','b','c'].map((v,i)=>'_cell_length_'+v+' '+number(model.lengths[i])),
        ...['alpha','beta','gamma'].map((v,i)=>'_cell_angle_'+v+' '+number(model.angles[i])),
        '_space_group_IT_number '+g.number,
        "_space_group_name_H-M_alt '"+(g.system==='monoclinic'?g.full:g.name)+"'",
        "_space_group_name_Hall '"+g.hallSymbol+"'",
        '# spglib Hall serial '+g.hall+(g.choice ? ' ; choice '+g.choice : ''),
        'loop_','_space_group_symop_id','_space_group_symop_operation_xyz',
        ...model.expressions.map((value,i)=>(i+1)+" '"+value+"'"),
        'loop_','_atom_site_label','_atom_site_type_symbol','_atom_site_fract_x','_atom_site_fract_y','_atom_site_fract_z',
        '_atom_site_occupancy','_atom_site_site_symmetry_multiplicity',
        ...model.sites.map(s=>[s.name,s.element,...s.fractional.map(number),number(s.occupancy),s.multiplicity].join(' '))];
    return {name:'new-structure.cif',text:lines.join('\n')+'\n'};
}
