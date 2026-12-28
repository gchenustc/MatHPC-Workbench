import {dynamicsPlan} from './potential-dynamics.mjs';
import {prettyNumber} from './research-ui.mjs';

const fs=n=>prettyNumber(n)+' fs';
const LIMIT=12,MINIMUM=2;
const defaults=()=>[
    {ensemble:'nvt',steps:25,temperature:300,endTemperature:700,startPressure:0,endPressure:0},
    {ensemble:'nvt',steps:25,temperature:700,endTemperature:300,startPressure:0,endPressure:0,linkT:true,linkP:true}
];

export function createStageEditor(ui,{changed=()=>{},initial,defaults:common=()=>({})}={}){
    const {el,btn,input,select,field,tr}=ui;
    const base=defaults();
    // Stored plans have explicit endpoints. Only new rows follow previous
    // targets by default, never infer a link from coincident numbers.
    const stages=Array.isArray(initial)&&initial.length>=MINIMUM?initial.slice(0,LIMIT).map((s,i)=>({
        ...base[Math.min(i,1)],linkT:false,linkP:false,...s,
        localBath:s.tauFs!==undefined||s.barostatInterval!==undefined||s.volumeStep!==undefined})):base;
    let dt;
    const panels=new Map();
    const root=el('section','pw-stages pw-form'),list=el('div','pw-stage-list');
    const footer=el('div','pw-between pw-stage-footer'),add=btn(tr('添加阶段','Add stage'),'potentialStageAdd',addStage,'pw-link'),count=el('span','pw-sub');
    footer.append(count,add);root.append(list,footer);
    const stepName=i=>tr('第 '+(i+1)+' 段','Stage '+(i+1));
    const value=n=>Number.isFinite(n)?n:'—';
    const thermal=s=>!!s&&s.ensemble!=='nve';
    const pressurized=s=>s?.ensemble==='npt';
    function propagate(){
        stages.forEach((s,i)=>{
            const prev=stages[i-1];
            if(thermal(s)){
                if(s.linkT&&thermal(prev))s.temperature=prev.endTemperature;
                if(s.holdT)s.endTemperature=s.temperature;
            }
            if(pressurized(s)){
                if(s.linkP&&pressurized(prev))s.startPressure=prev.endPressure;
                if(s.holdP)s.endPressure=s.startPressure;
            }
            panels.get(s)?.refresh();
        });
    }
    function draw(focus){
        const open=new Set([...panels].filter(([,p])=>p.fold.open).map(([s])=>s));
        panels.clear();list.replaceChildren();
        add.disabled=stages.length>=LIMIT;
        stages.forEach((stage,index)=>{
            // A stage is a compact fold, not a structure preview canvas.
            const fold=el('details','pw-fold pw-protocol-stage'),summary=el('summary','pw-stage-summary');
            fold.open=open.has(stage)||stage===focus||(!focus&&!index&&!open.size);
            const controls=el('div','pw-stage-controls'),actions=el('div','pw-stage-actions');
            const kind=select('potentialStage-ensemble',[
                ['nve',tr('NVE · 微正则','NVE · microcanonical')],
                ['nvt',tr('NVT · 定容控温','NVT · fixed volume')],
                ['npt',tr('NPT · 控温控压','NPT · thermostat + barostat')]
            ],stage.ensemble);
            const number=(key,label,min,max,step='any')=>{
                const control=input('number','potentialStage-'+key,{value:Number.isFinite(stage[key])?stage[key]:'',min,max,step,required:true});
                // Preserve invalid/empty edits across folds and reordering. The
                // calculation checks the same value as the field, never a fallback.
                control.addEventListener('input',()=>{stage[key]=control.valueAsNumber;propagate();changed();});
                return field(label,control);
            };
            const flag=(key,caption,tip)=>{
                const box=input('checkbox','potentialStage-'+key,{checked:!!stage[key]});
                box.onchange=()=>{
                    stage[key]=box.checked;
                    if(key==='localBath')syncLocal();
                    propagate();changed();
                };
                return field(caption,box,tip);
            };
            const steps=number('steps',tr('步数','Steps'),1,500,1);
            const temperature=number('temperature',tr('起始目标 (K)','Start target (K)'),.001,5000);
            const endTemperature=number('endTemperature',tr('终点目标 (K)','End target (K)'),.001,5000);
            const startPressure=number('startPressure',tr('起始压力 (GPa)','Start P (GPa)'),-1000,1000);
            const endPressure=number('endPressure',tr('终点压力 (GPa)','End P (GPa)'),-1000,1000);
            const linkT=flag('linkT',tr('接上段末温','Use previous T'),tr('跟随上一段的目标末温，取消勾选可自行填写。','Follow the previous bath endpoint. Clear to enter a new target.'));
            const holdT=flag('holdT',tr('保持温度','Hold T'),tr('这一段的温浴目标不变。','Keep this bath target constant.'));
            const linkP=flag('linkP',tr('接上段末压','Use previous P'),tr('沿用上一段 NPT 的目标末压。','Follow the preceding NPT pressure target.'));
            const holdP=flag('holdP',tr('保持压力','Hold P'));
            const local=flag('localBath','',
                tr('默认沿用公共温浴时间与调压设置。','By default use the shared thermostat time and volume trial settings.'));
            const localGrid=el('div','pw-pair pw-stage-local');
            function syncLocal(){
                localGrid.replaceChildren();
                localGrid.hidden=!stage.localBath||!thermal(stage);
                if(localGrid.hidden)return;
                const values=common();
                stage.tauFs??=values.tauFs;
                if(pressurized(stage)){
                    stage.barostatInterval??=values.barostatInterval;
                    stage.volumeStep??=values.volumeStep;
                }
                localGrid.append(number('tauFs',tr('温浴时间 τT (fs)','Thermostat τT (fs)'),.001,100000));
                if(pressurized(stage))localGrid.append(
                    number('barostatInterval',tr('调压间隔（步）','Trial interval (steps)'),1,500,1),
                    number('volumeStep',tr('体积试探幅度 (%)','Volume trial (%)'),.001,5));
            }
            function action(label,key,title,handler,disabled){
                const control=btn(label,'potentialStage-'+key+'-'+index,handler,'pw-link');
                control.title=title;control.setAttribute('aria-label',stepName(index)+' · '+title);
                control.disabled=disabled;actions.append(control);
            }
            action('↑','up',tr('上移','Move up'),()=>move(index,-1),!index);
            action('↓','down',tr('下移','Move down'),()=>move(index,1),index===stages.length-1);
            action(tr('复制','Copy'),'copy',tr('在下方复制此段','Duplicate below'),()=>copyStage(index),stages.length>=LIMIT);
            action(tr('删除','Remove'),'remove',tr('删除','Remove'),()=>removeStage(index),stages.length<=MINIMUM);
            const grid=el('div','pw-pair pw-stage-grid');grid.append(field(tr('系综','Ensemble'),kind),steps);
            const dynamic=el('div','pw-pair pw-stage-thermo');
            controls.append(grid,dynamic,localGrid,actions);fold.append(summary,controls);list.append(fold);
            function paint(){
                let problem='';
                for(const control of controls.querySelectorAll('input')){
                    const invalid=!control.validity.valid||control.type==='number'&&!Number.isFinite(control.valueAsNumber);
                    control.setAttribute('aria-invalid',String(invalid));
                    if(invalid&&!problem)problem=control.closest('label').firstChild.textContent;
                }
                fold.dataset.invalid=String(!!problem);
                const parts=[stepName(index),stage.ensemble.toUpperCase()];
                if(problem)parts.push(tr('请检查','Check')+' '+problem);
                else{
                    parts.push(value(stage.steps)+tr(' 步',' steps'));
                    if(dt)parts.push(fs(stage.steps*dt));
                    const range=(a,b)=>a===b?value(a):value(a)+'→'+value(b);
                    if(stage.ensemble!=='nve')parts.push(range(stage.temperature,stage.endTemperature)+' K');
                    else parts.push(tr('无温浴','No bath'));
                    if(stage.ensemble==='npt')parts.push(range(stage.startPressure,stage.endPressure)+' GPa');
                }
                summary.textContent=parts.join(' · ');
            }
            function refresh(){
                const prev=stages[index-1];
                linkT.hidden=!thermal(prev);linkP.hidden=!pressurized(prev);
                for(const [node,bound,v] of [[temperature,thermal(prev)&&stage.linkT,stage.temperature],
                    [endTemperature,stage.holdT,stage.endTemperature],[startPressure,pressurized(prev)&&stage.linkP,stage.startPressure],
                    [endPressure,stage.holdP,stage.endPressure]]){
                    const c=node.lastChild;c.readOnly=!!bound;
                    if(bound)c.value=Number.isFinite(v)?v:'';
                }
                paint();
            }
            function sync(){
                dynamic.replaceChildren();
                if(thermal(stage))dynamic.append(temperature,endTemperature,linkT,holdT);
                if(pressurized(stage))dynamic.append(startPressure,endPressure,linkP,holdP);
                if(thermal(stage)){
                    local.lastChild.textContent=pressurized(stage)?tr('单独设置本段温浴与调压','Override thermostat and barostat'):
                        tr('单独设置本段温浴','Override thermostat');
                    dynamic.append(local);
                }
                local.classList.add('pw-wide');
                dynamic.hidden=!dynamic.childElementCount;
                syncLocal();refresh();
            }
            kind.addEventListener('change',()=>{stage.ensemble=kind.value;sync();propagate();changed();});
            panels.set(stage,{fold,refresh,paint,summary});sync();
        });
        propagate();
        count.textContent=stages.length+tr(' / 12 段',' / 12 stages');
        if(focus)panels.get(focus).summary.focus();
    }
    function addStage(){
        if(stages.length>=LIMIT)return;
        const last=stages.at(-1),temperature=last.ensemble!=='nve'&&Number.isFinite(last.endTemperature)?last.endTemperature:300;
        const pressure=pressurized(last)?last.endPressure:0;
        const stage={ensemble:pressurized(last)?'npt':'nvt',steps:25,temperature,endTemperature:temperature,
            startPressure:pressure,endPressure:pressure,linkT:true,linkP:true,holdT:true,holdP:true};
        stages.push(stage);draw(stage);changed();
    }
    function copyStage(index){
        if(stages.length>=LIMIT)return;
        const stage={...stages[index],linkT:false,linkP:false};
        stages.splice(index+1,0,stage);
        draw(stage);changed();
    }
    function removeStage(index){
        if(stages.length<=MINIMUM)return;
        stages.splice(index,1);draw(stages[index]??stages.at(-1));changed();
    }
    function move(index,delta){
        const target=index+delta;
        if(target<0||target>=stages.length)return;
        const [stage]=stages.splice(index,1);stages.splice(target,0,stage);draw(stage);changed();
    }
    function read(){
        return stages.map(s=>{
            const record={ensemble:s.ensemble,steps:s.steps};
            if(thermal(s)){
                Object.assign(record,{temperature:s.temperature,endTemperature:s.endTemperature});
                if(s.localBath)record.tauFs=s.tauFs;
            }
            if(pressurized(s)){
                Object.assign(record,{startPressure:s.startPressure,endPressure:s.endPressure});
                if(s.localBath)Object.assign(record,{barostatInterval:s.barostatInterval,volumeStep:s.volumeStep});
            }
            return record;
        });
    }
    function setStep(next){
        if(dt===next)return;
        dt=next;
        for(const panel of panels.values())panel.paint();
    }
    function focusStage(index){
        const panel=panels.get(stages[index]);
        if(!panel)return;
        panel.fold.open=true;
        panel.summary.focus({preventScroll:true});
        panel.summary.scrollIntoView({block:'center'});
    }
    function replace(rows){
        if(!Array.isArray(rows)||rows.length<MINIMUM||rows.length>LIMIT)throw RangeError('Invalid stage count');
        stages.splice(0,stages.length,...rows.map(row=>({...row})));
        draw();
    }
    draw();return {element:root,read,setStep,focusStage,replace};
}

