import {nonUnitOccupancy,unknownOccupancyIssue,xyzOccupancyWarning} from './site-occupancy.mjs';
import {registerCp2kCoordKind} from './cp2k-input.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {MAX_DECIMALS} from './precision.mjs';
import {cross,dot,norm} from './periodic-distance.mjs';
import {inspectContacts,inspectGap} from './structure-preflight-geometry.mjs';

const AXES=[0,1,2], formats=['poscar','cif','pdb','xyz','extxyz','cp2k','lammps-data'];
const triple=(v,ok)=>Array.isArray(v)&&v.length===3&&AXES.every(i=>ok(v[i]));
const xyz=v=>triple(v,Number.isFinite);
const flags=v=>triple(v,x=>typeof x==='boolean');
const validCell=cell=>{
    if(!triple(cell,xyz))return null;
    const volume=dot(cell[0],cross(cell[1],cell[2])),scale=cell.map(norm).reduce((a,b)=>a*b);
    return Number.isFinite(volume)&&Number.isFinite(scale)&&Math.abs(volume)>scale*1e-12?volume:null;
};
const fmt=x=>String(+x.toPrecision(7));
const clip=indices=>indices.slice(0,8);
const cellLink={cell:true};
const at=indices=>({indices:clip(indices),total:indices.length});

// Match the species grouping used by writePoscar. Accept only a label manifest;
// no filesystem access or POTCAR contents, and never echo unrecognised input.
function compareSpec(spec,groups,add) {
    const order=[...groups.keys()];
    if(!spec||typeof spec!=='string'||!spec.trim()){
        add('warning','spec-missing','未提供 POTCAR.spec，无法核对元素顺序。','No POTCAR.spec supplied; species order is unverified.');
        return 'missing';
    }
    const labels=spec.length<=4096?spec.trim().split(/\s+/):[];
    const species=labels.map(label=>{
        const hit=/^([A-Z][a-z]?)(?:_[A-Za-z0-9.+-]+)*(?:\.\d+)?$/.exec(label);
        return hit&&normalizeElementSymbol(hit[1]);
    });
    if(!species.length||species.some(s=>!s)){
        add('warning','spec-unreadable','清单含未知标记。仅填势名称，用空格或换行分隔。','Unrecognised manifest. Supply potential labels only, separated by whitespace.');
        return 'unverified';
    }
    const mismatch=order.flatMap((s,i)=>s===species[i]?[]:[groups.get(s)]);
    if(mismatch.length||order.length!==species.length){
        add('error','spec-order','POTCAR.spec 元素或顺序不符。POSCAR：'+order.join(' ')+'；清单：'+species.slice(0,120).join(' '),
            'POTCAR.spec species/order mismatch. POSCAR: '+order.join(' ')+'; manifest: '+species.slice(0,120).join(' '),at(mismatch));
        return 'mismatch';
    }
    add('info','spec-order','清单与 POSCAR 元素顺序一致：'+order.join(' ')+'。未核验势版本、泛函或实际 POTCAR。',
        'Manifest and POSCAR order agree: '+order.join(' ')+'. Variants, functional and actual POTCAR were not verified.');
    return 'match';
}

