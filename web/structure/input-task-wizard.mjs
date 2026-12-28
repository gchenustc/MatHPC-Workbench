// Shared, no-I/O recommendation UI. Only the host may apply a task, and
// only after the user explicitly confirms a constrained, current patch.
const systems=['0d','slab','3d','unknown'];
const engines=['cp2k','vasp','lammps'];
const safeId=/^[a-z][a-z0-9_-]{0,47}$/i;
const axisCount=3;
const own=(value,key)=>value&&typeof value==='object'?Object.getOwnPropertyDescriptor(value,key)?.value:undefined;
const text=(value,limit=180)=>typeof value==='string'&&value.length<=limit&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)?value.trim():'';
const bilingual=(value,limit)=>{
    if(typeof value==='string'){const one=text(value,limit);return one?{zh:one,en:one}:null;}
    const zh=text(own(value,'zh'),limit),en=text(own(value,'en'),limit);
    return zh||en?{zh:zh||en,en:en||zh}:null;
};
const translated=(value,english)=>value?.[english?'en':'zh']||'';
const taskId=value=>typeof value==='string'&&safeId.test(value)?value:'';
const defaultLabel={zh:'计算任务',en:'Calculation task'};

/** Single-axis provenance for the wizard and the original writers. */
export function isInputTaskAxisKnown(frame,i){
    const pbc=own(frame,'pbc'),known=own(frame,'pbcKnown'),cell=own(frame,'cell');
    if(!Number.isInteger(i)||i<0||i>=axisCount||!Array.isArray(pbc)||pbc.length!==axisCount||
        typeof pbc[i]!=='boolean')return false;
    if(pbc[i]&&(!Array.isArray(cell)||cell.length!==axisCount))return false;
    if(known!==undefined)return Array.isArray(known)&&known.length===axisCount&&known[i]===true;
    const warnings=own(frame,'warnings');
    // The regular XYZ parser has defaults but does not preserve a separate
    // pbcKnown flag. A no-cell bare XYZ is not an explicit user declaration.
    return !!cell&&own(frame,'lammps')!==true&&!(Array.isArray(warnings)&&warnings.some(
        message=>typeof message==='string'&&/^ExtXYZ pbc is absent;/i.test(message)
    ));
}

/**
 * A cell, long vacuum vector, or a name alone is not a declaration. Explicit
 * wire (one periodic axis) falls outside this first-release UI.
 */
export function classifyInputTaskSystem(frame){
    if([0,1,2].some(i=>!isInputTaskAxisKnown(frame,i)))return 'unknown';
    const count=own(frame,'pbc').filter(Boolean).length;
    return ['0d','unknown','slab','3d'][count];
}

function normalize(value){
    const system=own(value,'system'),definitions=own(value,'tasks');
    const current=taskId(own(own(value,'fields'),'task'));
    const scope=own(value,'scope');
    const choices=[];
    if(Array.isArray(definitions))for(const item of definitions.slice(0,48)){
        const id=taskId(own(item,'id')),label=bilingual(own(item,'label')),
            available=own(item,'systems'),patch=own(item,'patch');
        if(!id||!label||!Array.isArray(available)||!Array.isArray(patch)||patch.length!==1)continue;
        if(choices.some(choice=>choice.id===id))continue;
        const supported=systems.filter(candidate=>available.includes(candidate));
        const change=patch[0],key=own(change,'key'),next=taskId(own(change,'value'));
        // This is intentionally a task-only contract. Two fields, numerical
        // defaults, methods, boundary axes, etc. are never passed to the host.
        if(!supported.length||key!=='task'||!next)continue;
        choices.push({id,label,systems:supported,description:bilingual(own(item,'description'),360),
            patch:{key,value:next,label:bilingual(own(change,'label'))||defaultLabel,
                beforeLabel:bilingual(own(change,'beforeLabel')),afterLabel:bilingual(own(change,'afterLabel'))}});
    }
    return {system:systems.includes(system)?system:'unknown',scope,current,choices};
}

/** Pure cross-engine matcher; no state is written by classification or preview. */
export function previewInputTaskRecommendation(state,{assumedSystem='unknown',selection=''}={}){
    const data=normalize(state);
    const system=data.system==='unknown'&&systems.includes(assumedSystem)?assumedSystem:data.system;
    const options=data.choices.filter(item=>item.systems.includes(system));
    const item=options.find(option=>option.id===selection)||null;
    if(!item||!data.current||item.patch.value===data.current)return {system,options,item,changes:[]};
    const beforeLabel=item.patch.beforeLabel||data.choices.find(choice=>choice.patch.value===data.current)?.label||
        {zh:data.current,en:data.current};
    const afterLabel=item.patch.afterLabel||item.label;
    return {system,options,item,changes:[{...item.patch,previous:data.current,beforeLabel,afterLabel}]};
}

