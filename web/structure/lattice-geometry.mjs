import {parsePhonopy} from './phonon-data.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {dot,cross,norm,sub,isAngstrom} from './visual/bonds.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {fail,lines,number,count} from './spectra-core.mjs';
import {product,grid3} from './lattice-math.mjs';

export const det3=m=>dot(cross(m[0],m[1]),m[2]);
export const times=(row,m)=>[0,1,2].map(j=>row[0]*m[0][j]+row[1]*m[1][j]+row[2]*m[2][j]);
export const wrap=x=>x-Math.floor(x);
export const plus=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const basis=[[1,0,0],[0,1,0],[0,0,1]];
const eps=1e-5;
function validate(s){
    coordinateTransform(s.cell);
    if(!s.points.length||s.points.length>2048)fail('matrixSize');
    for(const p of s.points){
        p.mass??=atomicWeight.get(p.element);
        if(!(p.mass>0&&p.mass<1000)||!p.element||!p.frac.every(v=>Number.isFinite(v)&&Math.abs(v)<1e4))fail('mass');
    }
    return s;
}
export function latticeOf(frame){
    if(!frame?.cell||!isAngstrom(frame)||frame.pbc?.some(v=>!v))fail('geometry');
    const trans=coordinateTransform(frame.cell,frame.origin);
    const points=frame.atoms.map(a=>({element:a.element,frac:trans.toFractional(a.position),mass:a.mass}));
    return validate({cell:frame.cell,points});
}
export function latticeFrame(s){
    return {cell:s.cell,origin:[0,0,0],units:'angstrom',pbc:[true,true,true],pbcKnown:[true,true,true],
        atoms:s.points.map((p,i)=>({id:i+1,element:p.element,mass:p.mass,position:times(p.frac,s.cell)}))};
}
export function superLattice(primitive,dim){
    const d=grid3(dim,40);
    if(primitive.points.length*product(d)>2048)fail('matrixSize');
    const cell=primitive.cell.map((v,i)=>v.map(x=>x*d[i]));
    const points=[];
    // Species / site-major ordering, a fastest as in a diagonal Phonopy supercell.
    for(const p of primitive.points)for(let k=0;k<d[2];k++)for(let j=0;j<d[1];j++)for(let i=0;i<d[0];i++)
        points.push({...p,frac:p.frac.map((v,l)=>wrap((v+[i,j,k][l])/d[l]))});
    return validate({cell,points});
}
export function parseDisplacementYaml(text){
    const sections=new Map();
    let sec='';
    for(const {raw,s,line} of lines(text)){
        if(s.startsWith('#'))continue;
        const head=/^([\w-]+):/.exec(raw);
        if(head){
            sec=head[1];
            if(sections.has(sec))fail('duplicate',line);
            sections.set(sec,[]);continue;
        }
        if(['phonopy','physical_unit','primitive_cell','unit_cell','supercell','displacements'].includes(sec))
            sections.get(sec).push(s.replace(/#.*/,'').trim());
    }
    const physical=sections.get('physical_unit')||[];
    for(const row of physical){
        if(/^length:/.test(row)&&!/^length:\s*['"]?(?:angstrom|Å)['"]?$/i.test(row))fail('unit',row);
        if(/^force:/.test(row)&&!/^force:\s*['"]?eV\/(?:angstrom|Å)['"]?$/i.test(row))fail('unit',row);
        if(/^atomic_mass:/.test(row)&&!/^atomic_mass:\s*['"]?(?:amu|u|dalton)['"]?$/i.test(row))fail('unit',row);
        if(/^force_constants:/.test(row)&&!/^force_constants:\s*['"]?eV\/(?:angstrom|Å)(?:\^|\*\*)?2['"]?$/i.test(row))fail('unit',row);
    }
    const config=sections.get('phonopy')||[];
    const factorLine=config.find(s=>/^frequency_unit_conversion_factor:/.test(s));
    const factor=factorLine?number(factorLine.split(':')[1].trim()):15.633302;
    if(Math.abs(factor-15.633302)>.005)fail('unit',factor);
    const parse=k=>{
        if(!sections.has(k))return;
        const data=sections.get(k),n=data.filter(v=>/^-\s*symbol:/.test(v)).length;
        if(n<1||n>2048)fail('geometry',k);
        try{return validate(parsePhonopy('natom: '+n+'\n'+data.join('\n'),{geometryOnly:true}).structure);}
        catch(e){if(e.problem)throw e;fail('geometry',k);}
    };
    const unit=parse('unit_cell'),primitive=parse('primitive_cell')||unit,supercell=parse('supercell');
    if(!primitive||!supercell)fail('geometry');
    const disp=[],records=sections.get('displacements')||[];
    let incomplete=false;
    for(let i=0;i<records.length;i++){
        const m=/^-\s*atom:\s*(\d+)\s*$/.exec(records[i]);
        if(!m)continue;
        const atom=count(m[1],i,1,supercell.points.length)-1;
        const token=records[++i]?.match(/^displacement:\s*(.*)$/);
        if(!token){incomplete=true;break;}
        const v=(token[1]||records[++i]||'').match(/^\[(.*)\]$/)?.[1].split(',').map(s=>number(s.trim(),i));
        if(v?.length!==3||norm(v)<=1e-9){incomplete=true;break;}
        disp.push({atom,v});
    }
    if(incomplete||records.length&&!disp.length)fail('displacements');
    return {unit,primitive,supercell,factor,disp};
}
export function lookupSite(lattice,tol=eps){
    const {cell,points}=lattice,reach=Math.max(...coordinateTransform(cell).fractionalReach(tol));
    if(reach>.02)fail('geometry');
    const cells=Math.min(20000,Math.max(4,Math.floor(.25/reach)));
    const hash=(x,y,z)=>((x+cells)%cells*cells+(y+cells)%cells)*cells+(z+cells)%cells;
    const key=v=>Math.round(wrap(v)*cells)%cells;
    const lookup=new Map();
    for(const [i,p] of points.entries()){
        const h=hash(...p.frac.map(key)),entries=lookup.get(h)||[];
        entries.push(i);lookup.set(h,entries);
    }
    return (f,site)=>{
        const [a,b,c]=f.map(key);
        const check=list=>{
            for(const i of list||[]){
                const p=points[i];
                if(p.element!==site.element||Math.abs(p.mass-site.mass)>1e-4)continue;
                if(norm(times(sub(p.frac,f).map(v=>v-Math.round(v)),cell))<tol)return i;
            }
            return -1;
        };
        const fast=check(lookup.get(hash(a,b,c)));if(fast>=0)return fast;
        for(let i=a-1;i<=a+1;i++)for(let j=b-1;j<=b+1;j++)for(let k=c-1;k<=c+1;k++){
            const found=check(lookup.get(hash(i,j,k)));if(found>=0)return found;
        }
        return -1;
    };
}
export function latticeMapping({primitive,supercell}){
    validate(primitive);validate(supercell);
    const prim=coordinateTransform(primitive.cell),S=supercell.cell.map(v=>prim.toFractional(v));
    const ratio=Math.round(Math.abs(det3(S))),n=primitive.points.length,N=supercell.points.length;
    if(n>128||n*ratio!==N||S.some(r=>r.some(a=>Math.abs(a-Math.round(a))>eps)))fail('superMap');
    const lookup=lookupSite(primitive),distinct=lookupSite(supercell),mapped=[],sites=primitive.points.map(()=>[]);
    for(const [k,p] of supercell.points.entries()){
        if(distinct(p.frac,p)!==k)fail('superMap',k+1);
        const i=lookup(times(p.frac,S),p);
        if(i<0)fail('superMap',k+1);
        mapped.push(i);sites[i].push(k);
    }
    if(sites.some(row=>row.length!==ratio))fail('superMap');
    return {mapped,sites,reps:sites.map(s=>s[0]),S};
}
// All images tied for shortest distance contribute equally at supercell edges.
// The reciprocal norm bounds also cover skewed and non-reduced cells.
export function shortestVectors(a,b,cell,map,trans=coordinateTransform(cell)){
    const start=sub(b,a).map(x=>x-Math.round(x));
    let best=norm(times(start,cell)),out=[];
    const reach=trans.fractionalReach(best+1e-7);
    const lo=reach.map((x,i)=>Math.ceil(-start[i]-x)),hi=reach.map((x,i)=>Math.floor(-start[i]+x));
    if(product(hi.map((v,i)=>v-lo[i]+1))>20000)fail('skewCell');
    for(let i=lo[0];i<=hi[0];i++)for(let j=lo[1];j<=hi[1];j++)for(let k=lo[2];k<=hi[2];k++){
        const d=plus(start,[i,j,k]),len=norm(times(d,cell));
        if(len<best-1e-7){best=len;out=[];}
        if(len<=best+1e-7)out.push(times(d,map));
    }
    if(!out.length)fail('superMap');
    return out;
}
export function latticeRotations(cell){
    const trans=coordinateTransform(cell),vectors=cell.map(v=>{
        const length=norm(v),cap=trans.fractionalReach(length+eps).map(Math.ceil),out=[];
        if(product(cap.map(v=>2*v+1))>160000)fail('skewCell');
        for(let i=-cap[0];i<=cap[0];i++)for(let j=-cap[1];j<=cap[1];j++)for(let k=-cap[2];k<=cap[2];k++){
            const v=[i,j,k],p=times(v,cell);
            if(Math.abs(norm(p)-length)<eps)out.push({v,p});
        }
        return out;
    });
    const ok=(a,b,i,j)=>Math.abs(dot(a.p,b.p)-dot(cell[i],cell[j]))<eps*Math.max(norm(cell[i]),norm(cell[j]));
    const list=[];
    for(const a of vectors[0])for(const b of vectors[1]){
        if(!ok(a,b,0,1))continue;
        for(const c of vectors[2]){
            if(!ok(b,c,1,2)||!ok(a,c,0,2))continue;
            const R=[a.v,b.v,c.v];
            if(Math.abs(det3(R))!==1)continue;
            const cart=basis.map(v=>times(trans.toFractional(v),[a.p,b.p,c.p]));
            list.push({R,cart});
        }
    }
    if(!list.length||list.length>48)fail('skewCell');
    return list;
}
export function symmetryMaps(supercell,enabled=true){
    const sites=supercell.points;
    const rotations=enabled?latticeRotations(supercell.cell):[{R:basis,cart:basis}];
    const lookup=lookupSite(supercell);
    const cache=new Map();
    let tests=0;
    return (a,b)=>{
        const key=a*sites.length+b;
        if(cache.has(key))return cache.get(key);
        const start=sites[a],target=sites[b],out=[];
        if(start.element!==target.element||Math.abs(start.mass-target.mass)>1e-4)return out;
        if((tests+=rotations.length*sites.length)>3.2e7)fail('matrixSize');
        for(const {R,cart} of rotations){
            const shift=sub(target.frac,times(start.frac,R)),map=new Int32Array(sites.length);
            let ok=true;
            for(let k=0;k<sites.length;k++){
                const p=sites[k],j=lookup(plus(times(p.frac,R),shift),p);
                if(j<0){ok=false;break;}
                map[k]=j;
            }
            if(ok&&new Set(map).size===sites.length)out.push({map,cart});
        }
        cache.set(key,out);return out;
    };
}
