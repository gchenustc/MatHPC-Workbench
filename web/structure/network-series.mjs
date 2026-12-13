import {compactFrame} from './local-environment.mjs';
import {lammpsClock} from './lammps-timeline.mjs';
import {trackMap} from './local-strain.mjs';
import {periodicGraph,components} from './network-graph.mjs';
import {shortestRings} from './network-rings.mjs';
import {cross,dot,isAngstrom} from './visual/bonds.mjs';

const fail=s=>{throw Error(s);};
export function networkInput(frame){
    // Retain only the coordinate header and per-site values needed by the worker.
    const slim=compactFrame(frame);
    const meta=/^\s*i\s*=\s*(\d+)\s*,\s*(?:time\s*=\s*([-\d+.eEdD]+)\s*,\s*)?E\s*=\s*([-\d+.eEdD]+)\s*$/i.exec(frame.title||'');
    const asNumber=x=>Number(String(x).replace(/[dD]/,'e'));
    const header=meta && Number(meta[1])===frame.step;
    if(frame.lammps){
        const c=lammpsClock(frame.sourceUnits??frame.lammpsTimeUnits);
        if(c && Number.isFinite(frame.time)){slim.time=frame.time*c.factor;slim.timeUnit=c.unit;}
    }else if(header || Number.isFinite(frame.energy)){
        const time=header?asNumber(meta[2]):frame.time,energy=header?asNumber(meta[3]):frame.energy;
        if(Number.isFinite(time)){slim.time=time;slim.timeUnit='fs';}
        if(Number.isFinite(energy))slim.cp2kEnergy=energy;
    }
    return slim;
}
export function snapshot(frame,settings,index,{detail=true,progress}={}){
    const graph=periodicGraph(frame,settings,v=>progress?.(.45*v));
    const parts=components(graph);
    const rings=shortestRings(graph,settings.ringMax??6,{detail,progress:v=>progress?.(.45+.55*v)});
    const n=frame.atoms.length,bonds=graph.edges.length;
    const {cell,step,time,timeUnit,cp2kEnergy}=frame;
    const volume=cell?Math.abs(dot(cell[0],cross(cell[1],cell[2]))):NaN;
    const row={index,frame:index+1,step,time,timeUnit,cp2kEnergy,volume,n,bonds,cn:2*bonds/n,
        ...parts.stats,species:parts.species,pairs:graph.byPair,
        rings:rings.total,ringCounts:rings.counts,limited:!!rings.limited,formed:0,broken:0};
    if(!detail)return {row,graph};
    return {row,axes:graph.axes,rules:graph.rules,edges:graph.edges,
        group:parts.group,dim:parts.dim,cn:parts.cn,clusters:parts.clusters,offsets:parts.offsets,
        rings,labels:graph.labels};
}

