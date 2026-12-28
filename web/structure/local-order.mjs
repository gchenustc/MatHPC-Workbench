import {contactBatch} from './trajectory-kernel.mjs';
import {imagesWithinSolver,knownPeriodicAxes,visitNearbyPairs,sub} from './visual/bonds.mjs';
import {coordinateTransform} from './geometry-edit.mjs';

// Site environments, not a thermodynamic phase assignment. Zero means
// no match to the fixed-cutoff common-neighbor templates below.
export const environments=['other','FCC','HCP','BCC','ICO'];
export const phaseColors=['#8593a5','#13ad83','#e69235','#4388dc','#aa68db'];
export const changeColors=['#96a2b5','#c95992','#0ea58e','#e38530'];
export const hasHistory=frame=>frame.coordinateKind==='image' || frame.coordinateKind==='unwrapped';
const issue=message=>{throw Error(message);};

export function boundaryAxes(frame,mode='frame'){
    if(mode==='open')return [false,false,false];
    if(mode!=='frame' && mode!=='periodic')issue('未知的周期边界设置。');
    if(!frame.cell){
        if(mode==='periodic' || frame.pbc?.some(Boolean))issue('周期性分析需要有效晶胞。');
        return [false,false,false];
    }
    if(mode==='periodic')return [true,true,true];
    if((frame.lammps || frame.pbcKnown) && ![0,1,2].every(i=>frame.pbcKnown?.[i]===true))
        issue('请核对周期边界。可明确指定三轴周期或无周期。');
    return knownPeriodicAxes(frame);
}

// Store directed edges in chunks. With a small primitive cell this includes
// multiple images of each atom and the central atom's own nonzero images.
export function neighborTable(frame,cutoff,axes,progress,maxNeighbors=120,{kernel,metrics}={}){
    if(!Number.isInteger(maxNeighbors)||maxNeighbors<1||maxNeighbors>1024)issue('无效的近邻数上限。');
    if(!Number.isFinite(cutoff) || !(cutoff>0))issue('近邻截断距离必须大于零。');
    const {atoms,cell}=frame,n=atoms.length;
    if(!n || n>100000)issue('局部结构分析支持 1 到 10 万个原子。');
    if(axes.some(Boolean))coordinateTransform(cell);
    for(const atom of atoms)if(atom.position?.length!==3 || !atom.position.every(Number.isFinite))
        issue('轨迹中缺少有效的原子坐标。');
    const head=new Int32Array(n).fill(-1),count=new Uint16Array(n);
    const blocks=[],blockSize=8192;
    let used=0,pairs=0,work=0;
    function add(i,j,v,sign){
        if(++count[i]>maxNeighbors || used>=2400000)issue('近邻过多，请减小截断距离或缩小结构。');
        if(used%blockSize===0)blocks.push(new Float64Array(blockSize*5));
        const block=blocks[blocks.length-1],at=used%blockSize*5;
        block[at]=head[i];block[at+1]=j;
        for(let d=0;d<3;d++)block[at+2+d]=sign*v[d];
        head[i]=used++;
    }
    function spend(){
        if(++work>36000000)issue('周期邻居搜索量过大，请缩小截断距离。');
    }
    const enumerate=imagesWithinSolver(cell,axes);
    enumerate([0,0,0],cutoff,image=>{
        if(image.length>0)for(let i=0;i<n;i++)add(i,i,image.delta,1);
    },spend);
    const unique=(i,j,delta)=>record(i,j,delta,Math.hypot(delta[0],delta[1],delta[2]));
    function record(i,j,delta,length){
        if(length<1e-10*cutoff)issue('有原子重合。请检查重复原子、晶胞和周期边界。');
        add(i,j,delta,1);add(j,i,delta,-1);
    }
    const visit=(i,j)=>enumerate(sub(atoms[j].position,atoms[i].position),cutoff,
        image=>record(i,j,image.delta,image.length),spend);
    if(metrics)Object.assign(metrics,{total:0,tested:0,rejected:0,single:0});
    const batch=contactBatch(kernel,cell,axes,atoms,visit,unique,metrics);
    visitNearbyPairs(atoms,axes,cell,cutoff*(1+1e-10),(i,j)=>{
        if(++pairs>14000000){
            batch?.flush();
            issue('候选邻居过多，请使用更小的截断距离。');
        }
        if(!(pairs%4096))progress?.(i/n);
        if(batch)batch.push(i,j,cutoff);
        else visit(i,j);
    });
    batch?.flush();
    if(metrics)metrics.total=pairs;
    return {
        count,
        shell(i,radius=cutoff){
            const list=[];
            let key=head[i];
            while(key>=0){
                const buf=blocks[Math.floor(key/blockSize)],at=key%blockSize*5;
                const x=buf[at+2],y=buf[at+3],z=buf[at+4],r=Math.sqrt(x*x+y*y+z*z);
                if(radius===cutoff || r<=radius)list.push({j:buf[at+1],x,y,z,r});
                key=buf[at];
            }
            return list;
        }
    };
}

