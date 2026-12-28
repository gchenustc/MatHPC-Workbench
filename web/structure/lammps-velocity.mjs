// Shared by the two LAMMPS editors. Apply once, before the first MD run.
// https://docs.lammps.org/velocity.html
import {enabled,option,seed,fail} from './lammps-values.mjs';
import {velocityFrame,discardVelocities,hasFrameVelocities,velocityClockConflict} from './potential-velocity.mjs';

export const drawDefaults=Object.freeze({
    velocityDist:'gaussian',velocityLoop:'auto',velocityZeroLinear:true,velocityZeroAngular:false
});
export const drawFields=[
    ['velocityDist',['随机分布','Distribution'],[['gaussian',['高斯','Gaussian']],['uniform',['均匀','Uniform']]]],
    ['velocityLoop',['赋速顺序','Draw order'],[
        ['auto',['自动 · 按 ID 连续性选择','Auto · by ID sequence']],
        ['all',['all · 依次按 ID','all · atom IDs']],
        ['geom',['geom · 按坐标','geom · coordinates']],
        ['local',['local · 按进程','local · per rank']]
    ]],
    ['velocityZeroLinear',['去除质心平动','Remove center-of-mass motion']],
    ['velocityZeroAngular',['去除整体转动','Remove overall rotation']]
];
export const drawOptions=Object.fromEntries(drawFields.filter(row=>row[2])
    .map(([key,,choices])=>[key,choices.map(([id])=>id)]));
export const drawHelp=[
    '只在初次赋速时生效。自动按 ID 抽速，编号不连续时改用坐标。小团簇可选去除转动。',
    'Applies at initialization only. Auto uses IDs, or coordinates for gaps in the ID sequence. Small clusters can start without overall rotation.'
];

export const requiresOptIn=source=>source==='vasp'||source==='cp2k';
export const velocityOrigin=frame=>frame.cp2kVelocityUnit||frame.atoms.some(a=>a.cp2kVelocity!=null)?'cp2k':frame.velocitySource;

export function initializesVelocity(mode,hasVelocities,source){
    return mode==='create'||mode==='auto'&&(!hasVelocities||requiresOptIn(source));
}