// Each segment spans its duration. NVE has no temperature target and a
// discontinuous change of setpoint must never look like an extra ramp.
function targetProfile(ui,plan,key){
    const {el,tr,win}=ui;
    const pressure=key==='pressure',unit=pressure?' GPa':' K';
    const targets=plan.stages.flatMap(s=>s[key]??[]);
    if(!targets.length)return;
    const low=Math.min(...targets),high=Math.max(...targets);
    if(low===high&&plan.stages.every(s=>s[key]))return;
    const box=el('section','pw-plan-profile'),head=el('div','pw-between'),axis=el('div','pw-plan-axis');
    box.dataset.target=key;
    const y=t=>high===low?32:4+56*(high-t)/(high-low);
    head.append(el('strong','',pressure?tr('压力目标','Pressure target'):tr('温浴目标','Bath target')),el('span','pw-sub','0 – '+fs(plan.durationFs)));
    axis.append(el('span','',prettyNumber(high)+unit));
    if(low!==high)axis.append(el('span','',prettyNumber(low)+unit));
    const plot=el('div','pw-plan-track');
    plot.setAttribute('aria-hidden','true'); // Stage cards below provide every value.
    for(const p of plan.stages){
        const segment=el('div','pw-plan-segment');
        segment.style.flexGrow=String(p.steps);
        segment.title=tr('第 '+p.stage+' 段','Stage '+p.stage)+' · '+fs(p.startFs)+' – '+fs(p.endFs)+' · '+
            (p[key]?p[key].map(n=>prettyNumber(n)).join(' → ')+unit:
                pressure?tr('不控压','No barostat'):tr('无温浴','No thermostat'));
        plot.append(segment);
        if(!p[key]){segment.classList.add('unheated');continue;}
        const [a,b]=p[key].map(y);
        const svg=win.document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 100 64');svg.setAttribute('preserveAspectRatio','none');
        const line='M0 '+a+' L100 '+b;
        for(const d of [line+' V64 H0 Z',line]){
            const path=win.document.createElementNS(svg.namespaceURI,'path');
            path.setAttribute('d',d);svg.append(path);
        }
        segment.append(svg);
    }
    box.append(head,axis,plot);
    if(plan.stages.some(p=>!p[key]))box.append(el('span','pw-sub',pressure?
        tr('斜纹段不控压','Hatching indicates no barostat'):tr('斜纹段不控温','Hatching indicates no thermostat')));
    return box;
}