// An interval begins at the first of p consecutive positive observations. A
// shorter dropout does not split the interval. The unconfirmed tail is censored.
// Reporting is retrospective, so events belong to the first changed sample.
// Periodic multiplicity is retained in the static graph. A self bond or a
// pair with several simultaneous images is ambiguous as a tracked contact.
// Exclude the entire pair history in that case, including earlier intervals.
function contacts(n,p){
    const pending=new Map(),excluded=new Set(),finished=[];
    const limit=350000;
    function store(record,end){
        if(finished.length>=limit)fail('成键区间过多，请分段扫描。');
        finished.push({...record,end});
    }
    function add(graph,map,k){
        const current=new Map();
        for(const {i,j,pair} of graph.edges){
            const a=Math.min(map[i],map[j]),b=Math.max(map[i],map[j]),key=a*n+b;
            if(a===b || current.has(key)){
                excluded.add(key);current.delete(key);pending.delete(key);
                if(excluded.size>limit)fail('成键区间过多，请分段扫描。');
            }else if(!excluded.has(key))current.set(key,pair);
        }
        for(const [key,s] of pending){
            if(current.has(key)){
                s.seen++;s.last=k;
                if(!s.confirmed && s.seen>=p)s.confirmed=true;
                current.delete(key);
            }else if(!s.confirmed || k-s.last>=p){
                if(s.confirmed)store(s,s.last+1);
                pending.delete(key);
            }
        }
        for(const [key,pair] of current)pending.set(key,{key,pair,first:k,last:k,seen:1,confirmed:p===1});
        if(pending.size+finished.length>limit)fail('成键区间过多，请分段扫描。');
    }
    function finish(rows){
        const intervals=[],events=[];
        for(const rec of pending.values())if(rec.confirmed)store(rec,null);
        for(const s of finished){
            if(excluded.has(s.key))continue;
            const {key,first,last,pair,seen,end}=s,i=Math.floor(key/n),j=key%n;
            const ref=intervals.length;
            intervals.push({i,j,pair,first,last,seen,end});
            if(first>0){rows[first].formed++;events.push({ref,k:first,formed:true});}
            if(end!==null){rows[end].broken++;events.push({ref,k:end,formed:false});}
        }
        events.sort((a,b)=>a.k-b.k || Number(a.formed)-Number(b.formed) || a.ref-b.ref);
        return {intervals,events,excluded:excluded.size};
    }
    return {add,finish};
}
const idKey=atom=>String(atom.id);
const validateAxes=(base,next)=>{
    if(base.axes.some((v,i)=>v!==next.axes[i]))fail('周期边界随帧改变，请分段扫描。');
};
export function networkScan(settings){
    const p=settings.persistence??1;
    if(!Number.isInteger(p)||p<1||p>10000)fail('持续采样数应为 1 至 10000 的整数。');
    const rows=[];
    let first,base,tracker,stored=0;
    function append(frame,index,progress,hash){
        if(!Number.isSafeInteger(index)||index<0||rows.length && index<=rows.at(-1).index)
            fail('帧范围或间隔无效。');
        if(!first)first=frame;
        if(!!first.explicitIds!==!!frame.explicitIds)fail('原子 ID 信息在轨迹中改变，请分段分析。');
        if(frame.units!==first.units || (frame.sourceUnits??'')!==(first.sourceUnits??''))
            fail('轨迹中的长度单位发生变化，请分段扫描。');
        const prev=rows.at(-1);
        if(prev && (Number.isFinite(prev.step) && Number.isFinite(frame.step) && frame.step<=prev.step ||
            Number.isFinite(prev.time) && Number.isFinite(frame.time) && frame.time<prev.time))
            fail('检测到步号或时间回退。请按运行段分别扫描，避免跨续算边界统计。');
        const toCurrent=trackMap(first,frame,settings.assumeOrder);
        const inverse=new Int32Array(toCurrent.length);
        for(let i=0;i<toCurrent.length;i++)inverse[toCurrent[i]]=i;
        const {graph,row}=snapshot(frame,settings,index,{detail:false,progress});
        stored+=row.species.size+row.pairs.size;
        if(stored>900000 || rows.length>=100000)fail('逐帧记录过多，请增大间隔或分段扫描。');
        if(!base){
            base={axes:graph.axes,rules:graph.rules,unit:isAngstrom(frame)?'Å':frame.sourceUnits||'native',
                byId:!!first.explicitIds,ids:first.atoms.map((a,i)=>first.explicitIds?idKey(a):String(i+1))};
            tracker=contacts(first.atoms.length,p);
        }else validateAxes(base,graph);
        tracker.add(graph,inverse,rows.length);
        row.hash=hash;
        rows.push(row);
    }
    function finish(){
        if(rows.length<2 || rows.length<p)fail('至少选择两个采样帧，且帧数不能少于持续采样数。');
        const history=tracker.finish(rows);
        return {...base,rows,...history,persistence:p};
    }
    return {append,finish};
}

export function currentSites(scan,frame){
    if(!scan.byId)return Int32Array.from(scan.ids,(_,i)=>i);
    const byId=new Map(frame.atoms.map((a,i)=>[idKey(a),i]));
    return Int32Array.from(scan.ids,k=>byId.get(k)??-1);
}
