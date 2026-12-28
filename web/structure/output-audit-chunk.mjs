import {thermoColumnUnit} from './lammps-thermo.mjs';
import {auditLines,atIndex,datTable,finite,integer,real,requireAudit,words} from './output-audit.mjs';

// LAMMPS fix ave/chunk. A profile does not normally identify its unit style,
// direction or whether Coord1 is reduced. Never infer them from magnitudes.
// https://docs.lammps.org/fix_ave_chunk.html
const aliases=new Map([
    ['chunk','id'],['bin','id'],['coord1','position'],['coord1d','position'],['fraction','position'],
    ['ncount','count'],['temp','temp'],['t','temp'],['density/number','number'],['numberdensity','number'],
    ['density/mass','mass'],['massdensity','mass']
]);
const metrics=['temp','number','mass'];
function profileHeader(tokens,line){
    const keys=tokens.map(t=>aliases.get(t));
    if(keys[0]!=='id')return;
    const used=keys.filter(Boolean);
    requireAudit(new Set(used).size===used.length&&!tokens.some(s=>/^coord[23]/.test(s))&&
        keys.includes('position')&&keys.includes('count')&&metrics.some(k=>keys.includes(k)),
        '仅支持一维层。表头需含 Chunk、Coord1、Ncount 和温度或密度。可保留其他列。','Use 1D layers with Chunk, Coord1, Ncount and a temperature or density column. Extra columns may remain.',line);
    return {keys,fraction:tokens.includes('fraction'),line,metrics:metrics.filter(k=>keys.includes(k))};
}
export function chunkRuns(text){
    const lines=auditLines(text),runs=[];
    let header,run,cells=0;
    for(let i=0;i<lines.length;i++){
        const s=lines[i].trim();
        if(!s)continue;
        if(s.startsWith('#')){
            const next=profileHeader(words(s.slice(1).toLowerCase()),i+1);
            if(next){header=next;run=null;}
            else if(/Number-of-chunks/i.test(s)){header=null;run=null;}
            continue;
        }
        requireAudit(header,'找不到一维 fix ave/chunk 表头。','Missing the 1D fix ave/chunk column header.',i+1);
        const block=words(s),step=integer(block[0]),n=integer(block[1],1),total=real(block[2]);
        requireAudit(block.length===3&&step!=null&&n&&total!=null&&total>=0,
            '需要步号、层数和总计数。','Expected step, number of layers and total count.',i+1);
        requireAudit(n<=50000&&(cells+=n)<=300000&&i+n<lines.length,
            '分层数据不完整或超限。每步最多 5 万层，共 30 万条。','Incomplete block or limit exceeded. Maximum 50,000 layers per step and 300,000 rows.',i+1);
        if(!run||step<=run.frames.at(-1).step){
            requireAudit(runs.length<4096,'运行段过多，请截取完整段。','Too many runs. Select complete runs.',i+1);
            run={...header,frames:[],empty:0,changes:0,nonAdditive:0};
            runs.push(run);
        }
        const frame={step,total,line:i+1,bins:[]},previous=run.frames.at(-1);
        for(let j=0;j<n;j++){
            const values=words(lines[++i]);
            const col=k=>values[header.keys.indexOf(k)];
            const id=integer(col('id'),1),position=real(col('position')),count=real(col('count'));
            requireAudit(values.length===header.keys.length&&id===j+1&&finite(position)&&finite(count)&&count>=0&&
                (!j||position>frame.bins.at(-1).position),
                '层号需连续、位置递增，计数非负。请检查缺行或错列。','Check for a missing row or column. Layer IDs must be consecutive, positions increasing and counts non-negative.',i+1);
            const bin={id,position,count,line:i+1,empty:count===0};
            if(bin.empty)run.empty++;
            for(const key of header.metrics){
                const value=real(col(key));
                requireAudit(bin.empty||finite(value)&&value>=0,'该层温度或密度无效。','Invalid temperature or density in a populated layer.',i+1);
                bin[key]=bin.empty?null:value;
            }
            frame.bins.push(bin);
        }
        // ave running/window can print a cumulative Total-count while Ncount
        // is averaged per layer. Keep both printed values, never renormalize.
        const observed=frame.bins.reduce((s,b)=>s+b.count,0);
        requireAudit(finite(observed),'分层计数超出范围。','Layer count sum is out of range.',frame.line);
        if(Math.abs(observed-total)>1e-5*Math.max(observed,total))run.nonAdditive++;
        frame.changed=Boolean(previous&&(n!==previous.bins.length||frame.bins.some((b,j)=>b.position!==previous.bins[j].position)));
        if(frame.changed)run.changes++;
        run.frames.push(frame);
    }
    requireAudit(runs.length,'没有可读的分层记录。','No readable layer records.');
    return runs;
}

export function auditChunk(text,{run=0,style='',position='',axis='',metric,dimension=3}={}){
    const runs=chunkRuns(text),selected=atIndex(runs,run);
    requireAudit(!style||thermoColumnUnit('temp',style),'不支持的 LAMMPS 单位。','Unknown LAMMPS units.');
    requireAudit([2,3].includes(+dimension)&&(!axis||['x','y','z'].includes(axis))&&!(+dimension===2&&axis==='z')&&
        ['','reduced','box'].includes(position)&&!(selected.fraction&&position==='box'),
        '坐标或维度冲突。二维仅限 x/y，Fraction 列只用约化位置。','Check coordinate convention. Use x/y for 2D and reduced positions for Fraction.',selected.line);
    const length=thermoColumnUnit('lx',style),reduced=selected.fraction||position==='reduced';
    const units={
        temp:thermoColumnUnit('temp',style),mass:thermoColumnUnit('density',style,null,+dimension),
        number:length?'1/'+length+(+dimension===3?'³':'²'):null,position:reduced?'fraction':position==='box'?length:null
    };
    // fix_ave_chunk.cpp uses mv2d = 1 / 0.602214129 in real and metal
    // (update.cpp), even when bin_volumes() divides by an area in Å².
    // For that convention one printed unit is 1e-8 g/cm² in two dimensions.
    const scaledMass=+dimension===2&&['metal','real'].includes(style)&&selected.metrics.includes('mass');
    if(scaledMass)units.mass='10⁻⁸ g/cm²';
    metric=metric??selected.metrics[0];
    requireAudit(selected.metrics.includes(metric),'所选列不存在。','Selected column is unavailable.',selected.line);
    const meta={check:'fix_ave_chunk',run:+run+1,units:style||'unknown',dimension:+dimension,axis:axis||'unknown',
        coordinate:units.position??'unknown',temp:units.temp,number_density:units.number,mass_density:units.mass,
        empty:'Ncount = 0, sample values omitted',changed_bins:selected.changes,non_additive_counts:selected.nonAdditive};
    if(scaledMass)meta.mass_note='raw fix ave/chunk value using mv2d/area_A2, multiply by 1e-8 for g/cm2';
    const rows=selected.frames.flatMap(f=>f.bins.map(b=>({...b,step:f.step,total:f.total,changed:f.changed})));
    const fields=['step','id','position','count','total',...selected.metrics,'empty','changed','line'];
    const dat=datTable(meta,fields,rows.map(row=>fields.map(k=>typeof row[k]==='boolean'?+row[k]:row[k])));
    return {runs,run:+run,...selected,rows,style,axis,units,scaledMass,metric,dat};
}
