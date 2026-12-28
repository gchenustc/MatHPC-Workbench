import {outputBudget} from './input-output-budget.mjs';
import {estimateInputOutput} from './input-output-estimate.mjs';
import {bindCompatibilityTip} from './input-guide.mjs';

// Keep decisions local to a single editor. Locks protect the literal number,
// never a path, a file, a potential, or a calculation engine's capabilities.
export function parameterPolicy({scope=()=>'',initial=()=>false}={}) {
    const values=new Map(),locks=new Map();
    const id=key=>JSON.stringify([key,scope(key)]);
    function observe(key,value,kind){
        const ref=id(key),before=values.get(ref);
        const locked=locks.has(ref);
        value=String(value??'');
        if(locked)return {...before,locked,value:locks.get(ref)};
        if(!before||kind||before.value!==value)values.set(ref,{value,kind:kind||(!before&&initial(key)?'import':'default')});
        return {...values.get(ref),locked};
    }
    function lock(key,value,enabled=true){
        const ref=id(key);
        if(!enabled){locks.delete(ref);return;}
        if(!String(value??'').trim()||!Number.isFinite(Number(value)))throw RangeError('invalid value');
        const seen=observe(key,value);
        locks.set(ref,seen.value);
    }
    return {observe,lock,locked:key=>locks.has(id(key)),canApply:changes=>Object.entries(changes)
        .every(([key,value])=>!locks.has(id(key))||String(value)===locks.get(id(key))||
          typeof value==='number'&&Number(locks.get(id(key)))===value)};
}

const sources={
    default:['模板','Preset'],import:['带入','Imported'],manual:['手填','Edited'],recipe:['参数文件','Recipe'],
    grid:['基组建议','Basis advice'],pot:['势文件建议','POTCAR advice'],damping:['步长建议','Time-step advice']
};
const sourceHelp={
    default:['当前任务或单位制的起点，仍需做收敛测试。','Starting value for this task or unit style. Check convergence.'],
    import:['由当前输入或上一步设置带入。','Taken from the current input or preceding step.'],
    manual:['你在这个窗口中填写的值。','You entered this value in this window.'],
    recipe:['由所选参数文件应用。','Applied from the selected settings file.'],
    grid:['按已识别的基组给出的试算起点。','Trial value based on the recognized basis sets.'],
    pot:['来自已核对的最大 ENMAX。变胞优化用 1.3 倍。','From the checked maximum ENMAX, scaled by 1.3 for cell relaxation.'],
    damping:['采用当前步长的 100 倍（温浴）或 1000 倍（压浴）。','100 time steps for the thermostat or 1,000 for the barostat.']
};

