import {dosOffset} from './vasp-electronic-series.mjs';
import {dosWindowReader} from './vasp-dos-grid.mjs';
import {referenceComments} from './vasp-reference-health.mjs';

const title=path=>path.split('/').filter(Boolean).slice(-2).join('/');
const clean=value=>String(value ?? '').replace(/[\t\r\n]/g,' ');
const finite=value=>Number.isFinite(value) ? value : '';
const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(7))) : '—';

function segments(path) {
    return path.gaps.reduce((ranges,flag,i)=>{
        if (flag || !ranges.length) ranges.push([i,i]);
        else ranges.at(-1)[1]=i;
        return ranges;
    },[]);
}

export function matchBandPaths(main,peer) {
    if (main?.path.kind!=='line' || peer?.path.kind!=='line') return undefined;
    const first=main.structure?.cell, second=peer.structure?.cell;
    if (!first || !second || first.some((row,i)=>row.some((x,j)=>Math.abs(x-second[i][j])>.002))) return undefined;
    const a=segments(main.path), b=segments(peer.path);
    if (a.length!==b.length) return undefined;
    const positions=new Float64Array(peer.band.nk);
    for (const [[start,end],[next,last]] of a.map((range,i)=>[range,b[i]])) {
        if ([[start,next],[end,last]].some(([i,j])=>main.band.points[i].slice(0,3)
            .some((x,k)=>Math.abs(x-peer.band.points[j][k])>1e-5))) return undefined;
        const from=main.path.positions[start], to=main.path.positions[end];
        const otherFrom=peer.path.positions[next], otherTo=peer.path.positions[last];
        if (!(to>from && otherTo>otherFrom)) return undefined;
        for (let i=next;i<=last;i++) positions[i]=from+(to-from)*(peer.path.positions[i]-otherFrom)/(otherTo-otherFrom);
    }
    return {...peer.path,positions};
}

export function integrateDos(model) {
    return integrateWindow(model,new Map());
}

function integrateWindow(model,readers) {
    if (!model?.dos.length) return [];
    return model.dos.map(row=>{
        const offset=dosOffset(row,model), {energy,values,divisor=1,fermi=0}=row;
        if (row.kind==='integral') return {row,offset,status:'选择总态密度或投影态密度进行积分。'};
        let range;
        try {
            let entry=readers.get(energy);
            if (!entry || entry.offset!==offset || entry.fermi!==fermi) {
                entry={offset,fermi,read:dosWindowReader({energy,fermi},offset)};
                readers.set(energy,entry);
            }
            range=entry.read(model.energy);
        } catch(error) {
            if (!(error instanceof RangeError)) throw error;
            return {row,offset,status:'能量网格或参考值无效。'};
        }
        const {report,overlap,partial,interpolationOnly,firstRight}=range;
        const result={row,offset,matched:report.matched,coverage:report.coverage,overlap,partial,interpolationOnly};
        if (!overlap) return {...result,status:'区间没有可积分的重叠范围。'};
        if (!Number.isFinite(divisor) || divisor<=0 || values?.length!==energy.length)
            return {...result,status:'积分数据无效。'};
        const [start,end]=overlap;
        let sum=0,correction=0;
        for (let i=firstRight;i<energy.length;i++) {
            const a=energy[i-1]-offset,b=energy[i]-offset;
            if (b<=start) continue;
            if (a>=end) break;
            const l=Math.max(a,start),r=Math.min(b,end),low=values[i-1],high=values[i];
            if (!Number.isFinite(low) || !Number.isFinite(high)) return {...result,status:'积分数据无效。'};
            const left=l===a ? low : low*((b-l)/(b-a))+high*((l-a)/(b-a));
            const right=r===b ? high : low*((b-r)/(b-a))+high*((r-a)/(b-a));
            const width=l===a && r===b ? energy[i]-energy[i-1] : r-l;
            const y=width*(left/2+right/2)-correction,next=sum+y;
            correction=(next-sum)-y;
            sum=next;
        }
        if (!Number.isFinite(sum) || !Number.isFinite(sum/divisor)) return {...result,status:'积分数据无效。'};
        const unit=(row.unit || model.dosUnit || '态 / eV').replace(/ *\/ *eV\b/,'');
        const status=interpolationOnly ? '窗内无实采点，仅插值积分。' :
            report.matched===1 ? (partial ? '仅积分实际覆盖区间，窗内仅一个实采点。' : '窗内仅一个实采点，积分含插值。') :
            partial ? '仅积分实际覆盖区间。' : '';
        return {...result,start,end,value:sum/divisor,raw:sum,unit,status};
    });
}

export function dosIntegralDat(model,rows=integrateDos(model)) {
    if (!rows.some(row=>Number.isFinite(row.value))) throw Error('当前区间没有可积分的态密度曲线。');
    const header='source\tseries\tspin\trequested_lo_eV\trequested_hi_eV\tcovered_lo_eV\tcovered_hi_eV\tintegral_raw\tintegral_normalized\tunit\treference_eV\treference_source\tnormalization\tstatus\twindow';
    return referenceComments(model).map(line=>line+'\n').join('')+
        '# piecewise linear integration of the original DOS; spin mirroring affects display only\n'+header+'\n'+rows.map(item=>{
        const {row}=item;
        return [row.source,row.label,row.spin,...(item.range || model.energy),finite(item.start),finite(item.end),finite(item.raw),finite(item.value),
            item.unit,item.offset,row.reference?.source || model.reference.source,row.basis,item.status,item.window || '当前图表范围'].map(clean).join('\t');
    }).join('\n')+'\n';
}

