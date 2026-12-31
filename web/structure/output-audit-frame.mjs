import {confirmedBlock} from './vasp-scf-check.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {normalizeElementSymbol,parseXyz} from './md.mjs';
import {cross,dot,norm,sub} from './periodic-distance.mjs';
import {auditStress} from './output-audit-stress.mjs';
import {atIndex,auditLines,components,datTable,determinant,finite,integer,real,requireAudit,words} from './output-audit.mjs';

// Compare the *printed* geometry, never infer identity from row number, force,
// time or an atom ID on its own. Vectors are rows; stress is compression-positive.
// Same CODATA convention as cp2k-lab-validation.mjs.
const auForce=27.211386245988/.529177210903;
const tol=1e-5,zero=[0,0,0];
const vec=v=>v?.length===3&&v.every(finite);
const scale=(v,f)=>v.map(x=>x*f);
const transpose=m=>m[0].map((_,j)=>m.map(row=>row[j]));
const transform=(v,columns)=>columns.map(c=>dot(v,c));
const product=(a,b)=>a.map(v=>transform(v,transpose(b)));
const tensor=([x,y,z,xy,xz,yz])=>[[x,xy,xz],[xy,y,yz],[xz,yz,z]];
const six=([[x,xy,xz],[,y,yz],[,,z]])=>[x,y,z,xy,xz,yz];
const findAll=(lines,pattern)=>lines.flatMap((s,i)=>pattern.test(s)?[i]:[]);

// CP2K uses the negative strain derivative (opposite of ASE stress).
// https://docs.ase-lib.org/_modules/ase/calculators/cp2k.html
function cp2k(text,lines,index){
    const r=cp2kProbeTables(text);
    const periodicLines=findAll(lines,/^\s*CELL\|\s+Periodicity\b/i);
    const periodic=lines[periodicLines[0]]?.trim().split(/\s+/).at(-1);
    const cellLine=lines.findIndex(s=>/^\s*CELL\|\s+Vector a\b/i.test(s))+1;
    const force=findAll(lines,/^\s*(?:FORCES\|\s+Atomic forces|ATOMIC FORCES\s+in\s+\[a\.u\.\])/i);
    const stress=findAll(lines,/^\s*STRESS\|\s+(?:Analytical|Numerical)\s+stress tensor/i);
    const lengths=findAll(lines,/^\s*-?\s*Atoms:\s+\d+\s*$/i);
    const length=lines[lengths[0]];
    requireAudit(index===0&&r.runType==='ENERGY_FORCE'&&r.converged&&!r.aborted&&r.energies.length===1&&finite(r.energy)&&
        findAll(lines,/^\s*GLOBAL\|\s+Run type\b/i).length===1&&force.length===1&&stress.length===1,
        '请截取一次收敛的 CP2K ENERGY_FORCE，需一组力及应力。','Select a single converged CP2K ENERGY_FORCE with one force and one stress table.');
    requireAudit(periodicLines.length===1&&/^(?:NONE|X?Y?Z?)$/.test(periodic)&&periodic&&cellLine&&
        findAll(lines,/^\s*CELL\|\s+Vector [abc]\s+/i).map(i=>/Vector (\w)/i.exec(lines[i])[1]).join('')==='abc',
        '请核实唯一的 CP2K 晶胞和周期性。','Expected a single CP2K cell and explicit periodicity.',cellLine);
    const geometry=findAll(lines,/^\s*MODULE QUICKSTEP:\s+ATOMIC COORDINATES IN ANGSTROM/i);
    const n=r.geometry.length;
    requireAudit(n&&lengths.length===1&&n===integer(length?.trim().split(/\s+/).at(-1))&&geometry.length===1&&
        r.forces.length===n&&geometry[0]<force[0]&&r.stress,
        'CP2K 缺少原子数、坐标、力或应力，或表格不唯一。','Missing or ambiguous CP2K count, coordinates, forces or stress.',force[0]+1);
    const first=lines.findIndex((s,i)=>i>force[0]&&/^\s*(?:FORCES\|\s*)?1\s/.test(s));
    const position=lines.findIndex((s,i)=>i>geometry[0]&&/^\s*1\s+\d+\s+[A-Za-z]/.test(s));
    const atoms=r.geometry.map((a,j)=>{
        const f=r.forces[j],line=first+j+1;
        requireAudit(f.id===a.id&&(f.element==='?'||f.element===a.element)&&
            integer(lines[first+j]?.replace(/^\s*FORCES\|/,'').trim().split(/\s+/)[0])===a.id&&
            integer(lines[position+j]?.trim().split(/\s+/)[0])===a.id,
            'CP2K 原子编号或元素不一致。','Inconsistent CP2K indices or species.',line);
        return {...a,force:scale(f.vector,auForce),line,positionLine:position+j+1};
    });
    return {engine:'CP2K',count:1,atoms,cell:r.cell,cellLine,pbc:[...'XYZ'].map(a=>periodic.includes(a)),
        stress:r.stress,stressLine:stress[0]+1,units:'Ha/bohr, '+(/\[bar\]/i.test(lines[stress[0]])?'bar':'GPa')+' (+ compression)'};
}

