// Direct lattice rows in Å, in the same Cartesian basis as the stiffness.
// Neither reciprocal coordinates nor an orthogonalized transverse direction
// would answer a [uvw] request.
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const unit=v=>{
    const n=Math.hypot(...v);
    if(!Number.isFinite(n)||n===0)throw Error('zero');
    return v.map(x=>x/n);
};
export function validElasticCell(cell){
    if(!Array.isArray(cell)||cell.length!==3||!cell.every(row=>row?.length===3&&row.every(Number.isFinite)))return false;
    try{
        const [[a,b,c],[d,e,f],[g,h,i]]=cell.map(unit);
        return Math.abs(a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g))>1e-10;
    }catch{return false;}
}
export const sameElasticCell=(a,b)=>a.every((row,i)=>row.every((v,j)=>Math.abs(v-b[i][j])<=5e-6));

// Track only direct vectors preceding the current table in the current run.
// Finite-strain runs may print several distinct cells. Never pick the last
// distorted one as the reference merely because it is closest to the table.
export function latticeTracker(){
    let snapshot,rows,line;
    return {
        feed(text,at){
            if(/^direct\s+lattice\s+vectors\b/i.test(text)){
                if(rows)snapshot={issue:'invalid'};
                line=at;rows=[];return;
            }
            if(!rows)return;
            const row=text.split(/\s+/).slice(0,3).map(x=>Number(x.replace(/[Dd]/,'E')));
            if(row.length!==3||!row.every(Number.isFinite)||at!==line+rows.length+1){
                rows=null;snapshot={issue:'invalid'};return;
            }
            rows.push(row);
            if(rows.length===3){
                if(!validElasticCell(rows))snapshot={issue:'invalid'};
                else if(!snapshot)snapshot={vectors:rows,line};
                else if(snapshot.vectors&&!sameElasticCell(snapshot.vectors,rows))snapshot={issue:'ambiguous'};
                rows=null;
            }
        },
        current:()=>rows?{issue:'invalid'}:snapshot
    };
}

export function resolveElasticCell(block,chosen){
    const record=block.lattice;
    if(!chosen)return record?.vectors?{...record,kind:'run'}:{issue:record?.issue||'missing'};
    if(!validElasticCell(chosen.vectors))return {issue:'invalid',source:chosen.source};
    if(record?.vectors&&!sameElasticCell(chosen.vectors,record.vectors))return {issue:'mismatch',source:chosen.source,line:record.line};
    return {...chosen,kind:record?.vectors?'matched':'chosen',line:record?.line,runIssue:record?.issue};
}

export function directVector(cell,uvw){
    if(!validElasticCell(cell))throw Error('invalid');
    if(uvw.length!==3||!uvw.every(Number.isSafeInteger))throw Error('indices');
    const vector=[0,1,2].map(j=>uvw.reduce((sum,index,i)=>sum+cell[i][j]*index,0));
    return {vector,unit:unit(vector)};
}

export function directPair(cell,load,cross){
    const n=directVector(cell,load),m=directVector(cell,cross);
    return {load,cross,n,m,cosine:dot(n.unit,m.unit)};
}
