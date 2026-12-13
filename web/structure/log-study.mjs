import {thermoTable} from './evolution-thermo.mjs';
import {logTitle,groupColor} from './evolution-data.mjs';
import {researchUI,prettyNumber as num} from './research-ui.mjs';
import {showMdStudy} from './md-study.mjs';

// Keep a numeric snapshot so following a growing file cannot change the selected interval.
export function studyModel({engine,run,rows,segment,format,column},tr){
    const table=thermoTable(engine,run,rows,segment,undefined,format);
    const {steps,times,timeUnit,columns,gaps}=table;
    if(engine==='LAMMPS' && run.columns[column] && !['time','step'].includes(run.columns[column].key) &&
        !columns.some(c=>c.key===column)){
        const {name,unit}=run.columns[column],values=Float64Array.from(rows,r=>r.values[column]??NaN);
        if(values.some(Number.isFinite))columns.push({id:'column',key:column,label:name,unit:unit||'?',values});
    }
    if(!columns.length)throw Error(tr('该运行段没有可分析的热力学量。','This segment has no usable thermodynamic series.'));
    const valid=t=>t.every((v,i)=>Number.isFinite(v) && (!i || v>t[i-1]));
    const timed=timeUnit && valid(times);
    const axis=timed?{x:times,unit:timeUnit,basis:engine==='VASP'?'relative':'file'}:
        valid(steps)?{x:steps,unit:'step',basis:'step'}:null;
    if(!axis || steps.some((v,i)=>i>0 && Number.isFinite(v) && v<=steps[i-1]))
        throw Error(tr('没有连续递增的步号或时间，请先核对运行段。','Check the run. A strictly increasing step or time axis is required.'));
    const channels=columns.map(({id,label,unit},i)=>({id,label:logTitle({id:'log-'+id,label},tr),unit,color:groupColor(i)}));
    const initial=columns.find(c=>column!=null && c.key===column)?.id ??
        ['conserved','total','energy','temperature'].find(id=>channels.some(c=>c.id===id))??channels[0].id;
    const read=id=>{const j=channels.findIndex(c=>c.id===id);return {...channels[j],y:columns[j].values,gaps};};
    const describe=i=>(Number.isFinite(steps[i])?tr('步 ','Step ')+steps[i]:tr('记录 ','Record ')+(i+1))+
        (timed?' · '+num(times[i],8)+' '+timeUnit:'');
    return {axis,channels,initial,read,describe};
}

export function openLogStudy(doc,{engine,run,rows,segment,path,format,column,save,saveChart,locate,note,unverified=false}){
    const {tr,text}=researchUI(doc);
    try{
        if(rows.length<3)throw Error(tr('至少需要 3 条 MD 记录。','At least 3 MD records are required.'));
        const source=engine+' · '+String(path||'').split(/[\\/]/).at(-1)+' · '+tr('段 ','Run ')+segment+
            (unverified?tr(' · 请确认这段属于 MD。',' · Verify that the segment is MD.'):'');
        const model=studyModel({engine,run,rows,segment,format,column},tr);
        return showMdStudy(doc,{...model,source,save,saveChart,locate});
    }catch(e){note(text(e.message));}
}
