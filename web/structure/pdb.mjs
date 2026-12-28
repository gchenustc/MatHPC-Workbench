import {unknownOccupancyIssue} from './site-occupancy.mjs';
import {cellFromParameters} from './vasp.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {cross} from './periodic-distance.mjs';
import {clockRecord} from './trajectory-clock.mjs';

const elements=new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' '));
const symbol=raw=>raw.charAt(0).toUpperCase()+raw.slice(1).toLowerCase();
const number=text=>text.trim() ? Number(text) : undefined;
const integer=text=>/^-?\d+$/.test(text.trim()) ? Number(text) : undefined;
const keyOf=(atom)=>[atom.pdb.chain,atom.pdb.sequence,atom.pdb.insertion,atom.pdb.residue,atom.pdb.name].join('|');
const altRank=atom=>atom.pdb.alt==='' ? 0 : atom.pdb.alt==='A' ? 1 : 2;
const cleaned=(value,size)=>String(value ?? '').replace(/[^\x20-\x7e]/g,' ').trim().slice(0,size);
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const hypot=v=>Math.hypot(...v);
const angle=(a,b)=>Math.acos(Math.max(-1,Math.min(1,dot(a,b)/(hypot(a)*hypot(b)))))*180/Math.PI;
const real='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[EeDd][+-]?\\d+)?';
const cp2kRemark=new RegExp('^REMARK\\s+Step\\s+(\\d+)\\s*,\\s*(?:time\\s*=\\s*('+real+')\\s*,\\s*)?E\\s*=\\s*('+real+')\\s*$','i');

export function cp2kPdbObservation(line) {
    const found=cp2kRemark.exec(line.trim());
    if (!found) return;
    const step=Number(found[1]),time=found[2] && Number(found[2].replace(/[dD]/,'e')),energy=Number(found[3].replace(/[dD]/,'e'));
    if (!Number.isSafeInteger(step) || !Number.isFinite(energy) || time!==undefined && !Number.isFinite(time)) return;
    return {step,time,energy};
}

export function parsePdbCell(line) {
    const values=[[6,15],[15,24],[24,33],[33,40],[40,47],[47,54]].map(([a,b])=>number(line.slice(a,b)));
    if (!values.every(Number.isFinite)) throw Error('PDB CRYST1 缺少有效的晶胞长度或夹角。');
    return values.every((value,j)=>value===(j<3 ? 1 : 90)) ? null : cellFromParameters(...values);
}

export function parsePdbAtom(line,lineNumber,{cp2k=false}={}) {
    const serial=integer(line.slice(6,11));
    if (!Number.isSafeInteger(serial) || serial<1) throw Error('PDB 第 '+lineNumber+' 行原子序号无效。');
    const position=[30,38,46].map(i=>number(line.slice(i,i+8)));
    if (!position.every(Number.isFinite)) throw Error('PDB 第 '+lineNumber+' 行笛卡尔坐标无效。');
    const raw=line.slice(12,16),name=raw.trim();
    const letters=raw.replace(/^[\s\d]+/,'').match(/[a-z]+/i)?.[0] || '';
    const prefix=raw[0]===' ' || /\d/.test(raw[0]) ? letters.slice(0,1) : letters.slice(0,2);
    const explicit=line.slice(76,78).trim(), first=explicit ? symbol(explicit) : symbol(prefix);
    const element=elements.has(first) ? first : !explicit && elements.has(symbol(letters.slice(0,1))) ? symbol(letters.slice(0,1)) : 'X';
    const occupancy=number(line.slice(54,60)),temperature=number(line.slice(60,66)),charge=line.slice(78,80).trim();
    const outsideOccupancy=occupancy<0 || occupancy>1;
    if (occupancy!==undefined && (!Number.isFinite(occupancy) || outsideOccupancy && !cp2k))
        throw Error('PDB 第 '+lineNumber+' 行占有率无效。');
    if (temperature!==undefined && !Number.isFinite(temperature)) throw Error('PDB 第 '+lineNumber+' 行 B 因子无效。');
    return {id:serial,element,position,...(name && {label:name}),...(occupancy!==undefined && !outsideOccupancy && {occupancy}),
        ...(temperature!==undefined && {temperature}),pdb:{record:line.slice(0,6).trim(),name:raw,
            alt:line.slice(16,17).trim(),residue:line.slice(17,20).trim(),chain:line.slice(21,22).trim(),
            sequence:integer(line.slice(22,26)),insertion:line.slice(26,27).trim(),charge:/^[1-9][+-]$/.test(charge) ? charge : '',
            ...(outsideOccupancy && {chargeOccupancy:occupancy})}};
}