function checkAtoms(atoms,format,options,add) {
    const ids=new Map(),duplicates=new Set(),groups=new Map(),badPosition=[],badSpecies=[],missingId=[],
        badFlags=[],partial=[],fixed=[],disordered=[];
    const kinds=format==='cp2k'?new Map():null,kindConflicts=new Set();
    let regroup=false,last;
    for(let i=0;i<atoms.length;i++){
        const atom=atoms[i],id=atom?.id;
        if(id==null||String(id).trim()==='')missingId.push(i);
        else{
            const key=String(id);
            if(ids.has(key))duplicates.add(ids.get(key)).add(i);
            else ids.set(key,i);
        }
        if(!xyz(atom?.position))badPosition.push(i);
        const element=normalizeElementSymbol(atom?.element);
        if(!element||atom.element!==element)badSpecies.push(i);
        else{
            if(kinds){
                const {conflict}=registerCp2kCoordKind(kinds,atom,element,options.includeKinds,i);
                if(conflict)kindConflicts.add(conflict.index).add(i);
            }
            if(!groups.has(element))groups.set(element,i);
            else if(last!==element)regroup=true;
            last=element;
        }
        if(nonUnitOccupancy(atom))disordered.push(i);
        const m=atom?.movable;
        if(m===undefined)continue;
        if(!flags(m))badFlags.push(i);
        else if(m.includes(false)){fixed.push(i);if(m.includes(true))partial.push(i);}
    }
    if(duplicates.size)add('error','duplicate-id','多个原子共用同一 ID，无法唯一追踪。','Duplicate atom IDs prevent unique tracking.',at([...duplicates]));
    if(missingId.length)add('warning','missing-id','部分原子缺少 ID；下方使用源行号。','Some IDs are missing; links use source rows.',at(missingId));
    if(badPosition.length)add('error','coordinates','笛卡尔坐标必须是三个有限数。','Each Cartesian position needs three finite numbers.',at(badPosition));
    if(badSpecies.length)add(format==='lammps-data'?'warning':'error','species','请核对未映射或非标准元素符号。','Review unresolved or nonstandard element symbols.',at(badSpecies));
    if(kindConflicts.size)add('error','cp2k-kind','CP2K KIND 标签存在冲突。请为不同元素使用不同标签，同一标签请统一大小写。',
        'CP2K KIND labels conflict. Give different elements distinct labels and use consistent spelling for each label.',at([...kindConflicts]));
    const unknown=disordered.filter(i=>atoms[i].occupancy===null);
    if(unknown.length&&!['xyz','extxyz'].includes(format))add('error','occupancy',unknownOccupancyIssue,
        'Site occupancy is unknown. Check the source file before exporting fully occupied sites.',at(unknown));
    else if(disordered.length&&['poscar','cif','cp2k','lammps-data'].includes(format))add('error','occupancy','此导出不支持部分占位。','This writer does not support partial occupancy.',at(disordered));
    if(disordered.length&&['xyz','extxyz'].includes(format))add('warning','occupancy-loss',xyzOccupancyWarning,
        'XYZ and ExtXYZ exports omit occupancy and write one whole atom per site for geometry review only. Use PDB to retain known partial occupancies. Check unknown values in the source file.',at(disordered));
    if(badFlags.length)add('error','flags','每个约束标记须为三个布尔值。','Constraint flags must be three booleans per atom.',at(badFlags));
    const {basis,includeFixed=true}=options;
    const target=format==='poscar'?'lattice':format==='extxyz'?'cartesian':format==='cp2k'&&includeFixed?'cp2k':null;
    if(fixed.length&&!target)add('warning','constraint-loss','所选导出不保留这些固定约束。','These constraints are omitted in this export.',at(fixed));
    else if(partial.length){
        const supported=target==='cp2k'?(basis==='lattice'||(basis==='cartesian'&&options.aligned)):basis===target;
        if(!supported)add('error','constraint-basis','部分固定方向的坐标基未确认或与目标不兼容。请核对晶格轴和笛卡尔轴。','Partial constraints use an unknown or incompatible basis. Check lattice vs Cartesian axes.',{...at(partial),cell:true});
        else add('info','partial','部分固定方向：'+(basis==='lattice'?'晶格轴 a/b/c':'笛卡尔轴 X/Y/Z')+'。','Partial constraints: '+(basis==='lattice'?'lattice axes a/b/c':'Cartesian axes X/Y/Z')+'.',at(partial));
    }
    let manifest='not-applicable';
    if(format==='poscar'){
        if(regroup)add('warning','regroup','POSCAR 按元素首次出现顺序重排原子，请同步逐原子参数。','POSCAR regroups atoms by first-seen species. Realign per-site settings.');
        manifest=!badSpecies.length&&groups.size?compareSpec(options.spec,groups,add):'unverified';
    }
    return {positionsOk:!badPosition.length,hasFixed:fixed.length>0,manifest,order:[...groups.keys()]};
}

