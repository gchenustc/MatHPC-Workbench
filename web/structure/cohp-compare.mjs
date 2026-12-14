import {atomSpec,datFile,fail} from './spectra-core.mjs';
import {bondToken,scaledAreas} from './cohp-group.mjs';

// Keep GUI picks and free-form ranges on the same one-based syntax.
export function toggleSite(input,index,limit,maxLength=240){
    const sites=atomSpec(input,limit);
    if(!Number.isInteger(index)||index<0||index>=limit)fail('sites');
    if(sites.has(index))sites.delete(index);else sites.add(index);
    const sorted=[...sites].sort((a,b)=>a-b),parts=[];
    for(let i=0;i<sorted.length;i++){
        const a=sorted[i];
        while(sorted[i+1]===sorted[i]+1&&sorted[i+1]-a<=10000)i++;
        parts.push(String(a+1)+(sorted[i]===a?'':'-'+(sorted[i]+1)));
    }
    const value=parts.join(',');
    if(value.length>maxLength)fail('cohpSiteLimit',maxLength);
    atomSpec(value,limit);
    return value;
}
export const maskName=mask=>['','A','B','A+B'][mask];
const groups=['A','B'];
export function bondFilter(items,{pair='',atoms='',ids='',min=0,max=Infinity,rule='any'}={},limit=1e6){
    if(!Number.isFinite(min)||min<0||!(max>min)||!(Number.isFinite(max)||max===Infinity))fail('limits');
    const sites=atomSpec(atoms,limit);
    let labels;
    if(String(ids).trim()){
        try{labels=new Set([...atomSpec(ids,1e8)].map(i=>i+1));}
        catch{fail('cohpIds');}
        const known=new Set(items.map(r=>r.id));
        for(const id of labels)if(!known.has(id))fail('cohpIds',id);
    }
    if(!['any','both','cross'].includes(rule)||rule!=='any'&&!sites.size)fail('cohpSiteRule');
    return items.filter(r=>{
        if(r.orbital||pair&&r.kind!==pair||r.length<min||r.length>=max||labels&&!labels.has(r.id))return false;
        if(!sites.size)return true;
        const a=sites.has(r.i),b=sites.has(r.j);
        return rule==='any'?a||b:rule==='both'?a&&b:a!==b;
    });
}

// Membership is determined before the spectra are loaded. A and B may have
// selected opposite aliases of the same periodic contact. Share one leader
// and validate every included alias in the common reduction.
export function compareSelection(items,filters,{count='unique',exclusive=false,limit=1e6}={}){
    if(!['unique','records'].includes(count)||filters.length!==2)fail('cohpGroup');
    const token=r=>{
        if(count==='records')return r.id;
        const key=bondToken(r);if(!key)fail('noTranslation',r.id);
        return key;
    };
    const masks=new Map(),original=new Map(),membership=new Map();
    filters.forEach((spec,j)=>{
        const selected=bondFilter(items,spec,limit);
        if(!selected.length)fail('cohpEmpty',groups[j]);
        for(const r of selected){
            const key=token(r);
            masks.set(key,(masks.get(key)||0)|(j+1));
            original.set(r.id,(original.get(r.id)||0)|(j+1));
        }
    });
    const shared=[...masks.values()].filter(v=>v===3).length;
    const rows=items.filter(r=>{
        if(!original.has(r.id))return false;
        const mask=masks.get(token(r));
        if(exclusive&&mask===3)return false;
        membership.set(r.id,mask);return true;
    });
    const sizes=[1,2].map(mask=>[...masks.values()].filter(v=>(mask&v)&&(!exclusive||v!==3)).length);
    if(sizes.includes(0))fail('cohpExclusive',groups[sizes.indexOf(0)]);
    return {rows,shared,sizes,exclusive,membership,original,filters,count};
}
export function compareValues(group,mean=false,key='total'){
    if(!group.pair||!['total','independent'].includes(key))fail('cohpGroup');
    const parts=group.pair.map(s=>scaledAreas(s[key],mean?s.size:1));
    const [a,b]=parts;
    return [...parts,{negative:a.negative-b.negative,positive:a.positive-b.positive,net:a.net-b.net,
        anti:a.anti==null||b.anti==null?null:a.anti-b.anti}];
}
export function contrastCurves(group,key='minus',mean=false){
    if(!group.pair||!['minus','raw','integral'].includes(key))fail('cohpGroup');
    const [a,b]=group.pair.map(p=>{
        const factor=(key==='minus'?-1:1)/(mean?p.size:1);
        return Float64Array.from(key==='integral'?p.integral:p.raw,x=>x*factor);
    });
    return [a,b,Float64Array.from(a,(v,j)=>v-b[j])];
}

