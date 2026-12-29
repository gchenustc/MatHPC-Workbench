import {thermoUnitGroup} from './lammps-thermo-units.mjs';

// Keep large engine summaries out of the style editor until the reader
// chooses a subset. Source-column numbers survive filtering and axis changes.
export const usesSeriesPicker=table=>!!table.engine&&table.primary.length+table.other.length>8;

function groupName(table,i,tr){
    if(!table.primary.includes(i))return tr('步号与记录','Steps and records');
    if(table.engine==='LAMMPS'&&!table.thermo)return /^(?:Press|mean|delta)$/.test(table.names[i])?
        tr('压力核对','Pressure check'):tr('压力分量','Pressure components');
    const name=table.names[i],unit=table.units[i];
    if(table.thermo){
        switch(thermoUnitGroup(unit)){
            case 'energy':return tr('能量','Energy');
            case 'pressure':return tr('压力与应力','Pressure and stress');
            case 'temperature':return tr('温度','Temperature');
            case 'time':return tr('步号与时间','Steps and time');
            case 'cell':return tr('晶胞','Cell');
            case 'density':return tr('密度','Density');
            case 'force':return tr('原子受力','Forces');
            default:return tr('其他量','Other quantities');
        }
    }
    if(/^(?:maxSpeed|rmsSpeed)\b/.test(name))return tr('速率','Speed');
    if(/Gradient/.test(name))return tr('梯度','Gradients');
    if(/Displacement/.test(name))return tr('位移','Displacement');
    if(/^(?:eV|Ha|hartree)$/i.test(unit))return tr('能量','Energy');
    if(unit==='K')return tr('温度','Temperature');
    if(/^(?:kbar|bar|GPa)$/.test(unit))return tr('压力与应力','Pressure and stress');
    if(/^(?:eV\/Å|Ha\/bohr)$/.test(unit)||/FileForce|^fileAtomF/.test(name))return tr('原子受力','Forces');
    if(/^(?:Å|Å³|°)$/.test(unit))return tr('晶胞','Cell');
    if(unit==='μB')return tr('磁矩与自旋','Moments and spin');
    return tr('其他量','Other quantities');
}