// https://vasp.at/wiki/ISIF and https://vasp.at/wiki/PSTRESS
// ISIF=1 only gives a reliable trace. Avoid MD kinetic stress and imposed pressure.
function vasp(lines,index){
    const header=findAll(lines,/^\s*POSITION\s+TOTAL-FORCE\s+\(eV\/Angst\)/i);
    const at=atIndex(header,index);
    const front=lines.slice(0,header[0]).join('\n');
    const tag=name=>{
        const values=Array.from(front.matchAll(new RegExp('\\b'+name+'\\s*=\\s*(\\S+)','ig')),m=>m[1]);
        requireAudit(values.length<=1||values.every(v=>finite(real(v))&&real(v)===real(values[0])),
            'OUTCAR 中的 '+name+' 设置有冲突。','Conflicting '+name+' settings in OUTCAR.',at+1);
        return values[0];
    };
    const isif=integer(tag('ISIF')),ibrion=real(tag('IBRION'));
    requireAudit(findAll(lines,/^\s*vasp\.\d/i).length<=1&&isif>=2&&isif<=8&&
        (integer(tag('NSW'))===0||[-1,1,2,3].includes(ibrion))&&(!tag('PSTRESS')||real(tag('PSTRESS'))===0),
        '请选一段静态或弛豫 OUTCAR，需 ISIF ≥ 2，且未施加 PSTRESS。','Use one static or relaxation OUTCAR with ISIF ≥ 2 and no applied PSTRESS.',at+1);
    const counts=words(/^\s*ions per type\s*=\s*([^\r\n]+)/im.exec(front)?.[1]??'').map(s=>integer(s,1));
    const types=Array.from(front.matchAll(/^\s*VRHFIN\s*=\s*([A-Za-z]+)\s*:/gim),m=>m[1]);
    const n=integer(tag('NIONS'),1);
    requireAudit(n&&n<=lines.length&&types.length===counts.length&&counts.every(Boolean)&&counts.reduce((a,b)=>a+b,0)===n,
        '需要匹配的 VRHFIN 元素、ions per type 和 NIONS。','Expected matching VRHFIN species, ions per type and NIONS.',at+1);
    const elements=types.flatMap((t,i)=>Array(counts[i]).fill(t));
    const start=(header[index-1]??-1)+1;
    const block=lines.slice(start,at);
    const stress=findAll(block,/^\s*in kB\s/i);
    const cellAt=block.findLastIndex(s=>/^\s*direct lattice vectors\s+reciprocal lattice vectors/i.test(s));
    const converged=block.findLastIndex(s=>/aborting loop because EDIFF is reached/i.test(s));
    const iteration=block.findLastIndex(s=>/^\s*-*\s*Iteration\s+\d+\s*\(\s*\d+\s*\)/i.test(s));
    requireAudit(cellAt>=0&&stress.length===1&&iteration<converged&&converged<stress[0]&&confirmedBlock(block,front),
        '所选离子步缺乏晶胞、唯一的 in kB 张量或 EDIFF 收敛记录。','Selected ionic step needs a cell, exactly one in kB tensor and evidence of EDIFF convergence.',at+1);
    const raw=words(block[stress[0]]).slice(2).map(real);
    const order=block.slice(0,stress[0]).findLast(s=>/^\s*Direction\s+/i.test(s));
    const pulay=block.filter(s=>/Pul(?:l)?ay stress\s*=/i.test(s));
    requireAudit(raw.length===6&&raw.every(finite)&&/XX\s+YY\s+ZZ\s+XY\s+YZ\s+ZX\s*$/i.test(order)&&
        pulay.every(s=>real(/Pul(?:l)?ay stress\s*=\s*(\S+)/i.exec(s)?.[1])===0),
        'OUTCAR 应力顺序、数值或附加压力不符。','Unexpected OUTCAR stress order, value or pressure correction.',start+stress[0]+1);
    const cell=block.slice(cellAt+1,cellAt+4).map(s=>words(s).slice(0,3).map(real));
    requireAudit(/^\s*-{3,}/.test(lines[at+1])&&/^\s*-{3,}/.test(lines[at+n+2]),
        'OUTCAR 力表行数不符或截断。','Wrong length or truncated OUTCAR force table.',at+1);
    const atoms=elements.map((element,j)=>{
        const line=at+3+j,row=words(lines[line-1]).map(real);
        requireAudit(row.length===6&&row.every(finite),'OUTCAR 坐标或力无效。','Invalid OUTCAR coordinates or forces.',line);
        return {id:j+1,element,line,position:row.slice(0,3),force:row.slice(3)};
    });
    return {engine:'VASP',count:header.length,atoms,cell,cellLine:start+cellAt+1,pbc:[true,true,true],
        stress:tensor([0,1,2,3,5,4].map(i=>raw[i]*.1)),stressLine:start+stress[0]+1,units:'eV/Å, kbar (+ compression), xx yy zz xy yz zx'};
}

