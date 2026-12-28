import {scanSolventShell,shellDat} from './solvent-shell.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {researchUI,prettyNumber} from './research-ui.mjs';

export function mountSolventShell({doc,el,button,field,input,choices,help,available,read,selected,
    seek,stop,save,segments,changed,current,computeShell}) {
    const {tr,win}=researchUI(doc);
    const panel=el('details','swb-tool-card'),heading=el('summary','','溶剂壳层交换与驻留');
    help.add(heading,'按中心与邻居的距离追踪几何交换，不判断化学反应。');
    const group=(...nodes)=>{
        const box=el('div','swb-toolbar');
        box.append(...nodes);return box;
    };
    const ref=(key,node)=>{node.dataset.shell=key;return node;};
    const number=(key,value,min=0,step='any')=>ref(key,input('number',{value,min,step}));
    const center=ref('center',input('text',{placeholder:'ID'})),filter=ref('filter',choices([
        ['element','按邻居元素'],['ids','按邻居 ID 列表']]));
    const element=ref('element',input('text',{value:'O'})),ids=ref('ids',input('text',{placeholder:'17 42'}));
    const atomField=field('邻居元素符号',element),idField=field('邻居 ID 列表',ids);
    const first=number('start',1,1,1),last=number('end','',2,1);
    last.placeholder='最后已索引帧';
    const inner=number('inner',2.8),outer=number('outer',3.2);
    const metric=ref('metric',choices([['mic','最小镜像（已知周期轴）'],['direct','直接距离（不跨边界）']]));
    const assume=ref('order',input('checkbox'));
    const clock=ref('clock',choices([['recorded','记录时间（fs）'],['step','原始步 × fs/step'],['frame','帧序号']]));
    const dt=number('dt',''),dtField=field('fs/step',dt);
    const dwell=number('dwell',1),duration=field('最短持续时间（fs）',dwell);
    const useCenter=ref('use-center',button('选中原子作中心',()=>useSelection(true)));
    const useNeighbors=ref('use-neighbors',button('选中原子作邻居',()=>useSelection(false)));
    const form=group(field('中心原子 ID',center),useCenter,field('邻居筛选',filter),atomField,idField,useNeighbors,
        field('无 ID 时确认顺序固定，按 1 起算行号',assume),
        field('轨迹起始帧',first),field('轨迹结束帧',last),field('壳层距离算法',metric),
        field('进入半径（Å）',inner),field('离开半径（Å）',outer),field('壳层时间依据',clock),dtField,duration);
    const info=el('p','swb-hint','示例半径需按体系调整。连续 ≤ 进入半径才确认进入，连续 ≥ 离开半径才确认离开。中间带保持原状态，打断尚未确认的越界。');
    const caution=el('p','swb-hint','只分析原始帧。每个邻居原子只计一次，非分子计数。重启分段，不跨段计算。');
    const scan=ref('run',button('分析溶剂壳层',compute,'swb-primary'));
    const cancel=ref('cancel',button('取消分析',()=>controller?.abort()));
    const status=ref('status',el('p','swb-hint')),progress=el('progress');
    status.setAttribute('role','status');progress.hidden=true;
    const output=el('div'),summary=ref('summary',el('p','swb-hint')),location=ref('position',el('p','swb-hint'));
    const runSelect=ref('segment',choices([])),kernel=ref('kernel',el('span','swb-hint'));
    kernel.tabIndex=0;
    const exportDat=ref('save',button('导出本段壳层 DAT',()=>act(async()=>{
        const response=await save('solvent-shell-'+run.id,shellDat(result,run));
        if (response?.error) throw Error(response.error);
        if (response?.cancelled) note('已取消保存。','Save cancelled.');
        else note('已导出本段壳层数据。','Shell data for this segment exported.');
    })));
    const kind=ref('kind',choices([['exchanges','同帧交换'],['events','全部越界与前兆'],['intervals','驻留区间']]));
    const record=number('record',1,1,1),detail=ref('detail',el('p','swb-hint'));
    const prev=ref('prev',button('上一条记录',()=>show(record.valueAsNumber-1)));
    const next=ref('next',button('下一条记录',()=>show(record.valueAsNumber+1)));
    const locate=(name,label,key)=>ref(name,button(label,()=>act(()=>seek(item[key].index))));
    const onset=locate('onset','定位起始帧','start'),end=locate('last','定位确认或末帧','end');
    const before=ref('before',button('定位前一帧',()=>act(()=>seek(item.start.index-1))));
    output.append(group(field('运行段（本段统计与导出）',runSelect),exportDat,kernel),summary,location,
        el('p','swb-hint','同帧交换只汇总同帧开始且均已确认的进出，不推断配对或反应。均值仅用完整驻留，不是寿命估计。'),
        group(field('查看壳层记录',kind),field('当前记录序号',record),prev,next),detail,group(before,onset,end));
    panel.append(heading,caution,form,info,group(scan,cancel),progress,status,output);
    for (const node of [status,summary,location,detail,runSelect,kernel]) node.dataset.rdtVerbatim='';
    let controller,disposed=false,busy=false,result,run,item,labels;
    function note(zh,en) {
        labels=[zh,en];status.textContent=tr(zh,en);
    }
    function fields() {
        dtField.hidden=clock.value!=='step';
        duration.firstElementChild.textContent=clock.value==='frame' ?
            tr('最短持续量（帧间隔）','Minimum duration (frame intervals)') : tr('最短持续时间（fs）','Minimum duration (fs)');
        atomField.hidden=filter.value!=='element';idField.hidden=filter.value!=='ids';
    }
    function useSelection(asCenter) {
        const picked=selected();
        if (asCenter) {
            if (picked.length!==1) return note('请在原始轨迹中只选一个中心原子。','Select one center atom on the original trajectory.');
            center.value=picked[0];
        } else {
            const list=picked.filter(id=>String(id)!==center.value.trim());
            if (!list.length) return note('请在原始轨迹中选择非中心原子。','Select neighbors other than the center on the original trajectory.');
            filter.value='ids';ids.value=list.join(' ');
        }
        clear();
    }
    function controls() {
        scan.disabled=busy||available()<2||changed();
        cancel.hidden=!controller;output.hidden=!result;
        for (const node of [record,kind,runSelect]) node.disabled=busy;
        exportDat.disabled=busy||!save||!run;
        prev.disabled=busy||!item||record.valueAsNumber<=1;
        next.disabled=busy||!item||record.valueAsNumber>=Number(record.max);
        onset.disabled=end.disabled=busy||!item;
        before.disabled=busy||!item||item.start.index<=run.rows[0].index;
    }
    function clear() {
        controller?.abort();
        result=run=item=undefined;
        kernel.textContent=kernel.title='';
        note('','');fields();controls();
    }
    function position() {
        if (!run) return;
        const row=run.rows[current()-run.rows[0].index];
        location.textContent=row ? tr('当前帧 ','Frame ')+(row.index+1)+tr(' · 壳内 ',' · Inside ')+row.count+
            tr(' · 尚未判定 ',' · Undecided ')+row.unknown : tr('当前帧不在所选段。','Current frame is outside this segment.');
    }
    const unit=()=>result.unit==='fs'?' fs':tr(' 帧间隔',' frame intervals');
    function show(i) {
        const items=run[kind.value];
        const n=Math.max(1,Math.min(items.length,Math.trunc(i)||1));
        record.max=Math.max(1,items.length);record.value=n;item=items[n-1];
        controls();
        if (!item) {
            detail.textContent=tr('本段没有这类记录。','No records of this type in this segment.');
            return;
        }
        const {start,end}=item;
        const at=row=>'#'+(row.index+1)+(result.unit==='fs'?' ('+row.time+' fs)':'');
        let summary;
        if (kind.value==='exchanges') summary=tr('离开 ','Out ')+item.out.join(', ')+tr(' · 进入 ',' · In ')+item.in.join(', ');
        else if (kind.value==='events') summary=item.id+(item.action==='in'?tr(' 进入',' in'):tr(' 离开',' out'))+
            ' · '+prettyNumber(item.distance)+' Å · '+({confirmed:tr('已确认','Confirmed'),short:tr('短暂，未确认','Brief, not confirmed'),
                pending:tr('段末待确认','Pending at segment end')})[item.status];
        else summary=item.id+' · '+prettyNumber(item.duration)+unit()+' · '+
            (item.left||item.right?[item.left&&tr('起点截断','Left-censored'),item.right&&tr('终点截断','Right-censored')].filter(Boolean).join(' / '):tr('完整','Complete'));
        const tail=kind.value==='exchanges'||item.status==='confirmed'?tr('确认','confirmed'):tr('末帧','end');
        detail.textContent=n+' / '+items.length+' · '+summary+' · '+at(start)+' → '+tail+' '+at(end);
    }
    function chooseSegment(i,keep=false) {
        run=result.runs[i];runSelect.value=i;
        const short=run.events.filter(e=>e.status==='short').length,pending=run.events.filter(e=>e.status==='pending').length;
        const left=run.intervals.filter(e=>e.left).length,right=run.intervals.filter(e=>e.right).length;
        const last=run.rows.at(-1);
        summary.textContent=tr('中心 ','Center ')+result.settings.center+' · '+(result.byId?'ID':tr('已确认行序','Confirmed row order'))+
            ' · '+result.clock+' · '+(run.reason==='range'?tr('范围起点','Range start'):run.reason==='segment'?tr('新运行段','New run'):
            run.reason==='time'?tr('时间重复或回退','Clock reset or repeat'):tr('步号重复或回退','Step reset or repeat'))+
            (run.elapsed?tr(' · 段内计时，起始步号 ',' · Elapsed from step ')+run.rows[0].step:'')+
            tr(' · 交换 ',' · Exchanges ')+run.exchanges.length+tr(' · 已确认进出 ',' · Confirmed crossings ')+(run.events.length-short-pending)+
            tr(' · 短暂 ',' · Brief ')+short+tr(' · 待确认 ',' · Pending ')+pending+
            tr(' · 完整驻留 ',' · Complete stays ')+run.complete+tr(' · 起点截断 ',' · Left-censored ')+left+tr(' · 终点截断 ',' · Right-censored ')+right+
            tr(' · 完整均值 ',' · Mean of complete stays ')+(run.mean===null?'—':prettyNumber(run.mean)+unit())+
            (last.unknown?tr(' · 全段未定 ',' · Unresolved throughout ')+last.unknown:'');
        if (!keep) kind.value=run.exchanges.length?'exchanges':run.events.length?'events':'intervals';
        position();show(keep?record.valueAsNumber:1);
    }
    function populate(active,keep=false) {
        const {classified,total}=result.distances;
        kernel.textContent=tr('距离判定 · ','Distance checks · ')+(classified?'Rust/Wasm':'JS');
        kernel.title=classified ? tr('全程由 Rust 批量判定的距离为 ','Distances classified by Rust across all runs ')+
            classified+' / '+total+tr('。临界值与首次越界距离会精确复算。','. Boundary cases and first crossings are measured exactly.') :
            tr('本次全程逐个计算精确距离。','All distances were measured individually for this scan.');
        kernel.setAttribute('aria-label',kernel.textContent+' · '+kernel.title);
        runSelect.replaceChildren();
        for (const r of result.runs) {
            const label=tr('段 ','Segment ')+r.id+' · '+tr('帧 ','Frames ')+(r.rows[0].index+1)+'–'+(r.rows.at(-1).index+1);
            runSelect.append(new win.Option(label,r.id-1));
        }
        chooseSegment(active,keep);
    }
    function failure(error) {
        note(error.message,error.english||error.message);
    }
    async function compute() {
        if (busy||disposed||changed()) return;
        clear();stop();busy=true;
        controller=new AbortController();const {signal}=controller;
        progress.value=0;progress.hidden=false;controls();
        try {
            const start=first.valueAsNumber-1,end=(last.value?last.valueAsNumber:available())-1;
            if (end>=available()) return note('结束帧尚未索引。','The last frame is not indexed yet.');
            const settings={start,end,center:center.value,inner:inner.valueAsNumber,outer:outer.valueAsNumber,
                dwell:dwell.valueAsNumber,clock:clock.value,dt:dt.valueAsNumber,periodic:metric.value==='mic',
                assumeOrder:assume.checked,...(filter.value==='element'?{element:element.value}:
                    {ids:ids.value.trim().split(/[\s,，]+/).filter(Boolean)})};
            const update=(done,total)=>{progress.max=total;progress.value=done;};
            const scan=computeShell ? await computeShell(settings,({done,total})=>update(done,total),signal) :
                await scanSolventShell(read,settings,{signal,onProgress:update,
                    segments:(await scanInput(signal,()=>segments?.()))??[]});
            if (disposed||signal.aborted||changed()) return;
            result=scan;
            const index=current();
            populate(Math.max(0,scan.runs.findIndex(r=>r.rows[0].index<=index&&r.rows.at(-1).index>=index)));
            note('已完成 · '+scan.runs.length+' 段','Complete · '+scan.runs.length+' segment(s)');
        } catch (error) {
            if (disposed) return;
            if (changed()) note('原始轨迹已变化，请重新打开。','The source trajectory changed. Reopen it.');
            else if (signal.aborted) note('已取消分析。','Analysis cancelled.');
            else failure(error);
        } finally {busy=false;progress.hidden=true;controller=undefined;if (!disposed) controls();}
    }
    async function act(f) {
        if (busy||!run||changed()) return;
        busy=true;controls();
        try {await f();} catch(error){if(!disposed)failure(error);}
        finally {busy=false;if (!disposed) controls();}
    }
    function language() {
        fields();if (labels) note(...labels);
        if (result) populate(run.id-1,true);
    }
    win.addEventListener('rdt-language-change',language);
    runSelect.onchange=()=>chooseSegment(+runSelect.value);
    kind.onchange=()=>show(1);record.onchange=()=>show(record.valueAsNumber);
    form.oninput=form.onchange=clear;clear();
    return {panel,update(){position();controls();},invalidate(){clear();if(changed())note('原始轨迹已变化，请重新打开。','The source trajectory changed. Reopen it.');},
        dispose(){disposed=true;controller?.abort();win.removeEventListener('rdt-language-change',language);}};
}
