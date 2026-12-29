import {researchUI} from './research-ui.mjs';
import {errorColumn,errorStyle,replicateMean,meanSources,meanName} from './plot-uncertainty.mjs';
import {uniqueMeanName} from './plot-overlays.mjs';
import {plotPalette} from './publication-plot.mjs';

export function uncertaintyTools(doc,block,{curves,refresh,describe,notes}){
    const {el,ref,win,tr,row,btn,input,select,field}=researchUI(doc);
    const box=block(tr('误差棒与重复样本','Error bars and replicates'),'errors');
    const target=select('error-target',[]);
    const axis=select('error-axis',[['y','Y'],['x','X']]);
    const method=select('error-kind',[
        ['keep',tr('保留当前误差值','Keep saved values')],
        ['symmetric',tr('对称误差列','Symmetric error column')],
        ['asymmetric',tr('负向和正向误差列','Minus and plus columns')],
        ['bounds',tr('下界与上界列','Lower and upper bounds')],
        ['fixed',tr('固定误差','Constant error')],['relative',tr('相对误差 (%)','Relative error (%)')]
    ]);
    const amount=input('number','error-amount',{min:0,step:'any'});
    const lower=select('error-low',[]),upper=select('error-high',[]);
    const low=field('',lower),high=field('',upper),num=field('',amount);
    const label=input('text','error-meaning',{maxLength:240,placeholder:tr('例如 95% 置信区间','e.g. 95% confidence interval')});
    const interval=input('number','error-stride',{min:1,max:1000000,step:1,value:1});
    const caps=input('number','error-cap',{min:0,max:40,step:'any',value:5});
    const brief=ref(el('p','rs-error-info'),'error-info');
    const origin=ref(el('div','rs-mean-info'),'mean-origin');
    const grid=(...items)=>{const box=el('div','rs-plot-grid');box.append(...items);return box;};
    const apply=btn(tr('应用误差棒','Apply bars'),'error-apply',commit,'primary');
    const remove=btn(tr('清除此方向','Clear axis'),'error-clear',clear,'plain');
    box.append(field(tr('目标曲线','Target series'),target),
        grid(field(tr('方向','Axis'),axis),field(tr('输入方式','Values'),method)),
        low,high,num,field(tr('误差含义（写入图包）','Meaning for the package'),label),
        grid(field(tr('每 N 点绘制一次','Every N points'),interval),field(tr('端帽半宽 (px)','Cap half-width (px)'),caps)),
        el('p','rs-sub',tr('距离非负，界限用实际坐标。X 逐行对齐，缺值跳过。未标单位请自行核对。间隔和端帽适用两个方向。',
            'Use nonnegative lengths or actual bounds. X must match row by row. Missing values are skipped. Check unlabelled units. Stride and cap apply to both axes.')),
        row(apply,remove),brief,origin);
    const replicates=el('details','rs-replicates');
    const spread=select('replicate-kind',[['sd',tr('样本标准差 SD','Sample SD')],['sem',tr('均值标准误 SEM','Standard error (SEM)')]]);
    const picks=el('div','rs-replicate-list');
    const mean=btn(tr('添加均值曲线','Add mean curve'),'replicate-add',combine);
    const picked=ref(el('span','rs-table-current'),'replicate-count');
    const title=el('summary','',tr('从重复样本求均值和误差','Mean and uncertainty from replicates'));
    title.append(picked);
    replicates.append(title,
        el('p','rs-sub',tr('选择同单位的独立样本，仅统计完整行。SD 用 n−1，SEM 为 SD / √n。',
            'Select independent samples in matching units. Complete rows only. SD uses n−1. SEM is SD / √n.')),
        picks,spread,mean);
    box.append(replicates);
    // Indices shift on removal. Names can be duplicated, edited or reused in
    // another table. Keep session-only identities without retaining deleted arrays.
    const identities=new WeakMap(),bindings=new WeakMap(),counts=new WeakMap();
    function identity(c){
        if(!identities.has(c))identities.set(c,Symbol());
        return identities.get(c);
    }
    let active;
    const selected=()=>target.value===''?undefined:curves()[Number(target.value)];
    const source=s=>s.value===''?undefined:curves()[Number(s.value)];
    const set=(s,options,value)=>{
        s.replaceChildren(...options.map(([key,title])=>new win.Option(title,key)));
        if(options.some(([key])=>key===value))s.value=value;
    };
    function selection(){
        const n=picks.querySelectorAll('input:enabled:checked').length;
        picked.textContent=tr('已选 '+n,n+' selected');
        mean.disabled=n<2||curves().length>=64;
        mean.title=curves().length>=64?describe(Error('tooMany')):n<2?describe(Error('replicates')):'';
    }
    picks.onchange=selection;
    function columns(reset=false){
        if(reset)active=undefined;
        const list=curves().map((c,i)=>[String(i),(i+1)+' · '+c.label]);
        const index=curves().findIndex(c=>identity(c)===active);
        const lost=active!=null && index<0;
        const options=lost?[['',tr('重新选择目标曲线','Select a target again')],...list]:list;
        set(target,options,lost?'':String(index<0?curves().findIndex(c=>c.visible!==false):index));
        target.disabled=!list.length;
        const chosen=new Set([...picks.querySelectorAll('input:enabled:checked')].map(n=>identity(n._curve)));
        picks.replaceChildren();
        for(const [value,name] of list){
            const c=curves()[+value],disabled=!!meanSources(c);
            const toggle=input('checkbox','replicate-col',{value,disabled,checked:!disabled&&chosen.has(identity(c))});
            toggle._curve=c;
            const item=field(name,toggle);
            if(disabled){
                item.classList.add('rs-summary-sample');
                item.append(el('strong','',tr('均值','Mean')));
                item.title=describe(Error('replicateSource'));
            }
            picks.append(item);
        }
        selection();
        current();
    }
    function showMean(c){
        const names=c&&meanSources(c);
        const opened=origin.querySelector('details')?.open;
        origin.replaceChildren();origin.hidden=!names;
        if(!names)return;
        if(!counts.has(c.y))counts.set(c.y,c.y.reduce((n,v,i)=>n+Number(Number.isFinite(v)&&Number.isFinite(c.x[i])),0));
        const valid=counts.get(c.y)+' / '+c.y.length;
        const line=el('details','');
        const amount=names.length>=2?'n='+names.length:tr('样本数未知','Unknown sample count');
        line.append(el('summary','',tr('均值来源','Mean sources')+' · '+amount+' · '+tr('有效行 ','Valid rows ')+valid));
        line.open=!!opened;
        const ids=bindings.get(names),items=el('ol','');
        const sources=ids?.map(id=>curves().find(a=>identity(a)===id));
        let hint='';
        if(!sources)hint=tr('图包中的均值快照，未关联当前列。','Saved mean. No link to the current columns.');
        else if(sources.includes(undefined))hint=tr('样本已移除，保留原均值。','Sample removed. The saved mean is unchanged.');
        else if(sources.some((s,i)=>s.label!==names[i]))hint=tr('样本已改名，保留计算时的列名。','Sample renamed. The original names are shown.');
        for(const name of names)items.append(el('li','',name||tr('未命名','Untitled')));
        line.append(items);origin.append(line);
        if(hint)origin.append(el('strong','rs-error-origin',hint));
    }
    function current(){
        const c=selected(),d=c?.errors?.[axis.value];
        if(c)active=identity(c);
        else if(!curves().length)active=undefined;
        apply.disabled=!c;
        const choices=curves().flatMap((item,i)=>item===c?[]:[[String(i),(i+1)+' · '+item.label]]);
        choices.unshift(['',tr('选择数值列','Choose a column')]);
        set(lower,choices,'');set(upper,choices,'');
        const ids=d && bindings.get(d.minus);
        if(ids)for(const [i,s] of [lower,upper].entries()){
            const index=curves().findIndex(t=>t!==c && identity(t)===ids[i]);
            if(index>=0)s.value=String(index);
        }
        const derived=d && ['sd','sem'].includes(d.kind);
        method.querySelector('option[value=keep]').disabled=!d;
        const reloadable=d && !derived && (['fixed','relative'].includes(d.kind) || lower.value && (d.kind==='symmetric'||upper.value));
        method.value=d ? reloadable?d.kind:'keep':'symmetric';
        amount.value=d?.amount??'';label.value=d?.label || '';
        interval.value=c?.errors?.stride??1;caps.value=c?.errors?.cap??5;
        remove.disabled=!d;
        brief.textContent=d?axis.value.toUpperCase()+' · '+(d.label || method.selectedOptions[0].text)+' · '+d.count+
            tr(' 个有效误差值',' finite uncertainties')+(!derived&&d.sources?.length?' · '+d.sources.join(', '):''):
            tr('此方向还没有误差棒。','No bars for this axis yet.');
        if(d?.sources?.length&&!derived){
            let state='';
            if(!ids)state=tr('图包保存的值，未关联本次导入的列。','Saved values. No link to newly imported columns.');
            else if(!reloadable)state=tr('来源列已移除，保留原误差值。','Source removed. Saved uncertainties retained.');
            else if(ids.some((_,i)=>source([lower,upper][i])?.label!==d.sources[i]))
                state=tr('来源已改名，此处记录应用时的列名。','Source renamed. Names shown are those used when applied.');
            if(state)brief.append(ref(el('strong','rs-error-origin',state),'error-origin'));
        }
        showMean(c);mode();
    }
    function mode(){
        const two=method.value==='bounds' || method.value==='asymmetric',bounds=method.value==='bounds';
        const fixed=['fixed','relative'].includes(method.value);
        num.hidden=!fixed;low.hidden=fixed||method.value==='keep';high.hidden=!two;
        low.firstChild.textContent=bounds?tr('下界','Lower bound'):two?tr('负向距离','Minus length'):tr('误差列','Uncertainty column');
        high.firstChild.textContent=bounds?tr('上界','Upper bound'):tr('正向距离','Plus length');
        num.firstChild.textContent=method.value==='relative'?tr('相对误差 (%)','Relative error (%)'):tr('误差距离','Error length');
    }
    function detachBars(c){
        const prior=c.errors?.y;
        if(axis.value!=='y'||!['sd','sem'].includes(prior?.kind))return;
        // Preserve the snapshot even if its original error bars disappear.
        const names=meanSources(c);
        if(names.length<2)return;
        c.meanOf=names;
        const old=meanName(names.length,prior.kind);
        if(c.label===old||c.label.startsWith(old+' · ')&&/^[0-9]+$/.test(c.label.slice(old.length+3)))
            c.label=uniqueMeanName(curves(),meanName(names.length));
    }
    function commit(){
        const c=selected();
        if(!c)return;
        try{
            const style=errorStyle({stride:interval.valueAsNumber,cap:caps.valueAsNumber});
            const previous=c.errors?.[axis.value];
            const d=method.value==='keep' && previous ? {...previous,label:label.value.trim()} :
                errorColumn(c,axis.value,{kind:method.value,lower:source(lower),upper:source(upper),amount:amount.valueAsNumber,label:label.value.trim()});
            if(method.value!=='keep' && d.sources){
                bindings.set(d.minus,[lower,upper].slice(0,d.sources.length).map(s=>identity(source(s))));
            }
            if(method.value!=='keep')detachBars(c);
            c.errors={...c.errors,...style,[axis.value]:d};c.visible=true;
            refresh();notes(tr('已添加误差棒。误差来源列可单独取消绘制。','Bars applied. Uncheck the source series to hide its line.'));
        }catch(e){notes(describe(e),true);}
    }
    function clear(){
        const c=selected();
        if(!c?.errors)return;
        detachBars(c);
        const next={...c.errors};delete next[axis.value];
        c.errors=next.x || next.y ? next:undefined;
        refresh();notes('');
    }
    function combine(){
        try{
            if(curves().length>=64)throw Error('tooMany');
            const chosen=[...picks.querySelectorAll('input:enabled:checked')].map(n=>n._curve);
            const c=replicateMean(chosen,spread.value);
            c.label=uniqueMeanName(curves(),c.label);
            bindings.set(c.meanOf,chosen.map(identity));
            counts.set(c.y,c.errors.y.count);
            c.color=plotPalette[curves().length%plotPalette.length];curves().push(c);
            refresh();target.value=String(curves().length-1);axis.value='y';current();
            notes(tr('已新增均值曲线，原样本仍按原设置显示。','Mean curve added. Original sample visibility is unchanged.'));
        }catch(e){notes(describe(e),true);}
    }
    target.onchange=axis.onchange=current;method.onchange=mode;
    // Preserve bindings to the actual error source across a history restore,
    // including when multiple imported tables have identically named columns.
    function copyCurve(c){
        const copy={...c};
        identities.set(copy,identity(c));
        return copy;
    }
    return {box,columns,copyCurve};
}