// Match the POSCAR writer's row vectors and decimal formatting. Keep only the
// fractional part as an integer so 0, 1 and -1 share the same periodic key.
function roundedCoincidences(frame,volume,precision){
    const [a,b,c]=frame.cell;
    const dual=[cross(b,c),cross(c,a),cross(a,b)].map(row=>row.map(v=>v/volume));
    const period=10n**BigInt(precision),slots=new Map(),repeated=new Set();
    for(const [i,atom] of frame.atoms.entries()){
        const key=dual.map(row=>{
            const f=dot(atom.position,row);
            if(!Number.isFinite(f)||Math.abs(f)>=1e21)throw new RangeError('fractional coordinate');
            const fixed=BigInt(f.toFixed(precision).replace('.',''));
            return (fixed%period+period)%period;
        }).join(',');
        if(slots.has(key))repeated.add(slots.get(key)).add(i);
        else slots.set(key,i);
    }
    return [...repeated];
}

function checkGeometry(frame,options,add,result,positionsOk,hasFixed){
    const {cell,pbc,pbcKnown,origin}=frame;
    const {format,precision,cutoff,minVacuum,axis}=result;
    const crystal=format==='poscar'||format==='cif',cp2k=format==='cp2k';
    const native=format==='lammps-data',omitCell=format==='xyz'||(cp2k&&options.includeCell===false);
    const known=flags(pbc)&&(pbcKnown===undefined?!frame.lammps:flags(pbcKnown)&&pbcKnown.every(Boolean));
    const needsCell=crystal||native||(cp2k&&(options.scaled||(hasFixed&&options.includeFixed!==false)))||
        (!omitCell&&known&&pbc.some(Boolean));
    const volume=validCell(cell),validOrigin=origin==null||xyz(origin),angstrom=frame.units==='angstrom';
    if(!angstrom)add(native&&frame.lammps?'warning':'error','units','长度单位未确认是 Å，跳过距离与真空检查。','Lengths are not confirmed in Å. Contact and gap checks skipped.');
    if(!known)add(omitCell&&!frame.lammps||native||format==='xyz'?'warning':'error','pbc-unknown',
        '周期边界未确认，不把未知轴当作非周期轴。','PBC is unconfirmed; unknown axes are not treated as open.',cellLink);
    else if(crystal&&!pbc.every(Boolean))add('error','periodicity','当前格式要求三维周期边界，不能直接导出此结构。','This format requires 3D periodicity. The frame cannot be exported as-is.',cellLink);
    if((cell!=null&&!volume)||(needsCell&&!cell))add(!needsCell&&omitCell?'warning':'error','cell','所选晶胞缺失、奇异或数值无效。','The selected cell is missing, singular or numerically invalid.',cellLink);
    if(!validOrigin)add(omitCell?'warning':'error','origin','晶胞原点必须是三个有限数。','The cell origin must contain three finite values.',cellLink);
    else if(crystal&&origin?.some(x=>Math.abs(x)>1e-10))add('error','origin','该格式无法保留非零晶胞原点。','The format cannot preserve a nonzero cell origin.',cellLink);
    if(volume<0&&format==='poscar')add('error','handedness','POSCAR 需要右手晶胞。','POSCAR requires a right-handed cell.',cellLink);
    if(!Number.isInteger(precision)||precision<0||precision>MAX_DECIMALS)
        add('error','precision','导出精度无效。','Invalid export precision.');
    else if(volume&&!omitCell&&['poscar','extxyz','cp2k'].includes(format)){
        const rounded=validCell(cell.map(v=>v.map(n=>Number(n.toFixed(precision)))));
        if(!rounded||Math.sign(rounded)!==Math.sign(volume))add('error','rounded-cell','当前导出精度使晶胞退化或改变手性。','This precision collapses or flips the cell.',cellLink);
        else if(positionsOk&&Number.isFinite(cutoff)&&cutoff>0){
            const scale=format==='poscar'||(cp2k&&options.scaled)?Math.max(...cell.map(norm)):1;
            if(scale*10**(-precision)>cutoff*0.05){
                add('warning','coarse-precision','舍入步长相对较大，建议提高精度并复核输出坐标。','Coarse coordinate grid. Increase precision and recheck exported positions.');
                if(format==='poscar'){
                    try{
                        const repeated=roundedCoincidences(frame,volume,precision);
                        if(repeated.length)add('warning','rounded-overlap','按所选精度写出的 POSCAR 有周期等价的重合位置。','At this precision POSCAR contains coincident periodic sites.',at(repeated));
                    }catch{add('warning','rounded-unverified','无法确认舍入后的位置。','Could not verify rounded positions.');}
                }
            }
        }
    }
    if(omitCell&&cell)add('warning','cell-loss','此导出不含晶胞及周期边界。','This export omits cell and PBC.',cellLink);
    if(!positionsOk||!angstrom||!validOrigin||!frame.atoms.length||!known||(!volume&&(cell!=null||needsCell||pbc.some(Boolean)))) {
        add('warning','unchecked','结构信息不足，短接触和真空未核验。','Insufficient geometry; contacts and vacuum not checked.',cellLink);
        return;
    }
    const effective=crystal?[true,true,true]:pbc;
    result.pbc=effective.slice();
    if(crystal&&!pbc.every(Boolean))add('info','target-pbc','仅模拟目标格式的三维周期镜像，不更改源边界。','Geometry below assumes hypothetical 3D target images. Source PBC is unchanged.',cellLink);
    if(!Number.isFinite(cutoff)||cutoff<=0||cutoff>10)
        add('warning','cutoff','短接触阈值应在 (0, 10] Å，未检查。','Contact threshold must be in (0, 10] Å. Not checked.');
    else{
        const scan=inspectContacts(frame,effective,cutoff);
        result.contacts=scan.contacts;result.complete=scan.complete;result.checked=scan.checked;result.count=scan.count;
        if(scan.self&&scan.self.distance<cutoff){
            result.self=scan.self;
            const d=fmt(scan.self.distance);
            add('warning','self-image','同一原子的周期镜像仅相距 '+d+' Å，示例见第 1 行。','A periodic self image is only '+d+' Å away (example: row 1).',{indices:[0],cell:true});
        }
        for(const hit of scan.contacts){
            const d=fmt(hit.distance),shift=' ['+hit.shift.join(', ')+']';
            add('warning','contact','短接触 '+d+' Å；第二个原子的镜像平移'+shift+'。','Close contact: '+d+' Å; second atom image shift'+shift+'.',{indices:hit.indices});
        }
        if(scan.count>scan.contacts.length)add('info','examples','检出 '+scan.count+' 对，仅展示最短的 '+scan.contacts.length+' 对。','Detected '+scan.count+' pairs; showing the shortest '+scan.contacts.length+'.');
        if(!scan.complete)add('warning','incomplete',scan.reason==='limit'?'达到检查上限，可能还有未发现的短接触。':'无法可靠求解全部周期距离，检查未完成。',
            scan.reason==='limit'?'Scan limit reached. Additional contacts may exist.':'Numerical limits prevented a complete scan.',cellLink);
        else if(!scan.count&&!result.self)add('info','contact-clear','舍入前未发现小于 '+cutoff+' Å 的原子间距。','Before rounding, no contacts below '+cutoff+' Å.');
    }
    if(axis===null){
        add('info','axis-missing','未指定表面法向，真空未核验。','No surface normal selected. Vacuum not evaluated.');
    }else if(!volume||!AXES.includes(axis)||!Number.isFinite(minVacuum)||minVacuum<0||minVacuum>1000)
        add('warning','vacuum-input','请核对晶胞、法向和真空阈值（0–1000 Å）。','Check cell, surface normal and gap threshold (0–1000 Å).',cellLink);
    else{
        try{
            const gap=result.vacuum=inspectGap(frame,axis,effective[axis]),target={indices:gap.indices,cell:true};
            if(gap.outside)add('warning','outside','有原子超出非周期晶胞，无法确认真空间隙。','Atoms lie outside the open cell. Gap is unverified.',target);
            else{
                const small=gap.gap<minVacuum,d=fmt(gap.gap);
                const sides=gap.periodic?'':' ('+fmt(gap.lower)+' + '+fmt(gap.upper)+')';
                add(small?'warning':'info',small?'vacuum-small':'vacuum',
                    (gap.periodic?'沿法向的最大周期空隙 ':'非周期方向两侧余量之和 ')+d+sides+' Å'+(small?'，低于设定的 '+minVacuum+' Å。':'。'),
                    (gap.periodic?'Largest periodic gap along normal: ':'Total open margins: ')+d+sides+' Å'+(small?', below '+minVacuum+' Å.':'.'),target);
            }
        }catch{add('warning','vacuum-unverified','法向投影不可靠，真空未核验。','Unreliable projection. Vacuum not verified.',cellLink);}
    }
}

