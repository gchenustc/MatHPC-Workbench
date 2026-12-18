import {inspectStageTransitions,readBoundaryVelocity,compareBoundaryVelocity} from './lammps-wb11-stage.mjs';
import {readHeatCorrelation,heatContract,diagnoseHeatCorrelation} from './lammps-wb11-heat.mjs';

function ui(doc,tr,role,title){
    const el=(tag,label)=>{const n=doc.createElement(tag);if(label)n.textContent=label;return n;};
    const details=el('details');details.className='la-card';details.dataset.la=role;
    details.append(el('summary',title));
    const p=s=>{const n=el('p',s);n.className='la-note';return n;};
    const control=(label,id)=>{
        const input=el('input');input.type='file';input.dataset.la=id;
        const wrap=el('label');wrap.className='la-field';wrap.append(el('span',label),input);return {wrap,input};
    };
    const button=(label,id,onClick)=>{
        const b=el('button',label);b.type='button';b.dataset.la=id;b.onclick=onClick;return b;
    };
    const result=el('div');result.setAttribute('role','status');
    const n=v=>Number.isFinite(v)?String(Number(v.toPrecision(9))):tr('未报告','Unreported');
    const read=async (input,optional=false)=>{
        const file=input.files?.[0];
        if(!file&&optional)return '';
        if(!file)throw Error('file');
        if(file.size>8*1024*1024)throw Error('size');
        return file.text();
    };
    return {el,details,p,control,button,result,n,read};
}
export function stageAuditCard(doc,tr,report){
    const {details,p,control,button,result,n,read,el}=ui(doc,tr,'stage-audit',tr('NVT → NVE 核对','NVT → NVE checks'));
    details.append(p(tr('按日志中明确的积分器切换识别相邻段。不根据温度猜测。','Uses adjacent runs supported by echoed integrator changes. Temperature alone is not evidence.')));
    const select=el('select');select.dataset.la='stage-transition';select.setAttribute('aria-label',tr('选择切换','Select transition'));
    const transitions=inspectStageTransitions(report);
    if(!transitions.length){
        details.append(p(tr('未找到同一日志中可证实的相邻 NVT → NVE。请保留回显的 fix、unfix 和 run 命令。',
            'No proven adjacent NVT → NVE transition in this log. Retain echoed fix, unfix and run commands.')));
        return details;
    }
    transitions.forEach((value,i)=>{const o=el('option',value.before+' → '+value.after);o.value=String(i);select.append(o);});
    const evidence=el('div');
    const before=control(tr('切换前速度帧','Velocity frame before switch'),'stage-velocity-before');
    const after=control(tr('切换后速度帧','Velocity frame after switch'),'stage-velocity-after');
    let generation=0;
    function show(){
        generation++;result.replaceChildren();
        const s=transitions[+select.value],t=s.temperature,d=s.drift;
        evidence.replaceChildren(
            p(tr('证据行：','Evidence lines: ')+s.lines.join(', ')),
            p(tr('切换前后步号：','Steps at the switch: ')+s.sampledSteps.map(n).join(' → ')+' · '+
                (s.steps==='same'&&s.completeBefore?tr('端点相同','Same verified endpoint'):tr('未核实为同一步','Not verified as the same step'))),
            p(t?tr('温差（后 - 前）：','Temperature difference (after − before): ')+n(t.delta)+' '+t.unit+
                ' ('+n(t.before)+' → '+n(t.after)+')':tr('温度不可同点比较。','Temperature cannot be compared at a common point.')),
            p(d?tr('仅 NVE 能量变化：','NVE energy change only: ')+n(d.delta)+' '+d.unit+
                ' · '+tr('最大绝对偏差：','Maximum absolute deviation: ')+n(d.maximum)+' '+d.unit+
                ' · '+n(d.perStep)+' '+d.unit+tr('/步','/step')+(d.perTime===null?'':' · '+n(d.perTime)+' '+d.unit+'/'+d.timeUnit)+
                ' · '+d.firstStep+'–'+d.lastStep+(s.productionComplete?'':tr('（仅已有样本）',' (observed samples only)')):
                tr('缺少兼容的 NVE 能量记录，不报告漂移。','Compatible NVE energy records are missing; no drift reported.')));
    }
    const check=button(tr('核对两幅速度帧','Compare velocity frames'),'stage-compare-velocity',async()=>{
        const token=++generation,s=transitions[+select.value];
        try {
            const [a,b]=await Promise.all([read(before.input),read(after.input)]);
            if(!details.isConnected||token!==generation)return;
            const v=compareBoundaryVelocity(s,readBoundaryVelocity(a),readBoundaryVelocity(b));
            result.textContent=v.status==='matched'?tr('用户选定帧：最大速度矢量差 ','User-selected frames: largest velocity-vector difference ')+
                n(v.maximum)+' · '+v.unitStyle+' · '+v.count+tr(' 原子',' atoms')+(v.atom===null?'':' · ID '+v.atom)+
                (v.timeChecked?tr(' · 两帧打印时间一致',' · Printed frame times match'):tr(' · 缺少双侧时间，未核对时钟',' · Time not reported in both frames; clock unverified')):
                tr('无法核对两帧的步号、打印时间、单位或原子 ID／类型。','Could not reconcile frame step, printed time, units or atom IDs/types.')+' ('+v.status+')';
        }catch(e){if(details.isConnected&&token===generation)result.textContent=tr(
            '需要两个完整的单帧 LAMMPS dump：每份 ≤8 MiB，显式单位和 id/type/vx/vy/vz。',
            'Choose two complete single-frame LAMMPS dumps: ≤8 MiB each, explicit units, and id/type/vx/vy/vz.')+' ('+e.message+')';}
    });
    before.input.onchange=after.input.onchange=()=>{generation++;result.replaceChildren();};
    select.onchange=()=>{before.input.value=after.input.value='';show();};
    details.append(select,evidence,p(tr('如没有切换前后同一步的完整 dump，速度连续性无法核对；文件由你明确配对。',
        'If both complete dumps at the same switch step are unavailable, velocities cannot be checked. You select the pair explicitly.')),
        before.wrap,after.wrap,check,result);
    show();return details;
}
export function heatAuditCard(doc,tr,segment){
    const {details,p,control,button,result,n,read,el}=ui(doc,tr,'heat-audit',tr('热流采样诊断','Heat-flux sampling checks'));
    const corr=control(tr('相关输出 (ave/correlate)','Correlation output (ave/correlate)'),'heat-correlation');
    const input=control(tr('计算输入（可选）','Input script (optional)'),'heat-input');
    let generation=0;
    function table(headers,groups){
        const scroll=el('div');scroll.style.overflowX='auto';
        const t=el('table'),head=el('thead'),trHead=el('tr'),body=el('tbody');
        headers.forEach(value=>{const cell=el('th',value);cell.scope='col';trHead.append(cell);});
        head.append(trHead);t.append(head,body);scroll.append(t);
        const size=16,max=Math.max(1,Math.ceil(groups.length/size)), page=el('span');
        let at=0, prev, next;
        function draw(){
            body.replaceChildren();page.textContent=String(at+1)+' / '+max;
            prev.disabled=at===0;next.disabled=at+1===max;
            for(const values of groups.slice(at*size,(at+1)*size)){
                const row=el('tr');values.forEach(value=>row.append(el('td',String(value??'—'))));body.append(row);
            }
        }
        const nav=el('div');
        prev=button(tr('上一页','Previous'),'heat-prev',()=>{if(at>0){at--;draw();}});
        next=button(tr('下一页','Next'),'heat-next',()=>{if(at+1<max){at++;draw();}});
        nav.append(prev,page,next);scroll.append(nav);draw();return scroll;
    }
    const check=button(tr('检查采样块','Check sampling blocks'),'heat-check',async()=>{
        const token=++generation;
        try{
            const [rows,script]=await Promise.all([read(corr.input),read(input.input,true)]);
            if(!details.isConnected||token!==generation)return;
            const report=diagnoseHeatCorrelation(readHeatCorrelation(rows),heatContract(script,segment));
            const c=report.contract;
            result.replaceChildren(
                p(tr('采样块：','Sampling blocks: ')+report.integration.length+(report.incomplete?tr('（已略过不完整末块）',' (incomplete trailing block omitted)'):'')),
                p(c.inputEvidence?tr('输入明确指定 ave one，且热流除以盒体积一次。','The supplied input specifies ave one and divides heat current by box volume once.')+
                    ' · '+c.unitStyle+' · dt='+n(c.dt):tr('未能证明输入归一化和量纲。','Input normalization and dimensions were not established.')),
                p(tr('选定日志段的恒定体积：','Fixed volume in the selected log segment: ')+n(c.volume)+(c.volumeUnit?' '+c.volumeUnit:'')),
                p(tr('计数是相关输出中的样本对，不能当作独立样本数。积分仅用原始滞后步作诊断；未证明文件来自同次运行，不报告热导率。','Counts are recorded correlation pairs, not independent samples. Integrals use raw lag steps for comparison only. Same-run provenance is unverified; no conductivity reported.')),
                table([tr('滞后步','Lag steps'),tr('样本计数合计','Sample-count sum'),tr('有样本的块','Blocks with samples')],
                    report.stats.map(s=>[s.lag,s.count,s.contributingBlocks])),
                table([tr('块的输出步','Block output step'),tr('积分窗末端／步','Window end / steps'),'X','Y','Z'],
                    report.integration.flatMap(b=>b.windows.map(w=>[b.step,w.lag,...w.byAxis.map(n)]))));
        }catch(e){if(details.isConnected&&generation===token)result.textContent=tr(
            '无法读取该相关输出。需明确选择工作台的 3 分量 ave/correlate 文本；不得用原始热流代替。',
            'Cannot read that file. Select Workbench three-component ave/correlate text, not raw flux.')+' ('+e.message+')';}
    });
    corr.input.onchange=input.input.onchange=()=>{generation++;result.replaceChildren();};
    details.append(p(tr('读取已生成的本地相关文件。不启动 LAMMPS；每个文件最多 8 MiB。',
        'Reads generated local correlations. Does not launch LAMMPS; each file is limited to 8 MiB.')),
        corr.wrap,input.wrap,check,result);
    return details;
}
