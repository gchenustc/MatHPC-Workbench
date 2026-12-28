// One selected center; one distance per physical site, even if several images
// are in range. These are geometric observations, not molecular identities or
// reaction assignments. All internal frame indices are zero-based.
import {nearestImageSolver,sub,isAngstrom,insideDistanceBand} from './periodic-distance.mjs';
import {knownPeriodicAxes} from './geometry-edit.mjs';
import {trajectoryClock,scanRunBoundaries,scaledTime,sampleInterval,sustainedSince,stepTimeAxis} from './trajectory-clock.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {createDistanceKernel,tryDistanceKernel,distanceMetric,bandCapacity,classifyChunk} from './trajectory-kernel.mjs';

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
    precision:['步号跨度过大，无法区分相邻时间。请缩小帧范围。','Adjacent times cannot be distinguished across this many steps. Shorten the frame range.'],
    limit:['扫描量过大。请缩短帧范围或限定邻居 ID。','Scan too large. Shorten the frame range or specify neighbor IDs.']
};
function fail(key,index){
    const [zh,en]=errors[key], at=index===undefined ? '' : String(index+1);
    throw Object.assign(Error((at?'帧 '+at+'：':'')+zh),{reason:key,english:(at?'Frame '+at+': ':'')+en});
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

// Keep the original ID order for output. Rows may move, including rows not
// selected as neighbors. Verify every identity before using any distance.
function identify(frame,index,s,identity) {
    const byId=frame.explicitIds===true;
    if (!byId&&!s.assumeOrder) fail('ids',index);
    if (identity&&(byId!==identity.byId||frame.atoms.length!==identity.keys.size)) fail('identity',index);
    const keys=identity?.keys??new Map(),order=identity?.order??[];
    for (let i=0;i<frame.atoms.length;i++) {
        const atom=frame.atoms[i],token=byId?atom.id:i+1;
        if(typeof atom.id==='number'&&!Number.isSafeInteger(atom.id))fail('ids',index);
        let item=order[i];
        if (!identity || item.token!==token) {
            const id=String(token??'');
            if(!idPattern.test(id))fail('ids',index);
            item=keys.get(id);
            if(!identity){
                if(item)fail('ids',index);
                item={id,token,element:atom.element,type:atom.type,label:atom.label};
                keys.set(id,item);order.push(item);
            }else if(!item)fail('identity',index);
        }
        if(item.seen===index)fail('ids',index);
        if((item.element??null)!==(atom.element??null)||(item.type??null)!==(atom.type??null)||
            (item.label??null)!==(atom.label??null))fail('identity',index);
        item.seen=index;item.position=atom.position;
    }
    if(identity)return identity;
    const element=s.element.toLowerCase();
    const ids=s.ids.length ? s.ids : order.filter(atom=>
        atom.id!==s.center && atom.element?.toLowerCase()===element).map(atom=>atom.id);
    if (!keys.has(s.center)||!ids.length||ids.some(id=>!keys.has(id))) fail('missing',index);
    return {keys,order,byId,ids,center:keys.get(s.center),neighbors:ids.map(id=>keys.get(id))};
}

// A sample between thresholds leaves established membership unchanged, but
// breaks a tentative run. A transition is attributed to its first qualifying
// sample only after a sustained crossing, never interpolated between frames.
function tracker(segment,s,record) {
    const sites=new Map();
    function interval(id,site,end,right) {
        const {start,left}=site;
        record();
        segment.intervals.push({id,start,end,left,right,duration:sampleInterval(start,end,s.dt)});
    }
    function finishAttempt(site,status,last) {
        const item=site.pending;
        item.status=status;item.end=last;
        site.pending=undefined;
    }
    function sample(atom,band,row,previous,measure) {
        const id=atom.id;
        let site=sites.get(id),distance;
        const state=band===3 ? insideDistanceBand(distance=measure(atom),s.inner,s.outer) :
            band===2 ? undefined : band===1;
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
            // Every first crossing retains a measured distance, including
            // brief and pending visits. Never export a filter bound.
            site.pending={id,action:state?'in':'out',start:row,distance:distance??measure(atom)};
            segment.events.push(site.pending);
        }
        const onset=site.pending.start;
        if (!sustainedSince(onset,row,s.dwell,s.dt)) return;
        finishAttempt(site,'confirmed',row);
        if (!state) interval(id,site,onset,false);
        onset.delta+=state ? 1 : -1;
        site.start=onset;site.left=false;site.inside=state;
    }
    function finish(last) {
        const axis=stepTimeAxis(segment.rows,s.dt);
        if (axis==='ambiguous') fail('precision',last.index);
        segment.elapsed=axis==='elapsed';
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

export async function scanSolventShell(read,settings,{signal,onProgress,segments=[],loadKernel=createDistanceKernel}={}) {
    const s=normalize(settings), runs=[],boundary=scanRunBoundaries(segments,s.start,s.end,{stepClock:s.clock==='step'});
    let kernel,attempted=false,classified=0,total=0;
    let previous,run,sites,identity,axes,origin,work=0,records=0,yieldAt=performance.now()+25;
    const record=()=>{if (++records>100000) fail('limit');};
    for (let index=s.start;index<=s.end;index++) {
        const frame=await scanInput(signal,()=>read(index));
        signal?.throwIfAborted();
        if (!isAngstrom(frame)) fail('unit',index);
        if ((work+=frame.atoms.length)>25000000 || frame.atoms.length>250000) fail('limit',index);
        identity=identify(frame,index,s,identity);
        const {raw,step,fs,style,origin:clock}=trajectoryClock(frame);
        const time=s.clock==='recorded' ? fs : s.clock==='step' ? scaledTime(step,s.dt) : index+1;
        if (s.clock==='step'&&(!Number.isSafeInteger(step)||!finite(time))) fail('step',index);
        if (!finite(time) || s.clock==='recorded'&&origin&&clock!==origin) fail('time',index);
        origin=clock;
        const periodic=s.periodic ? knownPeriodicAxes(frame) : [false,false,false];
        if (s.periodic&&(!frame.cell||frame.pbcKnown?.some(v=>v!==true)||!periodic.some(Boolean)||
            axes?.some((v,i)=>v!==periodic[i]))) fail('pbc',index);
        axes=periodic;
        const sourceSegment=frame.segmentId??frame.segment;
        const row={index,step,time,raw,style,sourceSegment,identified:0,delta:0};
        const reset=boundary(row,clock);
        if (reset) {
            if (runs.length>=1000) fail('limit',index);
            sites?.finish(previous);
            run={id:runs.length+1,reason:reset,neighbors:identity.ids.length,rows:[],events:[],intervals:[]};
            runs.push(run);sites=tracker(run,s,record);
        }
        const center=identity.center.position,neighbors=identity.neighbors;
        let solve;
        const measure=atom=>{
            solve??=nearestImageSolver(frame.cell,axes);
            const distance=solve(sub(atom.position,center))?.length;
            if (!finite(distance)) fail('geometry',index);
            return distance;
        };
        const metric=loadKernel && neighbors.length>=64 && Array.isArray(center) && center.length===3 &&
            center.every(finite) && distanceMetric(frame.cell,axes,s.outer);
        if(metric&&!attempted){
            attempted=true;
            kernel=await tryDistanceKernel(loadKernel,signal);
        }
        const batch=bandCapacity(kernel,metric);
        total+=neighbors.length;
        for(let k=0;k<neighbors.length;){
            const n=Math.min(batch||neighbors.length,neighbors.length-k);
            let bands;
            if(batch&&kernel){
                try{
                    if(classifyChunk(kernel,neighbors,k,n,center,metric,s.inner,s.outer))bands=kernel.bands;
                }catch{kernel=undefined;} // fallback before this chunk changes any site
            }
            for(let j=0;j<n;j++){
                const band=bands?bands[j]:3;
                if(band!==3)classified++;
                sites.sample(neighbors[k+j],band,row,previous,measure);
            }
            k+=n;
        }
        run.rows.push(row);previous=row;
        if (performance.now()>=yieldAt||index===s.end) {
            onProgress?.(index-s.start+1,s.end-s.start+1);
            if(index<s.end){await new Promise(resolve=>setTimeout(resolve,0));yieldAt=performance.now()+25;}
        }
    }
    signal?.throwIfAborted();
    sites.finish(previous);
    return {settings:s,runs,byId:identity.byId,ids:identity.ids,axes,distances:{classified,total},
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
        (run.elapsed?' origin_step='+run.rows[0].step:'')+' selected_frames='+(s.start+1)+'..'+(s.end+1),
        '# Confirmed at sustained threshold; same-onset in/out groups only. Times measured between samples.',
        '# mean_complete_only='+(run.mean??'NA')+' '+unit+' n='+run.complete];
    function table(header,items,values) {
        lines.push('',header);
        for (const item of items) lines.push(values(item).join('\t'));
    }
    const t=s.clock==='frame'?'frame':run.elapsed?'elapsed_fs':'time_fs';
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
