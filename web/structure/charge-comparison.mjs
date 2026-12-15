// Local, explicitly keyed, final-state net charges only. No index matching,
// conversion of electron populations or translation between partition methods.
import {elementSymbol} from './visual/elements.mjs';

const elements=new Map(Array.from({length:118},(_,i)=>[elementSymbol(i+1),i+1]));
const identifier=/^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,47}$/u;
const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const number=s=>decimal.test(s) && Math.abs(Number(s))<=1e6 ? Number(s) : NaN;
const english=(_,en)=>en;
export const CHARGE_LIMIT=2*1024*1024;
export const headers={
    geometry:'case,occupied,id,element,groups,h_A,d_A',
    bader:'case,occupied,id,element,neutral_e,bader_net_e',
    mulliken:'case,occupied,id,element,neutral_e,mulliken_net_e'
};
export const handExample={
    geometry:headers.geometry+'\nDemo,1,3,Zn,adsorbate,1.6,2\nDemo,1,1,O,terminal|surface,.,2\nDemo,1,2,O,surface,.,3',
    bader:headers.bader+'\nDemo,1,1,O,6,-0.5\nDemo,1,2,O,6,-0.1\nDemo,1,3,Zn,12,+0.6',
    mulliken:headers.mulliken+'\nDemo,1,2,O,6,-0.1\nDemo,1,3,Zn,12,+0.4\nDemo,1,1,O,6,-0.3'
};
const fields=line=>line.split(/[,\t]/).map(x=>x.trim());

function readTable(text,kind,tr) {
    const header=headers[kind],ncol=header.split(',').length;
    if (!text || text.length>CHARGE_LIMIT || new TextEncoder().encode(text).length>CHARGE_LIMIT)
        throw Error(kind+tr('：请提供不超过 2 MiB 的表格。',': supply a table up to 2 MiB.'));
    const lines=text.trim().split(/\r\n?|\n/);
    if (lines.length<2 || lines.length>20001 || fields(lines[0]).join(',')!==header)
        throw Error(kind+tr('：须有 1–20,000 行，表头必须是 ',': expected 1–20,000 rows and this header: ')+header);
    return lines.slice(1).map((line,i)=>{
        const fail=(zh,en)=>{throw Error(kind+' · '+(i+2)+': '+tr(zh,en));};
        if (line.length>512) fail('单行超过 512 字符。','Line exceeds 512 characters.');
        const cells=fields(line),[sample,count,id,element,a,b,c]=cells;
        if (cells.length!==ncol || !identifier.test(sample) || !identifier.test(id) ||
            !/^(?:0|[1-9]\d{0,5})$/.test(count) || !elements.has(element))
            fail('核对列数、算例、占位数、位点 ID 和元素。','Check columns, case, occupied count, site ID and element.');
        const row={sample,count:Number(count),id,element};
        if (kind==='geometry') {
            const groups=a.split('|');
            if (groups.length>4 || new Set(groups).size!==groups.length || !groups.every(g=>identifier.test(g)))
                fail('每个位点须有 1–4 个不重复的组名。','Specify 1–4 distinct groups per site.');
            const h=b==='.' ? null : number(b),d=c==='.' ? null : number(c);
            if (h!==null && !Number.isFinite(h) || d!==null && !(d>=0))
                fail('几何量须为 Å，距离非负；缺失值填点号。','Use Å, nonnegative distance and a dot for missing values.');
            return {...row,groups,h,d};
        }
        const neutral=number(a),q=number(b);
        if (!Number.isInteger(neutral) || neutral<=0 || neutral>elements.get(element) || !Number.isFinite(q))
            fail('中性参考电子数须为正整数且不超过原子序数，并提供有符号净电荷。','Supply a positive integer neutral reference ≤ Z and signed net charge.');
        return {...row,neutral,q};
    });
}

