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
    const select=el('select');select.dataset.la='stage-transition';select.setAttribute('aria-label',tr('选择切换','Select transition'));
    const transitions=inspectStageTransitions(report);
    if(!transitions.length){
        details.append(p(tr('未找到同一日志中可证实的相邻 NVT → NVE。请保留回显的 fix、unfix 和 run 命令。',
            'No proven adjacent NVT → NVE transition in this log. Retain echoed fix, unfix and run commands.')));
        return details;
    }
    transitions.forEach((value,i)=>{const o=el('option','NVT '+value.before+' → NVE '+value.after);o.value=String(i);select.append(o);});
    const evidence=el('div'),badge=el('strong'),source=el('details'),sourceLines=p('');
    badge.dataset.la='stage-verdict';
    details.querySelector('summary').append(badge);
    evidence.className='la-stage-measures';
    evidence.setAttribute('aria-live','polite');
    source.className='la-raw-details';
    source.append(el('summary',tr('如何核对','How this is checked')),sourceLines,
        p(tr('按原始日志中的 fix、unfix 和 run 确认相邻两段。相同步号还要核对已打印的时间，容差取较粗一侧的打印精度。手动映射不改变原始证据。',
            'Echoed fix, unfix and run commands identify adjacent runs. At a shared step, printed times must agree within the coarser precision. Manual mappings leave this check unchanged.')));
    const measure=(title,value,role)=>{
        const row=el('div');row.dataset.la=role;
        row.append(el('span',title),el('strong',value));
        return row;
    };
    const before=control(tr('切换前速度帧','Velocity frame before switch'),'stage-velocity-before');
    const after=control(tr('切换后速度帧','Velocity frame after switch'),'stage-velocity-after');
    let generation=0;
    function show(){
        generation++;result.replaceChildren();
        const s=transitions[+select.value],t=s.temperature,d=s.drift;
        const same=s.steps==='same'&&s.completeBefore;
        const status=!same?'step':s.timeStatus;
        badge.dataset.state=status;
        badge.textContent=({
            step:s.steps==='same'?tr('前段结束未确认','NVT end unverified'):tr('步号未对齐','Steps unaligned'),
            same:tr('步号与时间一致','Step and time match'),
            different:tr('时间不一致','Time mismatch'),
            ambiguous:tr('时间列存疑','Ambiguous time'),
            units:tr('单位待核对','Check units'),
            unreported:tr('仅按步号','Step only')
        })[status];
        sourceLines.textContent=tr('原始日志行 ','Log lines ')+s.lines.join(', ');
        const timeText=s.sampledTimes.map((value,i)=>value===null?tr('未报告','Unreported'):
            String(value)+' '+(s.timeUnits[i]||'?')).join(' → ');
        const clockReason=({
            different:tr('请核对时间重置或重启来源。','Check for a clock reset or a different restart.'),
            ambiguous:tr('时间列重名或来源不明，请检查 thermo_style 和 colname。','The Time column is duplicated or ambiguous. Check thermo_style and colname.'),
            units:tr('需核实两段的单位制。','Verify the unit styles of both runs.'),
            unreported:tr('时间不全，无法核实是否为同一时刻。','Missing times prevent a clock check.'),
            step:s.steps==='same'?tr('请核对 NVT 是否完整结束。','Check whether NVT finished.'):tr('请选择切换前后同一步的记录。','Use records at the same switch step.')
        })[status];
        evidence.replaceChildren(
            measure(tr('切换步号','Switch steps'),s.sampledSteps.map(v=>v===null?'—':String(v)).join(' → '),'stage-steps'),
            measure(tr('模拟时间','Simulation time'),s.timeStatus==='ambiguous'?tr('无法唯一确定','Ambiguous'):timeText,'stage-clock'),
            ...(clockReason?[p(clockReason)]:[]),
            measure(tr('温差（后 − 前）','ΔT (after − before)'),t?n(t.delta)+' '+t.unit+
                ' ('+n(t.before)+' → '+n(t.after)+')':tr('不可比较','Unavailable'),'stage-temperature'),
            measure(tr('NVE 段内能量变化','Energy change within NVE'),d?n(d.delta)+' '+d.unit+
                ' · '+d.firstStep+'–'+d.lastStep+(s.productionComplete?'':tr('（已有样本）',' (observed samples)')):
                tr('缺少兼容记录','No compatible records'),'stage-energy'));
        if(d)evidence.append(p(tr('最大绝对偏差 ','Max. absolute deviation ')+n(d.maximum)+' '+d.unit+
            ' · '+n(d.perStep)+' '+d.unit+tr('/步','/step')+(d.perTime===null?'':' · '+n(d.perTime)+' '+d.unit+'/'+d.timeUnit)));
    }
    const check=button(tr('核对两幅速度帧','Compare velocity frames'),'stage-compare-velocity',async()=>{
        const token=++generation,s=transitions[+select.value];
        try {
            const [a,b]=await Promise.all([read(before.input),read(after.input)]);
            if(!details.isConnected||token!==generation)return;
            const v=compareBoundaryVelocity(s,readBoundaryVelocity(a),readBoundaryVelocity(b));
            result.textContent=v.status==='matched'?tr('用户选定帧：最大速度矢量差 ','User-selected frames: largest velocity-vector difference ')+
                n(v.maximum)+' · '+v.unitStyle+' · '+v.count+tr(' 原子',' atoms')+(v.atom===null?'':' · ID '+v.atom)+
                (v.timeChecked?tr(' · 两帧时间一致',' · Frame times match'):tr(' · 两帧时间不全',' · Incomplete frame times')):
                ({step:tr('请核对切换步号与 NVT 结束记录。','Check the switch step and the end of NVT.'),
                    time:s.timeStatus==='ambiguous'?tr('日志时间列存疑，无法核对速度。','The log time is ambiguous. Velocities cannot be checked.'):
                        tr('帧或日志时间不一致，请重新选择同一时刻的速度帧。','Frame or log times disagree. Select frames at the same time.'),
                    units:tr('日志和两帧须有相同的已知单位制。','The log and both frames must report the same unit style.'),
                    atoms:tr('请核对原子数、ID 与类型。','Check atom counts, IDs and types.'),
                    overflow:tr('速度差超出数值范围。','Velocity difference out of range.')})[v.status];
        }catch(e){if(details.isConnected&&token===generation)result.textContent=tr(
            '需要两个完整的单帧 LAMMPS dump：每份 ≤8 MiB，显式单位和 id/type/vx/vy/vz。',
            'Choose two complete single-frame LAMMPS dumps: ≤8 MiB each, explicit units, and id/type/vx/vy/vz.')+' ('+e.message+')';}
    });
    before.input.onchange=after.input.onchange=()=>{generation++;result.replaceChildren();};
    select.onchange=()=>{before.input.value=after.input.value='';show();};
    const velocity=el('details');velocity.className='la-raw-details';velocity.dataset.la='stage-frames';
    velocity.append(el('summary',tr('对比速度帧','Compare velocities')),
        p(tr('各选一份同一步的单帧 dump，需含单位和 id/type/vx/vy/vz，每份至多 8 MiB。',
            'Choose two single-frame dumps at the same step, each with units and id/type/vx/vy/vz. Limit 8 MiB per file.')),
        before.wrap,after.wrap,check,result);
    details.append(select,evidence,velocity,source);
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
