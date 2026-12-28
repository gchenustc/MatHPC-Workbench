import {prettyNumber} from './research-ui.mjs';
import {components,finite} from './output-audit.mjs';
import {curve,heatmap} from './output-audit-charts.mjs';

export const metricNames={temp:['温度','Temperature'],mass:['质量密度','Mass density'],number:['数密度','Number density']};
const fmt=value=>typeof value==='number'?prettyNumber(value):value??'—';
const fixed=v=>prettyNumber(v,13);
const status={
    limit:['达到上限','At limit'],oscillation:['疑似振荡','Possible oscillation'],failure:['明确失败','Explicit failure'],
    closed:['已结束，收敛未知','Closed, convergence unknown'],converged:['明确收敛','Converged'],
    incomplete:['记录不完整','Incomplete'],identity:['元素或种类改变','Species or kind changed'],
    failed:['SCF 失败','SCF failure'],noSpin:['未报自旋','No spin column'],ok:['已核对','Matched'],
    missing:['缺失','Missing'],duplicate:['表格重复','Duplicate tables']
};
const titles={
    frame:['逐原子力差','Per-site force differences'],scf:['电子迭代记录','Electronic iterations'],
    charge:['组总量','Group totals'],bsse:['五组能量','Five energies'],chunk:['逐层记录','Layer records'],
    stress:['逐步压力','Pressure by step']
};
function widgets(ui){
    const {el,row,btn,ref,tr}=ui;
    function table(title,heads,rows,render,name='table'){
        const box=el('section','oa-block');
        box.append(el('h3','',title));
        const clip=el('div','rs-table-box'),t=ref(el('table','rs-table'),'oa-'+name);
        t.setAttribute('aria-label',title);
        const header=el('tr'),head=el('thead'),body=el('tbody');
        for(const h of heads)header.append(el('th','',h));
        head.append(header);t.append(head,body);clip.append(t);
        let page=0;
        const size=30,count=Math.ceil(rows.length/size);
        const label=el('span','rs-note');
        const prev=btn(tr('上一页','Previous'),null,()=>draw(page-1),'plain');
        const next=btn(tr('下一页','Next'),null,()=>draw(page+1),'plain');
        const pages=row(prev,label,next);
        pages.classList.add('rs-pages');
        function draw(i){
            page=i;clip.scrollTop=0;body.replaceChildren();
            for(const [j,r] of rows.slice(i*size,(i+1)*size).entries()){
                const entry=el('tr');
                for(const v of render(r,i*size+j)){
                    const cell=el('td');
                    if(v?.nodeType)cell.append(v);
                    else cell.textContent=fmt(v);
                    entry.append(cell);
                }
                body.append(entry);
            }
            prev.disabled=page===0;next.disabled=page+1>=count;
            label.textContent=(page+1)+' / '+count+' · '+rows.length+tr(' 条',' records');
        }
        box.append(clip);if(count>1)box.append(pages);
        draw(0);
        return box;
    }
    const summary=(...items)=>{
        const strip=ref(el('div','oa-strip'),'oa-summary');
        for(const [name,value] of items){
            const stat=el('div','oa-stat');
            stat.append(el('span','rs-note',name));
            if(value?.nodeType)stat.append(value);
            else stat.append(el('strong','',fmt(value)));
            strip.append(stat);
        }
        return strip;
    };
    const note=(s,bad=false)=>el('p','rs-note'+(bad?' rs-problem':''),s);
    const more=(title,...content)=>{
        const details=el('details','oa-fold');
        details.append(el('summary','',title),...content);
        return details;
    };
    const step=r=>r.initial?tr('初始','Initial'):r.step??'—';
    return {table,summary,note,more,step,tag:k=>tr(...status[k])};
}
function comparison(c,r){
    const {ui,box,head,source,table,note,summary,more}=c,{tr,row}=ui;
    const {a,b}=r;
    const line=tr('原行','Source');
    box.append(summary([tr('构型对应','Matched sites'),a.engine+' → '+b.engine+' · '+r.rows.length],
        [tr('力差模 RMS','RMS |ΔF|'),fmt(r.rms)+' eV/Å'],[tr('最大力差模','Peak |ΔF|'),fmt(r.peak)+' eV/Å'],
        [tr('最大应力分量差','Peak |Δσᵢⱼ|'),fmt(Math.max(...r.difference.map(Math.abs)))+' GPa']));
    box.append(note(tr('B 减 A，B 的力和应力已旋转至 A 坐标系。压缩为正。只核对打印的构型，未判定两种计算方法是否等效。',
        'B minus A in the axes of A. Compression is positive. Printed geometries matched. Model equivalence is not established.')));
    box.append(table(head+' · eV/Å',[tr('元素','Species'),'A ID','B ID','ΔFx','ΔFy','ΔFz','|ΔF|','|Δr| (Å)','A '+line,'B '+line,
        'Ax','Ay','Az','Bx','By','Bz',tr('位置 A','Site A'),tr('位置 B','Site B')],r.rows,d=>[
        d.element,d.id,d.otherId,...d.delta,d.norm,d.distance,source(d.line),source(d.otherLine,'other'),...d.fa,...d.fb,
        source(d.positionLine),source(d.otherPositionLine,'other')]));
    box.append(table(tr('应力张量','Stress tensor')+' · GPa',[tr('分量','Component'),'A','B','Δ'],components,(v,i)=>
        [v,r.left[i],r.right[i],r.difference[i]],'tensor'));
    const meta=(id,f)=>row(id==='main'?'A':'B',f.engine,tr('帧','Frame')+' '+(f.index+1)+' / '+f.count,
        f.units,tr('晶胞','Cell'),source(f.cellLine,id),tr('应力','Stress'),source(f.stressLine,id),
        ...(f.commandLine?['compute',source(f.commandLine,'log')]:[]));
    box.append(more(tr('单位、原行与旋转矩阵','Units, source lines and rotation'),meta('main',a),meta('other',b),
        note(tr('最大晶胞矢量偏差','Maximum cell vector deviation')+' '+fmt(r.error)+' Å · '+tr('容差','Tolerance')+' '+r.tol+' Å'),
        ...r.q.map(v=>note(v.map(fmt).join('    ')))));
}

