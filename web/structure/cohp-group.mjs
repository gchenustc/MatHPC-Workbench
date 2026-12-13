import {datFile,fail} from './spectra-core.mjs';
import {windowIntegral} from './lattice-math.mjs';

export function bondToken(b){
    if(!b?.shift)return null;
    const a=[b.i,b.j,...b.shift].join(','),rev=[b.j,b.i,...b.shift.map(v=>-v)].join(',');
    return a<rev?a:rev;
}

// Indices refer to total columns only. Never include the header average or
// orbital decompositions, or assume that two equal distances are one bond.
export function bondPlan(rows,{low,high,spin='sum',count='unique',membership}){
    if(!rows.length)fail('noRows');
    if(!Number.isFinite(low)||!Number.isFinite(high)||!(low<high))fail('limits');
    if(!['sum','up','down'].includes(spin))fail('spin');
    if(!['unique','records'].includes(count))fail('cohpGroup');
    const seen=new Set(),indices=new Set(),byKey=new Map(),members=[];
    for(const r of [...rows].sort((a,b)=>a.id-b.id)){
        if(r.orbital||!Number.isInteger(r.index)||r.index<0||seen.has(r.id)||indices.has(r.index))fail('cohpGroup',r.id);
        seen.add(r.id);indices.add(r.index);
        const key=count==='unique'?bondToken(r):r.id;
        if(key==null)fail('noTranslation',r.id);
        const prev=byKey.get(key);
        if(prev){
            const same=r.i===prev.i&&r.j===prev.j&&r.a===prev.a&&r.b===prev.b;
            const reverse=r.i===prev.j&&r.j===prev.i&&r.a===prev.b&&r.b===prev.a;
            if(!(same||reverse)||Math.abs(r.length-prev.length)>5.1e-4)fail('cohpRepeat',r.id);
        }else byKey.set(key,r);
        const member={id:r.id,index:r.index,first:prev?.id??r.id,values:r.values};
        if(membership){
            member.mask=membership.get(r.id);
            if(![1,2,3].includes(member.mask)||prev&&membership.get(prev.id)!==member.mask)fail('cohpGroup',r.id);
        }
        members.push(member);
    }
    return {members,low,high,spin,count,...(membership?{compare:true}:{})};
}
const close=(x,y)=>Math.abs(x-y)<=1e-8*Math.max(1,Math.abs(x),Math.abs(y));
function split(a,b,x,y,negative,positive,i){
    const w=b-a;
    if(x*y<0){
        const at=x/(x-y);
        if(x<0){negative[i]+=.5*w*x*at;positive[i]+=.5*w*y*(1-at);}
        else{positive[i]+=.5*w*x*at;negative[i]+=.5*w*y*(1-at);}
    }else if(x+y<0)negative[i]+=.5*w*(x+y);
    else positive[i]+=.5*w*(x+y);
}
function areas(negative,positive){
    if(!Number.isFinite(negative+positive)||!Number.isFinite(positive-negative))fail('numeric');
    const total=positive-negative;
    return {negative,positive,net:positive+negative,anti:total>0?100*(positive/total):null};
}

