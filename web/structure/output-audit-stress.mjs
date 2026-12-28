import {parseLammpsThermo,thermoColumnUnit} from './lammps-thermo.mjs';
import {atIndex,auditLines,components,datTable,determinant,finite,integer,meanPressure,real,requireAudit,words} from './output-audit.mjs';

// Dump files may contain just IDs and six stress columns, with no positions.
// xy,xz,yz are restricted-triclinic tilts. BOX BOUNDS encloses the tilted cell,
// so the three printed spans cannot be multiplied to recover its volume.
// https://docs.lammps.org/Howto_triclinic.html
function readBox(header,rows,line){
    const tilted=header.startsWith('xy xz yz '),flags=words(header).slice(tilted?3:0);
    requireAudit(flags.length===3&&flags.every(f=>/^(pp|[fsm]{2})$/.test(f))&&
        rows.length===3&&rows.every(r=>r.length===(tilted?3:2)&&r.every(finite)),
        '需要正交或限制型三斜盒及边界。一般三斜盒的张量坐标系未核实。','Expected orthogonal or restricted triclinic bounds and flags. General triclinic tensor axes are unverified.',line);
    const [xy,xz,yz]=rows.map(r=>r[2]??0);
    const origin=rows.map(([lo])=>lo),hi=rows.map(r=>r[1]);
    origin[0]-=Math.min(0,xy,xz,xy+xz);hi[0]-=Math.max(0,xy,xz,xy+xz);
    origin[1]-=Math.min(0,yz);hi[1]-=Math.max(0,yz);
    const [x,y,z]=hi.map((v,i)=>v-origin[i]),cell=[[x,0,0],[xy,y,0],[xz,yz,z]],volume=determinant(cell);
    requireAudit([x,y,z,volume].every(v=>v>0&&finite(v)),'晶胞尺寸或体积无效。','Invalid box dimensions or volume.',line);
    return {origin,cell,volume,pbc:flags.map(f=>f==='pp'),boxLine:line};
}
function dumpFrames(text){
    const lines=auditLines(text),frames=[];
    let style,i=0;
    function take(regex){
        const m=regex.exec(lines[i]?.trim()??'');
        requireAudit(m,'dump 标题或行数不符，请检查缺失原子和截断帧。','Unexpected dump header or row count. Check missing atoms and truncated frames.',Math.min(i+1,lines.length));
        i++;
        return m[1];
    }
    while(i<lines.length){
        if(!lines[i].trim()){i++;continue;}
        if(lines[i].trim()==='ITEM: UNITS'){i++;style=take(/^(\w+)$/);}
        if(lines[i]?.trim()==='ITEM: TIME'){i++;take(/^(\S+)$/);}
        const line=i+1;
        take(/^ITEM: TIMESTEP$/);
        const step=integer(take(/^(\d+)$/));
        take(/^ITEM: NUMBER OF ATOMS$/);
        const n=integer(take(/^(\d+)$/),1);
        requireAudit(step!=null&&n&&i+5+n<=lines.length,'步号、原子数或帧长度无效。','Invalid step, atom count or frame length.',line);
        const box=take(/^ITEM: BOX BOUNDS (.+)$/),bounds=readBox(box,lines.slice(i,i+3).map(s=>words(s).map(real)),i);
        i+=3;
        const fields=words(take(/^ITEM: ATOMS (.+)$/));
        requireAudit(fields.includes('id')&&new Set(fields).size===fields.length,
            'dump 需要 id 和不重复的列名。','Dump requires id and unique column names.',i);
        // Match by printed names, never by the physical column order.
        const ids=fields.map(k=>/^c_(\w+)\[1\]$/.exec(k)?.[1]).filter(Boolean);
        frames.push({line,step,style,n,fields,ids,atomLine:i+1,...bounds});
        i+=n;
    }
    requireAudit(frames.length,'缺少 dump 帧。','No dump frames.');
    return {frames,lines};
}

