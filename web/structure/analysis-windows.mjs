import {rdfFirstShell} from './rdf.mjs';
import {fitDiffusion} from './msd.mjs';

// Partition the actual stride lattice, not the unstrided interval. The combined
// curve is computed by the same worker over all samples, not a mean of means.
export function rdfThirds(start,end,stride,names) {
    if (![start,end,stride].every(Number.isSafeInteger) || start<0 || end<start || stride<1) return null;
    const n=Math.floor((end-start)/stride)+1;
    if (n<3) return null;
    const frame=i=>start+i*stride;
    const split=[0,Math.round(n/3),Math.round(2*n/3),n];
    return names.map((name,i)=>({name,start:i ? frame(split[i-1]) : start,end:frame((i ? split[i] : n)-1)}));
}

// Use ONE common radius for a pair. A moving cutoff can itself introduce a
// change in coordination. The cumulative array includes the bin centres.
export function rdfSegmentStats(result,reference) {
    const curves=result.series.filter(row=>row.a===reference.a && row.b===reference.b);
    const peak=result.mode==='counts' ? null : rdfFirstShell(result,curves[0]);
    const cutoff=peak?.valley ?? result.cutoff;
    const index=result.coordinationRadii.indexOf(cutoff);
    const rows=curves.map(row=>({
        window:row.window,label:row.label,samples:row.samples,coordSamples:row.coordSamples,centers:row.centers,
        cn:row.integral[index],peak:result.mode==='counts' ? null : rdfFirstShell(result,row)?.peak ?? null
    }));
    const segments=rows.slice(1);
    const enough=segments.length===3 && segments.every(row=>row.samples>=2 && row.coordSamples>=2);
    const span=key=>{
        const values=segments.map(row=>row[key]);
        return enough && values.every(Number.isFinite) ? Math.max(...values)-Math.min(...values) : null;
    };
    return {rows,enough,cutoff,firstShell:peak?.valley!=null,cnSpan:span('cn'),peakSpan:span('peak')};
}

// Residual RMS = sqrt(SSE/n), not a standard error. Center y - slope*x
// before taking the norm to avoid subtracting a large fitted intercept.
function residualRms(times,values,left,n,slope) {
    let mean=0,sum=0;
    for (let i=0;i<n;i++) {
        const error=(values[left+i]-values[left])-slope*(times[left+i]-times[left]);
        const delta=error-mean;
        mean+=delta/(i+1);
        sum+=delta*(error-mean);
    }
    return Math.sqrt(sum/n);
}

export function compareMsdWindows(result,selected,windows) {
    const channels=result.channels.filter(row=>selected.has(row.key));
    if (!channels.length) return {error:'selection'};
    const fits=[];
    for (const [i,[start,end]] of windows.entries()) {
        const window='ABC'[i];
        if (![start,end].every(Number.isFinite) || start<0 || end<=start || end>result.times.at(-1)+2*Number.EPSILON*end)
            return {error:'bounds',window};
        // Reuse the production fit, including its decimal endpoint tolerance.
        let fit;
        try {fit=fitDiffusion(result,selected,start,end);}
        catch (err) {return {error:err instanceof RangeError ? 'overflow' : 'short',window};}
        if (fits.some(row=>row.start===fit.start && row.end===fit.end)) return {error:'duplicate',window};
        fits.push({...fit,left:result.times.indexOf(fit.start),window});
    }
    const curves=channels.map(({key,label,values},i)=>{
        const rows=fits.map(({window,left,start,end,points,origins,fits})=>{
            const {slope,review}=fits[i];
            return {window,start,end,points,origins,slope,review,rmse:residualRms(result.times,values,left,points,slope)};
        });
        const slopes=rows.map(row=>row.slope);
        const span=Math.max(...slopes)-Math.min(...slopes);
        const scale=Math.max(...slopes.map(Math.abs));
        return {key,label,rows,span,relative:scale ? span/scale : null};
    });
    if (curves.some(curve=>!Number.isFinite(curve.span) || curve.rows.some(row=>!Number.isFinite(row.rmse))))
        return {error:'overflow'};
    return {curves};
}

export function withWindowNotes(data,notes) {
    if (!notes.length) return data;
    const end=data.indexOf('\n');
    return data.slice(0,end)+notes.map(line=>'\n# '+line.replace(/[\r\n\t\u2028\u2029]/g,' ')).join('')+data.slice(end);
}

export function rdfWindowNotes(result,selected) {
    const notes=[];
    for (const row of result.series) {
        if (row.window!==result.windows[0].name) continue;
        const stats=rdfSegmentStats(result,row);
        if (!stats.rows.every(item=>selected.has(item.label))) continue;
        notes.push(row.label+'; common '+(stats.firstShell ? 'first minimum' : 'user cutoff')+'='+stats.cutoff+' '+result.units+
            '; segment CN span='+(stats.cnSpan ?? 'n/a')+'; segment peak span='+(stats.peakSpan ?? 'n/a')+
            '; descriptive only, not independent-sample errors');
        for (const part of stats.rows) notes.push(part.label+'; distribution frames='+part.samples+'; coordination frames='+part.coordSamples+
            '; centers='+part.centers+'; CN='+part.cn+'; first peak='+(part.peak ?? 'n/a'));
    }
    return notes;
}

export function msdWindowNotes(result,report) {
    if (!report?.curves) return [];
    const notes=['Manual MSD window comparison; slope in '+result.unit+'/'+result.timeUnit+'; RMSE in '+result.unit+
        '; these slopes are not diffusion coefficients.'];
    for (const {key,span,relative,rows} of report.curves) {
        notes.push(key+'; slope span='+span+'; span/max(abs(slope))='+(relative ?? 'n/a'));
        for (const row of rows) notes.push(key+' '+row.window+': '+row.start+' to '+row.end+' '+result.timeUnit+
            '; n='+row.points+'; origins='+row.origins.join(' to ')+'; slope='+row.slope+'; RMSE='+row.rmse+
            (row.review ? '; review linearity/growth' : ''));
    }
    return notes;
}

export function comparisonTable(el,caption,headers,rows) {
    const box=el('div','swb-compare-data');
    const table=el('table','swb-compare-table');
    const head=el('thead'),body=el('tbody'),line=el('tr');
    for (const title of headers) line.append(Object.assign(el('th','',title),{scope:'col'}));
    head.append(line);
    for (const row of rows) {
        const tr=el('tr');
        row.forEach((value,i)=>tr.append(i ? el('td','',String(value)) : Object.assign(el('th','',value),{scope:'row'})));
        body.append(tr);
    }
    table.append(el('caption','',caption),head,body);
    box.append(table);
    return box;
}
