// Account for text written by a fresh, complete primary run, without parsing
// user files or opening a solver. Byte ranges are planning examples, not quotas.
// CP2K MOTION/PRINT, https://docs.lammps.org/dump.html, https://vasp.at/wiki/NBLOCK
import {sampledSteps} from './lammps-sampling.mjs';
import {vaspMdSampling,vaspMlSampling} from './vasp-md-sampling.mjs';

const count=value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):0;
const notes={
    partial:['只计所列文本，按完整主算和常见数字宽度估算。实际占用可能更高。','Listed text only, assuming a complete primary run and typical field widths. Actual use may be higher.'],
    stages:['按各段完整运行并保留每段输出估算。实际占用可能更高。','Assumes all stages finish and their listed outputs are retained. Actual use may be higher.'],
    limit:['以最大步数估算，提前收敛会减少写出。','Uses the step limit. Early convergence may reduce output.'],
    cp2k:['不含主日志、波函数、重启文件和体网格。','Excludes main log, wave functions, restarts and volume grids.'],
    inherited:['续算计数、首帧及末步请求可能改变帧数。','Restart counters, initial frames and last-step requests can affect counts.'],
    unsupported:['部分输出格式或写出条件无法估计，已略去。','Some formats or print conditions could not be estimated and were omitted.'],
    lammps:['只计轨迹和热力学数据行。重启、附加统计、其他日志及另行续算未计。','Only trajectories and thermo rows. Restarts, extra statistics, other log text and separate continuations are excluded.'],
    vasp:['只计 XDATCAR。未计 OUTCAR、XML、波函数、密度及其他文件。','Only XDATCAR. Excludes OUTCAR, XML, wave functions, density and other files.'],
    reduced:['NBLOCK 超出 NSW，按 NSW 估算。','NBLOCK exceeds NSW. The estimate uses NSW.'],
    completeBlocks:['按 VASP 5.4.4 的完整分块估算，核对 OUTCAR 中的实际步数和间隔。','Estimate based on complete blocks in VASP 5.4.4. Verify the effective step count and interval in OUTCAR.']
};
function accounting(engine,atoms){
    const rows=[],messages=new Set(['partial',engine]);
    const note=code=>messages.add(code);
    function add(name,n,low,high,{stride=0,cols=0,records=false,header=0,headerMax=header}={}){
        if(!count(n)||!Number.isFinite(low)||!Number.isFinite(high)){note('unsupported');return;}
        rows.push({name,n,low:n*low+header,high:n*high+headerMax,stride,cols,records});
    }
    return {add,note,atoms,finish:()=>{
        if(!rows.length)return null;
        const sum=key=>rows.reduce((v,row)=>v+row[key],0);
        return {atoms,rows,low:sum('low'),high:sum('high'),notes:Array.from(messages,k=>notes[k])};
    }};
}
function cp2k({add,atoms,note},project,options){
    const md=options.run==='MD',steps=count(md?options.steps:options.iterations);
    if(!steps)return;
    if(!md)note('limit');
    for(const item of project.outputSchedule??[]){
        if(!item.enabled&&!item.addLast)continue;
        if(['RESTART','RESTART_HISTORY'].includes(item.key))continue;
        const stride=count(item.interval),regular=item.enabled&&stride>0;
        if(item.addLast||options.restartCounters)note('inherited');
        if(!regular&&!item.addLast){note('unsupported');continue;}
        // EACH 0 with ADD_LAST requests a final write only. Do not count a
        // second copy at an already scheduled step.
        const n=regular?Math.floor(steps/stride)+1+(item.addLast&&steps%stride?1:0):1;
        const name=item.key;
        if(['TRAJECTORY','VELOCITIES','FORCES'].includes(name)){
            if(!['XMOL','XYZ','PDB'].includes(item.format??'XMOL')){note('unsupported');continue;}
            const pdb=item.format==='PDB';
            add(name,n,(pdb?64:36)*atoms+24,(pdb?100:96)*atoms+256,{stride:regular?stride:0});
        }else if(['ENERGY','CELL','STRESS'].includes(name)){
            add(name,n,name==='ENERGY'?75:130,name==='ENERGY'?192:340,{stride,records:true,header:56,headerMax:350});
        }
    }
}
function vasp({add,atoms,note},{incar}){
    const tags=new Map();
    for(const line of String(incar??'').split('\n')){
        const m=line.match(/^\s*([A-Za-z_\d]+)\s*=\s*([^;!#\s]+)/);
        if(m)tags.set(m[1].toUpperCase(),m[2].toUpperCase());
    }
    if(tags.get('IBRION')!=='0'||vaspMlSampling(tags))return;
    const grid=vaspMdSampling(tags.get('NSW'),tags.get('NBLOCK'),tags.get('KBLOCK'));
    if(!grid)return;
    const {stride,frames}=grid;
    if(grid.reduced)note('reduced');
    if(grid.tail||grid.outerReset)note('completeBlocks');
    // A variable-cell run may repeat the cell header for every configuration.
    add('XDATCAR',frames,atoms*34+18,atoms*78+(tags.get('ISIF')==='3'?680:82),
        {stride,header:80,headerMax:620});
}
function lammps({add,atoms,note},{script}){
    let step=0,known=true,thermo=0,cols=0;
    const dumps=new Map();
    function record({name,fields,interval=0},n){
        const ints=fields.filter(k=>['id','type','ix','iy','iz','mol'].includes(k)).length;
        const width=fields.length-ints;
        // Text integer indices, 6–16 significant digits and a box header.
        add(name,n,105+atoms*(ints*2+width*2),415+atoms*(ints*12+width*25),{stride:interval,cols:fields.length});
    }
    for(const raw of String(script??'').split('\n')){
        const args=raw.trim().split(/\s+/),[op,first,second,third,fourth,fifth]=args;
        if(op==='thermo')thermo=count(first);
        if(op==='thermo_style')cols=first==='custom'?args.length-2:0;
        if(op==='reset_timestep'){step=Number(first);known=Number.isSafeInteger(step);continue;}
        if(op==='dump'&&second==='all'&&third==='custom'&&count(fourth))
            dumps.set(first,{name:fifth,fields:args.slice(6),interval:count(fourth),initial:false});
        if(op==='dump_modify'&&dumps.has(first)&&/\bfirst\s+yes\b/.test(raw))dumps.get(first).initial=true;
        if(op==='undump')dumps.delete(first);
        if(op==='write_dump'&&first==='all'&&second==='custom'){
            const end=args.indexOf('modify');
            record({name:third,fields:args.slice(4,end<0?undefined:end)},1);
        }
        if(!['run','minimize'].includes(op))continue;
        const minimize=op==='minimize',steps=Number(minimize?third:first);
        if(!known||!Number.isSafeInteger(steps)||steps<0||!Number.isSafeInteger(step+steps)){
            note('unsupported');known=false;continue;
        }
        const end=step+steps;
        // A stage starts at the previous absolute step. Ordinary dumps are
        // aligned with global multiples. A workflow requests its own first frame.
        if(thermo&&cols){
            const rows=sampledSteps(step,end,thermo,{first:true,last:true}).count;
            add('thermo',rows,cols*2,cols*25,{stride:thermo,cols,records:true});
        }
        for(const dump of dumps.values()){
            const frames=sampledSteps(step,end,dump.interval,{first:dump.initial});
            if(frames)record(dump,frames.count);
            dump.initial=false;
        }
        if(minimize){known=false;note('limit');}
        step=end;
    }
}

export function estimateInputOutput(engine,project,atoms,options={}){
    if(!project||!count(atoms)||!['lammps','vasp','cp2k'].includes(engine))return null;
    // New stages reset output counters. Read each emitted INCAR or print
    // schedule separately, including any initial frame and file header.
    const plan=engine==='vasp'?project.md?.stages:engine==='cp2k'?project.stages:null;
    if(Array.isArray(plan)&&plan.length){
        const combined={atoms:Number(atoms),rows:[],low:0,high:0,notes:[],stageCount:plan.length};
        const scope=new Set([notes.stages]);
        for(const [index,stage] of plan.entries()){
            const part=engine==='vasp'
                ?estimateInputOutput('vasp',{incar:project.files?.find(f=>f.name===stage.name)?.text},atoms)
                :estimateInputOutput('cp2k',{outputSchedule:project.printSchedules?.[index]},atoms,{run:'MD',steps:stage.steps});
            if(!part)return null;
            combined.rows.push(...part.rows.map(row=>({...row,stage:index+1})));
            combined.low+=part.low;
            combined.high+=part.high;
            for(const note of part.notes)if(note!==notes.partial)scope.add(note);
        }
        combined.notes=[...scope];
        return combined;
    }
    const ctx=accounting(engine,Number(atoms));
    ({lammps,vasp,cp2k})[engine](ctx,project,options);
    return ctx.finish();
}
export function byteRange(low,high){
    const units=['B','KiB','MiB','GiB','TiB','PiB','EiB'],format=x=>{
        const u=Math.max(0,Math.min(units.length-1,Math.floor(Math.log2(Math.max(1,x))/10)));
        return Number((x/1024**u).toPrecision(3))+' '+units[u];
    };
    return format(low)+' – '+format(high);
}