// Convert a private copy once, before checking the data layout and generating
// stages. A continuation obtains its velocities from read_restart.
export function lammpsVelocityFrame(frame,c,md,warn){
    if(!Array.isArray(frame?.atoms))return frame;
    const source=velocityOrigin(frame),present=hasFrameVelocities(frame);
    const convert=md&&c.velocity==='convert';
    const keep=md&&c.velocity==='keep';
    if(!convert&&!keep&&requiresOptIn(source)&&present){
        if(source==='vasp')warn('vaspVelocityOmitted','velocity','未沿用 VASP 离子速度。','VASP ion velocities are omitted.');
        else warn('cp2kVelocityOmitted','velocity','未沿用 CP2K 初速度。','CP2K initial velocities are omitted.');
        return discardVelocities(frame);
    }
    if(frame.unreadVelocity||frame.velocityUnitSource==='conflict'||velocityClockConflict(frame)){
        if(convert||keep||present&&!(md&&c.velocity==='create'))
            fail('velocityUnits','velocity','速度列不完整或单位冲突。请核对源文件或重新赋速。','Incomplete or conflicting velocities. Check the source or reinitialize.');
        warn('unreadVelocity','velocity','未沿用无法确认的速度列。','Unread velocity columns are omitted.');
        return discardVelocities(frame);
    }
    if(!present)return frame;
    if(keep&&source==='cp2k')
        fail('velocityUnits','velocity','CP2K 初速度需要换算，请选「换算并沿用」。','Choose Convert and use to import CP2K velocities.');
    const vaspMetal=keep&&source==='vasp'&&frame.velocityUnit==='angstrom/fs'&&c.units==='metal';
    if(!convert&&!vaspMetal){
        if(!(md&&c.velocity==='create')&&frame.velocityUnit!=null&&!['angstrom/fs','angstrom/ps','direct/step'].includes(frame.velocityUnit))
            fail('velocityUnits','velocity','无法原样保留此速度单位。请核对源单位，选择换算或重新赋速。',
                'Cannot keep these units unchanged. Check the source, then convert or reinitialize.');
        return frame;
    }
    if(!['real','metal'].includes(c.units)||frame.sourceUnits==='lj')
        fail('velocityUnits','units','仅支持换算到 real 或 metal，不能据此换算 LJ 约化速度。',
            'Convert to real or metal only. Reduced LJ velocities need a separate physical scale.');
    const direct=frame.velocityUnit==='direct/step';
    const origin=frame.cp2kVelocityUnit||frame.velocityUnit||frame.sourceUnits;
    const style=frame.sourceUnits;
    if(!origin||!frame.velocityUnit&&!frame.cp2kVelocityUnit&&!['real','metal'].includes(style))
        fail('velocityUnits','velocity','源速度的长度或时间单位不明，不能换算。','Source length or time unit is unknown. Cannot convert velocities.');
    let f;
    try{
        const input=frame.velocityUnit||frame.cp2kVelocityUnit||frame.lammps ? frame :
            {...frame,velocityUnit:style==='metal'?'angstrom/ps':'angstrom/fs'};
        f=velocityFrame(input,{potim:c.velocityPotim});
    }catch(e){
        fail('velocityUnits',direct&&e.message.includes('POTIM')?'velocityPotim':'velocity',e.message,e.english);
    }
    const metal=c.units==='metal',target=metal?'Å/ps':'Å/fs';
    const atoms=f.atoms.map(a=>{
        const v=metal?a.velocity.map(x=>1000*x):a.velocity;
        if(!Number.isFinite(Math.hypot(...v)))
            fail('velocityUnits','velocity','速度换算超出有效范围。','Velocity conversion out of range.');
        return {...a,velocity:v};
    });
    const label=direct?'Direct/step · POTIM = '+Number(c.velocityPotim)+' fs':origin;
    if(vaspMetal)warn('vaspMetalVelocity','velocity','VASP 速度从 Å/fs 换算为 Å/ps（×1000）。','Converted VASP velocities from Å/fs to Å/ps (×1000).');
    else warn('velocityConverted','velocity','沿用初速度 · '+label+' → '+target+' ('+c.units+')',
        'Using input velocities · '+label+' → '+target+' ('+c.units+')');
    return {...f,velocityUnit:metal?'angstrom/ps':'angstrom/fs',atoms};
}

export const sparseLoopIssue=[
    'loop all 要求原子 ID 从 1 到 N 连续。请改为自动或按坐标赋速。',
    'Loop all needs consecutive atom IDs from 1 to N. Use Auto or geom.'
];

export function drawWarnings(c,note){
    if(!c.velocityZeroLinear)
        note('initialDrift','velocityZeroLinear','抽速保留了净动量，质心可能漂移。请核对温度自由度。',
            'The draw retains net momentum. Check center-of-mass drift and temperature degrees of freedom.');
    if(c.velocityZeroAngular)
        note('initialRotation','velocityZeroAngular','去除角动量依赖展开坐标。周期体系请核对镜像标记和温度自由度。',
            'Angular momentum removal uses unwrapped positions. Check image flags and temperature degrees of freedom in periodic systems.');
    if(c.velocityLoop==='local')
        note('layoutDraw','velocityLoop','按进程抽速时，改变 MPI 划分会改变初速度。','Local draws depend on the MPI layout.');
    if(c.velocityLoop==='geom')
        note('coordinateDraw','velocityLoop','按坐标抽速可能引入相关性，坐标舍入也可能改变抽样。',
            'Coordinate-based draws can be correlated and sensitive to rounding.');
}

export function velocityCommand(c,group,temperature,sparse){
    const dist=option('velocityDist',c.velocityDist,drawOptions.velocityDist);
    const loop=option('velocityLoop',c.velocityLoop,drawOptions.velocityLoop);
    const mom=enabled(c,'velocityZeroLinear')?'yes':'no';
    const rot=enabled(c,'velocityZeroAngular')?'yes':'no';
    const actual=loop==='auto'?(sparse?'geom':''):loop;
    return 'velocity '+group+' create '+temperature+' '+seed('seed',c.seed)+' mom '+mom+' rot '+rot+' dist '+dist+
        (actual?' loop '+actual:'');
}