function lammps(text,log,index,segment){
    const {frame:f,count,style,commandLine}=auditStress(text,log,{forFrame:true,frameIndex:index,segment});
    requireAudit(style==='metal'||style==='real','跨程序仅支持 metal 或 real。','Only metal and real are supported for cross-engine comparisons.',f.line);
    const metal=style==='metal';
    const factor=metal?1:4184/96485.33212331002;
    return {engine:'LAMMPS',count,step:f.step,cell:f.cell,pbc:f.pbc,origin:f.origin,cellLine:f.boxLine,
        atoms:f.atoms.map(a=>({...a,force:scale(a.force,factor)})),commandLine,
        stress:tensor(scale(f.derived,metal?1e-4:.000101325)),stressLine:f.atomLine-1,
        units:(metal?'metal eV/Å, bar':'real kcal/mol/Å, atm')+' (-sum(virial stress/atom)/V)'};
}

function extended(text,lines,index,ase){
    const headers=[];
    let xyz;
    try{xyz=parseXyz(text,{strictMetadata:true,onHeader:h=>headers.push(h)});}
    catch(error){
        const at=integer(/line (\d+)/i.exec(error.message)?.[1]);
        if(error.code==='EXTXYZ_STEP_CONFLICT')
            requireAudit(false,'ExtXYZ 的步号冲突。','ExtXYZ has conflicting steps.',at);
        requireAudit(false,'ExtXYZ 有重复字段、截断或无效数据。','Duplicate field, truncation or invalid ExtXYZ data.',at);
    }
    const h=atIndex(headers,index),f=xyz.getFrame(index);
    let start=0;
    for(let i=0;i<=index;i++){
        while(!lines[start].trim())start++;
        if(i<index)start+=Number(lines[start])+2;
    }
    const line=start+2;
    const length=h.get('length_units')??h.get('units');
    const props=(h.get('properties')??'').toLowerCase().split(':').filter((_,i)=>i%3===0);
    const aliases=[['species','element'],['id','atom_id'],['pos','positions'],['force','forces']];
    requireAudit(aliases.every(pair=>pair.filter(k=>props.includes(k)).length<=1),
        'ExtXYZ 有重复的属性别名。','Ambiguous ExtXYZ property aliases.',line);
    requireAudit(xyz.format==='extxyz'&&h.has('pbc')&&f.cell&&h.has('properties')&&
        [length,h.get('units')??length].every(u=>/^(angstrom|Å)$/i.test(u))&&
        /^eV\/(?:Angstrom|Å)$/i.test(h.get('force_units'))&&
        (!h.has('coordinates')||/^cartesian$/i.test(h.get('coordinates'))),
        'ExtXYZ 需 Lattice、pbc、笛卡尔位置、length_units=angstrom、force_units=eV/Angstrom。',
        'ExtXYZ needs Lattice, pbc, Cartesian positions, length_units=angstrom and force_units=eV/Angstrom.',line);
    const unit=h.get('stress_units')??(ase?'eV/Å³':'');
    const sign=(h.get('stress_sign')??(ase?'tension':'')).toLowerCase();
    const factor=/^GPa$/i.test(unit)?1:/^eV\/(?:angstrom|Å)(?:\^?3|³)$/i.test(unit)?160.2176634:null;
    requireAudit(h.has('stress')&&!h.has('virial')&&factor&&['compression','tension'].includes(sign)&&
        (!ase||factor===160.2176634&&sign==='tension'),
        'ExtXYZ 需 stress、stress_units 与 stress_sign（tension 或 compression）。请核对 ASE 约定。',
        'ExtXYZ needs stress, stress_units and stress_sign (tension or compression). Check the ASE convention.',line);
    const values=words(h.get('stress')).map(real);
    requireAudit(values.length===9&&values.every(finite),'需 3 × 3 应力张量。','Expected a 3 × 3 stress tensor.',line);
    const stress=[0,3,6].map(i=>scale(values.slice(i,i+3),sign==='tension'?-factor:factor));
    const p=real(h.get('pressure_gpa'));
    requireAudit(!h.has('pressure_gpa')||finite(p)&&Math.abs((stress[0][0]+stress[1][1]+stress[2][2])/3-p)<1e-5+1e-6*Math.abs(p),
        'ExtXYZ 压力与张量迹不一致。','ExtXYZ pressure and tensor trace disagree.',line);
    return {engine:'ExtXYZ',step:f.step,count:xyz.count,cellLine:line,stressLine:line,origin:f.origin,cell:f.cell,
        pbc:f.pbc,atoms:f.atoms.map((a,i)=>({...a,line:line+1+i})),stress,
        units:'eV/Å, '+(factor===1?'GPa':'eV/Å³')+' (+ '+sign+')'+(ase?' [ASE confirmed]':'')};
}

