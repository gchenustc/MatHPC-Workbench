// WB10 portable recipes are deliberately not engine inputs, snapshots, or ZIPs.
// Only these fixed scalar fields can cross the file boundary. No engine setup,
// paths, structure, run IDs, storage, caching, or network are accepted here.
const format='mathpc-input-recipe',schema=1,limit=12288;
const envelope=['format','schema','engine','target','values'];
const vaspTargets=new Set(['5.4.4','6.0.0','6.2.0','6.3.0','6.4.0','6.4.1','6.4.3','6.5.0','6.6.0']);
const numberString=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const fields={
    cp2k:{
        epsScf:{label:['SCF 收敛阈值（EPS_SCF）','SCF convergence threshold (EPS_SCF)'],range:[1e-14,.1]},
        maxScf:{label:['每个 SCF 循环的步数上限（MAX_SCF）','Step limit per SCF loop (MAX_SCF)'],range:[1,10000],integer:true}
    },
    vasp:{
        ediff:{label:['电子收敛阈值（EDIFF，eV）','Electronic convergence threshold (EDIFF, eV)'],range:[Number.MIN_VALUE,1]},
        nelm:{label:['电子步上限（NELM）','Electronic step limit (NELM)'],range:[1,10000000],integer:true}
    },
    lammps:{
        thermo:{label:['热力学日志间隔（步）','Thermodynamic log interval (steps)'],range:[1,2147483647],integer:true},
        thermoCell:{label:['热力学日志加入盒尺寸','Include cell dimensions in the thermodynamic log']},
        thermoPressureTensor:{label:['热力学日志加入压力张量','Include pressure tensor in the thermodynamic log']}
    }
};
const own=(data,key)=>data&&typeof data==='object'?Object.getOwnPropertyDescriptor(data,key)?.value:undefined;
const known=(object,key)=>!!object&&Object.hasOwn(object,key);
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const safeKeys=/^[a-z][a-z0-9_-]{0,35}$/i;
const sensitive=/pass|secret|token|key|path|user|cred|home|login|host|file|root|structure/i;
const safeField=(key,index)=>safeKeys.test(key)&&!sensitive.test(key)?key:'#'+(index+1);
function targetName(engine,value){
    if(typeof value!=='string'||value.length>32)return '';
    if(engine==='cp2k')return value==='9.1'?value:'';
    if(engine==='vasp')return vaspTargets.has(value)?value:'';
    if(engine==='lammps'){
        const match=/^22Jul2025(?:[ -](?:update[ -]?|u)([1-4]))?$/i.exec(value.trim());
        return match?'22Jul2025'+(match[1]?' Update '+match[1]:''):'';
    }
    return '';
}
function scalar(spec,source,editor){
    if(!spec.range)return typeof source==='boolean'?source:undefined;
    const string=editor&&typeof source==='string'&&source.length<=48&&numberString.test(source.trim());
    const value=string?Number(source):source;
    if(typeof value!=='number'||!Number.isFinite(value)||value<spec.range[0]||value>spec.range[1]||
        (spec.integer&&!Number.isSafeInteger(value)))return undefined;
    return value;
}

/** Serialize known, currently valid settings only. Never read unlisted keys or getters. */
export function serializeInputParameterRecipe({engine,target,values}={}){
    if(!known(fields,engine))return null;
    const normalizedTarget=targetName(engine,target);
    if(!normalizedTarget||!record(values))return null;
    const allowed={};
    for(const [key,spec] of Object.entries(fields[engine])){
        const value=scalar(spec,own(values,key),true);
        if(value!==undefined)allowed[key]=value;
    }
    if(!Object.keys(allowed).length)return null;
    return JSON.stringify({format,schema,engine,target:normalizedTarget,values:allowed},null,2)+'\n';
}