function iterations(c,r){
    const {ui,box,head,source,table,summary,note,tag,step}=c,{el,btn,tr,row,ref,input}=ui;
    const {cycles,events,first,engine}=r;
    const count=k=>events.filter(e=>e.kind===k).length;
    const selected=ref(el('section','rs-card oa-block'),'oa-electronic');
    const limit=tr('上限','Limit'),iteration=tr('电子步','Iteration'),line=tr('原行','Source');
    const group=[tr('段','Run'),tr('离子步','Ionic step'),tr('计算序号','Evaluation'),tr('内循环','Cycle')];
    const index=first?cycles.findIndex(x=>x.events.includes(first)):cycles.findIndex(x=>x.status==='incomplete');
    const values=d=>[d.run,step(d),d.index,d.cycle];
    function show(i){
        const cy=cycles[i];
        const pos=input('text','oa-cycle-id',{value:String(i+1),inputMode:'numeric'});
        pos.onchange=()=>{
            const n=Number(pos.value);
            if(Number.isInteger(n)&&n>0&&n<=cycles.length)show(n-1);
            else pos.value=String(i+1);
        };
        const bar=row(ui.field(tr('循环序号','Cycle index'),pos),'/ '+cycles.length,tag(cy.status),source(cy.line));
        if(cy.markerLine)bar.append(group[1],source(cy.markerLine));
        if(cy.maxLine)bar.append(limit,source(cy.maxLine));
        if(cy.end)bar.append(tr('结束','End'),source(cy.end));
        if(cy.badLine)bar.append(tr('无效行','Invalid row'),source(cy.badLine));
        selected.replaceChildren(bar,note(group.map((name,j)=>name+' '+values(cy)[j]).join(' · ')+' · '+limit+' '+fmt(cy.max)));
        for(const e of cy.events)selected.append(row(tag(e.kind),iteration+' '+fmt(e.iteration),source(e.line)));
        const chart=curve(ui,cy.members,{label:(cy.members[0]?.metric??'')+' · log₁₀',get:d=>d.residual,
            axis:iteration,index:d=>d.iteration,log:true});
        if(chart)selected.append(chart);
        const unit=engine==='VASP'?'eV':'Ha';
        if(cy.members.length)selected.append(table(head,[iteration,tr('残差','Residual'),'E ('+unit+')','ΔE ('+unit+')',line,
            tr('残差行','Residual line')],cy.members,d=>[d.iteration,d.residual,d.energy,d.delta,source(d.line),source(d.residualLine??d.line)],'iterations'));
    }
    box.append(summary([engine+' · '+tr('首次提示','First flag'),first?row(tag(first.kind),source(first.line)):tr('无','None')],
        [limit,count('limit')],[tag('failure'),count('failure')],[tag('oscillation'),count('oscillation')],
        [tag('incomplete'),cycles.filter(c=>c.status==='incomplete').length]));
    box.append(note(tr('达到上限与疑似振荡供复查。只有明确的收敛记录才标为收敛。对数图仅显示正残差。',
        'Limits and possible oscillations are review flags. Convergence requires explicit evidence. Log plots show positive residuals only.')));
    box.append(selected);
    show(Math.max(0,index));
    box.append(table(tr('离子步与电子循环','Ionic steps and SCF cycles'),[tr('查看','Inspect'),...group,tr('步数','Count'),
        limit,tr('结果','Outcome'),tr('提示','Flags'),line],cycles,(d,i)=>{
        const select=btn('#'+(i+1),'oa-cycle',()=>{show(i);selected.scrollIntoView({block:'nearest'});},'plain');
        return [select,...values(d),d.members.length,d.max,tag(d.status),d.events.map(e=>tag(e.kind)).join(' · ')||'—',source(d.line)];
    }));
}