export function pickSeries(ui,table,projected,initial,parent,maximum=24){
    const {el,ref,input,btn,row,dialog,tr}=ui;
    const {panel,main,signal}=dialog('rs-plot-select',tr('选择曲线','Choose series'),
        table.engine+' · X = '+projected[0].xLabel,parent);
    const search=input('search','pick-search',{placeholder:tr('物理量、列名、单位或 #列号','Quantity, column, unit or #number')});
    search.setAttribute('aria-label',search.placeholder);
    const count=ref(el('strong'),'pick-count');
    count.setAttribute('role','status');
    const list=el('div','rs-pick-list'),groups=new Map(),items=[];
    const empty=el('p','rs-sub',tr('没有匹配的列。','No matching columns.'));
    const note=ref(el('p','rs-sub'),'pick-note');
    let reviewing=false,query='',scroll=0;
    const reviewLabel=el('span');
    const review=btn('','pick-chosen',()=>showChosen(!reviewing),'plain');
    review.append(reviewLabel,count);
    const batch=btn('','pick-matches',()=>{
        const visible=items.filter(item=>!item.label.hidden);
        const add=visible.some(item=>!item.check.checked);
        for(const item of visible)item.check.checked=add;
        sync();
    },'plain');
    const clear=btn(tr('清空全部','Clear all'),'pick-clear',()=>{
        for(const item of items)item.check.checked=false;
        if(reviewing)showChosen(false);
        else{sync();search.focus();}
    },'plain');
    clear.title=tr('取消所有勾选，包括搜索隐藏的曲线。','Deselect all series, including those hidden by the search.');
    let result;
    const selected=()=>items.filter(item=>item.check.checked);
    const apply=btn(tr('绘制','Plot'),'pick-apply',()=>{
        result=selected().map(item=>item.id);
        panel.close();
    },'primary');
    const filter=row(search,batch,review,clear),footer=row(note,apply);
    main.append(filter,list,footer);
    for(const curve of projected){
        const id=curve.sourceIndex,title=groupName(table,id,tr);
        if(!groups.has(title)){
            const section=el('section','rs-pick-group');
            section.append(el('h3','',title));groups.set(title,section);list.append(section);
        }
        const label=el('label','rs-pick-item'),check=input('checkbox','pick-column',{value:String(id),checked:initial.includes(id)});
        const source=table.names[id],name=table.plotNames[id],tagged=table.qualifiedColumns?.has(id);
        const caption=tagged?name.replace(/^#\d+ · /,''):tr(table.localNames[id]||name,name);
        const index=table.indexDerived&&id===table.xIndex?'#':String(id+1);
        label.title=source;
        label.append(check,el('span','rs-pick-index',index),el('span','rs-pick-label',caption),el('span','rs-pick-unit',curve.unit));
        groups.get(title).append(label);
        items.push({id,index,label,check,unit:curve.unit,key:[title,name,caption,source,curve.unit].join(' ').toLowerCase()});
    }
    list.append(empty);
    function sync(){
        const choices=selected(),n=choices.length;
        review.disabled=clear.disabled=n===0;apply.disabled=n===0||n>maximum;
        review.setAttribute('aria-pressed',String(reviewing));
        reviewLabel.textContent=reviewing?tr('返回筛选','Back to search'):tr('查看已选','Show selected');
        count.textContent=n+' / '+Math.min(maximum,items.length);
        for(const {check} of items)check.disabled=!check.checked&&n>=maximum;
        batch.hidden=reviewing||!search.value.trim();
        const visible=batch.hidden?[]:items.filter(item=>!item.label.hidden);
        const size=visible.length,missing=visible.filter(item=>!item.check.checked).length;
        const over=missing>maximum-n,remove=size>0&&missing===0;
        batch.disabled=!size||over;
        batch.textContent=(remove?tr('取消匹配 ','Deselect '):tr('选中匹配 ','Select '))+size;
        const mixed=new Set(choices.map(item=>item.unit)).size>1;
        note.textContent=over?tr('匹配 '+size+' 列，剩余可选 '+(maximum-n)+' 列。请缩小搜索范围。',
            size+' matches, '+(maximum-n)+' slots left. Narrow the search.'):
            mixed?tr('所选列单位不同，当前共用 Y 轴，数值不换算。','Different units share one Y axis. Values are not converted.'):
            n>=maximum?tr('已达上限。可先取消勾选。','Limit reached. Uncheck a column to add another.'):
            table.engine==='LAMMPS'&&!table.thermo?tr('优先列出压力核对量。','Pressure checks appear first.'):
            tr('按原表列序绘制。','Series follow source column order.');
        note.classList.toggle('rd-caution',over||mixed||n>=maximum);
    }
    function update(top=0){
        const words=search.value.trim().toLowerCase().split(/\s+/);
        let matches=0;
        for(const item of items){
            item.label.hidden=reviewing?!item.check.checked:!words.every(word=>
                /^#\d+$/.test(word)?word==='#'+item.index:item.key.includes(word));
            if(!item.label.hidden)matches++;
        }
        empty.hidden=matches>0;
        for(const section of groups.values())section.hidden=!section.querySelector('label:not([hidden])');
        list.scrollTop=top;
        sync();
    }
    function showChosen(on){
        if(on){query=search.value;scroll=list.scrollTop;}
        reviewing=on;
        search.disabled=on;
        search.value=on?'':query;
        search.placeholder=on?tr('仅显示已选曲线','Showing selected series'):search.getAttribute('aria-label');
        update(on?0:scroll);
        if(on)review.focus();
        else search.focus();
    }
    list.onchange=event=>{
        if(!reviewing){sync();return;}
        const checks=[...list.querySelectorAll('label:not([hidden]) input')],at=checks.indexOf(event.target);
        const next=checks[at+1]||checks[at-1];
        if(!next){showChosen(false);return;}
        update(list.scrollTop);
        next.focus();
    };
    search.oninput=()=>update();
    panel.addEventListener('keydown',event=>{
        if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
        event.preventDefault();
        if(event.repeat)return;
        if(reviewing)showChosen(false);
        else if(event.target===search&&search.value){search.value='';update();}
        else panel.close();
    });
    parent.addEventListener('close',()=>panel.close(),{once:true,signal});
    update();
    const pending=new Promise(resolve=>signal.addEventListener('abort',()=>resolve(result),{once:true}));
    panel.showModal();search.focus();
    return pending;
}
