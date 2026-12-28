import {byteRange} from './input-output-estimate.mjs';

// Shared by the quick preview and detailed editors. Keep the summary mounted
// across changes so keyboard focus and the user's open/closed choice survive.
export function outputBudget(doc,tr,compact=false){
    const el=(tag,cls='')=>{const n=doc.createElement(tag);n.className=cls;return n;};
    const volume=el('span','ip-volume'),breakdown=el('details','ip-budget'),label=el('summary');
    const caption=el('span');
    label.append(caption);
    if(compact)label.append(volume);
    breakdown.hidden=true;
    breakdown.append(label);
    function show(estimate,engine){
        if(engine){
            volume.dataset.outputEstimate=engine;
            breakdown.dataset.outputBudget=engine;
        }
        while(breakdown.lastChild!==label)breakdown.lastChild.remove();
        if(!estimate){
            volume.textContent=caption.textContent='';
            volume.hidden=breakdown.hidden=true;
            return;
        }
        volume.hidden=breakdown.hidden=false;
        const {rows,atoms,low,high,notes}=estimate;
        volume.textContent=tr('所列文本约 ','Listed text ≈ ')+byteRange(low,high);
        volume.dataset.level=high>=1024**3?'large':'normal';
        caption.textContent=compact?tr('输出估算','Output estimate'):tr('估算明细','Output estimates')+' · '+atoms+tr(' 个原子',' atoms');
        const renderLine=(item,prefix='')=>{
            const line=el('div','ip-budget-line'),key=el('strong'),info=el('span'),space=el('span');
            key.textContent=prefix+item.name;
            const units=item.records?tr(' 行',' rows'):tr(' 帧',' frames');
            info.textContent=item.n+units+(item.cols?' · '+item.cols+tr(' 列',' columns'):'')+
                (item.stride?' · '+tr('每 ','every ')+item.stride+tr(' 步',' steps'):'');
            space.textContent=byteRange(item.low,item.high);
            line.append(key,info,space);
            return line;
        };
        const records=[];
        if(estimate.stageCount){
            for(let i=1;i<=estimate.stageCount;i++){
                const batch=rows.filter(r=>r.stage===i);
                const title=tr('第 '+i+' 段','Stage '+i)+' · ';
                if(batch.length===1){records.push(renderLine(batch[0],title));continue;}
                const stage=el('details'),heading=el('summary');
                const sum=key=>batch.reduce((total,r)=>total+r[key],0);
                heading.textContent=title+byteRange(sum('low'),sum('high'));
                stage.append(heading,...batch.map(r=>renderLine(r)));
                records.push(stage);
            }
        }else for(const item of rows)records.push(renderLine(item));
        const scopeNote=el('p');
        scopeNote.textContent=notes.map(x=>tr(...x)).join(' ');
        breakdown.append(...records,scopeNote);
    }
    return {volume,breakdown,show};
}