function frame(text,index,source,{log,ase,segment}){
    try{
        const lines=auditLines(text);
        const i=integer(index);
        requireAudit(i!=null,'帧序号无效。','Invalid frame index.');
        let f;
        const isDump=/^[ \t]*ITEM: /m.test(text),isCp=/^[ \t]*GLOBAL\|\s+Run type/im.test(text);
        const isVasp=/^[ \t]*POSITION\s+TOTAL-FORCE/im.test(text),isXyz=/^[^\r\n]*\bProperties\s*=/im.test(text);
        requireAudit([isDump,isCp,isVasp,isXyz].filter(Boolean).length<=1,
            '每栏只允许一种文件格式。','Do not mix different file formats in one input.');
        if(isDump)f=lammps(text,log,i,segment);
        else if(isCp)f=cp2k(text,lines,i);
        else if(isVasp)f=vasp(lines,i);
        else if(isXyz)f=extended(text,lines,i,ase);
        else requireAudit(false,'支持 CP2K 单点力、OUTCAR、带 virial 的 dump 或标明单位和符号的 ExtXYZ。',
            'Use CP2K ENERGY_FORCE, OUTCAR, a dump with virial or ExtXYZ with units and sign.');
        const {stress,cell,atoms}=f;
        requireAudit(cell.length===3&&cell.every(vec)&&finite(determinant(cell))&&determinant(cell)>0,
            '需要非奇异的右手晶胞。','Need a nonsingular right-handed cell.',f.cellLine);
        requireAudit(stress.every(vec)&&stress.every((row,k)=>row.every((v,j)=>Math.abs(v-stress[j][k])<=1e-8+1e-6*Math.abs(v))),
            '应力张量无效或不对称。','Invalid or asymmetric stress tensor.',f.stressLine);
        requireAudit(atoms.length&&atoms.length<=100000,'只支持 1 到 100000 个原子。','Use 1 to 100,000 atoms.',f.cellLine);
        for(const a of atoms){
            const element=normalizeElementSymbol(a.element);
            requireAudit(element&&vec(a.position)&&vec(a.force)&&a.position.every(v=>Math.abs(v)<1e9),
                '请检查元素、三维坐标和完整的力向量。','Check species, Cartesian coordinates and three force components.',a.line);
            a.element=element;
        }
        return {...f,index:i,origin:f.origin??zero};
    }catch(e){
        if(e.source!=='log')e.source=source;
        throw e;
    }
}

