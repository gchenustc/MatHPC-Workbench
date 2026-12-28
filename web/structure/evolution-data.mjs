import {scanAxis} from './evolution-thermo.mjs';
import {clockInterval} from './trajectory-clock.mjs';
import {isAngstrom} from './visual/bonds.mjs';
const clean=x=>String(x??'').replace(/[\r\n\t]/g,' ');
// Export round-trippable numbers. Display rounding can merge adjacent
// timestamps, integer step keys and log matches in long trajectories.
const number=x=>Number.isFinite(x)?String(x):'NaN';
const field=x=>typeof x==='number'?number(x):clean(x);
const line=values=>values.map(field).join('\t');
const joined=a=>a.join('\n')+'\n';
const palette=['#2572d8','#e57829','#07957d','#a364d6','#ce5469','#258da2','#c08518','#6e80c8'];
export const networkColors=['#27bba9','#5590f4','#e49a33','#ad78ed'];
export const eventColors=['#18caa0','#f06945','#b385ef'];
export const groupColor=i=>palette[i%palette.length];

function baseFields(tr){
    return [
        ['bonds',tr('键数','Bonds')],['formed',tr('成键','Formed')],['broken',tr('断键','Broken')],
        ['cn',tr('平均配位数','Mean coordination')],
        ['molecules',tr('有限分子 / 团簇','Finite clusters')],['isolated',tr('孤立原子','Isolated atoms')],
        ['largestFinite',tr('最大有限团簇','Largest finite cluster')],
        ['netPct',tr('网络原子占比','Network fraction'),'%'],
        ['chains',tr('一维网络','1D networks')],['sheets',tr('二维网络','2D networks')],
        ['frameworks',tr('三维网络','3D networks')],['netAtoms',tr('周期网络原子','Network atoms')],
        ['largestNet',tr('最大网络原子数','Largest network')],['rings',tr('最短路径环数','Shortest-path rings')]
    ];
}
export function logTitle(c,tr){
    const name=({'log-temperature':tr('温度','Temperature'),'log-pressure':tr('压力','Pressure'),
        'log-volume':tr('日志体积 / 面积','Log volume / area'),'log-conserved':tr('守恒量','Conserved'),
        'log-kinetic':tr('动能','Kinetic energy')})[c.id]||c.label;
    return name;
}
export function axisTitle(axis,tr){
    return axis.unit==='frame'?tr('原始帧','Source frame'):axis.unit==='step'?tr('模拟步','Step'):
        (['relative','manualStep','manualFrame'].includes(axis.basis)?tr('相对时间','Elapsed time'):tr('时间','Time'))+' ('+axis.unit+')';
}
// Materialize only selected series. A dissociating system can have many
// distinct formulae over time, most present in only a handful of frames.
export function evolutionChannels(scan,link,manual,tr){
    const {rows}=scan,axis=scanAxis(rows,link,manual),channels=[];
    const add=(id,label,unit,value,gaps,meta)=>channels.push({id,label,unit,value,gaps,meta,
        color:groupColor(channels.length)});
    for(const col of link?.columns||[])add(col.id,logTitle(col,tr),col.unit,(_,k)=>col.values[k],link.gaps,col.label);
    if(rows.some(r=>Number.isFinite(r.cp2kEnergy)))add('cp2kEnergy','E (CP2K)','Ha',r=>r.cp2kEnergy);
    if(rows.some(r=>Number.isFinite(r.volume)))add('volume',tr('晶胞体积','Cell volume'),scan.unit+'³',r=>r.volume);
    for(const [id,label,unit] of baseFields(tr)){
        if(id==='rings' && !rows.some(r=>r.ringCounts))continue;
        add(id,label,unit||'',r=>r[id]);
    }
    const max=rows.find(r=>r.ringCounts)?.ringCounts?.length||0;
    for(let i=3;i<max;i++)add('ring'+i,i+tr(' 元环','-rings'),'',r=>r.ringCounts?.[i]);
    const species=new Map(),pairs=new Map();
    for(const row of rows){
        for(const [key,count] of row.species)species.set(key,(species.get(key)||0)+count);
        for(const [key,count] of row.pairs)pairs.set(key,(pairs.get(key)||0)+count);
    }
    const ordered=map=>[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    for(const [name] of ordered(species))add('species_'+name,tr('有限组分 ','Finite ')+name,'',r=>r.species.get(name)||0);
    for(const [pair] of ordered(pairs))add('pair_'+pair,pair+tr(' 键',' bonds'),'',r=>r.pairs.get(pair)||0);
    return {axis,channels};
}
export function seriesFor(scan,channel){
    return {...channel,y:Float64Array.from(scan.rows,(row,i)=>channel.value(row,i)??NaN)};
}
export function rateInfo(scan,axis,pair){
    const x=axis.x,span=clockInterval(x[0],x.at(-1));
    let births=0,deaths=0,samples=0,sum=0;
    for(const item of scan.intervals){
        if(pair && item.pair!==pair)continue;
        if(item.first>0)births++;
        if(item.end!==null)deaths++;
        if(item.first>0 && item.end!==null){sum+=clockInterval(x[item.first],x[item.end]);samples++;}
    }
    return {births,deaths,formationRate:births/span,breakRate:deaths/span,
        samples,mean:samples?sum/samples:NaN};
}
function header(scan,axis,link){
    const lines=['# MatHPC Workbench | network evolution',
        '# distance_unit='+clean(scan.unit)+' periodic_abc='+scan.axes.map(Number).join('')+
        ' identity='+(scan.byId?'file_id':'confirmed_row')+' persistence_samples='+scan.persistence,
        '# distance_cutoffs='+[...scan.rules].map(([p,r])=>clean(p)+'='+r).join(' '),
        '# Shortest-path rings per input cell. Finite clusters contain >=2 atoms. Species include isolated atoms.',
        '# Instantaneous graph counts. Events require consecutive samples. Excluded ambiguous pairs='+scan.excluded,
        '# Axis='+axis.basis+' unit='+axis.unit+(axis.dt!==undefined?' dt='+axis.dt:'')];
    if(link)lines.push('# Log='+clean(link.name)+' engine='+link.engine+' run='+link.segment+' SHA256_token='+clean(link.signature),
        '# Log match='+ (link.manual?'first '+link.manual.first+' stride '+link.manual.stride+' per source frame':'exact step')+
            ' matched='+link.matches+'/'+scan.rows.length);
    return lines;
}
export function evolutionDat(scan,axis,link,channels){
    const columns=channels.map(c=>c.id+(c.unit?'['+c.unit+']':''));
    if(!columns.length || scan.rows.length*(columns.length+5)>3200000)throw Error('导出内容过大，请减少曲线或缩小帧范围。');
    const lines=header(scan,axis,link);
    for(const c of channels)if(c.meta)lines.push('# '+clean(c.id)+' = '+clean(c.meta));
    lines.push(line(['# frame','step','axis['+axis.unit+']','log_step','log_record',...columns]));
    scan.rows.forEach((r,k)=>{
        const j=link?.records[k];
        lines.push(line([r.frame,r.step??NaN,axis.x[k],j>=0?link.keys[k]:NaN,j>=0?j+1:NaN,
            ...channels.map(c=>c.value(r,k)??NaN)]));
    });
    return joined(lines);
}
export function populationsDat(scan,axis,link){
    const lines=header(scan,axis,link);
    lines.push('# Only nonzero formula and bond populations listed per frame.',
        '# frame\tstep\taxis['+axis.unit+']\tkind\tlabel\tcount');
    scan.rows.forEach((r,k)=>{
        for(const name of ['species','pairs'])for(const [key,n] of r[name])
            lines.push(line([r.frame,r.step??NaN,axis.x[k],name,key,n]));
    });
    return joined(lines);
}
export function contactDat(scan,axis,link,pair,eventsOnly=false,type='all'){
    const lines=header(scan,axis,link);
    const x=axis.x,frame=k=>scan.rows[k]?.frame??NaN;
    lines.push('# Identity keys are source IDs or 1-based confirmed rows. Crossing precision is one sampling interval.',
        '# Lifetime = first absent minus first present. Left/right censored intervals have unknown full lifetime.');
    if(eventsOnly){
        lines.push('# event\tatom_a\tatom_b\telements\tframe\tstep\taxis['+axis.unit+']\tconfirmed_frame');
        for(const {ref,k,formed} of scan.events){
            const b=scan.intervals[ref];
            if((!pair || b.pair===pair) && (type==='all'||formed===(type==='formed')))lines.push(line([formed?'formed':'broken',scan.ids[b.i],scan.ids[b.j],b.pair,
                frame(k),scan.rows[k].step??NaN,x[k],frame(k+scan.persistence-1)]));
        }
    }else{
        lines.push('# atom_a\tatom_b\telements\tfirst_frame\tlast_observed_frame\tfirst_absent_frame\tpresent_samples\tleft_censored\tright_censored\tlifetime['+axis.unit+']');
        for(const b of scan.intervals){
            if(pair && b.pair!==pair)continue;
            lines.push(line([scan.ids[b.i],scan.ids[b.j],b.pair,frame(b.first),frame(b.last),frame(b.end),
                b.seen,+!b.first,+(b.end===null),b.first && b.end!==null?clockInterval(x[b.first],x[b.end]):NaN]));
        }
    }
    return joined(lines);
}
export function networkDat(detail,frame,type){
    const {row,axes,rules,labels,group,dim,cn,clusters,offsets,rings}=detail;
    const lines=['# MatHPC Workbench | input frame='+row.frame+' step='+(row.step??'NaN')+
        ' periodic_abc='+axes.map(Number).join('')+' distance_unit='+clean(isAngstrom(frame)?'Å':frame.sourceUnits||'native'),
        '# distance_cutoffs='+[...rules].map(([p,r])=>clean(p)+'='+r).join(' ')];
    if(type==='bonds'){
        lines.push('# Site numbers refer to input rows, image translation applies to site_b.',
            '# site_a\tsite_b\telements\timage_a\timage_b\timage_c\tdistance');
        for(const e of detail.edges)lines.push(line([e.i+1,e.j+1,e.pair,...e.shift,e.length]));
    }else{
        const sizes=(rings.counts||[]).map((_,i)=>i).slice(3);
        lines.push('# 0 = finite. 1, 2, 3 = periodic translation rank. Composition and size for networks refer to the cell.',
            '# Images unwrap finite clusters. Ring participation includes translated copies incident on the site.',
            line(['# site','id','element','group','composition','size','dimension','coordination','image_a','image_b','image_c',
                ...sizes.map(i=>'rings_'+i)]));
        for(let i=0;i<labels.length;i++){
            const g=clusters[group[i]];
            lines.push(line([i+1,frame.explicitIds?frame.atoms[i].id:NaN,labels[i],group[i]+1,g.name,g.size,dim[i],cn[i],
                ...(!dim[i]?offsets[i]:[NaN,NaN,NaN]),...sizes.map(k=>rings.members[k][i])]));
        }
    }
    return joined(lines);
}
