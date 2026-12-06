import {summarize} from './vasp-output-series.mjs';

const domains = ['temperature','pressure','volume','forceMax'];
const units = {temperature:'K',volume:'A3',forceMax:'eV_A'};
const valueAt = (row,key) => row.data[key] ?? row.supplement?.[key];

/** File timestamps are in ps. Each available energy record contributes equally. */
export function fitEnergyDrift(pairs) {
    if (pairs.length < 3) return null;
    const [t0,e0] = pairs[0];
    let n=0,mx=0,my=0,xx=0,yy=0,xy=0;
    for (const [time,energy] of pairs) {
        const x=time-t0,y=energy-e0,dx=x-mx,dy=y-my;
        mx+=dx/++n; my+=dy/n;
        xx+=dx*(x-mx); yy+=dy*(y-my); xy+=dx*(y-my);
    }
    const [lastTime,lastEnergy]=pairs.at(-1);
    if (!(xx>0) || !(lastTime>t0)) return null;
    const slope=xy/xx, constant=e0+my-slope*mx;
    if (!Number.isFinite(slope) || !Number.isFinite(constant)) return null;
    return {n,slope,rSquared:yy>0 ? Math.max(0,Math.min(1,xy*xy/(xx*yy))) : undefined,
        first:t0,last:lastTime,delta:lastEnergy-e0,firstFit:constant,lastFit:constant+slope*(lastTime-t0),
        value:time=>constant+slope*(time-t0)};
}

export function compareMdIntervals(rows,{axis,intervals,energyKey,pressureUnit='kbar',atomCount}) {
    const scale=pressureUnit==='GPa' ? .1 : 1;
    const timed=rows.flatMap(row=>{
        const time=axis.value(row);
        return Number.isFinite(time) ? [{row,time}] : [];
    });
    return intervals.map(({key,start,end})=>{
        if (!Number.isFinite(start) || !Number.isFinite(end) || start>end)
            throw Error('区间 '+key+' 的起止时间无效。');
        const selected=timed.filter(item=>item.time>=start && item.time<=end);
        const stats=Object.fromEntries(domains.map(name=>[name,summarize(selected.map(({row})=>{
            const value=valueAt(row,name);
            return name==='pressure' && Number.isFinite(value) ? value*scale : value;
        }))]));
        const pairs=[];
        for (const {time,row} of selected) {
            const energy=valueAt(row,energyKey);
            if (Number.isFinite(energy)) pairs.push([time,energy]);
        }
        const fit=fitEnergyDrift(pairs), nions=Number.isSafeInteger(atomCount) && atomCount>0 ? atomCount : undefined;
        return {key,start,end,stats,fit,samples:selected.length,energySamples:pairs.length,
            slopePerAtom:fit && nions ? fit.slope*1000/nions : undefined,pressureUnit,energyKey};
    });
}

export function intervalSummaryDat(intervals) {
    if (!intervals.length) throw Error('请先计算区间统计。');
    const cols=['interval','time_start_ps','time_end_ps','records'];
    for (const name of domains) {
        const unit=units[name] || intervals[0].pressureUnit;
        cols.push(name+'_samples',name+'_mean_'+unit,name+'_std_'+unit);
    }
    cols.push('energy_source','energy_samples','fit_start_ps','fit_end_ps','slope_eV_ps','slope_meV_atom_ps','R_squared','end_minus_start_eV');
    return tabulate(cols,intervals.map(row=>[
        row.key,row.start,row.end,row.samples,
        ...domains.flatMap(name=>[row.stats[name]?.n || 0,row.stats[name]?.mean,row.stats[name]?.std]),
        row.energyKey==='etotal' ? 'ETOTAL' : 'TOTEN',row.energySamples,row.fit?.first,row.fit?.last,
        row.fit?.slope,row.slopePerAtom,row.fit?.rSquared,row.fit?.delta
    ]));
}

export function intervalCurvesDat(rows,axis,intervals,energyKey) {
    const name=energyKey==='etotal' ? 'ETOTAL' : 'TOTEN';
    const selected=rows.filter(row=>{
        const x=axis.value(row);
        return Number.isFinite(x) && intervals.some(item=>x>=item.start && x<=item.end);
    });
    return tabulate(['time_ps','ionic_step',name+'_eV',...intervals.map(row=>name+'_fit_'+row.key+'_eV')],
        selected.map(row=>{
            const x=axis.value(row);
            return [x,row.step,valueAt(row,energyKey),...intervals.map(({fit})=>
                fit && x>=fit.first && x<=fit.last ? fit.value(x) : undefined)];
        }));
}

function tabulate(columns,rows) {
    return [columns.join('\t'),...rows.map(row=>row.map(value=>
        typeof value==='string' || Number.isFinite(value) ? value : '').join('\t'))].join('\n')+'\n';
}
