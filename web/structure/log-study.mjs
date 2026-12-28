import {thermoTable} from './evolution-thermo.mjs';
import {logTitle,groupColor} from './evolution-data.mjs';
import {researchUI,prettyNumber as num} from './research-ui.mjs';
import {showMdStudy} from './md-study.mjs';

// Keep a numeric snapshot so following a growing file cannot change the selected interval.
export function studyModel({engine,run,rows,segment,format,column,fields,axisKey,manualDt,pressureUnit,selection},tr){
    if(selection){
        const {start,stop,count}=selection;
        if(!count)throw Error(tr('当前图示范围内没有记录，请调整范围。','No records in the visible interval. Adjust the range.'));
        if(![start,stop,count].every(Number.isSafeInteger) || start<0 || stop>=rows.length || start>stop || count!==stop-start+1)
            throw Error(tr('图示范围内有无法定位的记录，请切换到步号后重选。','Some records are not located on this axis. Switch to steps and select again.'));
    }
    const vasp=engine==='VASP';
    const table=thermoTable(engine,run,rows,segment,undefined,format,{manualDt,paired:vasp});
    const {steps,times,columns,gaps}=table;
    let {timeUnit}=table;
    if(axisKey==='ps' && timeUnit==='fs' && engine!=='LAMMPS'){
        for(let i=0;i<times.length;i++)times[i]/=1000;
        timeUnit='ps';
    }
    if(vasp && pressureUnit==='GPa'){
        const pressure=columns.find(c=>c.id==='pressure');
        if(pressure){
            pressure.unit='GPa';
            for(let i=0;i<pressure.values.length;i++)pressure.values[i]*=.1;
        }
    }
    if(engine==='LAMMPS' && run.columns[column] && !['time','step'].includes(run.columns[column].key) &&
        !columns.some(c=>c.key===column)){
        const {name,unit,unverifiedLabel,unverifiedPressure,ambiguousTime}=run.columns[column];
        const unverified=unverifiedLabel || unverifiedPressure || ambiguousTime;
        const values=Float64Array.from(rows,r=>r.values[column]??NaN);
        if(values.some(Number.isFinite))columns.push({id:'column',key:column,label:name,unit:unverified?'?':unit||'?',values,unverified});
    }
    if(!columns.length)throw Error(tr('该运行段没有可分析的热力学量。','This segment has no usable thermodynamic series.'));
    const valid=t=>t.every((v,i)=>Number.isFinite(v) && (!i || v>t[i-1]));
    const timed=timeUnit && valid(times);
    const useTime=timed && (axisKey!=='step' || !valid(steps));
    const manual=vasp && !(Number.isFinite(run.settings.POTIM) && run.settings.POTIM>0);
    const axis=useTime?{x:times,unit:timeUnit,basis:vasp?(manual?'manualStep':'relative'):'file'}:
        valid(steps)?{x:steps,unit:'step',basis:'step'}:null;
    if(!axis || steps.some((v,i)=>i>0 && Number.isFinite(v) && v<=steps[i-1]))
        throw Error(tr('没有连续递增的步号或时间，请先核对运行段。','Check the run. A strictly increasing step or time axis is required.'));
    const channels=columns.map(({id,label,unit},i)=>({id,label:logTitle({id:'log-'+id,label},tr),unit,color:groupColor(i)}));
    if(vasp && useTime)axis.dtFs=manual?manualDt:run.settings.POTIM;
    const requested=column!=null?[column]:fields??[];
    const available=key=>columns.find(c=>c.key===key)?.id;
    const exact=requested.map(available).find(Boolean);
    const counterpart=key=>({
        temperatureRescale:'temperature',temperatureTarget:'temperature',temperatureAverage:'temperature',
        pressureAverage:'pressure',targetPressure:'pressure',pressureDeviation:'pressure',pressureTolerance:'pressure'
    })[key];
    const initial=exact??requested.map(k=>available(counterpart(k))).find(Boolean)??
        ['conserved','total','energy','temperature'].find(id=>channels.some(c=>c.id===id))??channels[0].id;
    const notes=[];
    if(columns.some(c=>c.id===initial && c.unverified))notes.push(tr('按原始列统计，物理量与单位未核实。',
        'Raw column statistics. Quantity and unit are unverified.'));
    if(!exact && requested.length)notes.push(tr('所选曲线不能直接统计，已改用实测量。','Selected curves cannot be used directly. Showing measured data.'));
    if(useTime && manual)notes.push(tr('手动步长 ','Manual step ')+num(manualDt,8)+' fs');
    if(!useTime && ['ps','fs','time'].includes(axisKey))
        notes.push(tr('时间不完整或不递增，已改用步号。','Missing or non-increasing time. Using step numbers.'));
    const read=id=>{
        const j=channels.findIndex(c=>c.id===id),{values,oszicarLines}=columns[j];
        return {...channels[j],y:values,gaps,steps,oszicarLines};
    };
    const describe=i=>(Number.isFinite(steps[i])?tr('步 ','Step ')+steps[i]:tr('记录 ','Record ')+(i+1))+
        (timed?' · '+num(times[i],8)+' '+timeUnit:'');
    return {axis,channels,initial,read,describe,notes,initialRange:selection && [selection.start,selection.stop]};
}

export function openLogStudy(doc,context){
    const {engine,rows,segment,path,save,saveChart,locate,note,unverified=false}=context;
    const {tr,text}=researchUI(doc);
    try{
        if(rows.length<3)throw Error(tr('至少需要 3 条 MD 记录。','At least 3 MD records are required.'));
        const source=engine+' · '+String(path||'').split(/[\\/]/).at(-1)+' · '+tr('段 ','Run ')+segment+
            (unverified?tr(' · 请确认这段属于 MD。',' · Verify that the segment is MD.'):'');
        const model=studyModel(context,tr);
        return showMdStudy(doc,{...model,source,save,saveChart,locate});
    }catch(e){note(text(e.message));}
}
