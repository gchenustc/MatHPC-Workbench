// Each axis owns one interval input. Keep separate drafts so changing
// the scale never reinterprets a data step (e.g. 0.5 ps) as decades.
export function axisControls(ui,{cfg,block,grid,check,render,namedX=false}){
    const {el,ref,btn,row,field,input,select,tr}=ui;
    const ranges=block(tr('坐标范围与刻度','Axes and ticks'),'axes');
    const drafts={};
    const useTicks=mode=>{
        cfg.xTickMode.value=mode;
        if(mode==='source')cfg.xstep.value='';
        render();
    };
    let syncPath;
    for(const a of ['x','y','r']){
        const name=a==='r'?tr('右 Y','Right Y'):a.toUpperCase(),line=row(el('strong','',name));
        line.classList.add('rs-range-row');
        const auto=tr('自动','Auto');
        const label=(title,n,tip)=>{
            n.setAttribute('aria-label',name+' '+title);
            return field(title,n,tip);
        };
        const limit=(key,title)=>{
            const n=cfg[a+key]=input('number',a+key,{step:'any',placeholder:auto});
            line.append(label(title,n));
            return n;
        };
        limit('min',tr('下限','Min'));
        limit('max',tr('上限','Max'));
        const interval=tr('间隔','Tick step'),powers=tr('间隔（级）','Decades');
        const step=limit('step',interval);
        const advanced=ref(el('details','rs-more rs-axis-options'),a+'-axis-more');
        const summary=el('summary','',name+tr(' 轴比例与格式',' scale and format'));
        const badge=el('span','rs-axis-value');
        summary.prepend(badge);
        const scale=cfg[a+'Scale']=select(a+'Scale',[['linear',tr('线性','Linear')],['log10',tr('对数 (10)','Log (10)')]]);
        const reverse=check(a+'Reverse');
        const format=cfg[a+'Format']=select(a+'Format',[['auto',auto],['fixed',tr('固定小数','Fixed')],['scientific',tr('科学计数','Scientific')]]);
        const digits=cfg[a+'Digits']=select(a+'Digits',Array.from({length:16},(_,i)=>[String(i),String(i)]));
        const decimals=label(tr('小数位数','Decimals'),digits);
        const heading=tr('比例','Scale'),direction=tr('反向','Reverse');
        const stepInfo=el('div','rs-sub rs-log-step',tr('间隔 1 级对应 1、10、100。上下限填原值。','1 decade gives 1, 10, 100. Enter limits in original units.'));
        advanced.append(summary,grid(
            label(heading,scale,tr('对数轴仅接受正值，包括误差棒两端。','Log axes require positive samples and error bar ends.')),
            label(direction,reverse,tr('交换显示方向，数据顺序和上下限不变。','Flip the display direction. Row order and limits stay unchanged.')),
            label(tr('数字格式','Number format'),format),decimals),stepInfo);
        if(a==='x'&&namedX){
            // Store the explicit choice in the regular settings and history.
            // A typed interval overrides it only until that field is cleared.
            const status=ref(el('strong'),'x-tick-status');
            const numeric=()=>!!step.value||toggle.value==='numeric';
            const toggle=cfg.xTickMode=btn('','xTickMode',()=>useTicks(numeric()?'source':'numeric'),'plain');
            const path=row(status,toggle);
            path.classList.add('rs-path-ticks');
            advanced.append(path);
            syncPath=()=>{
                const active=numeric();
                status.textContent=step.value?tr('数字 · 手动间隔','Numbers · manual step'):
                    active?tr('数字 · 自动间隔','Numbers · auto step'):tr('原标签','Source labels');
                toggle.textContent=active?tr('恢复原标签','Restore labels'):tr('改用数字刻度','Use numbers');
                toggle.title=step.value?tr('清空 X 间隔并恢复原标签。可撤销。','Clear the X step and restore source labels. You can undo this.'):
                    active?tr('恢复原来的 X 轴标签。','Restore the original X labels.'):
                    tr('自动安排数字刻度，保留原标签和数据。','Space numeric ticks automatically. Keep the source labels and data.');
                toggle.setAttribute('aria-description',toggle.title);
                step.title=toggle.value==='numeric'?tr('留空自动安排数字刻度。在 X 轴比例与格式中可恢复原标签。',
                    'Leave blank for automatic numeric ticks. Restore labels under X scale and format.'):
                    tr('留空保留 X 轴标签。只有一个标签时补充数字。填写间隔可只看数字刻度。',
                    'Leave blank to keep X labels. A single label is supplemented with numbers. Enter a step for numeric ticks only.');
                step.setAttribute('aria-description',step.title);
            };
            step.addEventListener('input',syncPath);
        }
        if(a==='r'){
            const n=cfg.rMinor=input('number','rMinor',{min:0,max:9,step:1});
            advanced.append(label(tr('右 Y 次刻度数','Right Y minor ticks'),n,
                tr('每两条主刻度之间的次刻度数，0 为关闭。','Minor ticks between major ticks. Use 0 to hide them.')));
        }
        ranges.append(line,advanced);
        let previous='linear',pending={},dimension;
        const byUnit=new Map();
        const sync=()=>{
            const log=scale.value==='log10',custom=format.value!=='auto';
            const caption=log?powers:interval;
            step.parentElement.querySelector('span').textContent=caption;
            step.setAttribute('aria-label',name+' '+caption);
            step.step=log?'1':'any';
            stepInfo.hidden=!log;
            decimals.hidden=!custom;digits.disabled=!custom;
            const info=[log?'log₁₀':tr('线性','Linear')];
            if(reverse.checked)info.push(direction);
            if(custom)info.push((format.value==='scientific'?tr('科学计数','Sci'):tr('小数','Fixed'))+' '+digits.value);
            badge.textContent=info.join(' · ');
            badge.title=custom?tr('示例','Example')+' · '+(format.value==='scientific'?(12.5).toExponential(+digits.value):(12.5).toFixed(+digits.value)):'';
            badge.classList.toggle('rs-axis-active',log||reverse.checked||custom);
            if(a==='x')syncPath?.();
        };
        scale.addEventListener('input',()=>{
            if(previous!==scale.value){
                pending[previous]=step.value;
                previous=scale.value;
                step.value=pending[previous]??'';
            }
            sync();
        });
        for(const n of [reverse,format,digits])n.addEventListener('input',sync);
        drafts[a]={
            autoTicks(field){
                if(field==='Format')format.value='auto';
                else if(field==='step')step.value='';
                sync();
            },
            snapshot:()=>({pending,dimension,byUnit:[...byUnit]}),
            restore(saved){
                pending=saved.pending;dimension=saved.dimension;previous=scale.value;
                byUnit.clear();
                for(const [key,draft] of saved.byUnit)byUnit.set(key,draft);
                sync();
            },
            display(active,dual){
                line.hidden=advanced.hidden=!active;
                if(a==='y'){
                    const side=dual?tr('左 Y','Left Y'):'Y';
                    line.firstElementChild.textContent=side;
                    summary.lastChild.textContent=side+tr(' 轴比例与格式',' scale and format');
                    for(const n of [cfg.ymin,cfg.ymax,step,scale,reverse,format,digits])
                        n.setAttribute('aria-label',side+' '+n.parentElement.querySelector('span').textContent);
                }
            },
            // A pressure range must never silently crop a temperature series
            // moved onto the same side. A hidden side keeps its own draft.
            units(key){
                if(!key||key===dimension)return;
                if(dimension!==undefined){
                    const min=cfg[a+'min'],max=cfg[a+'max'];
                    byUnit.set(dimension,{min:min.value,max:max.value,scale:scale.value,step:step.value,pending});
                    const stored=byUnit.get(key);
                    min.value=stored?.min??'';max.value=stored?.max??'';
                    scale.value=previous=stored?.scale??'linear';
                    step.value=stored?.step??'';pending=stored?.pending??{};
                    sync();
                }
                dimension=key;
            },
            forget(){byUnit.clear();dimension=undefined;pending={};},
            clear(){this.forget();cfg[a+'min'].value=cfg[a+'max'].value=step.value='';},
            filled(values){
                if(Object.hasOwn(values,a+'step'))pending={};
                else if(previous!==scale.value){
                    pending[previous]=step.value;
                    step.value=pending[scale.value]??'';
                }
                previous=scale.value;
                sync();
            }
        };
    }
    ranges.append(btn(tr('自动范围和刻度','Auto range and ticks'),'auto',()=>{
        for(const d of Object.values(drafts))d.clear();
        render();
    },'plain'));
    return {
        snapshot:()=>Object.fromEntries(Object.entries(drafts).map(([a,d])=>[a,d.snapshot()])),
        restore:values=>{for(const [a,d] of Object.entries(drafts))d.restore(values[a]);},
        // Fit only the current scale for the requested axes. Keep drafts
        // for other units, the other scale and all unaffected axes.
        fit(keys){
            for(const a of keys)cfg[a+'min'].value=cfg[a+'max'].value=cfg[a+'step'].value='';
            render();
        },
        autoTicks(a,field){drafts[a].autoTicks(field);render();},
        numericX:()=>useTicks('numeric'),
        syncPath:()=>syncPath?.(),
        clear:a=>drafts[a].clear(),
        forget:()=>{for(const d of Object.values(drafts))d.forget();},
        units:(a,key)=>drafts[a].units(key),
        filled:values=>{for(const d of Object.values(drafts))d.filled(values);},
        display(left,right){
            drafts.y.display(left||!right,right);
            drafts.r.display(right);
        }
    };
}