// Use oriented orthonormal bases to recover only a proper rotation, never a
// shear or an arbitrary least-squares fit. All three printed cell vectors must
// agree after rotation, in the given lattice order.
function basis([a,b]){
    const unit=v=>scale(v,1/norm(v));
    const x=unit(a),z=unit(cross(a,b));
    return [x,cross(z,x),z];
}
function align(a,b){
    requireAudit(a.atoms.length===b.atoms.length&&a.pbc.every((v,i)=>v===b.pbc[i]),
        '两帧原子总数或周期边界不符。','Atom counts or periodic boundaries differ.',b.cellLine,'other');
    const q=product(transpose(basis(b.cell)),basis(a.cell)),columns=transpose(q);
    const error=Math.max(...product(b.cell,q).map((v,i)=>norm(sub(v,a.cell[i]))));
    requireAudit(error<=tol&&Math.abs(determinant(q)-1)<1e-10,
        '晶胞无法按 a、b、c 顺序用纯旋转对齐。','Cannot align ordered a, b, c cell vectors by a proper rotation.',b.cellLine,'other');
    let map;
    try{map=coordinateTransform(a.cell);}
    catch{requireAudit(false,'晶胞条件不足，无法换算坐标。','Cell is too ill-conditioned for coordinate conversion.',a.cellLine);}
    // In fractional space any admissible displacement is inside this box.
    // With reach < 1/4 there is at most one image, even for a tilted cell.
    const reach=map.fractionalReach(tol);
    requireAudit(reach.every(v=>v>0&&v<.25),'晶胞过薄，周期像不唯一。','Cell too thin for unambiguous periodic images.',a.cellLine);
    const bins=reach.map(v=>Math.min(1e6,Math.floor(.999/v)));
    const indices=u=>u.map((x,i)=>{
        const v=Math.floor(x*bins[i]);
        requireAudit(Math.abs(v)<2**50,'坐标或原点超出范围。','Coordinates or origin out of range.');
        return v;
    });
    const key=(el,idx)=>el+idx.map((x,j)=>a.pbc[j]?((x%bins[j])+bins[j])%bins[j]:x).join(',');
    const grid=new Map();
    for(const atom of b.atoms){
        const u=map.toFractional(transform(sub(atom.position,b.origin),columns));
        const k=key(atom.element,indices(u));
        if(!grid.has(k))grid.set(k,[]);
        grid.get(k).push({atom,u});
    }
    const used=new Set();
    let trials=0;
    const rows=a.atoms.map(atom=>{
        const u=map.toFractional(sub(atom.position,a.origin)),[x,y,z]=indices(u);
        let hit,distance;
        for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
            const bucket=grid.get(key(atom.element,[i,j,k]));
            if(!bucket)continue;
            for(const entry of bucket){
                requireAudit(++trials<=3e6,'候选原子过密，无法安全判定。','Too many candidate sites to resolve.',atom.line);
                const offset=sub(entry.u,u).map((v,l)=>a.pbc[l]?v-Math.round(v):v);
                const d=norm(map.toCartesian(offset));
                if(d<=tol){
                    requireAudit(!hit&&!used.has(entry.atom),'同元素的位置匹配存在歧义。','Ambiguous same-species site match.',atom.positionLine??atom.line);
                    hit=entry.atom;distance=d;
                }
            }
        }
        requireAudit(hit,'找不到同元素、同位置原子，请核对构型。','No same-species site at this position. Verify the geometry.',atom.positionLine??atom.line);
        used.add(hit);
        const fa=atom.force,fb=transform(hit.force,columns),delta=sub(fb,fa);
        return {element:atom.element,id:atom.id,otherId:hit.id,distance,fa,fb,delta,norm:norm(delta),
            line:atom.line,otherLine:hit.line,positionLine:atom.positionLine??atom.line,otherPositionLine:hit.positionLine??hit.line};
    });
    const left=six(a.stress),right=six(product(product(transpose(q),b.stress),q)),difference=sub(right,left);
    const rms=Math.sqrt(rows.reduce((sum,r)=>sum+r.norm**2,0)/rows.length);
    const peak=rows.reduce((p,r)=>Math.max(p,r.norm),0);
    requireAudit(finite(rms)&&difference.every(finite),'差值超出范围。','Difference is out of range.');
    return {rows,q,error,left,right,difference,rms,peak};
}