let mountCount=0;
export function mountInputTaskWizard({parent,engine,english,signal,read,onApply}){
    const doc=parent.ownerDocument,win=doc.defaultView;
    english??=()=>String(win.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en');
    const tr=(zh,en)=>english()?en:zh;
    const label=value=>translated(value,english());
    const make=(tag,cls)=>{
        const node=doc.createElement(tag);
        if(cls)node.className=cls;
        return node;
    };
    const button=(action,cls)=>{
        const node=make('button',cls);node.type='button';node.dataset.taskWizardAction=action;return node;
    };
    const number=++mountCount,panel=make('section','it-wizard'),header=make('div','it-header');
    const intro=make('p','it-intro'),status=make('p','it-status'),trigger=button('open');
    const body=make('div','it-body'),fields=make('div','it-fields'),systemLabel=make('label'),taskLabel=make('label');
    const systemCaption=make('span'),taskCaption=make('span'),systemSelect=make('select'),taskSelect=make('select');
    const systemNote=make('p','it-note'),description=make('p','it-note'),changes=make('ul','it-changes');
    const actions=make('div','it-actions'),cancel=button('cancel'),apply=button('apply','it-apply');
    panel.dataset.inputTaskWizard=engines.includes(engine)?engine:'input';
    panel.dataset.rdtVerbatim='';
    body.id='it-body-'+number;trigger.setAttribute('aria-controls',body.id);
    body.hidden=true;trigger.setAttribute('aria-expanded','false');status.setAttribute('role','status');
    systemSelect.dataset.taskWizardField='system';taskSelect.dataset.taskWizardField='task';
    systemNote.id='it-system-note-'+number;systemSelect.setAttribute('aria-describedby',systemNote.id);
    description.id='it-task-note-'+number;taskSelect.setAttribute('aria-describedby',description.id);
    systemLabel.append(systemCaption,systemSelect);taskLabel.append(taskCaption,taskSelect);
    win.rdtReading?.bind(trigger,()=>tr('按周期性筛选兼容任务。确认后才切换，不更改结构。','Filter tasks by periodicity. Switch only after confirmation. The structure stays unchanged.'));
    header.append(trigger,intro);fields.append(systemLabel,taskLabel);actions.append(cancel,apply);
    body.append(fields,systemNote,description,changes,actions);panel.append(header,body,status);
    let closed=false,opened=false,assumedSystem='unknown',selection='',readFailed=false,last=null,shownPlan=null,feedback='';
    function set(node,message){if(node.textContent!==message)node.textContent=message;}
    function get(){
        try{
            const source=read();
            readFailed=!source||typeof source!=='object';
            return source||{};
        }catch{
            readFailed=true;
            return {};
        }
    }
    function systemName(id){
        return ({
            '0d':tr('0D · 孤立体系','0D · isolated system'),
            slab:tr('薄膜 · 两轴周期','Slab · two periodic axes'),
            '3d':tr('3D · 三轴周期','3D · three periodic axes'),
            unknown:tr('未知或不受支持','Unknown or unsupported')
        })[id];
    }
    function opt(value,caption){const node=make('option');node.value=value;node.textContent=caption;return node;}
    function repopulate(select,options,value){
        const same=select.options.length===options.length&&options.every(([id,title],i)=>
            select.options[i].value===id&&select.options[i].textContent===title);
        if(!same)select.replaceChildren(...options.map(([id,title])=>opt(id,title)));
        select.value=value;
    }
    function render(){
        if(closed)return;
        const source=get(),data=normalize(source),known=data.system!=='unknown';
        const next={system:data.system,current:data.current,scope:data.scope};
        if(last&&(!Object.is(last.scope,next.scope)||last.system!==next.system||last.current!==next.current)){
            assumedSystem='unknown';selection='';feedback='';
        }
        last=next;
        const recommendation=previewInputTaskRecommendation(source,{assumedSystem,selection});
        shownPlan=recommendation.changes.length?{...next,systemChoice:recommendation.system,taskId:selection,
            key:recommendation.changes[0].key,value:recommendation.changes[0].value}:null;
        set(trigger,tr('任务建议','Suggested tasks'));
        intro.hidden=Boolean(win.rdtReading)&&!opened;
        panel.classList.toggle('it-compact',intro.hidden);
        set(intro,tr('先比较将更改的计算任务，再选择是否应用。','Compare the calculation task before applying it.'));
        trigger.setAttribute('aria-expanded',String(opened));body.hidden=!opened;
        set(systemCaption,tr('体系与周期性','System and periodicity'));
        set(taskCaption,tr('兼容任务','Compatible task'));
        set(cancel,tr('取消','Cancel'));set(apply,tr('应用到表单','Apply to form'));
        const systemOptions=known?[[data.system,systemName(data.system)]]:systems.map(id=>[id,systemName(id)]);
        repopulate(systemSelect,systemOptions,known?data.system:assumedSystem);
        systemSelect.disabled=known;set(systemNote,known?
            tr('根据当前结构明确标注的周期性识别。此向导不会改动结构或周期轴。',
                'From explicit periodicity in the current structure. The wizard does not change the structure or axes.'):
            tr('未确认周期性。手动选择仅用于筛选推荐，不改变或验证结构、晶胞和周期轴。',
                'Periodicity is not confirmed. A manual choice filters recommendations; it does not change or validate the structure, cell, or axes.'));
        const choices=recommendation.options.map(item=>[item.id,label(item.label)]);
        repopulate(taskSelect,[['',tr('请选择任务','Choose a task')],...choices],recommendation.item?selection:'');
        taskSelect.disabled=readFailed||!choices.length;
        if(!choices.length)set(description,tr('没有适用于当前体系的安全任务建议。可继续使用原编辑器。',
            'No safe task recommendations for this system. The existing editor remains available.'));
        else if(!recommendation.item)set(description,tr('选择任务后，这里会显示它与当前设置的差别。',
            'Choose a task to see how it differs from the current settings.'));
        else if(!data.current)set(description,tr('无法确认原任务。请先在原编辑器查看当前设置。',
            'The current task could not be confirmed. Check the settings in the original editor first.'));
        else if(!recommendation.changes.length)set(description,tr('该任务已经是当前设置，没有可应用的更改。',
            'This task is already selected. There are no changes to apply.'));
        else set(description,label(recommendation.item.description)||tr(
            '只替换显示的任务字段；高级设置仍由原编辑器控制。',
            'Only the task shown here will change. The original editor still controls advanced settings.'));
        const items=recommendation.changes.map(change=>{
            const row=make('li');row.dataset.taskWizardChange='';
            const name=make('strong'),old=make('span','it-before'),arrow=make('span'),nextValue=make('strong','it-after');
            set(name,label(change.label)+': ');set(old,label(change.beforeLabel));set(arrow,' → ');
            set(nextValue,label(change.afterLabel));row.append(name,old,arrow,nextValue);return row;
        });
        changes.hidden=!items.length;changes.replaceChildren(...items);
        apply.disabled=!opened||readFailed||!shownPlan||typeof onApply!=='function';
        const notes={
            applied:tr('已应用所选任务。请在原编辑器继续检查输入。','Task applied. Review the input in the original editor.'),
            refused:tr('未应用任务。请检查原编辑器中的当前设置。','Task not applied. Check the current settings in the original editor.'),
            stale:tr('当前来源或设置已变化；请重新选择任务。','The source or settings changed. Choose a task again.')
        };
        set(status,notes[feedback]||'');status.hidden=!feedback;
    }
    function close(focus){
        opened=false;selection='';assumedSystem='unknown';render();
        if(focus)trigger.focus();
    }
    trigger.addEventListener('click',()=>{
        feedback='';
        if(opened){close(true);return;}
        opened=true;selection='';assumedSystem='unknown';render();
        if(!systemSelect.disabled)systemSelect.focus();
        else if(!taskSelect.disabled)taskSelect.focus();
        else cancel.focus();
    });
    cancel.addEventListener('click',()=>{feedback='';close(true);});
    body.addEventListener('keydown',event=>{
        if(event.key==='Escape'&&opened){event.preventDefault();event.stopPropagation();feedback='';close(true);}
    });
    systemSelect.addEventListener('change',()=>{
        if(!opened)return;
        assumedSystem=systems.includes(systemSelect.value)?systemSelect.value:'unknown';
        selection='';feedback='';render();
    });
    taskSelect.addEventListener('change',()=>{
        if(!opened)return;
        selection=taskSelect.value;feedback='';render();
    });
    apply.addEventListener('click',()=>{
        if(!opened||!shownPlan||typeof onApply!=='function')return;
        const was=shownPlan;
        render();
        const checked=shownPlan;
        if(!checked||!Object.is(checked.scope,was.scope)||
            ['system','current','systemChoice','taskId','key','value'].some(key=>checked[key]!==was[key])){
            feedback='stale';render();
            // The old Apply control is now disabled; keep keyboard focus in the open panel.
            (taskSelect.disabled?cancel:taskSelect).focus();return;
        }
        const patch=Object.freeze([{key:'task',value:checked.value}].map(Object.freeze));
        const meta=Object.freeze({system:checked.systemChoice,taskId:checked.taskId});
        let success=false;
        try{
            const result=onApply(patch,meta);
            success=result!==false&&(!result||typeof result.then!=='function')&&
                normalize(get()).current===checked.value;
        }catch{/* The original editor owns validation and any error messages. */}
        if(success){close(true);feedback='applied';render();}
        else{feedback='refused';render();if(apply.disabled)(taskSelect.disabled?cancel:taskSelect).focus();}
    });
    function dispose(){
        if(closed)return;
        closed=true;last=null;shownPlan=null;panel.remove();
        win.removeEventListener('rdt-language-change',render,true);
        signal?.removeEventListener('abort',dispose);
    }
    if(signal?.aborted){dispose();return {element:panel,refresh:render,dispose};}
    parent.append(panel);render();
    win.addEventListener('rdt-language-change',render,true);
    signal?.addEventListener('abort',dispose,{once:true});
    return {element:panel,refresh:render,dispose};
}
