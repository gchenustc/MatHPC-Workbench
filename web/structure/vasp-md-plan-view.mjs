// Always render the same plan that produced the INCARs. No input parsing
// or step counting in the view. Local steps restart in each new directory.
export function vaspMdSchedule({tr,ref,el,btn,tip,onFile,onLocate,onEveryStep,onHandoff}){
    const host=ref(el('div','vg-md-plan'),'vg-md-summary');
    const details=ref(el('details','sc-box ig-task-fold'),'vg-md-timing');
    const title=el('summary'),body=el('div','vg-md-body');
    details.append(title,body);
    function active(name){
        for(const card of body.querySelectorAll('[data-md-control]')){
            if(card.dataset.mdControl===name)card.setAttribute('aria-current','step');
            else card.removeAttribute('aria-current');
        }
    }
    function stageCard(stage,i,split){
        const n=i+1;
        const kind=stage.mode==='rescale'?tr('速度缩放','Rescaling'):stage.mode.toUpperCase();
        const heading=split?[tr('升降温','Ramp'),tr('平衡','Equilibrate'),tr('采样','Sample')][i]+' · '+kind:kind;
        const label=String(n).padStart(2,'0')+'  '+heading;
        const card=ref(el('div','vg-md-stage'),'vg-md-stage-'+n);
        card.dataset.mdControl=stage.name;
        const head=el('div','vg-md-actions');
        head.append(el('strong','',label),el('code','',stage.startFs+'–'+stage.endFs+' fs'));
        const actions=el('div','vg-md-actions');
        const preview=btn(tr('预览','Preview'),'vg-md-open-'+n,()=>onFile(stage.name),'plain');
        preview.title=stage.name;
        preview.setAttribute('aria-label',tr('预览','Preview')+' '+label+' · '+stage.name);
        const edit=btn(tr('编辑','Edit'),'vg-md-edit-'+n,()=>onLocate(['nsw','mdEquilibrate','mdSample'][i],stage.name),'plain');
        edit.setAttribute('aria-label',tr('编辑','Edit')+' '+label);
        actions.append(el('span','',stage.steps+tr(' 步',' steps')+' · XDATCAR × '+stage.frames),preview,edit);
        const span=stage.frames===1?stage.firstFrame:stage.firstFrame+' → '+stage.lastFrame;
        const cadence=tip(tr('帧步号 ','Frame steps ')+span+' · NBLOCK '+stage.stride);
        card.append(head,actions,cadence);
        return card;
    }
    function update(md){
        if(!md){host.replaceChildren();body.replaceChildren();title.textContent='';return;}
        const {timing,rescale,stages,sampling}=md;
        if(host.firstChild!==details)host.replaceChildren(details);
        const text=[+((timing?.durationFs??md.totalSteps*md.dt).toPrecision(9))+' fs'];
        if(stages)text.push(tr('3 段','3 stages'));
        if(timing)text.push(timing.frames+tr(' 帧',' frames'));
        if(sampling?.tail)text.push(tr('5.4.4 估算','5.4.4 estimate')+' '+md.nsw+' → '+sampling.steps+tr(' 步',' steps'));
        title.textContent=text.join(' · ');
        title.title=tr('展开用时、采样与输入文件','Expand duration, sampling and inputs');
        body.replaceChildren();
        if(md.source)body.append(tip(md.source+' → Å/fs · '+tr('最大速率 ','max speed ')+(+md.maxSpeed.toPrecision(6))+' Å/fs'));
        if(rescale){
            const r=rescale;
            body.append(tip(tr('缩放目标','Rescaling targets')+' · '+tr('第 1 步','step 1')+' '+r.firstTarget+' K'+
                (r.last===1?'':' → '+tr('第 '+r.last+' 步','step '+r.last)+' '+r.lastTarget+' K')));
            if(r.interval>1&&(sampling.tail||md.end!==md.begin)){
                const line=el('div','vg-md-actions');
                const fix=btn(tr('改为每步缩放和写帧','Rescale and write every step'),'vg-md-every',onEveryStep,'plain');
                fix.title=tr('将 NBLOCK 设为 1，轨迹文件会增大。','Set NBLOCK to 1. The trajectory file will grow.');
                line.append(el('span','','NBLOCK '+r.interval+' → 1'),fix);
                body.append(line);
            }
        }
        if(!timing){
            body.append(tip(tr('请按所选模型的写出设置核对帧数。','Check the selected model’s output settings for frame counts.')));
            return;
        }
        if(stages)body.append(tip(tr('手动分段','Manual stages')+' · '+timing.stages.map(s=>s.steps).join(' + ')+
            tr(' 步，采样 ',' steps, sample ')+stages[2].mode.toUpperCase()));
        for(const [i,s] of timing.stages.entries())body.append(stageCard(s,i,!!stages));
        if(stages){
            const actions=el('div','vg-md-actions');
            const plan=btn(tr('查看交接说明','View handoff notes'),'vg-md-plan',()=>onFile('MD-PLAN.txt'),'plain');
            actions.append(el('span','',tr('各段步号独立','Steps restart per stage')),plan);
            if(onHandoff)actions.append(btn(tr('核对 CONTCAR','Check CONTCAR'),'vg-md-check',onHandoff));
            body.append(actions);
        }
    }
    return {host,update,active,collapse:()=>{details.open=false;}};
}