// One energy row in memory, regardless of whether the inputs are dense
// native spectra or a second pass over an immutable, compressed snapshot.
export function bondReducer(plan,spins,n){
    const {low,high,spin,count,members}=plan;
    if(n<2||!members.length)fail('limits');
    if(spins!==2&&spin==='down')fail('spin');
    const slots=new Map(members.map((r,i)=>[r.id,i]));
    const heads=members.map(r=>slots.get(r.first)),leaders=[],aliases=new Map();
    const refs=members.map(r=>r.values);
    for(const [i,r] of members.entries()){
        if(r.first===r.id){leaders.push(i);aliases.set(i,[r.id]);}
        else aliases.get(heads[i]).push(r.id);
    }
    const width=2*spins,rows=members.length;
    const buffer=new Float64Array(rows*width),previous=new Float64Array(rows);
    const negative=new Float64Array(rows),positive=new Float64Array(rows);
    const raw=new Float64Array(n),integral=new Float64Array(n);
    // Both masks use the same energy row and the same verification pass,
    // even for compressed files whose total curves do not fit in memory.
    const pair=plan.compare?[1,2].map(mask=>({mask,raw:new Float64Array(n),integral:new Float64Array(n)})):null;
    const masks=pair?Uint8Array.from(members,r=>r.mask):null;
    const firstSpin=spin==='down'?2:0,second=spins===2&&spin==='sum';
    let last=0;
    function push(row,energy){
        if(row===0&&low<energy-1e-9||row===n-1&&high>energy+1e-9||row&&energy<=last)fail('limits');
        const left=Math.max(low,last),right=Math.min(high,energy),include=row&&right>left;
        const l=include?(left-last)/(energy-last):0,r=include?(right-last)/(energy-last):0;
        const atEF=Math.abs(energy)<1e-8;
        let sum=0,ico=0;
        for(let i=0;i<rows;i++){
            const p=i*width;
            if(atEF&&refs[i])for(let s=0;s<spins;s++){
                if(Math.abs(buffer[p+2*s+1]-refs[i][s])>.002)fail('fermiMismatch',members[i].id);
            }
            if(i!==heads[i]){
                const a=heads[i]*width;
                for(let j=0;j<width;j++)if(!close(buffer[p+j],buffer[a+j]))fail('cohpRepeat',members[i].id);
                continue;
            }
            const y=buffer[p+firstSpin]+(second?buffer[p+2]:0);
            sum+=y;
            const w=buffer[p+firstSpin+1]+(second?buffer[p+3]:0);
            ico+=w;
            if(pair){
                if(masks[i]&1){pair[0].raw[row]+=y;pair[0].integral[row]+=w;}
                if(masks[i]&2){pair[1].raw[row]+=y;pair[1].integral[row]+=w;}
            }
            if(include){
                const y0=previous[i],delta=y-y0;
                split(left,right,y0+l*delta,y0+r*delta,negative,positive,i);
            }
            previous[i]=y;
        }
        if(!Number.isFinite(sum)||!Number.isFinite(ico))fail('numeric',row+1);
        if(pair&&pair.some(p=>!Number.isFinite(p.raw[row])||!Number.isFinite(p.integral[row])))fail('numeric',row+1);
        raw[row]=sum;integral[row]=ico;last=energy;
    }
    function finish(x){
        const entries=leaders.map(i=>({id:members[i].id,ids:aliases.get(i),...areas(negative[i],positive[i]),...(pair?{mask:masks[i]}:{})}));
        const combine=(y,rows)=>{
            const t=windowIntegral(x,y,low,high);
            const total=areas(t.negative,t.positive);
            const independent=areas(rows.reduce((s,r)=>s+r.negative,0),rows.reduce((s,r)=>s+r.positive,0));
            // Opposite spectra may leave only roundoff after summation.
            if(total.positive-total.negative<=1e-12*(independent.positive-independent.negative))total.anti=null;
            return {total,independent,size:rows.length};
        };
        if(pair)for(const p of pair){
            const subset=entries.filter(r=>p.mask&r.mask);
            if(!subset.length)fail('noRows');
            Object.assign(p,combine(p.raw,subset));
        }
        return {entries,...combine(raw,entries),raw,integral,low,high,count,spin,records:rows,...(pair?{pair}:{})};
    }
    return {buffer,push,finish};
}

export function streamedBonds(plan,defs,spins,n){
    const reducer=bondReducer(plan,spins,n),columns=new Map();
    for(const [slot,r] of plan.members.entries()){
        const def=defs[r.index];
        if(!def||def.id!==r.id||def.orbital||!r.index)fail('pairFiles',r.id);
        for(let s=0;s<spins;s++){
            const col=1+2*(s*defs.length+r.index),offset=2*(slot*spins+s);
            columns.set(col,offset);columns.set(col+1,offset+1);
        }
    }
    return {...reducer,columns};
}