// Planning depends only on controls. Do not load a potential, inspect a
// structure or make a launch decision when opening this dialog.
export function createSchedulePreview(ui,focusStage){
    const {el,tr,btn,ref}=ui;
    const element=ref(el('div','pw-schedule'),'schedulePreview');
    const summary=ref(el('strong'),'scheduleTotal'),note=ref(el('span','pw-schedule-note'),'scheduleNote');
    const open=btn(tr('查看计划','View plan'),'showSchedule',show,'pw-link');
    open.setAttribute('aria-haspopup','dialog');
    element.append(summary,open,note);
    const number=i=>tr('第 '+i+' 段','Stage '+i);
    const stepCount=n=>n+tr(' 步',n===1?' step':' steps');
    const span=(pair,unit)=>(pair[0]===pair[1]?prettyNumber(pair[0]):pair.map(n=>prettyNumber(n)).join(' → '))+' '+unit;
    const source=p=>p.start==='previous'?tr('沿用第 '+(p.stage-1)+' 段末速度','Velocities from stage '+(p.stage-1)):
        p.start==='velocities'?tr('沿用结构速度','Structure velocities'):
        tr('按 '+prettyNumber(plan.drawK)+' K 生成初速','Velocities drawn at '+prettyNumber(plan.drawK)+' K');
    let plan,single,drift,singleBath;
    function update(values){
        plan=null;
        element.hidden=!values;
        if(!values)return;
        single=values.task==='load'||values.task==='md'&&values.ensemble==='npt';
        singleBath=values.task==='md'&&!single;
        drift=values.start==='velocities'&&values.removeDrift;
        open.title=singleBath?tr('查看目标温度怎样随步数变化。','View the temperature target across steps.'):single?tr('查看调压间隔实际覆盖的步号和目标压力。','See the trial steps and pressure targets.'):
            tr('查看各段的步号、时长与目标温压。后续段沿用上段速度。',
            'View step ranges, times and targets. Each later stage inherits the previous velocities.');
        note.hidden=true;note.textContent='';open.disabled=true;
        try{
            plan=dynamicsPlan(values);
        }catch(error){
            summary.textContent=single||singleBath?tr('请核对动力学参数','Check dynamics settings'):tr('请核对阶段参数','Check stage settings');
            summary.title=ui.english?error.english??error.message:error.message;
            return;
        }
        open.disabled=false;summary.removeAttribute('title');
        const {steps,stages,durationFs}=plan;
        const first=stages[0];
        const headline=singleBath?span(first.bath,'K'):single?tr('调压试探 '+first.trials+' 次',first.trials+(first.trials===1?' volume trial':' volume trials')):
            stages.length+tr(' 段',stages.length===1?' stage':' stages');
        summary.textContent=headline+' · '+stepCount(steps)+' · '+fs(durationFs);
        if(single){
            if(first.missesEndPressure){
                const last=first.lastTrial;
                note.textContent=tr('末次试探在第 '+last.step+' 步，目标 ',
                    'Last trial at step '+last.step+' targets ')+prettyNumber(last.pressureGPa)+' GPa'+
                    tr('，未用到末压 ',' · Missing endpoint ')+prettyNumber(first.pressure[1])+' GPa';
                note.hidden=false;
            }
            return;
        }
        const misses=stages.filter(p=>p.missesEndPressure);
        if(misses.length){
            const ids=misses.map(p=>p.stage).join(tr('、',', '));
            note.textContent=tr('第 '+ids+' 段未在末步尝试调压',
                (misses.length===1?'Stage ':'Stages ')+ids+' · No volume trial at the end');
            note.hidden=false;
        }
    }
    function show(){
        if(!plan)return;
        const totals=summary.textContent+' · '+tr('步长 ','Time step ')+fs(plan.dt);
        const {panel,main}=ui.dialog('pw pw-info pw-schedule-dialog',
            singleBath?tr('温度计划','Temperature plan'):single?tr('温压计划','Temperature and pressure'):tr('阶段计划','Stage plan'),totals);
        for(const key of ['bath','pressure']){
            const chart=targetProfile(ui,plan,key);
            if(chart)main.append(chart);
        }
        for(const p of plan.stages){
            const item=ref(el('section','pw-schedule-item'),'planStage-'+p.stage);
            const heading=el('div','pw-schedule-head'),title=el('strong','',number(p.stage)+' · '+p.mode.toUpperCase());
            heading.append(title,el('b','',fs(p.durationFs)));
            const edit=btn(singleBath?tr('调整温度','Edit temperature'):single?tr('调整间隔','Edit interval'):tr('定位','Go to stage'),'planEdit-'+p.stage,()=>{
                panel.close();focusStage(p.stage-1);
            },'pw-link');
            if(!single&&!singleBath)edit.setAttribute('aria-label',tr('定位到第 '+p.stage+' 段','Go to stage '+p.stage));
            heading.append(edit);
            item.append(heading,el('div','pw-schedule-range',tr('步号 ','Steps ')+p.firstStep+'–'+p.lastStep+
                ' · '+span([p.startFs,p.endFs],'fs')),el('div','pw-sub',source(p)+(drift&&p.stage===1?tr(' · 移除质心平动',' · Remove drift'):'')));
            if(p.bath)item.append(el('div','',tr('温浴目标 ','Bath target ')+span(p.bath,'K')));
            if(p.pressure){
                const last=p.lastTrial;
                item.append(el('div','',tr('压力目标 ','Pressure target ')+span(p.pressure,'GPa')));
                item.append(el('div',p.missesEndPressure?'pw-schedule-note':'pw-sub',
                    tr('试探 '+p.trials+' 次 · 末次在第 '+last.step+' 步，目标 ',
                        p.trials+(p.trials===1?' trial':' trials')+' · Last at step '+last.step+' with target ')+prettyNumber(last.pressureGPa)+' GPa'));
            }
            main.append(item);
        }
        if(plan.stages.some(p=>p.trials))main.append(el('p','pw-sub',
            (single?'':tr('各段从头计调压间隔。','Each stage restarts the trial interval. '))+
            tr('试探可能被拒绝，实际压力请看结果。','Trials can be rejected. See results for measured pressure.')));
        panel.showModal();
    }
    return {element,update,get ready(){return !!plan;}};
}