const thermo='thermo_press';
function defaults(){
    const computes=new Map([
        [thermo,{id:thermo,kind:'pressure',group:'all',args:[],temp:'thermo_temp'}],
        ['thermo_temp',{id:'thermo_temp',kind:'temp',group:'all',args:[]}]
    ]);
    return {computes,pressure:thermo,tail:false,dumpAliases:new Set(),variableAtoms:new Set()};
}
function commands(lines,end) {
    let env=defaults();
    for(let i=0;i<end;i++){
        const s=lines[i].split('#',1)[0].trim();
        if(/^LAMMPS \(|^clear$/.test(s))env=defaults();
        const [cmd,id,group,kind,temp,...args]=words(s);
        if(cmd==='compute')env.computes.set(id,{id,group,kind,temp,args,line:i+1});
        if(cmd==='uncompute')env.computes.delete(id);
        if(cmd==='compute_modify'&&env.computes.has(id))env.computes.get(id).modified=true;
        if(cmd==='thermo_style'){env.pressure=thermo;env.renamed=false;env.rotated=false;}
        if(cmd==='pair_modify'&&/\btail\s+/.test(s))env.tail=!/\btail\s+(?:no|off|false|0)\b/.test(s);
        if(cmd==='fix'&&/^(?:deposit|evaporate|gcmc|pour|append\/atoms)$/.test(kind))env.variableAtoms.add(id);
        if(cmd==='unfix')env.variableAtoms.delete(id);
        if(cmd==='undump')env.dumpAliases.delete(id);
        if(cmd==='dump_modify'&&/\bcolname\b/.test(s)){
            if(/\bcolname\s+default$/.test(s))env.dumpAliases.delete(id);
            else env.dumpAliases.add(id);
        }
        if(cmd==='thermo_modify'){
            // thermo_modify temp changes the compute currently referenced by
            // press. The documented order matters, also for custom c_ID fields.
            for(const [,key,value] of s.matchAll(/\s(press|temp|colname|triclinic\/general)\s+(\S+)/g)){
                if(key==='press')env.pressure=value;
                if(key==='temp'){
                    const pressure=env.computes.get(env.pressure);
                    if(pressure)pressure.temp=value;
                }
                if(key==='colname')env.renamed=value!=='default';
                if(key==='triclinic/general')env.rotated=!['no','off','false','0'].includes(value);
            }
        }
    }
    return env;
}
function context(log,segment,source,inspect=false){
    const lines=auditLines(log,source);
    let segments;
    try{segments=parseLammpsThermo(log).segments;}
    catch{segments=[];}
    requireAudit(segments.length,'缺少同次运行的热力学记录。','Need matching thermo output from the same run.',null,source);
    const selected=atIndex(segments,segment,source);
    const env=commands(lines,selected.startLine-1);
    const keys=selected.columns.map(c=>c.key);
    // Let the user select another run even when this one is not comparable.
    // Running the check always takes the validation path below.
    if(inspect)return {segments,env,keys};
    requireAudit(selected.dimension!==2&&!env.renamed&&!env.dumpAliases.size&&!env.rotated&&!env.tail&&new Set(keys).size===keys.length,
        '仅支持 3D，不支持尾修正、一般三斜坐标系、重命名或同名列。',
        'Requires 3D, no pressure tail correction, no general triclinic rotation and unique, unrenamed columns.',selected.startLine,source);
    const loop=lines[selected.endLine]?.match(/^\s*Loop time\b.*\bwith\s+(\d+)\s+atoms\b/);
    const count=integer(loop?.[1],1);
    if(keys.includes('atoms')&&count){
        requireAudit(selected.rows.at(-1).values[keys.indexOf('atoms')]===count,
            '末步 Atoms 与 Loop time 原子数矛盾。','Final Atoms and Loop time atom counts conflict.',selected.endLine,source);
    }
    const byStep=new Map();
    for(const row of selected.rows) {
        requireAudit(!byStep.has(row.step),'热力学段步号重复。','Duplicate step within the thermo segment.',row.line,source);
        byStep.set(row.step,row);
    }
    return {segments,selected,env,keys,byStep,count};
}
// https://docs.lammps.org/compute_stress_atom.html
// https://docs.lammps.org/compute_pressure.html
// NULL in stress/atom removes a velocity bias correction, NOT kinetic energy.
// An explicit "virial" contains all virial terms but excludes kinetic energy.
function contributions(c,source){
    const a=c.args;
    const all=a.length===0||a.includes('virial')&&a.includes('ke');
    requireAudit(c.group==='all'&&!c.modified&&c.temp&&
        (all||a.length===1&&a[0]==='virial')&&a.every(v=>v==='virial'||v==='ke'),
        '需 all 组的完整张量或仅 virial。暂不支持部分贡献、改写或子组。','Use the all group and the full tensor or virial alone. Subsets and modified computes are unsupported.',c.line,source);
    return all?'full':'virial';
}
function choices(env,frames,keys){
    const ids=frames[0].ids.filter(id=>env.computes.get(id)?.kind==='stress/atom');
    const pressureIds=[...(keys.includes('press')||keys.includes('pxx')?['thermo']:[]),
        ...[...env.computes].filter(([id,c])=>c.kind==='pressure'&&(keys.includes('c_'+id)||keys.includes('c_'+id+'[1]'))).map(([id])=>'c_'+id)];
    return {ids,pressureIds};
}
function sources(env,frames,keys,{atomId,pressureId,source,forFrame}){
    const {ids,pressureIds}=choices(env,frames,keys);
    const id=atomId||(forFrame?ids.find(k=>env.computes.get(k).args.join(' ')==='virial'):null)||ids[0],atom=env.computes.get(id);
    requireAudit(atom&&ids.includes(id),'请提供同次 log 中的 compute ID all stress/atom 命令，以及 dump 对应 c_ID[1] 到 [6]。','Need compute ID all stress/atom in the matching log and corresponding c_ID[1] through [6] in the dump.',frames[0].atomLine-1);
    const mode=contributions(atom,source);
    const selected=pressureId||pressureIds[0];
    if(forFrame){
        requireAudit(mode==='virial','跨程序静态比较仅使用 stress/atom NULL virial。','Static comparisons require stress/atom NULL virial.',atom.line,source);
        return {ids,atom,mode};
    }
    requireAudit(pressureIds.includes(selected),'需 Press、六分量或具名 compute pressure 列。','Need Press, six pressure components or a named compute pressure column.',null,source);
    const globalId=selected==='thermo'?env.pressure:selected.slice(2);
    const global=env.computes.get(globalId);
    requireAudit(global?.kind==='pressure','无法核实全局压力的 compute 来源。','Global pressure compute is unverified.',null,source);
    requireAudit(contributions(global,source)===mode,
        '动能项不一致。默认总压含动能，virial 须与 compute pressure NULL virial 对照。','Kinetic terms differ. Default pressure includes kinetic energy. Match virial with compute pressure NULL virial.',atom.line,source);
    if(mode==='full'){
        const temp=global.temp;
        const simple=id=>env.computes.get(id)?.kind==='temp'&&env.computes.get(id).group==='all'&&!env.computes.get(id).modified;
        requireAudit(simple(temp)&&(atom.temp==='NULL'||simple(atom.temp)),
            '温度计算或速度偏置不一致，无法核对动能。','Temperature compute or velocity bias does not match. Kinetic terms cannot be verified.',atom.line,source);
    }
    const scalar=keys.indexOf(selected==='thermo'?'press':selected);
    const tensor=components.map((c,j)=>keys.indexOf(selected==='thermo'?'p'+c:selected+'['+(j+1)+']'));
    requireAudit(tensor.every(i=>i>=0)||tensor.every(i=>i<0)&&scalar>=0,
        '压力张量缺列。请打印 6 列或仅输出标量压力。','Incomplete reference tensor. Print all six components or scalar pressure only.',null,source);
    return {ids,pressureIds,atom,mode,global,selected,scalar,tensor};
}

function sumAtoms(frame,lines,atom,forFrame){
    const {fields,atomLine,n}=frame,idIndex=fields.indexOf('id');
    const indices=components.map((_,j)=>fields.indexOf('c_'+atom.id+'['+(j+1)+']'));
    requireAudit(indices.every(i=>i>=0),'需要 stress/atom 的 6 个具名分量。','Need all six named stress/atom components.',atomLine-1);
    const seen=new Set(),sums=components.map(()=>0),corrections=components.map(()=>0),atoms=[];
    const element=fields.indexOf('element');
    const vector=keys=>keys.map(k=>fields.indexOf(k));
    const xyz=vector(['x','y','z']),force=vector(['fx','fy','fz']);
    if(forFrame)requireAudit([element,...xyz,...force].every(i=>i>=0),
        '同帧对账需要 dump 的 element、x y z 和 fx fy fz。','The comparison dump requires element, x y z and fx fy fz.',atomLine-1);
    for(let j=0;j<n;j++){
        const line=atomLine+j,vals=words(lines[line-1]),id=integer(vals[idIndex],1);
        const stress=indices.map(i=>real(vals[i]));
        requireAudit(id&&!seen.has(id)&&vals.length===fields.length&&stress.every(finite),
            '原子缺失、编号重复或应力列无效。','Missing atom, duplicate ID or invalid stress component.',line);
        seen.add(id);
        // Opposite atomic contributions can nearly cancel. Preserve low-order
        // terms when summing columns of very different magnitudes.
        stress.forEach((value,k)=>{
            const old=sums[k],sum=old+value;
            corrections[k]+=Math.abs(old)>=Math.abs(value)?(old-sum)+value:(value-sum)+old;
            sums[k]=sum;
        });
        if(forFrame){
            const position=xyz.map(i=>real(vals[i])),components=force.map(i=>real(vals[i]));
            requireAudit(position.every(finite)&&components.every(finite),
                '原子坐标或力分量不是有限数。','Invalid atom position or force component.',line);
            atoms.push({id,element:vals[element],position,force:components,line});
        }
    }
    sums.forEach((v,k)=>{sums[k]=v+corrections[k];});
    const derived=sums.map(n=>-n/frame.volume);
    requireAudit(derived.every(finite)&&finite(meanPressure(derived)),'应力求和超出范围。','Stress sum is out of range.',atomLine);
    return {sums,derived,atoms};
}

export function stressOptions(dump,log,segment=0){
    const {frames}=dumpFrames(dump);
    const {segments,env,keys}=context(log,segment,'other',true);
    const {ids,pressureIds:pressures}=choices(env,frames,keys);
    return {segments:segments.map(s=>({step:s.rows[0]?.step,line:s.startLine})),ids,pressures};
}
export function auditStress(dump,log,{segment=0,atomId,pressureId,forFrame=false,frameIndex=0}={}){
    const source=forFrame?'log':'other';
    const {frames,lines}=dumpFrames(dump);
    const {env,keys,byStep,count,selected}=context(log,segment,source);
    const useFrames=forFrame?[atIndex(frames,frameIndex)]:frames;
    const ref=sources(env,useFrames,keys,{atomId,pressureId,source,forFrame});
    const {atom,mode}=ref;
    const style=selected.units,unit=thermoColumnUnit('press',style),volumeUnit=thermoColumnUnit('vol',style,null,3);
    requireAudit(unit&&useFrames.every(f=>!f.style||f.style===style),
        '需要日志明确单位，且与 dump 一致。','The log must identify units consistent with the dump.',selected.startLine,source);
    const seen=new Set();
    const rows=useFrames.map(frame=>{
        const {step,n,volume,line,atomLine}=frame;
        const row=byStep.get(step);
        requireAudit(row&&!seen.has(step),'步号重复或同段缺少热力学对照。请截取同次运行的共同步号。','Repeated step or missing thermo reference. Select matching steps from one run.',line);
        seen.add(step);
        const value=key=>row.values[keys.indexOf(key)];
        const expected=keys.includes('atoms')?value('atoms'):env.variableAtoms.size?null:count;
        requireAudit(expected===n,'全体系原子数未核实。需 Atoms 列或该次运行的 Loop time 原子数，且与 dump 相等。','Atom count unverified. Atoms or the run’s Loop time atom count must match the dump.',row.line,source);
        const vol=value('vol');
        requireAudit(!keys.includes('vol')||finite(vol)&&Math.abs(vol-volume)<=1e-6*volume,
            '热力学体积与 dump 晶胞不一致。','Thermo and dump box volumes differ.',row.line,source);
        const {sums,derived,atoms}=sumAtoms(frame,lines,atom,forFrame);
        if(forFrame)return {...frame,derived,atoms};
        const pressure=meanPressure(derived);
        const reference=ref.tensor[0]>=0?ref.tensor.map(i=>row.values[i]):null;
        const scalar=ref.scalar>=0?row.values[ref.scalar]:null;
        requireAudit((!reference||reference.every(finite))&&(ref.scalar<0||finite(scalar)),
            '全局压力列有缺失值。','Missing value in the global pressure columns.',row.line,source);
        const global=scalar??meanPressure(reference),delta=pressure-global;
        const differences=reference?.map((v,j)=>derived[j]-v);
        const scalarDelta=reference&&scalar!=null?meanPressure(reference)-scalar:null;
        requireAudit(finite(delta)&&(!differences||differences.every(finite))&&(scalarDelta==null||finite(scalarDelta)),
            '压力差超出范围。','Pressure difference is out of range.',row.line,source);
        return {step,n,volume,line,atomLine,thermoLine:row.line,sums,derived,reference,differences,pressure,global,delta,
            scalarDelta};
    });
    if(forFrame)return {frame:rows[0],count:frames.length,style,commandLine:atom.line};
    const peak=rows.reduce((m,row)=>Math.max(m,Math.abs(row.delta),...(row.differences??[]).map(Math.abs)),0);
    const meta={check:'stress/atom',formula:'Pij = -sum(Sij)/V, P = trace(Pij)/3, delta = derived - reference',
        units:style,pressure:unit,volume:volumeUnit,atom_compute:atom.id,mode,command_line:atom.line,
        global_compute:ref.global.id,global_column:ref.selected,pressure_line:ref.global.line??selected.startLine,segment:+segment+1,
        reference:ref.tensor[0]<0?'scalar only':ref.scalar<0?'tensor only':'scalar and tensor'};
    const fields=['step','atoms','V','P','P_ref','delta_P','ref_trace_minus_scalar',
        ...['sumS','P','ref','delta'].flatMap(k=>components.map(c=>k+'_'+c)),'dump_line','first_atom_line','thermo_line'];
    const blank=components.map(()=>null);
    const dat=datTable(meta,fields,rows.map(r=>[r.step,r.n,r.volume,r.pressure,r.global,r.delta,r.scalarDelta,
        ...r.sums,...r.derived,...(r.reference??blank),...(r.differences??blank),r.line,r.atomLine,r.thermoLine]));
    return {rows,style,mode,unit,volumeUnit,peak,atomId:atom.id,pressureId:ref.global.id,pressureLine:meta.pressure_line,
        commandLine:atom.line,tensor:ref.tensor[0]>=0,dat};
}
