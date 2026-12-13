import {atomicSelection} from './vasp-electronic-series.mjs';

export function projectionSites(text,elements,nions){
    if(!text.trim())return [];
    const result=new Set();
    for(const item of text.trim().split(/[\s,，]+/)){
        const range=/^(\d+)[-–](\d+)$/.exec(item);
        if(range){
            const lo=Number(range[1]),hi=Number(range[2]);
            if(lo<1||hi<lo||hi>(nions||100000))throw Error('投影原子范围有误。');
            for(let i=lo;i<=hi;i++)result.add(i);
        }else if(/^[A-Za-z]{1,2}$/.test(item)){
            const symbol=item.toLowerCase();
            if(!elements?.length||nions && elements.length!==nions||elements.some(e=>!e||e==='X'))
                throw Error('按元素筛选需要与能带原子数匹配的 POSCAR 或 CONTCAR。');
            const indices=elements.flatMap((name,index)=>name.toLowerCase()===symbol?[index+1]:[]);
            if(!indices.length)throw Error('在对应结构中未找到此元素。');
            for(const i of indices)result.add(i);
        }else{
            const i=atomicSelection(item)[0];
            if(!i||nions&&i>nions)throw Error('投影原子范围有误。');
            result.add(i);
        }
    }
    return [...result].sort((a,b)=>a-b);
}
export function projectionsOverlap(a,b){
    if(a.orbital!=='tot'&&b.orbital!=='tot'&&a.orbital!==b.orbital &&
        !(a.orbital.length===1&&b.orbital.startsWith(a.orbital)) &&
        !(b.orbital.length===1&&a.orbital.startsWith(b.orbital)))return false;
    const chosen=new Set(a.ions);
    return !a.ions.length||!b.ions.length||b.ions.some(i=>chosen.has(i));
}
export function orbitalLabel(p){
    const atoms=p.siteLabel?.trim()||p.ions?.join(',')||'Σ';
    return atoms+' · '+p.orbital;
}
const safe=(color,fallback)=>/^#[\da-f]{6}$/i.test(color)?color:fallback;
export function projectionInk(projection,style){
    if(!projection||style.projectStyle==='dots'||!['color','compare'].includes(style.projectStyle))return null;
    const pair=style.projectStyle==='compare'&&!!projection.other;
    const low=pair?safe(style.projB,'#d46d19'):'#b6c4d6',high=safe(style.projA,'#2965cb');
    const blend=t=>'#'+[1,3,5].map(i=>{
        const a=parseInt(low.slice(i,i+2),16),b=parseInt(high.slice(i,i+2),16);
        return Math.round(a+(b-a)*t).toString(16).padStart(2,'0');
    }).join('');
    const palette=Array.from({length:257},(_,i)=>blend(i/256));
    return {pair,low,high,shade:(a,b=0)=>{
        const f=pair?(a+b>0?a/(a+b):.5):a;
        return palette[Math.round(Math.max(0,Math.min(1,f))*256)];
    }};
}