// Fixed origin and half-open bins. Snap only values within floating point
// roundoff of an integer, e.g. 0.3 / 0.1 on a binary machine.
const indexOf=(value,width)=>{
    const x=value/width,r=Math.round(x);
    if(!Number.isSafeInteger(r))fail('cohpBin');
    return Math.abs(x-r)<8*Number.EPSILON*Math.max(1,x)?r:Math.floor(x);
};
export function bondBins(group,byId,{by='both',width=.25}={}){
    const distances=by!=='element';
    if(!['both','element','length'].includes(by)||distances&&!(Number.isFinite(width)&&width>=.00001&&width<=1e4))fail('cohpBin');
    const bins=new Map();
    for(const r of group.entries){
        const bond=byId.get(r.id);
        if(!bond||!(Number.isFinite(bond.length)&&bond.length>=0))fail('cohpGroup');
        const pair=by==='length'?'*':bond.kind,k=distances?indexOf(bond.length,width):null;
        for(const series of group.pair?[1,2]:[0]){
            if(series&&!(series&r.mask))continue;
            const id=series+'/'+pair+'/'+k;
            if(!bins.has(id))bins.set(id,{
                series:groups[series-1]||'all',pair,lo:k==null?null:k*width,hi:k==null?null:(k+1)*width,
                n:0,length:0,negative:0,positive:0,net:0,mean:0,m2:0,top:r,members:[]
            });
            const b=bins.get(id);
            b.members.push(r);
            b.n++;b.length+=(bond.length-b.length)/b.n;b.negative+=r.negative;b.positive+=r.positive;b.net+=r.net;
            const delta=r.net-b.mean;
            b.mean+=delta/b.n;b.m2+=delta*(r.net-b.mean);
            if(r.net<b.top.net)b.top=r;
        }
    }
    for(const b of bins.values()){
        const amount=b.positive-b.negative;
        b.anti=amount>0?b.positive/amount*100:null;
        b.sd=b.n>1?Math.sqrt(Math.max(0,b.m2/(b.n-1))):null;
    }
    return [...bins.values()].sort((a,b)=>a.pair.localeCompare(b.pair,'en')||a.lo-b.lo||a.series.localeCompare(b.series));
}

// bondBins orders each category by group. Join on the actual bin edges,
// never a rounded tick label or the row position in a filtered table.
export function alignedBins(bins){
    const results=[];
    for(const b of bins){
        let r=results.at(-1);
        if(!r||r.pair!==b.pair||r.lo!==b.lo||r.hi!==b.hi){
            r={pair:b.pair,lo:b.lo,hi:b.hi};results.push(r);
        }
        if(!groups.includes(b.series)||r[b.series])fail('cohpGroup');
        r[b.series]=b;
    }
    const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?a-b:null;
    for(const r of results){
        r.net=delta(r.A?.net,r.B?.net);r.mean=delta(r.A?.mean,r.B?.mean);
        r.anti=delta(r.A?.anti,r.B?.anti);
    }
    return results;
}

