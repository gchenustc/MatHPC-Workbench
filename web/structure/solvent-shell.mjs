// One selected center; one distance per physical site, even if several images
// are in range. These are geometric observations, not molecular identities or
// reaction assignments. All internal frame indices are zero-based.
import {nearestImageSolver,sub,isAngstrom} from './periodic-distance.mjs';
import {knownPeriodicAxes} from './geometry-edit.mjs';
import {lammpsClock} from './lammps-timeline.mjs';

const finite=Number.isFinite;
const idPattern=/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,79}$/;
const errors={
    range:['请选择 2–50,001 个连续的原始帧。','Choose 2–50,001 consecutive source frames.'],
    thresholds:['请设置 0 < 进入半径 < 离开半径，并输入非负的最短持续量。','Require 0 < inner radius < outer radius and a nonnegative minimum duration.'],
    selection:['请指定一个中心和不同的邻居 ID，或选择邻居元素。','Choose a center and distinct neighbor IDs or a neighbor element.'],
    missing:['未找到中心或邻居。请核对 ID、元素和类型映射。','Center or neighbors not found. Check IDs, elements and type mappings.'],
    ids:['需要唯一、稳定的原子 ID；没有 ID 时须先确认各帧顺序一致。','Use unique stable IDs or confirm fixed atom order if IDs are absent.'],
    identity:['原子 ID、元素、类型或次序不一致。请缩小到可核对的区间。','Inconsistent atom IDs, elements, types or order. Select a verifiable range.'],
    unit:['请先将原始轨迹长度核实并换算为 Å。','Verify length units and convert source coordinates to Å first.'],
    pbc:['最小镜像需要明确且一致的周期轴和可用晶胞。','Minimum image requires consistent known periodic axes and a valid cell.'],
    geometry:['无法求得可靠距离。请检查晶胞和原子坐标。','Unreliable distance. Check the cell and atom coordinates.'],
    time:['缺少连续可核实的物理时间。请核对单位或明确改用步号、帧间隔。','No consistent verified clock. Check units or explicitly use steps or frame intervals.'],
    step:['需要原始步号及正的 fs/step。','Recorded steps and positive fs/step are required.'],
    limit:['扫描量过大。请缩短帧范围或限定邻居 ID。','Scan too large. Shorten the frame range or specify neighbor IDs.']
};
function fail(key,index){
    const [zh,en]=errors[key], at=index===undefined ? '' : String(index+1);
    throw Object.assign(Error((at?'帧 '+at+'：':'')+zh),{reason:key,english:(at?'Frame '+at+': ':'')+en});
}

// CP2K XYZ writes fs in an i=..., time=..., E=... comment. PDB supplies
// the same observation via its parser. Never infer time from an arbitrary title.
function observation(frame) {
    const header=!frame.lammps && /^i\s*=\s*(\d+)\s*,\s*time\s*=\s*([^,]+),\s*E\s*=/i.exec(frame.title?.trim()??'');
    const step=frame.step ?? (header ? Number(header[1]) : undefined);
    const raw=frame.time ?? (header ? Number(header[2].replace(/[dD]/,'e')) : undefined);
    if (!frame.lammps) return {step,raw,fs:raw,origin:'CP2K'};
    const log=!finite(raw) && finite(frame.lammpsLogTime);
    const style=log ? frame.lammpsLogUnits : frame.sourceUnits ?? frame.lammpsTimeUnits;
    const clock=lammpsClock(style),time=log ? frame.lammpsLogTime : raw;
    return {step,raw:time,fs:clock?.unit==='fs' ? time*clock.factor : undefined,origin:(log?'log:':'dump:')+style};
}

function normalize(s) {
    const {start,end,inner,outer,dwell,clock,dt}=s;
    if (!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end-start>50000) fail('range');
    if (![inner,outer,dwell].every(finite)||!(inner>0&&outer>inner&&dwell>=0)) fail('thresholds');
    if (!['recorded','step','frame'].includes(clock)) fail('time');
    if (clock==='step'&&(!finite(dt)||dt<=0)) fail('step');
    const center=String(s.center??'').trim(),ids=(s.ids??[]).map(id=>String(id).trim());
    const element=String(s.element??'').trim();
    if (!idPattern.test(center)||ids.includes(center)||ids.some(id=>!idPattern.test(id))||
        new Set(ids).size!==ids.length|| (ids.length ? !!element : !/^[A-Za-z]{1,3}$/.test(element))) fail('selection');
    return {start,end,inner,outer,dwell,clock,dt:clock==='step'?dt:undefined,center,ids,element,
        periodic:s.periodic===true,assumeOrder:s.assumeOrder===true};
}

