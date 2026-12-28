import {observedTimeline,exactTimePairs,physicalTimeDat} from './trajectory-alignment.mjs';
import {scanInput} from './trajectory-scan-input.mjs';

// The comparison dialog owns the readers and its stale-result token. Keep only
// clock rows here; selecting another exact pair must not reread both files.
export function physicalAlignment({el,field,choices,button,input,tr,link,frameA,frameB,save,load,invalidate}) {
    const controls=el('div','swb-toolbar'),results=el('div','swb-toolbar');
    const source=()=>choices([['source',''],['step','']]);
    const a=source(),b=source(),zero=choices([['absolute',''],['elapsed','']]);
    const duration=()=>input('number',{step:'any',min:0,required:true});
    const dtA=duration(),dtB=duration(),origin=field('',zero),sideA=field('',a),sideB=field('',b);
    const timeA=field('A · fs/step',dtA),timeB=field('B · fs/step',dtB);
    const note=el('span','swb-hint'),summary=el('span','swb-hint rd-key');
    note.ownerDocument?.defaultView?.rdtReading?.bind(note,()=>tr(
        '只匹配实际采样时刻，不插值或跨缺帧连线。按步号换算时需恒定步长，每条轨迹最多 8,192 帧。',
        'Match observed samples only, without interpolation or gap bridging. Step duration must be constant for step-based clocks. Up to 8,192 frames per run.'));
    const stop=button('',()=>clear(false));
    const pick=choices([]),pickField=field('',pick);
    const dat=button('',async()=>{
        const snapshot=cache;
        if (!snapshot || !save) return;
        try {await save('trajectory-alignment',physicalTimeDat(snapshot));}
        catch(error) {if (snapshot===cache) summary.textContent=error.message;}
    });
    const refs={a,b,zero,dtA,dtB,summary,pick,stop,dat};
    for (const [name,node] of Object.entries(refs)) node.dataset.rs='clock-'+name;
    controls.append(sideA,timeA,sideB,timeB,origin,note,stop);
    results.append(summary,pickField,dat);
    let cache,controller;
    function localize() {
        link.querySelector('[value=physical]').textContent=tr('按物理时间精确配对','Exact physical time');
        link.querySelector('[value=time]').textContent=tr('按经过时间找最近帧（近似）','Nearest elapsed time (approximate)');
        for (const node of [a,b]) {
            node.options[0].textContent=tr('文件时间戳','Source timestamps');
            node.options[1].textContent=tr('原始步号 × 步长','Raw step × duration');
        }
        zero.options[0].textContent=tr('保留原点','Original times');
        zero.options[1].textContent=tr('分别以首帧归零','Elapsed since first frame');
        origin.firstElementChild.textContent=tr('时间零点','Time origin');
        sideA.firstElementChild.textContent=tr('A 时钟','A clock');
        sideB.firstElementChild.textContent=tr('B 时钟','B clock');
        pickField.firstElementChild.textContent=tr('共同采样时刻','Shared observations');
        note.textContent=tr('只配实测时刻 · 不插值 · 每条 ≤8,192 帧','Sample times only · No interpolation · ≤8,192 frames per run');
        stop.textContent=tr('停止对齐','Stop alignment');
        dat.textContent=tr('导出时间配对 DAT','Export time pairs DAT');
    }
    function sync() {
        controls.hidden=link.value!=='physical';
        timeA.hidden=dtA.disabled=controls.hidden || a.value!=='step';
        timeB.hidden=dtB.disabled=controls.hidden || b.value!=='step';
    }
    function clear(reset) {
        controller?.abort(Error(tr('已取消对齐。','Alignment cancelled.')));
        controller=undefined;
        stop.hidden=results.hidden=true;
        if (reset) {cache=undefined;pick.replaceChildren();}
    }
    for (const node of [a,b,zero,dtA,dtB]) {
        node.addEventListener('change',()=>{clear(true);sync();invalidate();});
        if (node.type==='number') node.addEventListener('input',()=>{clear(true);invalidate();});
    }
    pick.addEventListener('change',()=>{
        if (cache && pick.value!=='') {
            frameA.value=String(cache.pairs[Number(pick.value)].a.index+1);
            void load();
        }
    });
    async function align({from,left,right,progress,inherit}) {
        frameB.value='';
        const key=JSON.stringify([a.value,b.value,dtA.value,dtB.value,zero.value,left.count,right.count,inherit,
            left.companionUnits,right.companionUnits]);
        if (cache?.key!==key) {
            clear(true);
            controller=new AbortController();stop.hidden=false;
            const {signal}=controller;
            const inspect=async (side,source,clock,dt)=>observedTimeline({
                side,read:source.read,readClocks:source.readClocks,companionUnits:source.companionUnits,
                count:source.count,clock:clock.value,dt:dt.valueAsNumber,
                segments:(await scanInput(signal,()=>source.runs?.()))??[],
                signal,progress,tr,elapsed:zero.value==='elapsed'
            });
            try {
                const first=await inspect('A',left,a,dtA);
                const shared=left===right && a.value===b.value && (a.value==='source' || dtA.valueAsNumber===dtB.valueAsNumber);
                const second=shared ? first : await inspect('B',right,b,dtB);
                signal.throwIfAborted();
                cache={key,...exactTimePairs(first,second,tr)};
                const options=cache.pairs.map(({a:x,b:y},i)=>Object.assign(el('option','',
                    x.fs+' fs · A '+(x.index+1)+' / B '+(y.index+1)),{value:String(i)}));
                pick.replaceChildren(Object.assign(el('option','',tr('选择时刻','Choose time')),{value:''}),...options);
            } finally {
                if (controller?.signal===signal) {controller=undefined;stop.hidden=true;}
            }
        }
        const {pairs,a:x,b:y}=cache;
        const i=pairs.findIndex(p=>p.a.index===from);
        pick.value=i<0?'':String(i);
        results.hidden=false;pickField.hidden=!pairs.length;dat.hidden=!save;
        summary.textContent=tr('精确配对 ','Exact matches ')+pairs.length+tr(' · 未匹配帧 ',' · Unmatched frames ')+
            'A '+(x.rows.length-pairs.length)+' / B '+(y.rows.length-pairs.length)+
            tr(' · 缺时钟 ',' · Missing clocks ')+'A '+(x.rows.length-x.observed)+' / B '+(y.rows.length-y.observed);
        const display=(side,row)=>side+tr(' 帧 ',' frame ')+(row.index+1)+tr(' · 步号 ',' · Step ')+(row.step??'—')+
            ' · '+(Number.isFinite(row.fs)?row.fs+' fs':'—');
        const label=display('A',x.rows[from]);
        if (i<0) throw Error(label+tr('：B 无同一采样时刻。未使用最近帧。',': no shared sample in B. No nearest frame substituted.'));
        return {index:pairs[i].b.index,message:label+'  /  '+display('B',pairs[i].b)};
    }
    sync();clear(true);localize();
    return {controls,results,clear,localize,sync,align};
}