function context(group,source,selection){
    const meta=[...source,'Raw signed COHP. E-EF (eV) window '+group.low+' to '+group.high+' | spin '+group.spin+
        ' | count '+group.count+' | only total curves, no multiplicity expansion.',
        'Negative area is bonding, positive area is antibonding. Net = negative + positive. Antibonding share = 100*positive/(positive-negative). Undefined shares use NaN.'];
    if(selection){
        const {filters,sizes,shared,exclusive}=selection;
        meta.push('Same snapshot. Group counts A = '+sizes[0]+', B = '+sizes[1]+'. Shared before exclusion = '+shared+' | '+
            (exclusive?'omitted from both':'included once in each group')+'.');
        for(const [k,f] of filters.entries()){
            meta.push(groups[k]+' | '+(f.pair||'all pairs')+' | ['+(f.min??0)+', '+(f.max??Infinity)+') A | endpoints '+(f.rule||'any'));
            for(const key of ['atoms','ids'])if(f[key])meta.push(groups[k]+' '+key+' '+f[key]);
        }
    }
    // Keep IDs in bounded comment lines even if the list spans many pages.
    let line='';
    for(const e of group.entries)for(const id of e.ids){
        const part=(selection?maskName(selection.original.get(id))+':':'')+id+(id===e.id?'':'>'+e.id);
        if(line.length+part.length>450){meta.push('Record IDs '+line);line='';}
        line+=(line?',':'')+part;
    }
    meta.push('ID convention: filter group when shown, record ID, then >leader for reverse/duplicate aliases.','Record IDs '+line);
    return meta;
}
export function binsDat(bins,group,settings,notes,selection){
    if(!bins?.length)fail('noRows');
    return datFile([...context(group,notes,selection),'Grouped by '+settings.by+' | '+
        (settings.by==='element'?'No distance intervals.':'Width '+settings.width+' Angstrom from zero. Intervals include left bound and exclude right bound.'),
        'Sign-split per bond, then summed. sd is sample standard deviation of net integrals (NaN when n=1), not uncertainty. Only nonempty bins.',
        'The lowest net record links to the bond table. * groups all element pairs.'],
        ['group','pair','left_A','right_A','count','mean_length_A','sum_bonding_eV','sum_antibonding_eV','sum_net_eV',
            'mean_net_eV','sd_net_eV','antibonding_pct','lowest_net_ID'],
        bins.map(b=>[b.series,b.pair,b.lo,b.hi,b.n,b.length,b.negative,b.positive,b.net,b.mean,b.sd,b.anti,b.top.id]));
}
export function binMembersDat(bins,group,settings,byId,notes,selection){
    if(!bins?.length)fail('noRows');
    return datFile([...context(group,notes,selection),
        'Grouped by '+settings.by+'; one row per counted member of each nonempty bin. A shared member contributes once to each included series.',
        'Translation applies to site j. Merged IDs are aliases, not extra bonds. Signed integrals are per member, not the bin mean.'],
        ['group','pair','left_A','right_A','leader_ID','effective_membership','site_i','site_j','element_i','element_j',
            'ta','tb','tc','distance_A','bonding_eV','antibonding_eV','net_eV','antibonding_pct','source_IDs'],
        (function*(){
            for(const bin of bins)for(const entry of bin.members){
                const bond=byId.get(entry.id);
                const ids=entry.ids.map(id=>(selection?maskName(selection.original.get(id))+':':'')+id);
                yield [bin.series,bin.pair,bin.lo,bin.hi,entry.id,maskName(entry.mask)||'all',
                    bond.i+1,bond.j+1,bond.a,bond.b,...(bond.shift||[null,null,null]),bond.length,
                    entry.negative,entry.positive,entry.net,entry.anti,ids.join(',')];
            }
        })());
}
export function alignedDat(rows,group,settings,notes,selection){
    if(!rows?.length||!group.pair||!selection)fail('noRows');
    return datFile([...context(group,notes,selection),'Grouped by '+settings.by+
        (settings.by==='element'?'':' | width '+settings.width+' Angstrom from zero. Left closed, right open.'),
        'Sign split per bond. A minus B requires data on both sides of the same bin. Missing values are NaN.',
        'Antibonding share difference is in percentage points. A single bin can contain shared bonds.'],
        ['pair','left_A','right_A','n_A','n_B','sum_A_eV','sum_B_eV','sum_diff_eV','mean_A_eV','mean_B_eV','mean_diff_eV',
            'anti_A_pct','anti_B_pct','anti_diff_pp','lowest_A_ID','lowest_B_ID'],
        (function*(){
            for(const r of rows){
                const {A:a,B:b}=r;
                yield [r.pair,r.lo,r.hi,a?.n,b?.n,a?.net,b?.net,r.net,a?.mean,b?.mean,r.mean,a?.anti,b?.anti,r.anti,a?.top.id,b?.top.id];
            }
        })());
}

export function comparisonDat(type,group,selection,model,notes,mean){
    const metadata=[...context(group,notes,selection),'EF = '+model.fermi+' eV | '+(model.computed?'COHP':'pCOHP'),
        'Difference is A minus B, never treated as a new bond. Means use each group count. The cumulative columns keep the source sign.'];
    if(type==='summary'){
        const rows=[];
        for(const aggregation of ['total','independent'])for(const average of [false,true])
            compareValues(group,average,aggregation).forEach((s,i)=>rows.push([aggregation,average?'mean':'sum',groups[i]||'A-B',
                i===2?null:group.pair[i].size,s.negative,s.positive,s.net,s.anti]));
        return datFile([...metadata,'total = combine first | independent = split each bond first | share difference in percentage points.'],
            ['method','normalization','group','count','bonding_eV','antibonding_eV','net_eV','anti_pct_or_delta_pp'],rows);
    }
    if(type==='members'){
        const entries=new Map(group.entries.flatMap(e=>e.ids.map(id=>[id,e])));
        return datFile([...metadata,'One row per selected record. Use only leader=1 for sums. Source matches can differ from group membership after merging aliases.'],
            ['id','source_match','counted_in','representative','leader','site_i','site_j','element_i','element_j',
                'ta','tb','tc','length_A','bonding_eV','antibonding_eV','net_eV','anti_pct'],
            selection.rows.map(b=>{
                const r=entries.get(b.id);
                return [b.id,maskName(selection.original.get(b.id)),maskName(r.mask),r.id,+(r.id===b.id),
                    b.i+1,b.j+1,b.a,b.b,...(b.shift||[null,null,null]),b.length,r.negative,r.positive,r.net,r.anti];
            }));
    }
    if(type!=='curves')fail('cohpGroup');
    const raw=contrastCurves(group,'raw',mean),ico=contrastCurves(group,'integral',mean);
    return datFile([...metadata,'Curve normalization = '+(mean?'mean':'sum')+'. First three spectral columns use raw sign.'],
        ['E-EF_eV','COHP_A','COHP_B','COHP_A-B','ICOHP_A_eV','ICOHP_B_eV','ICOHP_A-B_eV'],
        (function*(){for(let j=0;j<model.x.length;j++)yield [model.x[j],...raw.map(c=>c[j]),...ico.map(c=>c[j])];})());
}