function identify(frame,index,s,identity) {
    const byId=frame.explicitIds===true;
    if (!byId&&!s.assumeOrder) fail('ids',index);
    if (identity&&(byId!==identity.byId||frame.atoms.length!==identity.keys.size)) fail('identity',index);
    const atoms=new Map(), keys=identity?.keys??new Map();
    for (const [i,atom] of frame.atoms.entries()) {
        const id=byId ? String(atom.id??'') : String(i+1);
        if (!idPattern.test(id)||atoms.has(id)||typeof atom.id==='number'&&!Number.isSafeInteger(atom.id)) fail('ids',index);
        const key=JSON.stringify([atom.element,atom.type,atom.label]);
        if (identity&&keys.get(id)!==key) fail('identity',index);
        if (!identity) keys.set(id,key);
        atoms.set(id,atom);
    }
    if (!identity) {
        const ids=s.ids.length ? s.ids : [...atoms].filter(([id,atom])=>
            id!==s.center && atom.element?.toLowerCase()===s.element.toLowerCase()).map(([id])=>id);
        if (!atoms.has(s.center)||!ids.length||ids.some(id=>!atoms.has(id))) fail('missing',index);
        identity={keys,byId,ids};
    }
    return {identity,atoms};
}

// A sample between thresholds leaves established membership unchanged, but
// breaks a tentative run. A transition is attributed to its first qualifying
// sample only after a sustained crossing, never interpolated between frames.
function tracker(segment,s,record) {
    const sites=new Map();
    function interval(id,site,end,right) {
        const {start,left}=site;
        record();
        segment.intervals.push({id,start,end,left,right,duration:end.time-start.time});
    }
    function finishAttempt(site,status,last) {
        const item=site.pending;
        item.status=status;item.end=last;
        site.pending=undefined;
    }
    function sample(id,distance,row,previous) {
        // Respect inclusive thresholds despite round-off in e.g. 3.3 - 0.1.
        // Keep the two comparison bands disjoint even for close thresholds.
        const margin=(s.outer-s.inner)/4;
        const state=distance-s.inner<=Math.min(margin,8*Number.EPSILON*s.inner) ? true :
            s.outer-distance<=Math.min(margin,8*Number.EPSILON*s.outer) ? false : undefined;
        let site=sites.get(id);
        if (!site) {
            if (state===undefined) return; // no prior state to carry through the gap
            sites.set(id,{inside:state,start:row,left:true});
            row.identified++;
            if (state) row.delta++;
            return;
        }
        if (state===undefined || state===site.inside) {
            if (site.pending) finishAttempt(site,'short',previous);
            return;
        }
        if (!site.pending) {
            record();
            site.pending={id,action:state?'in':'out',start:row,distance};
            segment.events.push(site.pending);
        }
        const onset=site.pending.start;
        // Decimal clocks such as 0.3 - 0.2 round just below 0.1. Allow a few
        // clock ULPs, never a material fraction of the requested dwell.
        const slack=Math.min(s.dwell*1e-9,4*Number.EPSILON*Math.max(Math.abs(row.time),Math.abs(onset.time),s.dwell));
        if (s.dwell-(row.time-onset.time)>slack) return;
        finishAttempt(site,'confirmed',row);
        if (!state) interval(id,site,onset,false);
        onset.delta+=state ? 1 : -1;
        site.start=onset;site.left=false;site.inside=state;
    }
    function finish(last) {
        for (const [id,site] of sites) {
            if (site.pending) finishAttempt(site,'pending',last);
            if (site.inside) interval(id,site,last,true);
        }
        let count=0,known=0;
        for (const row of segment.rows) {
            row.count=count+=row.delta;row.unknown=segment.neighbors-(known+=row.identified);
            delete row.identified;delete row.delta;
        }
        // Group simultaneous confirmed changes, without assigning arbitrary
        // individual partners. Asynchronous entries/exits stay separate.
        const groups=new Map();
        for (const event of segment.events) if (event.status==='confirmed') {
            const {start,end,id,action}=event;
            if (!groups.has(start)) groups.set(start,{start,end,in:[],out:[]});
            groups.get(start)[action].push(id);
        }
        segment.exchanges=[...groups.values()].filter(g=>g.in.length && g.out.length);
        segment.intervals.sort((a,b)=>a.start.index-b.start.index||a.end.index-b.end.index);
        const complete=segment.intervals.filter(r=>!r.left&&!r.right);
        segment.complete=complete.length;
        segment.mean=complete.length ? complete.reduce((sum,r)=>sum+r.duration,0)/complete.length : null;
    }
    return {sample,finish};
}

