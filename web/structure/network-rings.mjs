// Franzblau shortest-path (isometric) cycles in the lifted periodic graph.
// Roots are ordered by (site index, image x, y, z). Exactly one translation
// of a cycle has its smallest vertex in image 0. Direction is fixed by the
// first and last neighbors. A path that winds around the cell cannot close.
const rank=(p,q)=>p.i-q.i || p.x-q.x || p.y-q.y || p.z-q.z;
const key=(i,x,y,z)=>i+':'+x+','+y+','+z;
const vertex=(i,x,y,z,depth)=>({i,x,y,z,depth});
const copy=p=>({i:p.i,s:[p.x,p.y,p.z]});
const exceeded=Symbol('budget');

export function shortestRings({adj},max,{detail=true,progress,budget=12000000}={}){
    if(max===0)return {disabled:true};
    if(!Number.isInteger(max) || max<3 || max>12)throw Error('最大环尺寸应为 3 至 12 的整数。');
    const size=adj.length,depth=Math.floor(max/2);
    const counts=Array(max+1).fill(0),members=[],examples=[];
    if(detail)for(let n=3;n<=max;n++){
        members[n]=new Uint32Array(size);examples[n]=[];
    }
    let total=0,work=0;
    const spend=()=>{if(++work>budget)throw exceeded;};
    // Small balls around opposite vertices detect shortcuts even outside
    // the BFS ball around the root. Equality in path length is allowed.
    function vicinity(p,d){
        if(!p.near)p.near=[];
        if(p.near[d])return p.near[d];
        const seen=new Set([key(p.i,p.x,p.y,p.z)]),q=[vertex(p.i,p.x,p.y,p.z,0)];
        for(let k=0;k<q.length;k++){
            const a=q[k];
            if(a.depth>=d)break;
            for(const {j,s} of adj[a.i]){
                spend();
                const x=a.x+s[0],y=a.y+s[1],z=a.z+s[2],id=key(j,x,y,z);
                if(seen.has(id))continue;
                seen.add(id);q.push(vertex(j,x,y,z,a.depth+1));
            }
        }
        p.near[d]=seen;
        return seen;
    }
    function geodesic(path){
        const n=path.length,r=n>>1;
        if(r<2)return true;
        // A shorter path for any pair would also shorten an arc of length r
        // extending that pair. It therefore suffices to test diametral pairs.
        const a=(r-1)>>1,b=r-1-a;
        for(let k=1;k<(n%2?n:r);k++){
            const l=(k+r)%n;
            if(!l)continue; // Distances from the root were checked by BFS.
            const left=vicinity(path[k],a),right=vicinity(path[l],b);
            for(const id of left){spend();if(right.has(id))return false;}
        }
        return true;
    }
    function from(i){
        const root=vertex(i,0,0,0,0),nodes=[root],seen=new Map([[key(i,0,0,0),root]]);
        for(let k=0;k<nodes.length;k++){
            const p=nodes[k];
            p.links=[];
            for(const {j,s} of adj[p.i]){
                spend();
                if(adj[j].length<2)continue;
                const x=p.x+s[0],y=p.y+s[1],z=p.z+s[2],id=key(j,x,y,z);
                let q=seen.get(id);
                if(!q){
                    if(p.depth>=depth)continue;
                    q=vertex(j,x,y,z,p.depth+1);
                    seen.set(id,q);nodes.push(q);
                    if(nodes.length>80000)throw exceeded;
                }
                if(q===root || rank(q,root)>0)p.links.push(q);
            }
        }
        const path=[root];
        function descend(p,returning){
            for(const q of p.links){
                spend();
                if(q===root){
                    if(path.length>=3 && rank(path[1],p)<0 && geodesic(path)){
                        const n=path.length;
                        counts[n]++;total++;
                        if(detail){
                            for(const v of path)members[n][v.i]++;
                            if(examples[n].length<256)examples[n].push(path.map(copy));
                        }
                    }
                    continue;
                }
                if(path.length>=max || q.used)continue;
                if(returning && q.depth!==p.depth-1)continue;
                if(!returning && q.depth===p.depth && 2*p.depth+1>max)continue;
                // An isometric cycle's distance from the root increases,
                // optionally has one plateau, then decreases until closure.
                path.push(q);q.used=true;
                descend(q,returning || q.depth<=p.depth);
                path.pop();q.used=false;
            }
        }
        descend(root,false);
    }
    try{
        for(let i=0;i<size;i++){
            if(i%128===0)progress?.(i/size);
            if(adj[i].length>=2)from(i);
        }
    }catch(error){
        if(error!==exceeded)throw error;
        // Never expose a partial count as a complete measurement.
        return {limited:true};
    }
    return {total,counts,members,examples};
}