export function compareCharges(input,tr=english) {
    const sites=new Map(),cases=new Map();
    for (const kind of Object.keys(headers)) for (const item of readTable(input[kind],kind,tr)) {
        const {sample,count,id}=item,key=sample+':'+count,siteKey=key+':'+id;
        if (!cases.has(key)) cases.set(key,{sample,count,members:[],groups:new Map(),issues:new Set()});
        const batch=cases.get(key);
        if (!sites.has(siteKey)) {
            const site={sample,count,id,issues:[]};
            sites.set(siteKey,site);batch.members.push(site);
        }
        const site=sites.get(siteKey);
        if (site[kind]) throw Error(kind+' · '+siteKey+tr('：位点重复。',': duplicate site.'));
        site[kind]=item;
    }
    const summaries=[];
    for (const {sample,count,members,groups,issues} of cases.values()) {
        const references=new Map();
        for (const site of members) {
            const {geometry:g,bader:b,mulliken:m}=site;
            for (const k of Object.keys(headers)) if (!site[k]) site.issues.push('missing_'+k);
            if (new Set([g,b,m].filter(Boolean).map(r=>r.element)).size>1) site.issues.push('element_mismatch');
            for (const r of [b,m]) if (r) {
                if (references.has(r.element) && references.get(r.element)!==r.neutral) site.issues.push('neutral_mismatch');
                else references.set(r.element,r.neutral);
            }
            for (const reason of site.issues) issues.add(reason);
            for (const group of g?.groups || []) {
                if (!groups.has(group)) groups.set(group,[]);
                groups.get(group).push(site);
            }
        }
        if (groups.has('adsorbate') && groups.get('adsorbate').length!==count) issues.add('occupancy_mismatch');
        // Never silently drop unmatched sites and report a partial sum as the group total.
        if (issues.size) {
            for (const site of members) if (!site.issues.length) site.issues.push('case_incomplete');
            continue;
        }
        for (const [group,rows] of groups) {
            const n=rows.length;
            const total=k=>rows.reduce((s,r)=>s+r[k].q,0);
            const mean=k=>rows.every(r=>r.geometry[k]!==null) ?
                rows.reduce((s,r)=>s+r.geometry[k],0)/n : null;
            const b=total('bader'),m=total('mulliken');
            summaries.push({sample,count,group,n,b,m,bMean:b/n,mMean:m/n,h:mean('h'),d:mean('d')});
        }
    }
    return {sites:[...sites.values()],cases:[...cases.values()],summaries};
}

export const chargeGroupColumns=['case','occupied','group','n','bader_sum_e','bader_mean_e','mulliken_sum_e','mulliken_mean_e','mean_h_A','mean_d_A'];
export const chargeSiteColumns=['case','occupied','id','geometry_element','groups','h_A','d_A','bader_element','bader_neutral_e','bader_net_e','mulliken_element','mulliken_neutral_e','mulliken_net_e','status'];
export const groupValues=r=>[r.sample,r.count,r.group,r.n,r.b,r.bMean,r.m,r.mMean,r.h,r.d];
export function siteValues({sample,count,id,geometry:g,bader:b,mulliken:m,issues}) {
    return [sample,count,id,g?.element,g?.groups.join('|'),g?.h,g?.d,b?.element,b?.neutral,b?.q,m?.element,m?.neutral,m?.q,issues.join('|') || 'aligned'];
}
export function chargeData(report) {
    const lines=['# Final-state net q (e) = neutral reference - assigned electrons. Positive = electron deficit.',
        '# Independent Bader and Mulliken definitions; not a transfer count. No conversion or pooling between coverages.',
        '# Groups may overlap. Missing geometry means remain blank. Unmatched cases excluded from group statistics.'];
    if (report.synthetic) lines.unshift('# Synthetic hand example only; no measured or calculated data.');
    for (const batch of report.cases) if (batch.issues.size)
        lines.push('# excluded '+batch.sample+' occupied='+batch.count+': '+[...batch.issues].join('|'));
    const append=(cols,rows,values)=>{
        lines.push(cols.join('\t'));
        for (const r of rows) lines.push(values(r).join('\t'));
    };
    append(chargeGroupColumns,report.summaries,groupValues);
    lines.push('# Individual sites');
    append(chargeSiteColumns,report.sites,siteValues);
    return lines.join('\n')+'\n';
}