export function parsePdb(text) {
    if (typeof text!=='string' || text.length>64*1024*1024) throw Error('PDB 文件超过当前读取上限。');
    const models=[],links=[],notes=new Set(),lines=text.split(/\r\n?|\n/);
    let atoms=[],title='',cell=null,serial,explicitModel=false,lastModel,spaceGroup='',observation,isCp2k=false;
    let modelOpen=false,entryEnded=false;
    const incomplete='PDB 的 MODEL 缺少 ENDMDL，已跳过未闭合的模型。';
    function discardModel() {
        notes.add(incomplete);
        atoms=[];serial=undefined;modelOpen=false;
    }
    function finish() {
        if (!atoms.length) return;
        if (atoms.length>99999 || models.length>=100000) throw Error('PDB 超过原子或模型数量上限。');
        const alternatives=new Map(),ids=new Set(),siteLabels=new Map();
        for (const atom of atoms) {
            if (ids.has(atom.id)) throw Error('PDB 模型包含重复原子序号 '+atom.id+'。');
            ids.add(atom.id);
            const key=keyOf(atom);
            if (!siteLabels.has(key)) siteLabels.set(key,atom.pdb.alt);
            else if (siteLabels.get(key)!==atom.pdb.alt) siteLabels.set(key,null);
        }
        // Supercell copies can share the same residue, atom name and retained
        // altLoc. Only competing labels at a site represent alternatives.
        for (const atom of atoms) {
            const key=keyOf(atom);
            if (siteLabels.get(key)!==null) continue;
            const previous=alternatives.get(key);
            if (atom.pdb.alt || previous?.pdb.alt) {
                notes.add('已有替代构象的位点，按占有率选择，权重相同优先空标记或 A。');
                if (previous && ((previous.occupancy ?? 1)>(atom.occupancy ?? 1) ||
                    (previous.occupancy ?? 1)===(atom.occupancy ?? 1) && altRank(previous)<=altRank(atom))) {
                    atom.omit=true;continue;
                }
                if (previous) previous.omit=true;
            }
            alternatives.set(key,atom);
        }
        const replaced=new Map(atoms.filter(atom=>atom.omit).map(atom=>[atom.id,alternatives.get(keyOf(atom)).id]));
        models.push({atoms:atoms.filter(atom=>!atom.omit),replaced,step:observation?.step ?? serial,cell,observation});
        atoms=[];serial=undefined;observation=undefined;
    }
    for (const [i,line] of lines.entries()) {
        const record=line.slice(0,6).trim();
        if (entryEnded) {
            if (/^(?:HEADER|TITLE|CRYST1|MODEL|ATOM|HETATM)$/.test(record)) throw Error('PDB 的 END 之后出现另一份结构，请拆分拼接的条目。');
            continue;
        }
        if (record==='TITLE') title=[title,line.slice(10).trim()].filter(Boolean).join(' ');
        else if (record==='REMARK') {
            const next=cp2kPdbObservation(line);
            if (next) {
                if (isCp2k && atoms.length) {atoms=[];serial=undefined;cell=null;}
                else finish();
                isCp2k=true;observation=next;
            }
        }
        else if (record==='CRYST1') {
            spaceGroup=line.slice(55,66).trim();
            cell=parsePdbCell(line);
            if (!cell) notes.add('PDB 的单位占位晶胞按无晶胞处理。');
        } else if (record==='MODEL') {
            if (modelOpen && !isCp2k) discardModel(); else finish();
            serial=integer(line.slice(10,14)) ?? models.length+1;explicitModel=modelOpen=true;
            if (lastModel!==undefined && serial<=lastModel) notes.add('PDB MODEL 编号不递增，工作台仍按文件顺序显示。');
            lastModel=serial;
        } else if (record==='ENDMDL' || record==='END') {
            if (record==='END' && modelOpen && !isCp2k) discardModel(); else finish();
            modelOpen=false;
            if (isCp2k) cell=null;
            else if (record==='END') entryEnded=true;
        }
        else if (record==='ATOM' || record==='HETATM') atoms.push(parsePdbAtom(line,i+1,{cp2k:isCp2k}));
        else if (record==='CONECT') {
            const from=integer(line.slice(6,11));
            for (let end=16;end<=31 && end<=line.length;end+=5) {
                const to=integer(line.slice(end-5,end));
                if (Number.isSafeInteger(from) && Number.isSafeInteger(to) && from!==to) links.push(from<to ? [from,to] : [to,from]);
            }
        } else if (/^(?:SCALE|ORIGX|MTRIX)[123]$|^(?:ANISOU|HELIX|SHEET)$/.test(record))
            notes.add('坐标变换、各向异性热参数和二级结构记录作为未建模字段。');
    }
    if (!isCp2k) {
        if (modelOpen) discardModel(); else finish();
    }
    if (!models.length && notes.has(incomplete)) throw Error(incomplete);
    if (!models.length) throw Error('PDB 文件中没有 ATOM 或 HETATM 坐标记录。');
    if (spaceGroup && !/^P\s*1$/i.test(spaceGroup)) notes.add('按 PDB 给出的坐标显示，未展开晶体对称等效位置。');
    if (models.some(model=>model.atoms.some(atom=>atom.element==='X'))) notes.add('部分 PDB 原子缺少可识别的元素。');
    const warnings=[...notes];
    return {format:'pdb',title:title || 'PDB',trajectory:models.length>1,count:models.length,explicitIds:true,warnings,
        stepAt:i=>(explicitModel || isCp2k) ? models[i]?.step : undefined,
        clockAt(i) {
            if (!Number.isInteger(i) || !models[i]) return;
            const {step,observation}=models[i];
            return clockRecord({step,time:observation?.time,title});
        },
        getFrame(i) {
            if (!Number.isInteger(i) || i<0 || i>=models.length) throw RangeError('PDB 模型序号超出范围。');
            const model=models[i], ids=new Set(model.atoms.map(atom=>atom.id));
            const bonds=new Map();
            for (const [first,second] of links) {
                const a=model.replaced.get(first) ?? first, b=model.replaced.get(second) ?? second;
                if (a===b || !ids.has(a) || !ids.has(b)) continue;
                const pair=a<b ? [a,b] : [b,a];
                bonds.set(pair.join(','),pair);
            }
            return {atoms:model.atoms.map(atom=>({...atom,position:[...atom.position],pdb:{...atom.pdb}})),
                cell:model.cell?.map(row=>[...row]) || null,origin:[0,0,0],pbc:Array(3).fill(Boolean(model.cell)),units:'angstrom',explicitIds:true,
                title:title || 'PDB',warnings,pdbBonds:[...bonds.values()],
                ...(model.step!==undefined ? {step:model.step} : {}),
                ...(model.observation && {time:model.observation.time,energy:model.observation.energy})};
        }};
}