function populations(c,r){
    const {ui,box,head,source,table,summary,note,tag,step}=c,{el,btn,tr,ref}=ui;
    const timeline=tr('计算序号','Evaluation'),charge=tr('电荷 (e)','Charge (e)'),spin=tr('有符号自旋','Signed spin');
    const gaps=r.rows.filter(d=>!finite(d.charge)).length;
    const details=ref(el('section','oa-block'),'oa-sites');
    const inspect=d=>{
        details.replaceChildren(table(tr('组内原子','Group members')+' · '+timeline+' '+d.index,
            ['ID',tr('元素','Species'),tr('种类','Kind'),charge,spin,tr('原行','Source')],d.sites,a=>[a.id,a.element,a.kind,a.charge,a.spin,source(a.line)],'sites'));
    };
    box.append(summary([tr('分区','Partition'),r.method],[tr('组内原子','Selected sites'),r.ids.length],[tr('计算次数','Evaluations'),r.rows.length],
        [tr('电荷缺测','Charge gaps'),gaps],[tr('自旋缺测','Spin gaps'),r.rows.filter(d=>!finite(d.spin)).length]));
    const plots=el('div','oa-plots');
    for(const [k,label,color] of [['charge',charge,'#168877'],['spin',spin,'#527cd3']]){
        const chart=curve(ui,r.rows,{label,get:d=>d[k],axis:timeline,color});
        if(chart)plots.append(chart);
    }
    box.append(note(tr('按计算顺序绘制，缺失处断开。未打印的步号、时间和自旋保留为空。',
        'Plotted in evaluation order with gaps. Unreported step, time and spin stay blank.')),plots);
    box.append(table(head,[timeline,tr('步号','Step'),'fs',charge,spin,tr('状态','Status'),tr('表格行','Table line'),
        tr('步号行','Step line'),tr('组内原子','Sites')],r.rows,d=>[d.index,step(d),d.time,d.charge,d.spin,tag(d.status),
        source(d.line),source(d.markerLine),d.sites?btn(tr('查看','Inspect'),'oa-show-sites',()=>{
            inspect(d);details.scrollIntoView({block:'nearest'});
        },'plain'):'—']));
    inspect(r.rows.find(d=>d.sites));
    box.append(details);
}

function bsse(c,r){
    const {ui,box,head,source,table,summary,note}=c,{tr,row}=ui;
    box.append(summary([tr('未校正 (Ha)','Raw (Ha)'),fixed(r.raw)],
        [tr('校正后 (Ha)','Counterpoise (Ha)'),fixed(r.corrected)],
        [tr('校正后减校正前 (Ha)','Shift (Ha)'),fixed(r.shift)]));
    box.append(note(tr('AB − A − B 与 AB − A* − B*。星号表示保留对方的幽灵基组。以下能量单位均为 Hartree。',
        'AB − A − B versus AB − A* − B*. Stars mark the partner’s ghost basis. All energies are in Hartree.')));
    box.append(table(head,[tr('片段','Fragment'),'CONF','SUB_CONF','E (Ha)',tr('电荷','Charge'),tr('多重度','Multiplicity'),
        tr('构型行','Config line'),tr('能量行','Energy line')],r.rows,d=>[d.label,...d.key.split('/'),fixed(d.value),
        d.charge,d.multiplicity,source(d.line),source(d.energyLine)]));
    box.append(row(tr('校正后总能量','Corrected total energy'),fixed(r.cpTotal),'Ha'));
    for(const check of r.checks)box.append(row(check.name,check.reported,'Ha',source(check.line),tr('与打印精度相符','Within print precision')));
}