// P_l(cos theta) contracts the spherical harmonics through the addition
// theorem. Equal weights over the actual shell, including i=j in Q_l^2.
export function orientationalOrder(shell){
    const n=shell.length;
    if(!n)return [NaN,NaN];
    let q4=n,q6=n;
    for(let i=0;i<n;i++){
        const a=shell[i];
        for(let j=0;j<i;j++){
            const b=shell[j],c=(a.x*b.x+a.y*b.y+a.z*b.z)/(a.r*b.r);
            const t=Math.min(1,c*c);
            q4+=((35*t-30)*t+3)/4;
            q6+=(((231*t-315)*t+105)*t-5)/8;
        }
    }
    return [Math.sqrt(Math.max(0,q4))/n,Math.sqrt(Math.max(0,q6))/n];
}

function commonSignature(graph,i){
    const common=graph[i],n=common.length;
    if(n!==4 && n!==5 && n!==6)return 0;
    let bonds=0,maxDegree=0,minDegree=Infinity;
    for(const v of common){
        let d=0;
        for(const w of graph[v])if(common.includes(w))d++;
        bonds+=d;maxDegree=Math.max(maxDegree,d);minDegree=Math.min(minDegree,d);
    }
    // Two disjoint bonds (421) or two sharing a vertex (422).
    if(n===4 && bonds===4)return maxDegree===1?421:422;
    // Only a connected simple ring qualifies as 444, 555 or 666.
    if(minDegree!==2 || maxDegree!==2)return 0;
    const reached=new Set([common[0]]);
    for(const v of reached)for(const w of graph[v])if(common.includes(w))reached.add(w);
    return reached.size===n?n*111:0;
}
export function classifyShell(shell,cutoff){
    const n=shell.length;
    if(n!==12 && n!==14)return 0;
    const graph=Array.from({length:n},()=>[]);
    for(let i=1;i<n;i++)for(let j=0;j<i;j++){
        const a=shell[i],b=shell[j];
        if((a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2<=cutoff**2){
            graph[i].push(j);graph[j].push(i);
        }
    }
    const freq={};
    for(let i=0;i<n;i++){
        const code=commonSignature(graph,i);
        if(!code)return 0;
        freq[code]=(freq[code]||0)+1;
    }
    if(n===14)return freq[444]===6 && freq[666]===8?3:0;
    if(freq[421]===12)return 1;
    if(freq[421]===6 && freq[422]===6)return 2;
    return freq[555]===12?4:0;
}

// Finish one site before starting another. The neighbor table, including
// its traversal order and the reference used by strain, stays in JS.
export function siteOrder(n,neighbors,cutoff,progress,{kernel,metrics}={}){
    let fast=n>=64 && typeof kernel?.localOrder==='function' && kernel.xyz instanceof Float64Array;
    if(metrics)metrics.sites=0;
    const type=new Uint8Array(n),cn=new Uint16Array(n),q4=new Float64Array(n),q6=new Float64Array(n);
    for(let i=0;i<n;i++){
        if(!(i%500))progress?.(i/n);
        const shell=neighbors.shell(i,cutoff);
        cn[i]=shell.length;
        if(fast && shell.length && shell.length<=120 && kernel.xyz.length>=4*shell.length){
            const {xyz}=kernel;
            for(let j=0;j<shell.length;j++){
                const a=shell[j],k=j*4;
                xyz[k]=a.x;xyz[k+1]=a.y;xyz[k+2]=a.z;xyz[k+3]=a.r;
            }
            try{
                const family=kernel.localOrder(shell.length,cutoff);
                const size=shell.length,limit=size*size*(1+1e-10);
                if(Number.isInteger(family) && family>=0 && family<=4 &&
                    (!family || size===(family===3?14:12)) &&
                    xyz[0]>=-1e-10*size*size && xyz[0]<=limit &&
                    xyz[1]>=-1e-10*size*size && xyz[1]<=limit){
                    type[i]=family;
                    q4[i]=Math.sqrt(Math.max(0,xyz[0]))/shell.length;
                    q6[i]=Math.sqrt(Math.max(0,xyz[1]))/shell.length;
                    if(metrics)metrics.sites++;
                    continue;
                }
            }catch{ /* Recompute this site using its untouched shell. */ }
            fast=false;
        }
        type[i]=classifyShell(shell,cutoff);
        [q4[i],q6[i]]=orientationalOrder(shell);
    }
    return {type,cn,q4,q6};
}