export function auditFrame(text,other,{mainIndex=0,otherIndex=0,log='',ase=false,segment=0}={}){
    requireAudit(!(/^\s*ITEM: /m.test(text)&&/^\s*ITEM: /m.test(other)),
        '两个 dump 需要各自的日志，请将其中一份转换为元数据完整的 ExtXYZ。',
        'Two dumps need separate logs. Convert one to ExtXYZ with explicit metadata.');
    const options={ase,log,segment};
    const a=frame(text,mainIndex,'main',options),b=frame(other,otherIndex,'other',options);
    const result=align(a,b);
    const {q,rows,error,left,right,difference,rms,peak}=result;
    const info=(key,f)=>({[key]:f.engine,[key+'_frame']:f.index+1,[key+'_step']:f.step,[key+'_input']:f.units,
        [key+'_cell_line']:f.cellLine,[key+'_stress_line']:f.stressLine,[key+'_log_compute_line']:f.commandLine,
        [key+'_cell_A']:f.cell.flat().join(' '),[key+'_origin_A']:f.origin.join(' ')});
    const meta={check:'same geometry',...info('A',a),...info('B',b),periodic:a.pbc.map(Number).join(' '),
        formula:'B-A, B row vectors times Q, B stress Q^T sigma Q, compression positive',
        Q:q.flat().join(' '),tolerance_A:tol,max_cell_error_A:error,force:'eV/Angstrom',rms_vector:rms,max_vector:peak,
        tensor_GPa:components.join(' '),A_GPa:left.join(' '),B_in_A_GPa:right.join(' '),delta_GPa:difference.join(' ')};
    const fields=['element','A_id','B_id','distance_A',...['A','B_in_A','delta'].flatMap(k=>['x','y','z'].map(d=>k+'_F'+d)),
        'norm_delta','A_force_line','B_force_line','A_position_line','B_position_line'];
    const dat=datTable(meta,fields,rows.map(r=>[r.element,r.id,r.otherId,r.distance,...r.fa,...r.fb,...r.delta,r.norm,r.line,
        r.otherLine,r.positionLine,r.otherPositionLine]));
    return {...result,a,b,tol,dat};
}