function fixed(value,width,places) {
    if (!Number.isFinite(value)) throw Error('PDB 导出需要有限数值。');
    const text=value.toFixed(places);
    if (text.length>width) throw Error('数值超出 PDB 固定列宽，请选择 CIF 或扩展 XYZ。');
    return text.padStart(width);
}
export function pdbSerials(atoms) {
    const ids=atoms.map(atom=>atom.id);
    return ids.every(id=>Number.isSafeInteger(id)&&id>0&&id<=99999) && new Set(ids).size===ids.length ?
        ids : atoms.map((_,i)=>i+1);
}

export function writePdb(frame,{precision}={}) {
    const {atoms,cell}=frame;
    if (!atoms?.length || atoms.length>99999) throw Error('PDB 每个模型支持 1 至 99999 个原子。');
    const serials=pdbSerials(atoms),serialMap=new Map(atoms.map((atom,i)=>[atom.id,serials[i]]));
    const lines=['TITLE     '+cleaned(frame.title || 'Structure',70)];
    let position=atom=>atom.position;
    if (cell) {
        const params=[...cell.map(hypot),angle(cell[1],cell[2]),angle(cell[0],cell[2]),angle(cell[0],cell[1])];
        const canonical=cellFromParameters(...params);
        // CRYST1 uses a right-handed standard basis. Reversing all three source
        // vectors preserves the lattice and all six cell parameters, so mapping
        // the new fractional coordinates to that basis rotates, never mirrors.
        const basis=dot(cross(cell[0],cell[1]),cell[2])<0 ? cell.map(v=>v.map(x=>-x)) : cell;
        const transform=coordinateTransform(basis,frame.origin), target=coordinateTransform(canonical);
        position=atom=>target.toCartesian(transform.toFractional(atom.position));
        const [a,b,c,alpha,beta,gamma]=params;
        const record='CRYST1'+[a,b,c].map(value=>fixed(value,9,3)).join('')+
            [alpha,beta,gamma].map(value=>fixed(value,7,2)).join('')+' P 1           1';
        try {if (!parsePdbCell(record)) throw Error('Placeholder cell');}
        catch {throw Error('晶胞舍入到 PDB 固定精度后无法有效表示，请选择 CIF 或扩展 XYZ。');}
        lines.push(record);
    }
    for (const [i,atom] of atoms.entries()) {
        if (!elements.has(atom.element)) throw Error('PDB 导出需要明确的元素。');
        if (atom.occupancy===null) throw Error(unknownOccupancyIssue);
        const p=atom.pdb || {}, atomName=p.name?.length===4 ? p.name :
            cleaned(atom.label || atom.element,4).padStart(atom.element.length===1 ? 2 : 1).padEnd(4);
        const seq=Number.isSafeInteger(p.sequence) && p.sequence>=-999 && p.sequence<=9999 ? p.sequence : 1;
        const bondCharge=/^[1-9][+-]$/.test(p.charge || '') ? p.charge : '';
        // PDB coordinates are in fixed 8.3 columns. Lower requested precision still uses the standard field.
        const digits=Number.isInteger(precision) ? Math.max(0,Math.min(3,precision)) : 3;
        lines.push((p.record==='ATOM' ? 'ATOM  ' : 'HETATM')+String(serials[i]).padStart(5)+' '+atomName+
            cleaned(p.alt,1).padEnd(1)+(cleaned(p.residue,3)||'MOL').padStart(3)+' '+cleaned(p.chain,1).padEnd(1)+
            String(seq).padStart(4)+cleaned(p.insertion,1).padEnd(1)+'   '+
            position(atom).map(value=>fixed(Number(value.toFixed(digits)),8,3)).join('')+
            fixed(atom.occupancy ?? 1,6,2)+fixed(atom.temperature ?? 0,6,2)+'          '+atom.element.padStart(2)+bondCharge.padStart(2));
    }
    for (const [from,to] of frame.pdbBonds || []) {
        if (serialMap.has(from) && serialMap.has(to)) lines.push('CONECT'+String(serialMap.get(from)).padStart(5)+String(serialMap.get(to)).padStart(5));
    }
    return lines.concat('END','').join('\n');
}
