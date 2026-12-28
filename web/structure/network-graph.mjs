import {contactBatch} from './trajectory-kernel.mjs';
import {boundaryAxes} from './local-order.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {imagesWithinSolver,visitNearbyPairs,pairCutoff,pairKey,sub,isAngstrom} from './visual/bonds.mjs';

// A vertex in the quotient graph represents a site in the input cell.
// A directed edge i -> j also carries the integer image of j relative to i.
// An atom at the opposite face is not in itself evidence of a periodic network.
const fail=m=>{throw Error(m);};
const valid=s=>Number.isFinite(s) && s>=0;
export function atomName(atom){
    const el=String(atom.element||'X').trim();
    if(/^[A-Z][a-z]?$/.test(el) && el!=='X')return el;
    const tag=String(atom.type??el).replace(/[^\w.+-]/g,'_').slice(0,40);
    return tag && tag!=='X'?'['+tag+']':'X';
}
function formula(items,labels){
    const totals=new Map();
    for(const j of items)totals.set(labels[j],(totals.get(labels[j])||0)+1);
    const hill=k=>totals.has('C')?(k==='C'?0:k==='H'?1:2):0;
    return [...totals.keys()].sort((a,b)=>hill(a)-hill(b)||(a<b?-1:a>b?1:0))
        .map(k=>k+(totals.get(k)>1?totals.get(k):'')).join('');
}
export function contactRules(frame,{uniform=0,overrides=[]}={}){
    const atomTypes=[...new Set(frame.atoms.map(a=>a.element || 'X'))];
    if(atomTypes.length>160)fail('元素种类过多，请先核对元素映射。');
    const custom=new Map(overrides);
    if(!valid(uniform) || [...custom.values()].some(v=>!valid(v)))fail('成键截断无效，请检查距离和单位。');
    const rules=new Map(),unknown=new Set(),angstrom=isAngstrom(frame);
    let maximum=0;
    for(let i=0;i<atomTypes.length;i++)for(let j=0;j<=i;j++){
        const a=atomTypes[i],b=atomTypes[j],key=pairKey(a,b);
        const value=pairCutoff(a,b,custom,angstrom,uniform);
        if(!value && !custom.has(key))unknown.add(key);
        rules.set(key,value);maximum=Math.max(maximum,value);
    }
    if(unknown.size)fail('部分元素或单位没有可靠的截断距离。请确认映射，或明确指定统一截断。');
    if(!maximum)fail('所有元素对均已禁用，请设置正的成键距离。');
    return {rules,maximum};
}
export function periodicGraph(frame,settings={},progress,{kernel,metrics}={}){
    const axes=boundaryAxes(frame,settings.boundary),{atoms,cell}=frame,n=atoms.length;
    if(!n || n>100000)fail('局部结构分析支持 1 到 10 万个原子。');
    if(axes.some(Boolean))coordinateTransform(cell);
    for(const a of atoms)if(a.position?.length!==3 || !a.position.every(Number.isFinite))
        fail('轨迹中缺少有效的原子坐标。');
    const {rules,maximum}=contactRules(frame,settings);
    const labels=atoms.map(atomName),names=atoms.map(a=>a.element || 'X');
    // The cutoff is keyed by element. The reported pair can instead use
    // type labels (e.g. unmapped sites). Do not merge these two lookups.
    const types=[...new Set(names)],codes=new Map(types.map((v,i)=>[v,i]));
    const ids=Uint8Array.from(names,v=>codes.get(v));
    const limits=types.map(a=>Float64Array.from(types,b=>rules.get(pairKey(a,b))));
    const limitAt=(i,j)=>limits[ids[i]][ids[j]];
    const kinds=[...new Set(labels)];
    if(kinds.length>160)fail('元素种类过多，请先核对元素映射。');
    const keys=new Map(kinds.map((v,i)=>[v,i]));
    const tags=Uint8Array.from(labels,v=>keys.get(v)),pairs=kinds.map(()=>[]);
    const edges=[],adj=Array.from({length:n},()=>[]),byPair=new Map();
    const enumerate=imagesWithinSolver(cell,axes);
    let operations=0,checks=0;
    function spend(){
        if(++operations>36000000)fail('周期邻居搜索量过大，请缩小截断距离。');
    }
    function add(i,j,{length,shift}){
        if(length<=1e-10*limitAt(i,j))
            fail('有原子重合。请检查重复原子、晶胞和周期边界。');
        if(edges.length>=400000 || adj[i].length>=96 || adj[j].length>=96)
            fail('成键过多，请检查距离单位或减小截断。');
        if(shift.some(v=>Math.abs(v)>1e7))fail('当前晶胞或坐标无法可靠计算周期邻居。');
        const pair=pairs[tags[i]][tags[j]]??=pairKey(labels[i],labels[j]);
        byPair.set(pair,(byPair.get(pair)||0)+1);
        const k=edges.length;
        edges.push({i,j,shift,length,pair});
        adj[i].push({j,s:shift,k});
        adj[j].push({j:i,s:shift.map(x=>-x),k});
    }
    // Count an undirected self-image only once (+s and -s are translates).
    enumerate([0,0,0],maximum,image=>{
        if(!(image.shift.find(Boolean)>0))return;
        for(let i=0;i<n;i++)if(image.length<=limitAt(i,i))add(i,i,image);
    },spend);
    const visit=(i,j,limit=limitAt(i,j))=>enumerate(
        sub(atoms[j].position,atoms[i].position),limit,img=>add(i,j,img),spend);
    const batch=contactBatch(kernel,cell,axes,atoms,visit,(i,j,d,shift)=>
        add(i,j,{shift,length:Math.hypot(d[0],d[1],d[2])}),metrics);
    if(metrics)Object.assign(metrics,{total:0,tested:0,rejected:0,single:0});
    visitNearbyPairs(atoms,axes,cell,maximum*(1+1e-10),(i,j)=>{
        if(++checks>14000000){
            if(batch)batch.flush();
            fail('候选邻居过多，请使用更小的截断距离。');
        }
        if(!(checks%4096))progress?.(i/n);
        const limit=limitAt(i,j);
        if(!(limit>0))return;
        if(metrics)metrics.total++;
        if(batch)batch.push(i,j,limit);
        else visit(i,j,limit);
    });
    if(batch)batch.flush();
    return {axes,labels,adj,edges,byPair,rules};
}