export function mountParameterPolicy({parent,engine,english,signal,controls,fields,scope,initial,visible=()=>true}){
    const doc=parent.ownerDocument,tr=(zh,en)=>english()?en:zh;
    const el=(tag,cls='')=>{const n=doc.createElement(tag);n.className=cls;return n;};
    const ledger=parameterPolicy({scope,initial});
    const panel=el('details','ip-policy'),summary=el('summary'),list=el('div','ip-fields'),hint=el('p'),note=el('small');
    panel.dataset.parameterPolicy=engine;
    panel.dataset.rdtVerbatim='';
    note.setAttribute('role','status');
    const {volume,breakdown,show}=outputBudget(doc,tr);
    panel.append(summary,breakdown,hint,list,note);
    parent.append(panel);
    const rows=new Map();
    for(const [key,title] of Object.entries(fields)){
        const input=controls[key]?.node??controls[key];
        if(!input||input.type!=='number')throw Error('Unknown numeric setting '+key);
        const row=el('div','ip-field'),name=el('span'),value=el('strong'),source=el('span','ip-origin'),label=el('label');
        const check=el('input'),caption=el('span');
        check.type='checkbox';
        check.dataset.parameterLock=key;
        source.dataset.parameterSource=key;
        bindCompatibilityTip(source,()=>tr(...sourceHelp[source.dataset.origin]),{signal});
        label.append(check,caption);row.append(name,value,source,label);list.append(row);
        rows.set(key,{row,input,name,value,source,check,caption,title});
        check.addEventListener('change',()=>{
            if(check.checked&&(!input.value||!input.validity.valid||!Number.isFinite(input.valueAsNumber))){
                check.checked=false;return;
            }
            ledger.lock(key,input.value,check.checked);
            note.textContent='';refresh();
        },{signal});
        input.addEventListener('input',event=>{
            if(ledger.locked(key)){
                input.value=ledger.observe(key,input.value).value;
                event.stopImmediatePropagation();
                return;
            }
            note.textContent='';
            ledger.observe(key,input.value,'manual');
        },{capture:true,signal});
        input.addEventListener('click',()=>{
            if(!ledger.locked(key))return;
            panel.open=true;
            check.focus();
            check.scrollIntoView({block:'nearest'});
        },{signal});
    }
    let estimate=null;
    function budget(project,atoms,options){
        estimate=estimateInputOutput(engine,project,atoms,options);
        refresh();
    }
    function refresh(){
        let manual=0,locked=0,shown=0;
        for(const [key,{row,input,name,value,source,check,caption,title}] of rows){
            const record=ledger.observe(key,input.value);
            input.readOnly=record.locked;
            input.toggleAttribute('data-parameter-locked',record.locked);
            row.hidden=!visible(key);
            if(row.hidden)continue;
            shown++;if(record.locked)locked++;
            if(record.kind==='manual')manual++;
            const text=typeof title==='function'?title():title;
            name.textContent=Array.isArray(text)?tr(...text):text;
            value.textContent=record.value||'—';
            source.textContent=tr(...sources[record.kind]);
            source.dataset.origin=record.kind;
            source.setAttribute('aria-label',source.textContent+' · '+tr(...sourceHelp[record.kind]));
            caption.textContent=record.locked?tr('已锁','Locked'):tr('锁定','Lock');
            check.checked=record.locked;
            check.disabled=!record.locked&&(!input.value||!input.validity.valid||!Number.isFinite(input.valueAsNumber));
            check.setAttribute('aria-label',tr('锁定','Lock')+' '+name.textContent);
        }
        panel.hidden=!shown&&!estimate;
        hint.hidden=list.hidden=!shown;
        summary.textContent=(shown?tr('参数来源','Parameter sources'):'')+(manual?' · '+manual+tr(' 处手填',' edited'):'')+(locked?' · '+locked+tr(' 处锁定',' locked'):'');
        summary.append(volume);
        show(estimate,engine);
        hint.textContent=tr('仅统计下列数值。锁定后，重置与建议会跳过该值。点击锁定的输入框可返回这里解锁。','Counts cover the numbers below. Locks last for this window. Resets and suggestions skip locked values. Select a locked field to unlock here.')+
            (engine==='lammps'?tr(' 不同单位制的有量纲值分别锁定。',' Dimensional locks are separate for each unit style.'):'');
    }
    function lockedNotice(){
        note.textContent=tr('已保留锁定值。要替换它，请先解除锁定。','Locked settings kept. Unlock before replacing them.');
    }
    function guard(changes){
        if(ledger.canApply(changes))return true;
        panel.open=true;
        lockedNotice();
        return false;
    }
    function mark(key,value,kind){
        if(rows.has(key))ledger.observe(key,value,kind);
    }
    function write(key,value,kind){
        if(ledger.locked(key)){
            guard({[key]:value});
            return false;
        }
        mark(key,value,kind);
        return true;
    }
    function origins(){
        return Object.fromEntries(Array.from(rows,([key,{input}])=>[key,ledger.observe(key,input.value).kind]));
    }
    // This panel opts out of machine translation so imported labels keep
    // their spelling. Relabel the existing controls without rerunning a job.
    doc.defaultView.addEventListener('rdt-language-change',()=>{
        refresh();
        if(note.textContent)lockedNotice();
    },{signal});
    refresh();
    return {panel,refresh,budget,guard,mark,write,origins,locked:ledger.locked};
}