export async function groupedBonds(data,rows,settings,{signal,progress}={}){
    signal?.throwIfAborted();
    const plan=bondPlan(rows,settings);
    const {x,spins}=data;
    if(x.length<2||plan.low<x[0]-1e-9||plan.high>x.at(-1)+1e-9)fail('limits');
    const available=new Map(data.arrays.map(c=>[c.index,c.channels]));
    const channels=plan.members.map(r=>available.get(r.index));
    if(channels.some(c=>!c)){
        if(!data.groupColumns)fail('missingCurve');
        return data.groupColumns(plan);
    }
    const {buffer,push,finish}=bondReducer(plan,spins,x.length);
    const lanes=channels.flatMap(c=>c.flatMap(s=>[s.y,s.integral]));
    if(lanes.length!==buffer.length||lanes.some(v=>v?.length!==x.length))fail('missingCurve');
    let start=Date.now();
    for(let j=0;j<x.length;j++){
        for(let i=0;i<lanes.length;i++)buffer[i]=lanes[i][j];
        push(j,x[j]);
        if(j%8===0&&Date.now()-start>=20){
            progress?.((j+1)/x.length);
            await new Promise(resolve=>setTimeout(resolve,0));signal?.throwIfAborted();start=Date.now();
        }
    }
    return finish(x);
}

export function groupOrder(entries,key){
    const by={
        net:(a,b)=>a.net-b.net,
        positive:(a,b)=>b.positive-a.positive,
        negative:(a,b)=>a.negative-b.negative,
        share:(a,b)=>(b.anti??-1)-(a.anti??-1),
        label:(a,b)=>a.id-b.id
    };
    return [...entries].sort((a,b)=>by[key](a,b)||a.id-b.id);
}
export function scaledAreas(stats,divisor){
    return {...stats,negative:stats.negative/divisor,positive:stats.positive/divisor,net:stats.net/divisor};
}
export function groupDat(type,group,model,rows,notes,mean=false,order='net'){
    const {count,low,high,spin,records,size,raw,integral,entries,total,independent}=group;
    const divisor=mean?size:1,x=model.x;
    const metadata=[...notes,'Energy relative to EF (eV) | '+low+' to '+high+' | spin '+spin+
        ' | '+(model.computed?'COHP':'pCOHP')+' | EF = '+model.fermi+' eV',
        'Count '+count+' | '+records+' records | '+size+' contributions | equal weights, total curves only. No legacy multiplicity expansion.',
        'Bonding B <= 0, antibonding A >= 0, net B+A. Antibonding share = 100*A/(A-B), undefined at zero.',
        'Finite-window piecewise linear integral with sign splitting. Separate from the supplied cumulative ICOHP.'];
    metadata.push('Combined percentages omitted if |B|+A <= 1e-12 of individual |B|+A. IDs below are records, alias>representative means counted together.');
    let line='';
    for(const entry of entries)for(const id of entry.ids){
        const key=id===entry.id?String(id):id+'>'+entry.id;
        if(line.length+key.length>460){metadata.push('Record IDs '+line);line='';}
        line+=(line?',':'')+key;
    }
    if(line)metadata.push('Record IDs '+line);
    const titles=['bonding_eV','antibonding_eV','net_eV','bonding_pct','antibonding_pct'];
    const values=r=>[r.negative,r.positive,r.net,r.anti==null?null:100-r.anti,r.anti];
    if(type==='summary')return datFile(metadata,['aggregation','normalization',...titles],
        [['combined_spectrum',total],['individual_spectra',independent]].flatMap(([key,s])=>
            [[key,'sum',...values(s)],[key,'mean',...values(scaledAreas(s,size))]]));
    if(type==='spectra'){
        const name=model.computed?'COHP':'pCOHP';
        return datFile([...metadata,'Selected curve normalization = '+(mean?'mean':'sum')+' | ICOHP retains original sign.'],
            ['E-EF_eV',name,'-'+name,'ICOHP_eV'],(function*(){
                for(let i=0;i<x.length;i++)yield [x[i],raw[i]/divisor,-raw[i]/divisor,integral[i]/divisor];
            })());
    }
    const byId=new Map(rows.map(r=>[r.id,r]));
    return datFile([...metadata,'Per-bond values. The IDs in the last column refer to records counted together. Missing shifts = NaN. Order '+order],
        ['rank','label','site_i','site_j','element_i','element_j','ta','tb','tc','distance_A',...titles,'record_ids'],
        groupOrder(entries,order).map((r,i)=>{
            const b=byId.get(r.id);const ids=r.ids.join(',');
            return [i+1,r.id,b.i+1,b.j+1,b.a,b.b,...(b.shift||[null,null,null]),b.length,...values(r),ids.length>480?'see_header':ids];
        }));
}