// Integer rank of nonzero cycle translations, without a floating point
// tolerance. Store just one direction and one plane normal per component.
function extend(span,v){
    if(span.dim===3 || !v.some(Boolean))return;
    const [x,y,z]=v.map(BigInt);
    if(!span.dim){span.first=[x,y,z];span.dim=1;return;}
    if(span.dim===1){
        const [a,b,c]=span.first;
        const normal=[b*z-c*y,c*x-a*z,a*y-b*x];
        if(normal.some(Boolean)){span.normal=normal;span.dim=2;}
    }else{
        const [a,b,c]=span.normal;
        if(a*x+b*y+c*z!==0n)span.dim=3;
    }
}
export function components({adj,labels}){
    const n=adj.length,group=new Int32Array(n).fill(-1),dim=new Uint8Array(n);
    const cn=Uint16Array.from(adj,a=>a.length),offsets=Array(n);
    const clusters=[],species=new Map(),counts=[0,0,0,0],sites=[0,0,0,0];
    let isolated=0,largest=0,largestFinite=0,largestNet=0;
    for(let start=0;start<n;start++){
        if(group[start]>=0)continue;
        const key=clusters.length,members=[start],span={dim:0};
        group[start]=key;
        offsets[start]=[0,0,0];
        for(let k=0;k<members.length;k++){
            const i=members[k],p=offsets[i];
            for(const {j,s} of adj[i]){
                if(group[j]<0){
                    offsets[j]=p.map((v,d)=>v+s[d]);
                    group[j]=key;members.push(j);
                }else if(span.dim<3){
                    const q=offsets[j];
                    extend(span,[p[0]+s[0]-q[0],p[1]+s[1]-q[1],p[2]+s[2]-q[2]]);
                }
            }
        }
        const rank=span.dim,size=members.length,name=formula(members,labels);
        for(const i of members)dim[i]=rank;
        counts[rank]++;sites[rank]+=size;largest=Math.max(largest,size);
        if(!rank){
            if(size===1)isolated++;
            largestFinite=Math.max(largestFinite,size);
            species.set(name,(species.get(name)||0)+1);
        }else largestNet=Math.max(largestNet,size);
        clusters.push({rank,size,name,start});
    }
    return {group,dim,cn,clusters,species,offsets,
        stats:{isolated,finite:counts[0],molecules:counts[0]-isolated,largest,largestFinite,largestNet,
            chains:counts[1],sheets:counts[2],frameworks:counts[3],
            netAtoms:n-sites[0],netPct:(n-sites[0])*100/n}};
}