/** Read-only preflight. Indices are source rows, zero-based, never POSCAR rows.
 *  complete describes the distance scan only, not validity or convergence. */
export function structurePreflight(frame,options={}){
    const issues=[];
    const add=(level,code,zh,en,target={})=>issues.push({level,code,zh,en,indices:[],...target});
    const {format='poscar',cutoff=0.7,minVacuum=10,precision=10}=options;
    const slab=frame?.slab,auto=slab?.axis??(slab&&typeof slab==='object'&&(slab.indices||slab.vacuum!=null)?2:null);
    const axis=options.axis===undefined||options.axis==='auto'?auto:options.axis;
    const seed=options.seed??frame?.waterLayer?.seed;
    const atoms=Array.isArray(frame?.atoms)?frame.atoms:[];
    const result={issues,format:formats.includes(format)?format:'unknown',axis,cutoff,minVacuum,precision,
        basis:['cartesian','lattice'].includes(options.basis)?options.basis:'unknown',
        total:atoms.length,contacts:[],count:0,checked:0,complete:false,
        step:Number.isSafeInteger(frame?.step)?frame.step:null,seed:Number.isSafeInteger(seed)&&seed>=0?seed:null};
    if(result.format==='unknown')add('error','format','请选择可导出的格式。','Choose a supported output format.');
    if(!atoms.length)add('error','empty','没有可检查的原子。','No atoms to inspect.');
    else{
        const aligned=triple(frame?.cell,xyz)&&frame.cell.every((row,i)=>row.every((x,j)=>i===j||Math.abs(x)<1e-9));
        const check=checkAtoms(atoms,format,{...options,aligned},add);
        result.order=check.order;result.manifest=check.manifest;
        checkGeometry(frame,options,add,result,check.positionsOk,check.hasFixed);
        if(result.seed!==null)add('info','seed','记录的随机种子：'+result.seed+'。','Recorded seed: '+result.seed+'.');
        else if(frame.waterLayer||options.requireSeed)add('warning','seed-missing','未记录随机种子，不能据此重现水层。','No seed recorded; the water layer cannot be reproduced from this report.');
        if((options.axis===undefined||options.axis==='auto')&&AXES.includes(axis))
            add('info','axis-source','法向来自 slab 记录，请确认晶胞未换轴。','Normal taken from slab metadata. Check for later axis changes.',cellLink);
    }
    for(const [key,level] of [['errors','error'],['warnings','warning'],['info','info']])result[key]=issues.filter(i=>i.level===level);
    return result;
}

