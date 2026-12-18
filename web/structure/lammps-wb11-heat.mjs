// Explicit file selection. These headers are emitted by Workbench 2.8.0's
// type auto / ave one template; never merge running or arbitrary grids.
const limit=8*1024*1024;
const isInteger=x=>/^\d+$/.test(x ?? '')&&Number.isSafeInteger(+x);
const numeric=x=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(x ?? '')&&Number.isFinite(+x);
const requiredHeader=/^#\s*Index\s+LagSteps\s+Ncount\s+JxJx\s+JyJy\s+JzJz$/;
export function readHeatCorrelation(text){
    if(typeof text!=='string'||text.length>limit)throw Error('heatSize');
    const lines=text.split(/\r?\n/).map(line=>line.trim());
    if(!lines.some(line=>requiredHeader.test(line)))throw Error('heatHeader');
    const data=lines.filter(line=>line&&!line.startsWith('#'));
    const blocks=[];
    let incomplete=false;
    for(let i=0;i<data.length;){
        const start=data[i++].split(/\s+/);
        if(start.length!==2||!start.every(isInteger)||+start[1]<2||+start[1]>4096||
            (blocks.length&&+start[0]<=blocks.at(-1).step))throw Error('heatBlock');
        if(data.length-i<+start[1]){incomplete=true;break;}
        const block={step:+start[0],rows:[]};
        for(let row=0;row<+start[1];row++){
            const col=data[i++].split(/\s+/);
            if(col.length!==6||!col.slice(0,3).every(isInteger)||+col[0]!==row+1||!col.slice(3).every(numeric))throw Error('heatRow');
            const lag=+col[1],count=+col[2];
            if(row===0&&lag!==0||row>0&&lag<=block.rows.at(-1).lag||
                row>1&&lag!==row*block.rows[1].lag||
                row>0&&count>block.rows.at(-1).count)throw Error('heatCadence');
            block.rows.push({lag,count,values:col.slice(3).map(Number)});
        }
        blocks.push(block);
    }
    if(!blocks.length)throw Error('heatNoBlock');
    const grid=blocks[0].rows;
    if(blocks.some(b=>b.rows.length!==grid.length||b.rows.some((row,j)=>row.lag!==grid[j].lag)))throw Error('heatGrid');
    return {blocks,incomplete};
}
export function heatContract(inputText,segment){
    // Only literal Workbench expressions. An arbitrary echoed title or user
    // affirmation does not establish normalization or units.
    const input=typeof inputText==='string'&&inputText.length<=limit ? inputText.split(/\r?\n/).map(s=>s.replace(/\s+#.*$/,'').trim()) : [];
    const exactly=re=>input.filter(line=>re.test(line));
    const unit=exactly(/^units (?:real|metal|lj)$/);
    const dt=exactly(/^timestep [^ ]+$/);
    const fixes=exactly(/^fix wbHeatCorrelation all ave\/correlate \d+ \d+ \d+ v_wbHeatX v_wbHeatY v_wbHeatZ type auto ave one file [a-z0-9_.-]+(?: title3 ".*")?$/i);
    const expressions=['X','Y','Z'].every((axis,i)=>input.includes('variable wbHeat'+axis+' equal c_wbHeatCurrent['+(i+1)+']/vol'));
    const flux=exactly(/^compute wbHeatCurrent all heat\/flux wbHeatKe wbHeatPe wbHeatVirial$/).length===1;
    const evidence=Boolean(unit.length===1&&dt.length===1&&fixes.length===1&&expressions&&flux&&numeric(dt[0].split(' ')[1])&&
        +dt[0].split(' ')[1]>0&&!input.some(s=>/^(?:include|jump|variable wbHeat(?:X|Y|Z) (?!equal c_wbHeatCurrent)|change_box|reset_timestep|read_restart)\b/.test(s)));
    const unitStyle=evidence ? unit[0].split(' ')[1] : null;
    const vol=segment?.columns?.findIndex(c=>c.key==='vol') ?? -1;
    const volume=segment?.units===unitStyle&&vol>=0&&segment.rows.length>1?segment.rows[0].values[vol]:null;
    const constant=Number.isFinite(volume)&&volume>0&&segment.rows.every(r=>r.values[vol]===volume);
    return {inputEvidence:evidence, unitStyle, dt:evidence?+dt[0].split(' ')[1]:null,
        volume:constant?volume:null, volumeUnit:constant?segment.columns[vol].unit??null:null,
        // Selection alone cannot prove the script and correlation file came
        // from the same run. No absolute conductivity reported.
        sameRunVerified:false};
}
export function diagnoseHeatCorrelation(report,contract={}){
    const {blocks}=report,grid=blocks[0].rows;
    const stats=grid.map(({lag},j)=>{
        let count=0;
        for(const block of blocks){count+=block.rows[j].count;if(!Number.isSafeInteger(count))throw Error('heatCountOverflow');}
        return {lag,count,contributingBlocks:blocks.reduce((n,b)=>n+Number(b.rows[j].count>0),0)};
    });
    const windows=[...new Set([Math.max(1,Math.floor((grid.length-1)/2)),grid.length-1])];
    const integration=blocks.map(block=>({step:block.step,windows:windows.map(end=>{
        const byAxis=[0,1,2].map(axis=>{
            let value=0;
            for(let j=1;j<=end;j++){
                const a=block.rows[j-1],b=block.rows[j];
                if(!a.count||!b.count)return null;
                value+=(b.lag-a.lag)*(a.values[axis]*0.5+b.values[axis]*0.5);
            }
            return Number.isFinite(value)?value:null;
        });
        return {lag:grid[end].lag,byAxis};
    })}));
    return {stats,integration,contract,incomplete:report.incomplete,conductivity:null};
}
