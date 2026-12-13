import {lines,number,count,fail,datFile} from './spectra-core.mjs';
import {norm,sub,dot,cross} from './visual/bonds.mjs';

const delta=(a,b)=>a.map((v,i)=>v-b[i]);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const mul=(a,t)=>a.map(v=>v*t);
const unit=a=>mul(a,1/norm(a));
const clean=s=>s.trim().replace(/^[+-]?\d+(?:\.\d*)?(?:[eEdD][+-]?\d+)?(?:\s+|$)/,'').replace(/^[!#]\s*/,'').replace(/^(?:GAMMA|\\?Gamma|Γ)$/i,'Γ');
export function readPath(text){
    const rows=[...lines(text,2048)];
    if(rows.length<6||rows.length>1028||!/^l/i.test(rows[2].s)||!/^r/i.test(rows[3].s)||(rows.length-4)%2)fail('kpath');
    const samples=count(rows[1].s.split(/\s/)[0],rows[1].line,2,1e6);
    const endpoints=rows.slice(4).map(({s,line})=>{
        const match=/^(\S+)\s+(\S+)\s+([^!#\s]+)(.*)$/.exec(s);
        if(!match)fail('kpath',line);
        const k=match.slice(1,4).map(x=>number(x,line));
        const label=clean(match[4]);
        if(k.some(v=>Math.abs(v)>30)||label.length>36||/[\x00-\x1f]/.test(label))fail('kpath',line);
        return {k,label};
    });
    const segments=[];
    for(let i=0;i<endpoints.length;i+=2){
        const a=endpoints[i],b=endpoints[i+1];
        if(norm(delta(a.k,b.k))<1e-10)fail('kpath',i/2+1);
        segments.push({a,b});
    }
    return {samples,segments};
}
export function reciprocal(cell){
    if(!cell||cell.length!==3||!cell.flat().every(Number.isFinite))fail('geometry');
    const v=dot(cell[0],cross(cell[1],cell[2]));
    if(!Number.isFinite(v)||Math.abs(v)<1e-10)fail('geometry');
    return cell.map((_,i)=>mul(cross(cell[(i+1)%3],cell[(i+2)%3]),2*Math.PI/v));
}
export const kCartesian=(v,base)=>base[0].map((_,d)=>v.reduce((s,val,j)=>s+val*base[j][d],0));
export function pathData(path,cell){
    const basis=cell&&reciprocal(cell);
    let L=0;
    const segments=path.segments.map(({a,b},i)=>{
        const start=basis?kCartesian(a.k,basis):a.k,end=basis?kCartesian(b.k,basis):b.k;
        const length=norm(sub(start,end)),offset=L;L+=length;
        return {a,b,i,start,end,offset,length};
    });
    return {segments,basis,total:L};
}
export function pathDat(path,cell){
    const {segments,basis}=pathData(path,cell);
    return datFile(['Separate pairs of fractional reciprocal endpoints. Jumps add zero distance.',
        basis?'Cartesian reciprocal basis includes 2 pi.':'No reciprocal metric supplied.'],['segment','end','label','u','v','w',
            ...(basis?['kx_1/A','ky_1/A','kz_1/A','s_1/A']:[])],
        segments.flatMap(({i,a,b,start,end,offset,length})=>[a,b].map(({k,label},j)=>
            [i+1,j,label||'-',...k,...(basis?[...(j?end:start),offset+(j?length:0)]:[])])));
}
export function pathText(path,phonon=false,samples=path.samples){
    count(samples,'',2,1e6);
    const pairs=path.segments.map(({a,b})=>[a,b]);
    if(phonon){
        const sequence=pairs.map(p=>p.map(q=>q.k.join(' ')).join('  ')).join(', ');
        const labels=pairs.flat().map(p=>p.label==='Γ'?String.raw`$\Gamma$`:p.label);
        return 'BAND = '+sequence+'\nBAND_POINTS = '+samples+'\n'+(labels.every(s=>/^[a-zA-Z0-9_.+-]+$/.test(s)||s==='$\\Gamma$')?'BAND_LABELS = '+labels.join(' ')+'\n':'');
    }
    return 'MatHPC | reciprocal path\n'+samples+'\nLine-mode\nReciprocal\n'+
        pairs.map(p=>p.map(v=>v.k.join(' ')+(v.label?' ! '+v.label:'')).join('\n')).join('\n\n')+'\n';
}

function planeCut(faces,g){
    const h=dot(g,g)*.5;
    const edges=[],out=[],eps=h*1e-10;
    for(const face of faces){
        const polygon=[];
        for(let i=0;i<face.length;i++){
            const a=face[i],b=face[(i+1)%face.length],da=dot(a,g)-h,db=dot(b,g)-h;
            if(da<=eps)polygon.push(a);
            if((da<=eps)!==(db<=eps)){
                const p=add(a,mul(delta(b,a),da/(da-db)));polygon.push(p);
                if(!edges.some(q=>norm(delta(p,q))<norm(g)*1e-8))edges.push(p);
            }
        }
        if(polygon.length>=3)out.push(polygon);
    }
    if(edges.length>=3){
        const center=mul(edges.reduce(add,[0,0,0]),1/edges.length);
        const a=unit(delta(edges[0],center)),b=unit(cross(g,a));
        const angle=p=>Math.atan2(dot(delta(p,center),b),dot(delta(p,center),a));
        out.push(edges.sort((p,q)=>angle(p)-angle(q)));
    }
    return out;
}
// Clip reciprocal-space half planes. Only return a Brillouin zone if indices
// beyond this shell are proven unable to cut a remaining vertex.
export function zoneFaces(cell){
    const base=reciprocal(cell),bound=Math.max(...cell.map(norm))/(2*Math.PI);
    const r=base.map(norm).reduce((a,b)=>a+b,0);
    let faces=[];
    for(let k=0;k<3;k++)for(const s of [-1,1]){
        faces.push([[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,b])=>[0,1,2].map(i=>r*[s,a,b][(i+3-k)%3])));
    }
    let max=Math.sqrt(3)*r;
    for(let shell=1;shell<=7;shell++){
        const candidates=[];
        for(let i=-shell;i<=shell;i++)for(let j=-shell;j<=shell;j++)for(let k=-shell;k<=shell;k++){
            if(Math.max(Math.abs(i),Math.abs(j),Math.abs(k))!==shell)continue;
            const v=kCartesian([i,j,k],base);
            if(norm(v)<=2*max+1e-9)candidates.push(v);
        }
        for(const v of candidates.sort((a,b)=>norm(a)-norm(b))){
            if(norm(v)>2*max+1e-9)continue;
            faces=planeCut(faces,v);max=Math.max(...faces.flat().map(norm));
        }
        if(Number.isFinite(max)&&max>0){
            // For every relevant plane g, g/2 belongs to its facet: if p
            // is on the true facet then g-p is too. Bound each possible g
            // using this convex midpoint in the current outer polytope.
            // This also proves completion in elongated orthogonal slab cells.
            const extent=Math.max(...faces.flat().flatMap(p=>cell.map(a=>Math.abs(dot(p,a))/Math.PI)));
            if((shell+1)/bound>2*max+1e-8||extent<shell+1-1e-8)return faces;
        }
    }
    return null;
}
