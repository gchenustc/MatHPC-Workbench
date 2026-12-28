import {environments,phaseColors,changeColors} from './local-order.mjs';
import {prettyNumber} from './research-ui.mjs';

export const palette=['#284a9e','#298bbf','#23b6a8','#eee289','#ed9856','#c75244'];
function ramp(x){
    const t=Math.min(1,Math.max(0,x))*(palette.length-1);
    const i=Math.min(Math.floor(t),palette.length-2);
    return '#'+[1,3,5].map(at=>{
        const v=palette.slice(i,i+2).map(color=>parseInt(color.slice(at,at+2),16));
        return Math.round(v[0]+(v[1]-v[0])*(t-i)).toString(16).padStart(2,'0');
    }).join('');
}
const gradient=Array.from({length:256},(_,i)=>ramp(i/255));

export function propertyInfo(tr,unit){
    return {
        type:tr('局部晶型','Local template'),change:tr('晶型变化','Template change'),
        cn:tr('近邻数','Coordination'),q4:'Q₄',q6:'Q₆',deltaQ6:'ΔQ₆',
        shear:tr('剪切应变','Shear strain'),hydro:tr('平均正应变','Mean normal strain'),
        volume:tr('局部体积变化率','Local volume change'),d2:'D²min ('+unit+'²)',
        exx:'Eₓₓ',eyy:'Eᵧᵧ',ezz:'Ezz',exy:'Eₓᵧ',exz:'Eₓz',eyz:'Eᵧz'
    };
}
function names(tr,key){
    return key==='type'?[tr('未识别','Other'),...environments.slice(1)]:
        [tr('标签未变','Unchanged'),tr('晶型切换','Switched'),tr('新匹配','New match'),tr('失去匹配','Match lost')];
}
export function propertyMap(fields,key,tr){
    const values=fields[key];
    if(!values)return null;
    if(key==='type' || key==='change'){
        const colors=key==='type'?phaseColors:changeColors,labels=names(tr,key);
        const counts=colors.map(()=>0);
        for(const v of values)counts[v]++;
        return {color:(_,i)=>colors[values[i]],value:i=>labels[values[i]],
            items:colors.map((color,i)=>({color,label:labels[i],count:counts[i],value:i})).filter(t=>t.count)};
    }
    let low=Infinity,high=-Infinity,invalid=0;
    for(const v of values){
        if(!Number.isFinite(v)){invalid++;continue;}
        low=Math.min(low,v);high=Math.max(high,v);
    }
    const scale=high-low;
    const constant=scale<=1e-12*Math.max(1,Math.abs(low),Math.abs(high));
    return {low,high,invalid,constant,color:(_,i)=>{
        const v=values[i];
        if(!Number.isFinite(v))return '#929dac';
        return constant?gradient[100]:gradient[Math.round(255*(v-low)/scale)];
    },value:i=>prettyNumber(values[i],6)};
}

export function environmentChart(rows,kind,unit,tr){
    const x=rows.map(r=>r.frame);
    const gaps=Uint8Array.from(rows,r=>r.breakBefore?1:0);
    const line=(label,color,fn)=>({label,color,x,y:rows.map(fn),gaps});
    const labels=propertyInfo(tr,unit);
    let title,yLabel,curves;
    if(kind==='type'){
        title=tr('局部晶型占比','Local template fractions');yLabel='%';
        curves=environments.map((k,i)=>line(names(tr,'type')[i],phaseColors[i],r=>r[k]*100/r.atoms));
    }else if(kind==='change'){
        title=tr('局部环境变化比例','Local environment changes');yLabel='%';
        curves=[line(tr('相对参考帧','From reference'),'#156d96',r=>r.changePct),
            line(tr('相对上次采样','From previous sample'),'#d36937',r=>r.transitionPct)];
    }else if(kind==='order'){
        title=tr('平均键取向序参量','Mean bond-orientational order');yLabel='Q';
        curves=[line('Q₄','#177e66',r=>r.q4),line('Q₆','#5951c4',r=>r.q6)];
    }else{
        title=labels[kind];yLabel=title;
        curves=[line(tr('平均值','Mean'),'#156d96',r=>r[kind])];
        if(['shear','d2'].includes(kind))curves.push(line(tr('最大值','Maximum'),'#cc6244',r=>r[kind==='d2'?'maxD2':'maxShear']));
    }
    return {kind:'local-'+kind,xLabel:tr('帧序号','Frame'),title,yLabel,curves};
}