// JSON.parse validates grammar. This second, bounded scan detects duplicate
// object names before reading any parsed data, including escaped names.
function duplicateKeys(source){
    const token=/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/gs;
    const duplicates=[],stack=[];
    let item;
    while((item=token.exec(source))){
        const value=item[0],context=stack.at(-1);
        if(value==='{'){
            stack.push({object:true,keys:new Set(),nextKey:true});
        }else if(value==='[')stack.push({object:false});
        else if(value==='}'||value===']')stack.pop();
        else if(value===','&&context?.object)context.nextKey=true;
        else if(context?.object&&context.nextKey&&value.startsWith('"')){
            const key=JSON.parse(value);
            if(context.keys.has(key))duplicates.push(key);
            context.keys.add(key);context.nextKey=false;
        }
    }
    return duplicates;
}

export function inspectInputParameterRecipe(source,{engine,target,values}={}){
    let issues=[];
    const result={issues,sourceTarget:'',target:targetName(engine,target),changes:[]};
    const fail=(code,field)=>{issues.push(field?{code,field}:{code});return result;};
    if(typeof source!=='string'||source.length>limit||new TextEncoder().encode(source).length>limit)return fail('size');
    let raw;
    try{raw=JSON.parse(source);}catch{return fail('json');}
    if(!record(raw))return fail('json');
    duplicateKeys(source).forEach((key,i)=>fail('duplicate',safeField(key,i)));
    if(issues.length)return result;
    Object.keys(raw).forEach((key,i)=>{if(!envelope.includes(key))fail('unknown',safeField(key,i));});
    if(raw.format!==format)fail('format');
    if(raw.schema!==schema)fail('schema');
    if(!known(fields,engine)||raw.engine!==engine)fail('engine');
    if(!record(raw.values))fail('values');
    if(issues.length)return result;
    result.sourceTarget=targetName(engine,raw.target);
    if(!result.sourceTarget||!result.target)fail('target');
    else if(result.sourceTarget!==result.target&&engine!=='vasp')fail('mismatch');
    const entries=Object.entries(raw.values);
    if(!entries.length)fail('values');
    const current=record(values)?values:{};
    entries.forEach(([key,sourceValue],i)=>{
        if(!known(fields[engine],key)){fail('unknown',safeField(key,i));return;}
        const spec=fields[engine][key],value=scalar(spec,sourceValue,false),before=scalar(spec,own(current,key),true);
        if(value===undefined){fail('invalid',key);return;}
        if(before===undefined){fail('unavailable',key);return;}
        if(before!==value)result.changes.push({key,before,value,label:spec.label});
    });
    if(issues.length)result.changes=[];
    return result;
}

// Migration is an additional read-only view over the strict v1 decoder.
// Untrusted fields never reach the editor, download or a descriptive label.
export function previewInputRecipeMigration(source,{engine,target,values}={}){
    const baseline=inspectInputParameterRecipe(source,{engine,target,values});
    const fatal=new Set(['size','json','duplicate','format','schema','engine','target','values']);
    const model={...baseline,fields:[],blocked:baseline.issues.some(issue=>fatal.has(issue.code)),choices:[]};
    if(model.blocked)return model;
    const raw=JSON.parse(source);
    // Strictly reject malformed envelopes rather than interpreting metadata.
    if(Object.keys(raw).some(k=>!envelope.includes(k))){model.blocked=true;return model;}
    const cross=baseline.sourceTarget!==baseline.target;
    if((!cross && baseline.issues.length)||Object.keys(raw.values).some(k=>!known(fields[engine],k)&&
        (!safeKeys.test(k)||sensitive.test(k))))model.blocked=true;
    for(const [index,[key,rawValue]] of Object.entries(raw.values).entries()){
        if(!known(fields[engine],key)){
            model.fields.push({key:safeField(key,index),state:'unsupported',reason:'unknown'});continue;
        }
        const spec=fields[engine][key],value=scalar(spec,rawValue,false),before=scalar(spec,own(values,key),true);
        if(value===undefined||before===undefined){
            model.fields.push({key,label:spec.label,value,before,state:'unsupported',reason:value===undefined?'invalid':'unavailable'});
            continue;
        }
        if(cross&&engine!=='vasp'){
            model.fields.push({key,label:spec.label,value,before,state:'confirm',reason:'mismatch'});continue;
        }
        const row={key,label:spec.label,value,before,state:'keep',reason:cross?'shared':'same',changed:value!==before};
        model.fields.push(row);
        if(row.changed)model.choices.push(row);
    }
    return model;
}

