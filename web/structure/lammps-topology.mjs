import {sub,dot,cross,nearestImageSolver} from './periodic-distance.mjs';

// LAMMPS bond endpoints are atom IDs, never row numbers. Keep all records on
// disk, but coincident edges need only one stick in the viewport.
export const MAX_FILE_BONDS=500_000;

// Tie-breaking at exactly half a cell must not depend on a Bonds row's endpoint order.
function bondImage(solve,a,b) {
    const reverse=String(a.id)>String(b.id);
    const image=reverse ? solve(sub(a.position,b.position)) : solve(sub(b.position,a.position));
    return image && reverse ? {...image,delta:image.delta.map(n=>-n||0),shift:image.shift.map(n=>-n||0)} : image;
}
export function drawFileBonds(frame,axes,limit) {
    const solve=nearestImageSolver(frame.cell,axes),index=new Map(frame.atoms.map((atom,i)=>[atom.id,i]));
    const bonds=[],seen=new Set();
    let issue=null;
    for(const {id,type,a,b} of frame.lammpsBonds){
        let i=index.get(a),j=index.get(b);
        if(i===undefined || j===undefined)continue; // removed atoms can still be restored
        if(i>j)[i,j]=[j,i];
        const key=i*frame.atoms.length+j;
        if(seen.has(key))continue;
        seen.add(key);
        const image=bondImage(solve,frame.atoms[i],frame.atoms[j]);
        if(!image){issue='mic';continue;}
        if(!image.length){issue='coincident';continue;}
        if(bonds.length>=limit){issue='bond-limit';break;}
        bonds.push({i,j,bondId:id,bondType:type,...image});
    }
    return {bonds,issue,file:true};
}

// Locate each copy in the quotient of the original lattice by the supercell
// lattice. Taking the offsets from the generated coordinates also handles
// wrapped trajectories, image flags, changes of origin and negative ranges.
export function tileFileBonds(frame,target,matrix,periodic,transform) {
    if(!Array.isArray(frame.lammpsBonds)||!frame.lammpsBonds.length)return;
    const n=frame.atoms.length, count=target.atoms.length/n;
    if(frame.lammpsBonds.length*count>MAX_FILE_BONDS)throw Error('扩胞后的文件键超过 500,000 条，请缩小范围。');
    const dual=matrix.map((_,i)=>cross(matrix[(i+1)%3],matrix[(i+2)%3]));
    const key=v=>dual.map(row=>((dot(row,v)%count)+count)%count).join(',');
    const indices=new Map(frame.atoms.map((a,i)=>[a.id,i]));
    const offsets=[],ids=new Map(),solve=nearestImageSolver(frame.cell,periodic);
    for(const [k,atom] of target.atoms.entries()){
        const i=k%n;
        const shift=sub(transform.toFractional(atom.position),transform.toFractional(frame.atoms[i].position));
        if(!shift.every(v=>Number.isSafeInteger(Math.round(v))&&Math.abs(v-Math.round(v))<1e-5))
            throw Error('无法核对扩胞后的键端点。');
        const v=shift.map(Math.round);
        offsets.push(v);
        ids.set(i+'/'+key(v),atom.id);
    }
    if(ids.size!==target.atoms.length)throw Error('无法核对扩胞后的键端点。');
    const out=[];
    for(const bond of frame.lammpsBonds){
        const i=indices.get(bond.a),j=indices.get(bond.b);
        if(i==null||j==null)continue;
        const image=bondImage(solve,frame.atoms[i],frame.atoms[j]);
        if(!image)throw Error('无法核对扩胞后的键端点。');
        for(let k=i;k<target.atoms.length;k+=n){
            const b=ids.get(j+'/'+key(offsets[k].map((x,a)=>x+image.shift[a])));
            if(b===undefined)throw Error('无法核对扩胞后的键端点。');
            out.push({...bond,id:count===1?bond.id:out.length+1,a:target.atoms[k].id,b});
        }
    }
    target.lammpsBonds=out;
}

export function cutFileBonds(frame,axis){
    if(!frame.lammpsBonds?.length)return;
    const atoms=new Map(frame.atoms.map(a=>[a.id,a]));
    const solve=nearestImageSolver(frame.cell,[true,true,true]);
    frame.lammpsBonds=frame.lammpsBonds.filter(({a,b})=>{
        const image=bondImage(solve,atoms.get(a),atoms.get(b));
        if(!image)throw Error('无法核对切面上的键端点。');
        return !image.shift[axis];
    });
}

// A broken optional section must not make the geometry unreadable or silently
// switch to guessed contacts. Only accept a complete, internally consistent set.
export function parseFileBonds({rows,types,labels,expected,problem},atomIds,readId) {
    if(problem || expected!==undefined && expected!==rows.length || rows.length>MAX_FILE_BONDS)
        throw Error('Bonds 数量与声明不符、重复声明或超出读取上限。');
    const labelIds=new Map(),typeNames=new Map();
    for(const [f,line] of labels){
        const t=Number(f[0]);
        if(f.length!==2 || !/^\d+$/.test(f[0]) || !Number.isSafeInteger(t) || t<1 || t>(types??1000000)
            || !/^[^\d#*][^\s#]*$/.test(f[1]) || typeNames.has(t) || labelIds.has(f[1]))
            throw Error('Bond Type Labels 含无效或重复标签。');
        labelIds.set(f[1],t);typeNames.set(t,f[1]);
    }
    const seen=new Set(),bonds=[];
    for(const [f,line] of rows){
        const id=Number(f[0]),type=labelIds.get(f[1])??(/^\d+$/.test(f[1])?Number(f[1]):NaN);
        if(f.length!==4 || !/^\d+$/.test(f[0]) || !Number.isSafeInteger(id) || id<=0 || id>rows.length ||
            seen.has(id) || !Number.isSafeInteger(type) || type<1 || type>(types??1000000))
            throw Error('Bonds 含无效编号、类型或列数。');
        const a=readId(f[2],line),b=readId(f[3],line);
        if(a===b || !a || !b || !atomIds.has(a) || !atomIds.has(b))throw Error('Bonds 的端点 ID 不存在或重复。');
        seen.add(id);
        bonds.push({id,type,a,b});
    }
    return {lammpsBonds:bonds,lammpsBondTypes:types??[...typeNames.keys()].reduce((m,t)=>Math.max(m,t),bonds.reduce((m,b)=>Math.max(m,b.type),0)),
        ...(typeNames.size?{lammpsBondLabels:[...typeNames]}:{})};
}

export function fileBondPlan(frame,idsOk){
    if(!Array.isArray(frame.lammpsBonds))return null;
    const ids=new Map(frame.atoms.map((a,i)=>[a.id,idsOk?a.id:i+1]));
    if(ids.size!==frame.atoms.length)throw Error('原子 ID 重复，无法导出文件键。');
    const rows=[];
    for(const bond of frame.lammpsBonds){
        const a=ids.get(bond.a),b=ids.get(bond.b);
        if(a===undefined || b===undefined)continue;
        rows.push({...bond,a,b});
    }
    const labels=frame.lammpsBondLabels;
    return {rows,removed:frame.lammpsBonds.length-rows.length,types:frame.lammpsBondTypes,labels:labels?.length===frame.lammpsBondTypes?labels:null,
        renumber:new Set(rows.map(b=>b.id)).size!==rows.length || rows.some(b=>!Number.isSafeInteger(b.id)||b.id<1||b.id>rows.length)};
}
