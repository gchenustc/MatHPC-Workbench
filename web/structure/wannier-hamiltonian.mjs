// Orthogonal localized Hamiltonians. Gauge, site order and energy reference
// must be supplied by the user. Never infer a projection from band weights.
import {lines,number,count,fail} from './spectra-core.mjs';
import {square,makeHermitian,diagonalize} from './lattice-math.mjs';
import {dot} from './visual/bonds.mjs';

const coord=s=>count(s,'',-100000,100000);
const shifted=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
function reader(text){
    const rows=lines(text,8192);
    function take(){
        const row=rows.next().value;if(!row)fail('truncated');
        return row.s;
    }
    const header=take();
    const parts=n=>{
        const cols=take().split(/\s+/);
        if(n&&cols.length!==n)fail('hrRow');
        return cols;
    };
    return {header,parts,scalar:max=>count(take(),'',1,max),end(){if(!rows.next().done)fail('trailing');}};
}
function blockTable(n){
    const map=new Map();
    function add(R){
        if((map.size+1)*n*n>2200000||map.size>50000)fail('matrixSize');
        const block={...square(n),R};
        map.set(R.join(),block);return block;
    }
    return {map,add};
}
function address(cols,n){
    const R=cols.slice(0,3).map(coord);
    const i=count(cols[3],'',1,n)-1,j=count(cols[4],'',1,n)-1;
    return {R,index:i*n+j};
}
const applied=h=>/write_ndegen_applied\s*=\s*\.?t/i.test(h);
function remap(text,map,n,folded){
    const r=reader(text);
    if(applied(r.header)){
        if(!folded)fail('wsFolded');
        return {map,status:'applied'};
    }
    if(folded)fail('wsFolded');
    const expanded=blockTable(n);
    for(const b of map.values())b.seen.fill(0);
    for(let i=0;i<map.size*n*n;i++){
        const {R,index}=address(r.parts(5),n),b=map.get(R.join());
        if(!b||b.seen[index])fail('wsPair',R.join());
        b.seen[index]=1;
        const m=r.scalar(256),seen=new Set();
        for(let j=0;j<m;j++){
            const t=r.parts(3).map(coord),pos=shifted(R,t),key=pos.join();
            if(seen.has(key))fail('wsPair',key);
            seen.add(key);
            const block=expanded.map.get(key)||expanded.add(pos);
            block.re[index]+=b.re[index]/m;block.im[index]+=b.im[index]/m;
        }
    }
    r.end();return {map:expanded.map,status:'wsvec'};
}
export function readHamiltonian(text,ws){
    const r=reader(text);
    const n=r.scalar(256),nr=r.scalar(50000);
    if(n*n*nr>2000000)fail('matrixSize');
    const degeneracy=[];
    while(degeneracy.length<nr){
        for(const x of r.parts())degeneracy.push(count(x,'',1,100000));
        if(degeneracy.length>nr)fail('hrRow');
    }
    const source=blockTable(n);
    for(const d of degeneracy){
        let block,key;
        for(let i=0;i<n*n;i++){
            const cols=r.parts(7),{R,index}=address(cols,n);
            if(!i){
                key=R.join();
                if(source.map.has(key))fail('duplicate',key);
                block=source.add(R);block.seen=new Uint8Array(n*n);
            }
            if(key!==R.join()||block.seen[index])fail('hrRow',R.join());
            block.seen[index]=1;
            block.re[index]=number(cols[5])/d;block.im[index]=number(cols[6])/d;
            if(Math.abs(block.re[index])+Math.abs(block.im[index])>1e8)fail('hrRow');
        }
    }
    r.end();
    if(!source.map.has('0,0,0'))fail('hrRow');
    const folded=applied(r.header)||!!ws&&applied(ws.slice(0,Math.min(ws.length,8192)).split('\n')[0]);
    if(folded&&degeneracy.some(d=>d!==1))fail('wsFolded');
    if(!ws&&!folded&&/use_ws_distance\s*=\s*\.?t/i.test(r.header))fail('wsMissing');
    const {map,status}=ws?remap(ws,source.map,n,folded):{map:source.map,status:folded?'applied':'hr'};
    let peak=0,mismatch=0;
    for(const b of map.values()){
        const opp=map.get(b.R.map(v=>-v).join());
        delete b.seen;
        for(let u=0;u<n;u++)for(let v=0;v<n;v++){
            const k=u*n+v,j=v*n+u;
            const re=opp?.re[j]||0,im=opp?.im[j]||0;
            mismatch=Math.max(mismatch,Math.hypot(b.re[k]-re,b.im[k]+im));
            peak=Math.max(peak,Math.hypot(b.re[k],b.im[k]));
            if(!opp&&Math.hypot(b.re[k],b.im[k])>1e-10)fail('hrAdjoint',b.R.join());
        }
    }
    if(mismatch>2e-5+peak*1e-10)fail('hrAdjoint',mismatch.toExponential(3));
    // Remove decimal print noise symmetrically so H(-R) = H(R)† exactly.
    for(const b of map.values()){
        const opp=map.get(b.R.map(v=>-v).join());if(!opp)continue;
        for(let u=0;u<n;u++)for(let v=0;v<n;v++){
            const k=u*n+v,j=v*n+u;
            b.re[k]=opp.re[j]=(b.re[k]+opp.re[j])/2;
            const imag=(b.im[k]-opp.im[j])/2;
            b.im[k]=imag;opp.im[j]=-imag;
        }
    }
    const blocks=[...map.values()].filter(b=>b.re.some(Boolean)||b.im.some(Boolean));
    if(!blocks.length)fail('hrEmpty');
    return {n,blocks,nr,mismatch,status};
}

export function eigenHamiltonian(model,k,vectors=true){
    const {n,blocks}=model,mat=square(n),phases=new Float64Array(2*blocks.length);
    for(let j=0;j<blocks.length;j++){
        const b=blocks[j],phi=2*Math.PI*dot(k,b.R),c=Math.cos(phi),s=Math.sin(phi);
        phases[2*j]=c;phases[2*j+1]=s;
        for(let z=0;z<n*n;z++){
            mat.re[z]+=b.re[z]*c-b.im[z]*s;
            mat.im[z]+=b.re[z]*s+b.im[z]*c;
        }
    }
    if(makeHermitian(mat).worst>1e-6)fail('hrAdjoint');
    return {...diagonalize(mat,vectors),phases};
}
// One one-based site per Wannier function. 2*3 assigns three WFs to site 2.
// An optional image offset is relative to the supplied structure.
export function readSiteMap(text,n,frame){
    const result=[];
    for(const token of String(text??'').trim().split(/[\s,;]+/).filter(Boolean)){
        const match=/^(\d+)(?:\*(\d+))?(?:@([+-]?\d+):([+-]?\d+):([+-]?\d+))?$/.exec(token);
        if(!match)fail('wfSites',token);
        const site=count(match[1],'',1,frame.atoms.length)-1;
        const times=count(match[2]||1,'',1,n),shift=match[3]?match.slice(3,6).map(coord):[0,0,0];
        if(result.length+times>n)fail('wfSites',n);
        for(let i=0;i<times;i++)result.push({site,shift});
    }
    if(result.length!==n)fail('wfSites',n);
    return result;
}