function layers(c,r){
    const {ui,box,head,source,table,summary,note}=c,{tr}=ui;
    const unit=key=>r.units[key]==='fraction'?tr('约化','Reduced'):
        r.units[key]==='reduced LJ density'?tr('LJ 约化密度','Reduced LJ density'):r.units[key]??tr('单位未知','Unknown unit');
    const metric=k=>tr(...metricNames[k])+' ('+unit(k)+')';
    const pos=(r.axis||tr('层中心','Layer center'))+' ('+unit('position')+')';
    box.append(summary([tr('时间步','Steps'),r.frames.length],[tr('分层记录','Records'),r.rows.length],
        [tr('空层','Empty layers'),r.empty],[tr('分箱变化','Grid changes'),r.changes]));
    if(!r.style||!r.units.position)box.append(note(tr('未确认的单位按原值显示。请从 LAMMPS 输入脚本核实。','Unknown units retain raw values. Verify them in your LAMMPS input.')));
    if(r.scaledMass)box.append(note(tr('二维 metal/real 按 LAMMPS 的 mv2d 系数和 Å² 面积保留原值。换算为 g/cm² 时乘 10⁻⁸。',
        'For 2D metal/real, values retain the LAMMPS mv2d factor per Å². Multiply by 10⁻⁸ for g/cm².')));
    if(r.nonAdditive)box.append(note(tr('部分步的 Ncount 之和与 Total-count 不等。请核对平均方式，原值均保留。',
        'Some Ncount sums differ from Total-count. Check averaging. Both values are preserved.')));
    box.append(heatmap(ui,r,metric(r.metric),pos,source));
    box.append(table(head,[tr('步号','Step'),tr('层号','Layer'),pos,'Ncount',...r.metrics.map(metric),
        tr('分箱','Grid'),tr('原行','Source')],r.rows,d=>[d.step,d.id,d.position,d.count,...r.metrics.map(k=>d[k]),
        d.changed?tr('变化','Changed'):'—',source(d.line)]));
}

function pressure(c,r){
    const {ui,box,head,source,table,summary,more,note}=c,{tr,row,el,btn,ref}=ui;
    const pressureUnit=r.unit==='reduced LJ pressure'?tr('LJ 约化压力','Reduced LJ pressure'):r.unit;
    const unit=' ('+pressureUnit+')',step=tr('步号','Step'),derived=tr('原子求和','From atoms');
    const detail=ref(el('section','oa-block'),'oa-components');
    const expose=d=>{
        detail.replaceChildren(table(step+' '+d.step+' · '+tr('压力张量','Pressure tensor')+unit,
            [tr('分量','Component'),'ΣS ('+pressureUnit+'·'+r.volumeUnit+')',derived,tr('全局','Global'),'Δ'],
            components,(k,i)=>[k,d.sums[i],d.derived[i],d.reference?.[i],d.differences?.[i]],'tensor'));
    };
    box.append(summary([tr('单位制','Unit style'),r.style],[tr('核对步数','Steps'),r.rows.length],
        [tr('动能项','Kinetic term'),r.mode==='full'?tr('计入','Included'):tr('不计入','Excluded')],
        [tr('最大绝对差','Peak absolute Δ')+unit,r.peak]));
    box.append(row('c_'+r.atomId,source(r.commandLine,'other'),'↔',r.pressureId,source(r.pressureLine,'other')));
    box.append(note(tr('Pᵢⱼ = −ΣSᵢⱼ / V，标量 P = tr(Pᵢⱼ) / 3。差值为原子求和结果减全局值。小差异可能来自打印精度。',
        'Pᵢⱼ = −ΣSᵢⱼ / V and P = tr(Pᵢⱼ) / 3. Δ is the atomic result minus the global value. Print precision can cause small differences.')));
    if(!r.tensor)box.append(note(tr('全局只打印标量压力，无法验证六个分量。','Only scalar pressure was printed. Tensor components are unverified.')));
    if(r.rows.length>1){
        const plot=curve(ui,r.rows,{label:'ΔP'+unit,axis:step,index:d=>d.step,get:d=>d.delta});
        if(plot)box.append(plot);
    }
    box.append(table(head+unit,[step,derived,tr('全局','Global'),'ΔP',tr('原子','Atoms'),'V ('+r.volumeUnit+')',
        'dump','log',tr('分量','Components'),tr('全局迹均值减标量','Ref. trace mean − scalar')],r.rows,d=>[
        d.step,d.pressure,d.global,d.delta,d.n,d.volume,source(d.atomLine),source(d.thermoLine,'other'),
        btn(tr('查看','Inspect'),'oa-inspect',()=>{expose(d);detail.scrollIntoView({block:'nearest'});},'plain'),d.scalarDelta]));
    expose(r.rows[0]);box.append(detail);
}

export function outputResult(ui,box,key,data,source){
    const render={frame:comparison,scf:iterations,charge:populations,bsse,chunk:layers,stress:pressure}[key];
    render({ui,box,head:ui.tr(...titles[key]),source,...widgets(ui)},data);
}