export function namedDosIntegrals(model,windows) {
    if (!model) return [];
    const selected=windows.length ? windows : [{name:'当前图表范围',range:model.energy}];
    const readers=new Map();
    return selected.flatMap(({name,range})=>integrateWindow({...model,energy:range},readers).map(row=>({...row,window:name,range})));
}
function validWindow(window) {
    return typeof window?.name==='string' && window.name.trim() && Array.isArray(window?.range) &&
        window.range.length===2 && window.range.every(Number.isFinite) && window.range[1]>window.range[0];
}

export function mountDosIntegral({el,button,field,saveData,notice}) {
    const view=el('details','electronic-card electronic-integrals'), body=el('div','electronic-edge-content');
    const ranges=el('div','electronic-integral-ranges'),status=el('p','vout-caption');
    let model,rows=[],windows=[];
    const name=Object.assign(el('input'),{type:'text',maxLength:45,placeholder:'例如 费米能附近'});
    const lo=Object.assign(el('input'),{type:'number',step:'any',placeholder:'自动取图表下限'});
    const hi=Object.assign(el('input'),{type:'number',step:'any',placeholder:'自动取图表上限'});
    const form=el('div','vout-actions');
    const add=button('保存积分区间',()=>{
        const label=name.value.trim(),range=[Number.isFinite(lo.valueAsNumber) ? lo.valueAsNumber : model?.energy[0],
            Number.isFinite(hi.valueAsNumber) ? hi.valueAsNumber : model?.energy[1]];
        if (!validWindow({name:label,range})) {status.textContent='请填写区间名称，并核对能量上下限。';return;}
        const previous=windows.findIndex(row=>row.name===label);
        if (previous<0 && windows.length>=12) {status.textContent='最多保存 12 个区间。';return;}
        if (previous>=0) windows[previous]={name:label,range};else windows.push({name:label,range});
        status.textContent=previous>=0 ? '已更新 '+label+'。' : '已保存 '+label+'。';
        name.value=lo.value=hi.value='';draw();
    });
    form.append(field('积分区间名称',name),field('积分起点 (eV)',lo),field('积分终点 (eV)',hi),add);
    const save=button('导出 DOS 积分 DAT',async()=>{
        if (save.disabled || !model) return;
        try {
            const result=await saveData('dos-integral',dosIntegralDat(model,rows));
            notice(result?.cancelled ? '已取消保存。' : 'DOS 积分表已保存。');
        } catch(error) {notice(error.message);}
    });
    view.append(el('summary','','DOS 区间积分'),el('p','vout-caption','可保存多个能量区间。空白上下限取图表范围，积分按原始 DOS 的符号计算。'),
        form,status,ranges,body,save);
    function draw() {
        if (!view.open) return;
        rows=namedDosIntegrals(model,windows);
        ranges.replaceChildren(...windows.map(entry=>{
            const row=el('div','vout-actions'),label=el('strong','',entry.name+' · '+entry.range.map(fmt).join(' 至 ')+' eV');
            row.append(label,button('编辑',()=>{name.value=entry.name;[lo.value,hi.value]=entry.range;name.focus();}),
                button('移除',()=>{windows=windows.filter(item=>item!==entry);draw();}));
            return row;
        }));
        const table=el('table','electronic-edge-table'),head=el('thead'),header=el('tr'),data=el('tbody');
        for (const key of ['区间','曲线','实际积分区间 (eV)','积分结果','说明','实采点数']) header.append(el('th','',key));
        head.append(header);
        for (const sample of rows) {
            const row=el('tr');
            for (const value of [sample.window,sample.row.label,Number.isFinite(sample.start) ? fmt(sample.start)+' 至 '+fmt(sample.end) : '—',
                Number.isFinite(sample.value) ? fmt(sample.value)+' '+sample.unit : '—',sample.status,
                String(sample.matched ?? '—')]) row.append(el('td','',value));
            data.append(row);
        }
        table.append(head,data);body.replaceChildren(table);save.disabled=!rows.some(row=>Number.isFinite(row.value));
    }
    view.addEventListener('toggle',draw);
    return {view,setModel(next){
        model=next;view.hidden=!next?.dos.length;
        rows=[];save.disabled=true;body.replaceChildren();status.textContent='';
        draw();
    },
        capture:()=>windows,restore(saved){windows=Array.isArray(saved) ? saved.filter(validWindow).slice(0,12) : [];draw();}};
}

export function describeComparedBand(entry) {
    const edge=entry.edges;
    return title(entry.source.path)+' · '+(edge?.gap ? edge.scope+' · '+(edge.kind==='direct' ? '直接' : '间接')+
        '带隙 '+fmt(edge.gap)+' eV · VBM '+fmt(edge.vbm-entry.reference.offset)+' eV · CBM '+fmt(edge.cbm-entry.reference.offset)+' eV' :
        edge?.status || '带隙待核对')+(entry.reference.source ? ' · 零点 '+fmt(entry.reference.offset)+' eV · '+entry.reference.source : '');
}