export function preflightDat(r){
    const num=x=>Number.isFinite(x)?x:'unknown';
    const lines=['# MatHPC Workbench | Structure preflight v1',
        '# Source atom rows are 1-based. No POSCAR regrouping or coordinate rounding applied to the contact scan.',
        '# Checks are not physical convergence tests. Neither POTCAR nor potential variants were verified.',
        '# format='+r.format+' atoms='+r.total+' precision='+num(r.precision)+' basis='+r.basis+' step='+num(r.step)+' seed='+num(r.seed),
        '# effective_pbc='+ (r.pbc?.map(x=>x?'T':'F').join('')??'unknown')+' species_order='+(r.order?.join(' ')||'unknown')+' spec='+(r.manifest||'unknown'),
        '# contact_cutoff_A='+num(r.cutoff)+' checked_candidates='+r.checked+' scan_complete='+r.complete+' distinct_pairs_below_cutoff='+r.count,
        '# normal_to_plane_opposite_axis='+(AXES.includes(r.axis)?'abc'[r.axis]:'unknown')+' min_gap_A='+num(r.minVacuum)+' projected_gap_A='+num(r.vacuum?.outside?null:r.vacuum?.gap),
        '# level\tcode\tsource_rows_sample\ttotal_rows\tmessage'];
    for(const i of r.issues)lines.push([i.level,i.code,i.indices.map(x=>x+1).join(',')||'-',i.total??i.indices.length,i.en].join('\t'));
    if(r.contacts.length||r.self){
        lines.push('# pair_examples\ti\tj\tdistance_A\tshift_a\tshift_b\tshift_c');
        for(const c of [...r.contacts,...(r.self?[{...r.self,indices:[0,0]}]:[])])
            lines.push(['pair',...c.indices.map(x=>x+1),c.distance,...c.shift].join('\t'));
    }
    return lines.join('\n')+'\n';
}
