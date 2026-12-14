import {dosOffset,dosValue} from './vasp-electronic-series.mjs';
import {referenceComments} from './vasp-reference-health.mjs';

const clean=value=>String(value ?? '').replace(/[\t\r\n]/g,' ');

export function originDosTable(model,grid='native') {
    if (!model?.dos.length) throw Error('请先显示可导出的 DOS 曲线。');
    const [lo,hi]=model.energy;
    const rows=model.dos.map(row=>({row,offset:dosOffset(row,model),index:0}));
    const labels=rows.map(({row})=>row.label+' ('+(row.unit || model.dosUnit)+')');
    const lines=['# DOS values as plotted; table_grid='+(grid==='first' ? 'first_series_linear' : 'native_union'),
        ...referenceComments(model),
        '# energy_window_eV='+lo+','+hi,
        ...rows.map(({row,offset},i)=>'# column_'+(i+2)+'='+clean(labels[i])+'; source='+clean(row.source)+
            '; reference_eV='+offset+'; reference_source='+clean(row.reference?.source || model.reference.source)+
            '; normalization='+(row.basis || 'cell')+'; spin='+row.spin),
        ['energy_eV',...labels.map(clean)].join('\t')];
    const at=({row,offset,index})=>row.energy[index]-offset;
    function seek(item,energy) {
        while (item.index<item.row.energy.length && at(item)<energy) item.index++;
    }
    function emit(energy,values) {
        if (lines.length>=Math.min(420000,Math.floor(4000000/(rows.length+1))))
            throw Error('导出点数过多。请缩小能量范围或减少曲线后重试。');
        lines.push([energy,...values].join('\t'));
    }

    if (grid==='first') {
        const first=rows[0];
        for (const raw of first.row.energy) {
            const energy=raw-first.offset;
            if (energy<lo || energy>hi) continue;
            emit(energy,rows.map(item=>{
                seek(item,energy);
                const {row,index,offset}=item;
                if (index===row.energy.length) return '';
                if (at(item)===energy) return dosValue(row,index);
                if (!index) return '';
                const prev=row.energy[index-1]-offset, a=dosValue(row,index-1), b=dosValue(row,index);
                return a+(b-a)*(energy-prev)/(at(item)-prev);
            }));
        }
    } else {
        for (const row of rows) seek(row,lo);
        while (true) {
            const energy=Math.min(...rows.map(item=>item.index<item.row.energy.length ? at(item) : Infinity));
            if (energy>hi) break;
            emit(energy,rows.map(item=>at(item)===energy ? dosValue(item.row,item.index++) : ''));
        }
    }
    return lines.join('\n')+'\n';
}