let mountCount=0;
export function mountInputParameterRecipe({parent,engine,english,signal,read,onApply}){
    const doc=parent.ownerDocument,win=doc.defaultView;
    english??=()=>String(win.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en');
    const tr=(zh,en)=>english()?en:zh;
    const make=(tag,cls)=>{const node=doc.createElement(tag);if(cls)node.className=cls;return node;};
    const button=action=>{const node=make('button');node.dataset.recipeAction=action;node.type='button';return node;};
    const panel=make('section','it-wizard ipr-recipe'),header=make('div','it-header'),body=make('div','it-body');
    const heading=make('h3'),intro=make('p','it-intro'),resultStatus=make('p','it-status'),open=button('open'),save=button('export');
    const chooser=make('input','ipr-file'),caption=make('p','it-note'),changes=make('ul','it-changes'),issues=make('ul','ipr-issues');
    const actions=make('div','it-actions'),cancel=button('cancel'),apply=button('apply');
    panel.dataset.inputParameterRecipe=known(fields,engine)?engine:'input';
    panel.dataset.rdtVerbatim='';
    resultStatus.setAttribute('role','status');apply.className='it-apply';
    chooser.type='file';chooser.accept='.json,application/json';chooser.dataset.recipeFile='';chooser.tabIndex=-1;
    chooser.hidden=true;caption.setAttribute('aria-live','polite');
    const number=++mountCount;heading.id='ipr-title-'+number;panel.setAttribute('aria-labelledby',heading.id);
    header.append(save,open);actions.append(cancel,apply);body.append(caption,issues,changes,actions);
    panel.append(heading,intro,header,chooser,body,resultStatus);
    let alive=true,visible=false,source=null,loadedFor=null,loadToken=0,loadProblem='',feedback='',shown=null;
    let last=null;
    const pickedFields=new Map();
    const objectUrls=new Set();
    function set(node,str){if(node.textContent!==str)node.textContent=str;}
    function get(){try{return read()||{};}catch{return {};}}
    function ticket(editor){
        return {scope:own(editor,'scope'),target:targetName(engine,own(editor,'target'))};
    }
    function same(a,b){return !!a&&!!b&&Object.is(a.scope,b.scope)&&a.target===b.target;}
    function literal(value){
        return typeof value==='boolean'?value?tr('开启','On'):tr('关闭','Off'):String(value);
    }
    function issueMessage({code,field}){
        const messages={
            size:tr('配方文件超出 12 KiB，或不可用。','The recipe exceeds 12 KiB or is unavailable.'),
            json:tr('不是有效的 JSON 配方对象。','Not a valid JSON recipe object.'),
            duplicate:tr('有重复字段，未接受此配方。','Duplicate key; recipe rejected.'),
            unknown:tr('不允许的字段，未接受此配方。','Field is not allowed; recipe rejected.'),
            format:tr('不是 MatHPC 参数配方（不能使用计算输入包或 A/B 快照）。',
                'Not a MatHPC parameter recipe (input packages and A/B snapshots are not accepted).'),
            schema:tr('未知配方格式版本。','Unsupported recipe schema version.'),
            engine:tr('配方和当前生成器不是同一引擎。','The recipe does not belong to this engine.'),
            target:tr('配方或当前目标版本未纳入兼容范围。','The recipe or current target release is outside the supported set.'),
            mismatch:tr('此引擎要求配方与当前目标为同一明确版本。','This engine requires an exact matching target release.'),
            values:tr('配方没有可用的参数。','The recipe contains no usable parameters.'),
            invalid:tr('数值、类型或范围不受支持。','Unsupported value, type, or range.'),
            unavailable:tr('当前表单不能安全应用该字段。','This field cannot be safely applied to the current form.'),
            read:tr('无法读取您选择的文件。','Could not read the file you selected.')
        };
        return (field?field+': ':'')+messages[code];
    }
    function stateEquals(a,b){
        return !!a&&!!b&&a.sourceTarget===b.sourceTarget&&a.target===b.target&&a.blocked===b.blocked&&JSON.stringify(a.fields)===JSON.stringify(b.fields);
    }
    function clear(){
        loadToken++;visible=false;source=null;shown=null;loadedFor=null;loadProblem='';chooser.value='';pickedFields.clear();
    }
    function render(){
        if(!alive)return;
        const editor=get(),current=ticket(editor);
        if(visible&&loadedFor&&!same(current,loadedFor)){clear();feedback='stale';}
        last=current;
        const model=source===null?null:previewInputRecipeMigration(source,{engine,target:current.target,values:own(editor,'values')});
        shown=model;
        set(heading,tr('可移植参数配方','Portable parameter recipe'));
        set(intro,tr('仅保存少量兼容参数，不包含结构、势文件、路径或账户信息。',
            'Save a small set of compatible parameters, without structure, potentials, paths or account information.'));
        set(save,tr('导出配方 JSON','Export recipe JSON'));set(open,tr('选择配方 JSON…','Choose recipe JSON…'));
        set(cancel,tr('取消','Cancel'));set(apply,tr('应用到表单','Apply to form'));
        save.disabled=!serializeInputParameterRecipe({engine,target:current.target,values:own(editor,'values')});
        const selected=()=>model?.choices.filter(row=>pickedFields.get(row.key)!==false)??[];
        const enable=()=>{apply.disabled=!visible||!selected().length||model.blocked||typeof onApply!=='function';};
        body.hidden=!visible;enable();
        const messages=loadProblem?[{code:loadProblem}]:model?.issues||[];
        issues.replaceChildren(...messages.map(item=>{
            const row=make('li');row.dataset.recipeIssue=item.code;set(row,issueMessage(item));return row;
        }));
        issues.hidden=!messages.length;
        changes.replaceChildren(...(model?.fields||[]).map(change=>{
            const row=make('li'),name=make('strong'),before=make('span','it-before'),after=make('strong','it-after');
            row.dataset.recipeFieldStatus=change.state;
            if(change.changed)row.dataset.recipeChange=change.key;
            const label=change.label?.[english()?1:0]||change.key;
            set(name,label+': ');set(before,change.before===undefined?'—':literal(change.before));
            set(after,change.value===undefined?'—':literal(change.value));
            if(change.changed&&!model.blocked){
                const pick=make('input');pick.type='checkbox';pick.checked=pickedFields.get(change.key)!==false;
                pick.setAttribute('aria-label',tr('应用 ','Apply ')+label);
                pick.onchange=()=>{pickedFields.set(change.key,pick.checked);enable();};row.append(pick);
            }
            const stateLabel=change.state==='keep'?tr('可保留','Supported'):
                change.state==='confirm'?tr('需确认版本；此处不应用','Confirm target version; not applied here'):
                tr('不支持／当前不可用','Unsupported or unavailable');
            row.append(name,before,' → ',after,' · '+stateLabel);return row;
        }));
        changes.hidden=!model?.fields.length;
        const summary=!visible?'':!model&&!loadProblem?tr('正在本地读取您选择的配方…','Reading the recipe you selected locally…'):
            model.blocked?tr('配方未应用。请修正以下问题或选择其他文件。','Recipe not applied. Correct the issues or select another file.'):
            model.sourceTarget!==model.target?model.sourceTarget+' → '+model.target+' · '+
                tr('仅显示这两个目标共同支持的参数；不会改变当前版本。','Only shared parameters are shown; the active version will not change.'):
            model.choices.length?tr('查看更改。选择应用前，原表单不变。','Review the changes. The current form stays unchanged until you apply.'):
            tr('配方与当前表单相同，没有可应用的变化。','The recipe matches the current form. There are no changes to apply.');
        set(caption,summary);
        const notes={
            applied:tr('已应用配方参数，请复核当前计算设置。','Recipe parameters applied. Review the current calculation settings.'),
            refused:tr('原编辑器未接受配方。请检查其当前校验提示。','The original editor did not accept this recipe. Check its validation notes.'),
            stale:tr('来源、目标版本或原值已变化；请重新选择配方。','The source, release, or original values changed. Select the recipe again.'),
            exported:tr('已请求保存本地配方。','Local recipe download requested.'),
            exportFailed:tr('浏览器未能请求保存配方。','The browser could not request the recipe download.')
        };
        set(resultStatus,notes[feedback]||'');resultStatus.hidden=!feedback;
    }
    save.addEventListener('click',()=>{
        if(!alive)return;
        const editor=get(),json=serializeInputParameterRecipe({engine,target:own(editor,'target'),values:own(editor,'values')});
        if(!json)return;
        try{
            const href=win.URL.createObjectURL(new win.Blob([json],{type:'application/json;charset=utf-8'}));
            objectUrls.add(href);
            const node=make('a');node.href=href;node.download='matHPC-'+engine+'-recipe-v1.json';
            node.hidden=true;panel.append(node);
            try{node.click();}finally{node.remove();win.setTimeout(()=>{win.URL.revokeObjectURL(href);objectUrls.delete(href);},2000);}
            feedback='exported';
        }catch{feedback='exportFailed';}
        render();
    });
    open.addEventListener('click',()=>{chooser.value='';chooser.click();});
    chooser.addEventListener('change',async()=>{
        // One trusted input selection, no drag-and-drop, paths or hidden file source.
        const file=chooser.files?.[0];
        if(!file||!alive)return;
        clear();visible=true;feedback='';loadedFor=ticket(get());
        const token=++loadToken;
        if(file.size>limit){loadProblem='size';render();cancel.focus();return;}
        render();
        try{
            const value=await file.text();
            if(alive&&token===loadToken)source=value;
        }catch{if(alive&&token===loadToken)loadProblem='read';}
        if(alive&&token===loadToken){render();if(visible)cancel.focus();}
    });
    function hide(focus){
        clear();render();
        if(focus)open.focus();
    }
    cancel.addEventListener('click',()=>{feedback='';hide(true);});
    body.addEventListener('keydown',event=>{
        if(event.key==='Escape'&&visible){event.preventDefault();event.stopPropagation();feedback='';hide(true);}
    });
    apply.addEventListener('click',()=>{
        if(!visible||shown?.blocked||!shown?.choices.length||typeof onApply!=='function')return;
        const before=shown,was=last;
        render();
        if(!same(was,last)||!stateEquals(before,shown)){
            feedback='stale';hide(true);return;
        }
        const chosen=shown.choices.filter(row=>pickedFields.get(row.key)!==false);
        if(!chosen.length)return;
        const patch=Object.freeze(Object.fromEntries(chosen.map(({key,value})=>[key,value])));
        const metadata=Object.freeze({sourceTarget:shown.sourceTarget,target:shown.target});
        let passed=false;
        try{
            const didApply=onApply(patch,metadata),current=own(get(),'values');
            passed=didApply===true&&Object.entries(patch).every(([key,value])=>scalar(fields[engine][key],own(current,key),true)===value);
        }catch{/* Host validation messages stay in the original editor. */}
        if(passed){feedback='applied';hide(true);}
        else{feedback='refused';render();if(apply.disabled)cancel.focus();}
    });
    function dispose(){
        if(!alive)return;
        clear();alive=false;panel.remove();
        for(const url of objectUrls)win.URL.revokeObjectURL(url);
        objectUrls.clear();win.removeEventListener('rdt-language-change',render,true);
        signal?.removeEventListener('abort',dispose);
    }
    if(signal?.aborted){dispose();return {element:panel,refresh:render,dispose};}
    parent.append(panel);render();
    win.addEventListener('rdt-language-change',render,true);
    signal?.addEventListener('abort',dispose,{once:true});
    return {element:panel,refresh:render,dispose};
}