export async function scanSolventShell(read,settings,{signal,onProgress,segments=[]}={}) {
    const s=normalize(settings), runs=[],boundaries=new Set(segments.map(t=>t.start));
    let previous,run,sites,identity,axes,origin,work=0,records=0,yieldAt=performance.now()+25;
    const record=()=>{if (++records>100000) fail('limit');};
    for (let index=s.start;index<=s.end;index++) {
        signal?.throwIfAborted();
        const frame=await read(index);
        signal?.throwIfAborted();
        if (!isAngstrom(frame)) fail('unit',index);
        if ((work+=frame.atoms.length)>25000000 || frame.atoms.length>250000) fail('limit',index);
        const mapped=identify(frame,index,s,identity);
        identity=mapped.identity;
        const {raw,step,fs,origin:clock}=observation(frame);
        const time=s.clock==='recorded' ? fs : s.clock==='step' ? s.dt*step : index+1;
        if (s.clock==='step'&&(!Number.isSafeInteger(step)||!finite(time))) fail('step',index);
        if (!finite(time) || s.clock==='recorded'&&origin&&clock!==origin) fail('time',index);
        origin=clock;
        const periodic=s.periodic ? knownPeriodicAxes(frame) : [false,false,false];
        if (s.periodic&&(!frame.cell||frame.pbcKnown?.some(v=>v!==true)||!periodic.some(Boolean)||
            axes?.some((v,i)=>v!==periodic[i]))) fail('pbc',index);
        axes=periodic;
        const sourceSegment=frame.segmentId??frame.segment;
        const row={index,step,time,raw,sourceSegment,identified:0,delta:0};
        const reset=!previous?'range':boundaries.has(index)||sourceSegment!==previous.sourceSegment?'segment':
            finite(step)&&finite(previous.step)&&step<=previous.step?'step':
            time<=previous.time || finite(raw)&&finite(previous.raw)&&raw<=previous.raw?'time':null;
        if (reset) {
            if (runs.length>=1000) fail('limit',index);
            sites?.finish(previous);
            run={id:runs.length+1,reason:reset,neighbors:identity.ids.length,rows:[],events:[],intervals:[]};
            runs.push(run);sites=tracker(run,s,record);
        }
        const solve=nearestImageSolver(frame.cell,axes);
        const center=mapped.atoms.get(s.center).position;
        for (const id of identity.ids) {
            const distance=solve(sub(mapped.atoms.get(id).position,center))?.length;
            if (!finite(distance)) fail('geometry',index);
            sites.sample(id,distance,row,previous);
        }
        run.rows.push(row);previous=row;
        if (performance.now()>=yieldAt||index===s.end) {
            onProgress?.(index-s.start+1,s.end-s.start+1);
            await new Promise(resolve=>setTimeout(resolve,0));yieldAt=performance.now()+25;
        }
    }
    signal?.throwIfAborted();
    sites.finish(previous);
    return {settings:s,runs,byId:identity.byId,ids:identity.ids,axes,
        unit:s.clock==='frame'?'frame_intervals':'fs',clock:s.clock==='recorded'?origin:s.clock};
}

export function shellDat(result,run) {
    const {settings:s,unit}=result;
    const lines=['# Solvent-shell sites; geometric criteria only, not reactions',
        '# center='+s.center+' identity='+(result.byId?'explicit_id':'confirmed_row_1based')+
        ' neighbors='+(s.element||'listed_IDs')+' count='+result.ids.length,
        '# neighbor_ids='+result.ids.join(','),
        '# inner_A='+s.inner+' outer_A='+s.outer+' dwell='+s.dwell+' '+unit+
        ' metric='+(s.periodic?'MIC':'direct')+' axes='+result.axes.map(Number).join(''),
        '# clock='+result.clock+(s.clock==='step'?' fs_per_step='+s.dt:'')+' segment='+run.id+' start_reason='+run.reason+
        ' selected_frames='+(s.start+1)+'..'+(s.end+1),
        '# Confirmed at sustained threshold; same-onset in/out groups only. Times measured between samples.',
        '# mean_complete_only='+(run.mean??'NA')+' '+unit+' n='+run.complete];
    function table(header,items,values) {
        lines.push('',header);
        for (const item of items) lines.push(values(item).join('\t'));
    }
    const t=s.clock==='frame'?'frame':'time_fs';
    table('frame_1based\traw_step\t'+t+'\tshell_count\tundecided',run.rows,
        r=>[r.index+1,r.step,r.time,r.count,r.unknown]);
    table('status\taction\tneighbor\tfirst_frame\tconfirmed_or_last_frame\tfirst_'+t+'\tconfirmed_or_last_'+t+'\tfirst_distance_A',
        run.events,e=>[e.status,e.action,e.id,e.start.index+1,e.end.index+1,e.start.time,e.end.time,e.distance]);
    table('departing_ids\tarriving_ids\tfirst_frame\tconfirmed_frame\tfirst_'+t+'\tconfirmed_'+t,run.exchanges,
        e=>[e.out.join(','),e.in.join(','),e.start.index+1,e.end.index+1,e.start.time,e.end.time]);
    table('neighbor\tstart_frame\tend_frame\tstart_'+t+'\tend_'+t+'\tobserved_'+unit+'\tleft_censored\tright_censored',
        run.intervals,e=>[e.id,e.start.index+1,e.end.index+1,e.start.time,e.end.time,e.duration,+e.left,+e.right]);
    return lines.join('\n')+'\n';
}
