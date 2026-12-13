import {researchUI} from './research-ui.mjs';
import {errorColumn,errorStyle,replicateMean} from './plot-uncertainty.mjs';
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
    const grid=(...items)=>{const box=el('div','rs-plot-grid');box.append(...items);return box;};
    const apply=btn(tr('应用误差棒','Apply bars'),'error-apply',commit,'primary');
    const remove=btn(tr('清除此方向','Clear axis'),'error-clear',clear,'plain');
    box.append(field(tr('目标曲线','Target series'),target),
        grid(field(tr('方向','Axis'),axis),field(tr('输入方式','Values'),method)),
        low,high,num,field(tr('误差含义（写入图包）','Meaning for the package'),label),
        grid(field(tr('每 N 点绘制一次','Every N points'),interval),field(tr('端帽半宽 (px)','Cap half-width (px)'),caps)),
        el('p','rs-sub',tr('误差列填非负距离，界限列填实际坐标。X 必须逐行相同，缺失误差处跳过。间隔和端帽对这条曲线的两个方向生效。',
            'Use nonnegative distances or actual bounds. X must match row by row. Missing uncertainties are skipped. Stride and cap apply to both axes of this series.')),
        row(apply,remove),brief);
    const replicates=el('details','rs-replicates');
    const spread=select('replicate-kind',[['sd',tr('样本标准差 SD','Sample SD')],['sem',tr('均值标准误 SEM','Standard error (SEM)')]]);
    const picks=el('div','rs-replicate-list');
    const mean=btn(tr('添加均值曲线','Add mean curve'),'replicate-add',combine);
    replicates.append(el('summary','',tr('从重复样本求均值和误差','Mean and uncertainty from replicates')),
        el('p','rs-sub',tr('勾选同单位且相互独立的重复测量列。只计算全部样本都有效的行。SD 使用 n−1，SEM 为 SD / √n。',
            'Choose independent replicates in matching units. Use complete rows only. Sample SD uses n−1. SEM is SD / √n.')),
        picks,spread,mean);
    box.append(replicates);
    // Indices shift on removal. Names can be duplicated, edited or reused in
    // another table. Keep session-only identities without retaining deleted arrays.
    const identities=new WeakMap(),bindings=new WeakMap();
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
    function columns(reset=false){
        if(reset)active=undefined;
        const list=curves().map((c,i)=>[String(i),(i+1)+' · '+c.label]);
        const index=curves().findIndex(c=>identity(c)===active);
        const lost=active!=null && index<0;
        const options=lost?[['',tr('重新选择目标曲线','Select a target again')],...list]:list;
        set(target,options,lost?'':String(index<0?curves().findIndex(c=>c.visible!==false):index));
        target.disabled=!list.length;
        const chosen=[...picks.querySelectorAll('input')].filter(n=>n.checked).map(n=>n._curve);
        picks.replaceChildren();
        for(const [value,name] of list){
            const toggle=input('checkbox','replicate-col',{value,checked:chosen.includes(curves()[+value])});
            toggle._curve=curves()[+value];
            picks.append(field(name,toggle));
        }
        mean.disabled=list.length<2;
        current();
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
            tr(' 个有效误差值',' finite uncertainties')+(d.sources?.length?' · '+d.sources.join(', '):''):
            tr('此方向还没有误差棒。','No bars for this axis yet.');
        mode();
    }
    function mode(){
        const two=method.value==='bounds' || method.value==='asymmetric',bounds=method.value==='bounds';
        const fixed=['fixed','relative'].includes(method.value);
        num.hidden=!fixed;low.hidden=fixed||method.value==='keep';high.hidden=!two;
        low.firstChild.textContent=bounds?tr('下界','Lower bound'):two?tr('负向距离','Minus length'):tr('误差列','Uncertainty column');
        high.firstChild.textContent=bounds?tr('上界','Upper bound'):tr('正向距离','Plus length');
        num.firstChild.textContent=method.value==='relative'?tr('相对误差 (%)','Relative error (%)'):tr('误差距离','Error length');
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
            c.errors={...c.errors,...style,[axis.value]:d};c.visible=true;
            refresh();notes(tr('已添加误差棒。误差来源列可单独取消绘制。','Bars applied. Uncheck the source series to hide its line.'));
        }catch(e){notes(describe(e),true);}
    }
    function clear(){
        const c=selected();
        if(!c?.errors)return;
        const next={...c.errors};delete next[axis.value];
        c.errors=next.x || next.y ? next:undefined;
        refresh();notes('');
    }
    function combine(){
        try{
            if(curves().length>=64)throw Error('tooMany');
            const chosen=[...picks.querySelectorAll('input:checked')].map(n=>n._curve);
            const c=replicateMean(chosen,spread.value);
            c.color=plotPalette[curves().length%plotPalette.length];curves().push(c);
            refresh();target.value=String(curves().length-1);axis.value='y';current();
            notes(tr('已新增均值曲线，原样本仍按原设置显示。','Mean curve added. Original sample visibility is unchanged.'));
        }catch(e){notes(describe(e),true);}
    }
    target.onchange=axis.onchange=current;method.onchange=mode;
    return {box,columns};
}
