import {traceBranch,branchDat,segmentBounds,branchAlternative} from './phonon-branch.mjs';
import {phononFactor} from './phonon-data.mjs';
import {prettyNumber as fmt,setNote} from './research-ui.mjs';

export function branchPanel(ui,{plot,signal,state,selectMode,restoreMotion,changed,nameOf}){
    const {tr,el,ref,btn,row,field,input,select,win}=ui;
    const top=el('div','sc-track'),bottom=el('div','sc-track');
    const group=select('ph-track-group',[['all',tr('全部原子','All sites')],['element',tr('按元素','Element')],['sites',tr('原子组','Site group')]]);
    const element=select('ph-track-element',[]),sites=input('text','ph-track-sites',{placeholder:'1,3-6',maxLength:240});
    const elements=field(tr('元素','Element'),element),indices=field(tr('原子编号','Site indices'),sites);
    const basis=select('ph-track-basis',[['motion',tr('位移平方','Displacement power')],['eigen',tr('本征矢模平方','Eigenvector power')]]);
    const mode=select('ph-track-curve',[['frequency',tr('分支频率','Frequency')],['pr',tr('参与率 PR','Participation PR')],
        ['share',tr('选组贡献','Group weight')],['axes',tr('选组 X / Y / Z','Group X / Y / Z')],['match',tr('相邻重叠度','Overlap²')]]);
    const tol=input('number','ph-track-tol',{min:0,step:'any',value:.0001});
    const cut=input('number','ph-track-cut',{min:0,max:1,step:'any',value:.7});
    const delta=input('number','ph-track-delta',{min:0,max:1,step:'any',value:.1});
    const extra=el('details','sc-fold');
    extra.append(el('summary','',tr('权重与匹配提示阈值','Weights and review thresholds')),
        row(field(tr('贡献口径','Weights'),basis),field(tr('近简并频差 (THz)','Near degeneracy (THz)'),tol),
            field(tr('最低重叠度','Min overlap²'),cut),field(tr('最小领先差','Min lead'),delta)),
        el('p','rs-sub',tr('阈值决定标记，不改变匹配。选择组只影响贡献和高亮。PR 始终使用全部原子。','Limits affect warnings only. Groups affect weights and highlighting. PR always uses all sites.')));
    const message=ref(el('p','sc-alert'),'ph-track-status');
    const go=btn(tr('从当前点追踪','Trace from here'),'ph-track-run',run,'primary');
    const controls=row(field(tr('统计范围','Group'),group),elements,indices,go);
    const view=row(field(tr('沿路径查看','Plot along path'),mode));
    const badges=ref(el('div','sc-track-badges'),'ph-track-stats');
    const slider=input('range','ph-track-slider',{step:1});
    slider.setAttribute('aria-label',tr('沿分支选择 q 点','Select a q point on this branch'));
    const back=btn('‹','ph-track-prev',()=>jump(+slider.value-2),'plain');
    const next=btn('›','ph-track-next',()=>jump(+slider.value),'plain');
    back.setAttribute('aria-label',tr('上一个 q 点','Previous q point'));next.setAttribute('aria-label',tr('下一个 q 点','Next q point'));
    const weak=btn(tr('最弱匹配','Weakest link'),'ph-track-weak',()=>jump(result.weak.qi),'plain');
    const peak=btn(tr('选组峰值','Peak weight'),'ph-track-peak',()=>jump(result.peak.qi),'plain');
    const start=btn(tr('起点','Seed'),'ph-track-seed',()=>jump(result.seed.qi),'plain');
    const review=btn(tr('下一处复核','Next flag'),'ph-track-review',()=>{
        if(!result)return;
        const marked=r=>r.flags.length;
        const next=result.rows.find((r,j)=>j>selectionIndex&&marked(r))||result.rows.find(marked);
        if(next)jump(next.qi);
    },'plain');
    const nav=row(back,slider,next,start,weak,review,peak);nav.classList.add('sc-track-nav');
    const current=ref(el('div','sc-track-current'),'ph-track-current');
    const bestButton=btn(tr('主选振型','Best motion'),'ph-track-best',()=>jump(state().qi),'plain');
    const runnerButton=btn(tr('次选振型','Runner-up motion'),'ph-track-runner',()=>jump(state().qi,true),'plain');
    const comparison=ref(el('div','sc-track-current'),'ph-track-comparison');
    const compare=row(bestButton,runnerButton);
    compare.classList.add('sc-tabs');
    comparison.setAttribute('aria-live','polite');
    const flags=ref(el('p','rs-sub'),'ph-track-flags');
    const guide=el('details','sc-fold');
    guide.append(el('summary','',tr('怎样判断追踪是否可信','How reliable is this trace?')),
        el('p','rs-sub',tr('从当前模态向左右分别延伸，在相邻 q 点选归一化复本征矢重叠度 |e†f|² 最大的模态。值在 0–1 之间，越大表示越相似。虚线标出起点，橙色标记需核对的点。','Starting at the seed, each sweep follows the largest normalized |e†f|² between adjacent q points. Values nearer 1 indicate stronger similarity. The dashed line marks the seed. Orange marks points to review.')),
        el('p','rs-sub',tr('候选接近、反向匹配不一致或近简并时，分支可能不唯一。后续点也受影响。可加密 q 点，或在「模态参与率」合并近简并模态查看。不对全谱作一一配对，也不跨路径段。','Close alternatives, inconsistent reverse matches or degeneracy can change the continuation. Later points inherit the warning. Use denser sampling or inspect a group in Participation. A single trace does not assign all bands or join path segments.')),
        el('p','rs-sub',tr('贡献和 X、Y、Z 都以全部原子的总权重为分母。源文件的原子顺序和本征矢约定应一致。DAT 中记录追踪方向、候选、频差与复核标志。','Weights and Cartesian components are fractions of the total across all input sites. Site order and eigenvector convention must be consistent. DAT includes direction of travel, alternatives, separations and review flags.')));
    const note=ref(el('p','rs-sub'),'ph-track-scope');
    top.append(controls,extra,message,badges,view);bottom.append(nav,current,compare,comparison,flags,note,guide);
    top.hidden=bottom.hidden=true;
    let result,job,active=false,loaded,unit,selectionIndex=0,previewRow;
    const issue={
        branchPath:tr('仅追踪连续的 band.yaml 路径或内置色散路径。单个 Γ 点、无序网格或独立 q 点没有路径连接信息。','Use band.yaml or a computed dispersion path. A single Γ, unordered mesh or independent q list has no path connections.'),
        branchShort:tr('此段只有一个有效点。请选择至少含两个不同距离的路径段。','This segment has one point. Choose a segment with at least two distinct distances.'),
        branchGroup:tr('请选已有元素，或填写文件中从 1 开始的原子编号，例如 1,3-6。','Choose an element or valid one-based site numbers, e.g. 1,3-6.'),
        branchOptions:tr('频差应非负，重叠度和领先差均需在 0–1 之间。','Use a nonnegative frequency gap and 0–1 for overlap and lead.')
    };
    const labels={
        degenerate:tr('当前近简并','Near-degenerate'),from_degenerate:tr('上一点近简并','Previous near-degeneracy'),
        low:tr('低重叠度','Low overlap'),tie:tr('候选接近','Close alternatives'),
        reverse:tr('反向匹配不唯一或不一致','Reverse match ambiguous or different'),
        basis:tr('重叠平方和偏离 1，请核对本征矢正交性','Overlap sum differs from 1. Check eigenvector orthogonality.')
    };
    function clear(){
        const restore=previewRow;
        previewRow=undefined;
        job?.abort();job=null;result=null;bottom.hidden=view.hidden=badges.hidden=true;
        if(restore&&!signal.aborted)restoreMotion();
        if(active){plot.set(null);changed();}
    }
    function invalidate(){
        go.textContent=tr('从当前点追踪','Trace from here');
        if(!active)return;
        clear();
        setNote(message,tr('条件已更改。选择「从当前点追踪」更新。','Settings changed. Select Trace from here to update.'));
    }
    function setGroup(){
        elements.hidden=group.value!=='element';indices.hidden=group.value!=='sites';
    }
    async function run(){
        if(!active)return;
        if(job){clear();go.textContent=tr('从当前点追踪','Trace from here');setNote(message,tr('已停止追踪。','Trace stopped.'));return;}
        const {data,qi,mi,scale}=state();
        clear();
        const ac=job=new AbortController(),stop=AbortSignal.any([ac.signal,signal]);
        const opts={scale,basis:basis.value,filter:group.value,element:element.value,atoms:sites.value,
            tolerance:tol.valueAsNumber,cutoff:cut.valueAsNumber,margin:delta.valueAsNumber};
        try{
            go.textContent=tr('停止','Stop');
            const progress=x=>setNote(message,tr('正在追踪分支 ','Tracing branch ')+Math.round(100*x)+'%');
            progress(0);
            const out=await traceBranch(data,qi,mi,opts,stop,progress);
            stop.throwIfAborted();
            result=out;selectionIndex=qi-result.first;
            slider.min=out.first+1;slider.max=out.last+1;
            badges.replaceChildren(...[
                [tr('起点','Seed'),'q '+(qi+1)+' · #'+(mi+1)],
                [tr('段 ','Segment ')+out.segment,'q '+(out.first+1)+'–'+(out.last+1)],
                [tr('最弱重叠度','Lowest overlap²'),fmt(out.weak.edge.score,4)],
                [tr('需核对','Review'),out.flagged+' / '+out.rows.length]
            ].map(([label,value])=>{const cell=el('span','',label);cell.append(el('strong','',value));return cell;}));
            peak.hidden=!out.sites;review.hidden=!out.flagged;
            note.textContent=tr('仅当前连续段，追踪一个分支。含受前序不确定性影响的点共 ','One branch in this segment only. Points to review including inherited warnings ')+out.uncertain+' / '+out.rows.length+
                '   ·   '+basis.selectedOptions[0].textContent;
            bottom.hidden=view.hidden=badges.hidden=false;extra.open=false;
            setNote(message,'');sync();changed();
        }catch(e){
            if(!stop.aborted){result=null;setNote(message,issue[e.issue]||nameOf(e),true);changed();}
        }finally{if(job===ac){job=null;go.textContent=tr('从当前点追踪','Trace from here');}}
    }
    function render(){
        if(!active||!result)return;
        unit=state().unit;
        const {seed,rows,first,last,segment}=result,metric=mode.value;
        const freq=metric==='frequency',match=metric==='match',axes=metric==='axes',pr=metric==='pr';
        const x=rows.map(r=>r.x);
        const groupName=group.value==='element'?element.value:group.value==='sites'?'#'+sites.value:tr('全部','All');
        const title=mode.selectedOptions[0].textContent+'   ·   q '+(seed.qi+1)+' #'+(seed.mi+1);
        const curves=(axes?['X','Y','Z']:match?[tr('最佳重叠度','Best overlap²'),tr('次选重叠度','Runner-up overlap²')]:[freq?tr('频率','Frequency'):pr?'PR':groupName]).map((label,d)=>({
            label,x,unit:freq?unit:pr||match?'1':'%',color:match&&d===1?'#099883':undefined,dash:match&&d===1,markers:rows.length<=60,
            y:rows.map(r=>freq?r.thz*phononFactor[unit]:pr?r.pr:match?(d?r.edge?.runner:r.edge?.score)??NaN:100*(axes?r.selectedAxes[d]:r.share))
        }));
        const xTicks=state().data.ticks?.filter(t=>t.value>=x[0]-1e-9&&t.value<=x.at(-1)+1e-9).map(t=>{
            // The full plot may label a shared x coordinate as M|R at a
            // path break. Keep only the endpoint belonging to this segment.
            const parts=t.label.split('|');
            return {...t,label:Math.abs(t.value-x[0])<=1e-9?parts.at(-1):parts[0]};
        });
        plot.set({title,note:state().name+' · '+tr('段 ','Segment ')+segment+' · q '+(first+1)+'–'+(last+1)+' · '+groupName+
                ' · '+tr('复核点 ','Review ')+result.flagged+'/'+rows.length+tr('，含后续 ',' incl. later ')+result.uncertain,
            xLabel:tr('倒易路径','Reciprocal path'),yLabel:freq?tr('频率','Frequency')+' ('+unit+')':match?'|e†f|²':pr?'PR':tr('贡献 (%)','Contribution (%)'),
            xTicks:xTicks?.length>1?xTicks:undefined,ylim:freq?undefined:pr||match?[0,1.05]:[0,105],
            hlines:match?[{value:result.cutoff,color:'#de8028'}]:[],vlines:[{value:seed.x}],curves,
            overlay(ctx,{px,py,t,b}){
                const mark=px(x[selectionIndex]);
                ctx.strokeStyle='#4489eb';ctx.beginPath();ctx.moveTo(mark,t);ctx.lineTo(mark,b);ctx.stroke();
                ctx.fillStyle='#e07a22';
                for(let j=0;j<rows.length;j++)if(rows[j].flags.length){
                    const a=px(x[j]);
                    ctx.beginPath();ctx.moveTo(a-3,t+1);ctx.lineTo(a+3,t+1);ctx.lineTo(a,t+6);ctx.fill();
                }
                for(const c of curves)if(Number.isFinite(c.y[selectionIndex])){
                    ctx.strokeStyle='#ff8c32';ctx.lineWidth=2;ctx.beginPath();ctx.arc(mark,py(c.y[selectionIndex]),5,0,2*Math.PI);ctx.stroke();
                }
            },
            hint:tr('点选查看振动。虚线为起点，橙色三角提示需核对。','Pick a mode to play it. Dashed line marks seed, orange triangles mark uncertainty.'),
            describe:({i,j,c,y})=>'q '+(rows[j].qi+1)+' · #'+((match&&i===1?rows[j].edge?.second??rows[j].mi:rows[j].mi)+1)+' · '+c.label+' '+fmt(y,6)+(freq?' '+unit:pr||match?'':'%')});
    }
    function jump(i,runner=false){
        const r=result?.rows[i-result.first];
        if(!r)return false;
        previewRow=runner && r.edge?.second>=0 ? r : undefined;
        selectMode(r.qi,r.mi);return true;
    }
    function sync(){
        if(!active)return;
        if(!result){if(job)invalidate();return;}
        const s=state(),r=result.rows[s.qi-result.first];
        if(!r||r.mi!==s.mi){invalidate();return;}
        selectionIndex=s.qi-result.first;
        slider.value=s.qi+1;back.disabled=s.qi===result.first;next.disabled=s.qi===result.last;
        const e=r.edge;
        const other=branchAlternative(s.data,result,r);
        compare.hidden=comparison.hidden=!other;
        bestButton.setAttribute('aria-pressed',String(previewRow!==r));
        runnerButton.setAttribute('aria-pressed',String(previewRow===r));
        if(other){
            const metrics=v=>'#'+(v.mi+1)+' · '+fmt(v.thz*phononFactor[s.unit],8)+' '+s.unit+' · PR '+fmt(v.pr,5);
            const gap=fmt(Math.abs(r.thz-other.thz)*phononFactor[s.unit],5);
            comparison.textContent=metrics(r)+'   /   '+metrics(other)+' · Δν '+gap+' '+s.unit+
                tr('。预览不改变追踪或分支 DAT。',' · Preview does not change the trace or branch DAT.');
        }
        const parts=['q '+(r.qi+1)+' · #'+(r.mi+1),'PR '+fmt(r.pr,5),tr('选组 ','Group ')+fmt(100*r.share,5)+'%'];
        if(e)parts.push('q '+(e.qi+1)+' #'+(e.mi+1)+' → #'+(r.mi+1)+'   '+fmt(e.score,5),tr('次选 ','Next best ')+'#'+(e.second+1)+'   '+fmt(e.runner,5),
            tr('领先差 ','Lead ')+fmt(e.score-e.runner,5));
        else parts.push(tr('追踪起点','Seed'));
        parts.push(tr('最近模态频差 ','Nearest gap ')+fmt(r.separation,5)+' THz');
        current.textContent=parts.join('   ·   ');
        function reason(key){
            const label=labels[key];
            if(key==='low')return label+' ('+fmt(e.score,5)+' < '+fmt(result.cutoff,5)+')';
            if(key==='tie')return label+' (≤ '+fmt(result.margin,5)+')';
            if(key==='degenerate'||key==='from_degenerate')return label+' (≤ '+fmt(result.tolerance,5)+' THz)';
            if(key==='reverse')return label+' (q '+(e.qi+1)+' #'+(e.reverseBest+1)+')';
            return label;
        }
        flags.textContent=r.flags.length?r.flags.map(reason).join(' · '):
            r.uncertain?tr('早先的匹配有歧义，请沿路径回查。','An earlier match is ambiguous. Review the path from the seed.'):tr('当前未触发复核条件。','No review threshold reached here.');
        flags.classList.toggle('is-warning',r.uncertain);
        if(!plot.model()||s.unit!==unit)render();else plot.redraw();
    }
    function enter(){
        active=true;top.hidden=false;
        const {data,qi}=state();
        if(loaded!==data){
            loaded=data;
            const kinds=[...new Set(data.structure?.points.map(p=>p.element).filter(Boolean))];
            element.replaceChildren(...kinds.map(s=>new win.Option(s,s)));group.options[1].disabled=!kinds.length;
            group.value='all';setGroup();sites.value='';mode.value='frequency';
            basis.value=data.structure?.points.every(p=>p.mass>0)?'motion':'eigen';
        }
        try{segmentBounds(data,qi);controls.hidden=extra.hidden=false;}
        catch(e){
            clear();controls.hidden=extra.hidden=e.issue!=='branchShort';
            setNote(message,issue[e.issue]||nameOf(e),true);return;
        }
        void run();
    }
    function leave(reset=false){
        active=false;if(reset)loaded=null;
        top.hidden=true;clear();go.textContent=tr('从当前点追踪','Trace from here');
    }
    group.onchange=()=>{setGroup();invalidate();};
    for(const n of [element,basis])n.onchange=invalidate;
    for(const n of [sites,tol,cut,delta])n.oninput=invalidate;
    mode.onchange=render;slider.oninput=()=>jump(+slider.value-1);
    signal.addEventListener('abort',()=>leave(true),{once:true});
    return {top,bottom,view,enter,leave,sync,jump,
        get result(){return result;},
        studioCurves(curves){
            if(!result?.flagged)return curves;
            const x=[],y=[];
            for(const [j,r] of result.rows.entries())if(r.flags.length){
                for(const c of curves)if(Number.isFinite(c.y[j])){x.push(c.x[j]);y.push(c.y[j]);}
            }
            return x.length?[...curves,{x,y,unit:curves[0].unit,pointsOnly:true,color:'#e07a22',label:tr('需核对','Review')}]:curves;
        },
        preview(qi,mi){return previewRow && previewRow.qi===qi && previewRow.mi===mi ? previewRow.edge.second : undefined;},
        chartPick(j,i){if(result)jump(result.first+j,mode.value==='match'&&i===1);},
        dat(){return branchDat(result,state().name);},
        highlights(visual){
            if(!result?.sites)return;
            const sites=new Set(result.sites);
            return new Set(visual.flatMap((v,i)=>sites.has(v.k)?[i]:[]));
        }};
}
