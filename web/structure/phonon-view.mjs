import {showPhononMovie} from './phonon-movie.mjs';
import {spectraFigure} from './spectra-figure.mjs';
import {participationPanel} from './phonon-participation-view.mjs';
import {branchPanel} from './phonon-branch-view.mjs';
import {researchUI,prettyNumber as fmt,setNote} from './research-ui.mjs';
import {parseScienceFile,scienceEntries} from './science-file.mjs';
import {sciencePlot,seriesColor} from './science-plot.mjs';
import {showFigureStudio} from './figure-studio.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {findBonds} from './visual/bonds.mjs';
import {phononFactor,makePhononMode,inspectModes,phononSpectrum,phononModesDat,phononDosDat,attachPhononGeometry} from './phonon-data.mjs';

function messages(tr){
    return {
        source:tr('未找到 q 点与频率。请选择 Phonopy 的 band.yaml、mesh.yaml、qpoints.yaml 或含振动表的 OUTCAR。','No q points and frequencies found. Choose Phonopy band.yaml, mesh.yaml, qpoints.yaml or an OUTCAR with vibrational modes.'),
        long:tr('文本行过长。','Text line too long.'),
        limit:tr('超过显示上限，请缩小输出网格或分段导出。','Display limit reached. Reduce the mesh or split the path.'),
        number:tr('数值有误，行','Invalid value on line'),count:tr('数量有误，行','Invalid count on line'),
        list:tr('向量格式有误，行','Invalid vector on line'),labels:tr('路径端点标记有误，行','Invalid path labels on line'),
        vector:tr('本征矢不完整或无效。请检查第一个异常位置。','Incomplete or invalid eigenvector. Check the first affected record.'),
        cell:tr('晶胞不完整或奇异。','Incomplete or singular cell.'),
        cellMismatch:tr('原子数或倒易晶格不匹配，不能关联此原胞。','Incompatible atom count or reciprocal lattice. Cannot link this primitive cell.'),
        sites:tr('原子记录不完整。','Incomplete atomic structure.'),
        bands:tr('模态编号或数目不匹配，请检查文件是否截断。','Inconsistent mode numbers or count. Check for truncation.'),
        nq:tr('实际 q 点数与声明不符。','The q-point count differs from the header.'),
        path:tr('路径分段、距离或端点数目矛盾。','Inconsistent path segments, distances or labels.'),
        multiple:tr('发现拼接输出，请分别载入每个计算。','Concatenated output. Load each calculation separately.'),
        truncated:tr('OUTCAR 模态数据截断或两套模态不一致。','Truncated OUTCAR or inconsistent mode blocks.'),
        noVasp:tr('未找到动力学矩阵振动表。请检查 IBRION、计算是否完成及文件来源。','No dynamical matrix mode table. Check IBRION, completion and the file source.'),
        noVectors:tr('仍可查看频率。播放振型需要本征矢，请用 EIGENVECTORS = .TRUE. 重新导出同一组 q 点并载入。','Frequencies are available. For playback, export the same q points with EIGENVECTORS = .TRUE. and reload.'),
        noGeometry:tr('缺少可用的原胞。请核对晶格、原子顺序和质量。','Missing primitive cell. Check the lattice, site order and masses.'),
        mass:tr('缺少有效质量。请检查 Phonopy 的 mass 或 OUTCAR 的 POMASS。','Missing atomic masses. Check mass in Phonopy or POMASS in OUTCAR.'),
        dos:tr('请按频率递增排列至少两行。首列为频率，后接等列数的态密度值，用空白分隔。','Use at least two rows in increasing frequency order. Separate frequency and a fixed number of DOS columns with whitespace.'),
        replicas:tr('每个方向可设 1–6，预览上限为 3000 个原子。','Use 1–6 along each axis and up to 3,000 atoms.'),
        degenerate:tr('请输入非负的最大频差，单位 THz。','Enter a nonnegative span in THz.'),
        groupLimit:tr('这组模态过大。请降低最大频差，或改为单个模态。','The group is too large. Reduce the span or select an individual mode.'),
        nonorthogonal:tr('本征矢不满足正交性检查。请核对数据或切换为单个模态。','Eigenvectors failed the orthogonality check. Review the data or inspect a single mode.'),
        threshold:tr('请输入非负虚频容差。','Enter a nonnegative tolerance.'),
        amplitude:tr('请核对振幅和播放速度。','Check amplitude and playback speed.')
    };
}
const sourceNames=/^(?:band|mesh|qpoints)(?:[._-].*)?\.ya?ml$|^OUTCAR(?:[._-].+)?$/i;
const dosNames=/^(?:(?:total|projected|partial)_dos|dos)(?:[._-].*)?\.dat$/i;

export function showPhonons(doc,api,initial,direct){
    const ui=researchUI(doc),{win,tr,text,el,btn,row,select,field,ref,input,dialog}=ui;
    const msg=messages(tr);
    if(direct?.data?.source==='MatHPC'&&!direct.data.vectors)
        msg.noVectors=tr('此网格未计算本征矢。在热力学设置勾选「分原子振动态密度」后重新计算，即可查看位移和参与率。','This mesh has no eigenvectors. Enable Site-resolved DOS in thermodynamics and recalculate to inspect motion and participation.');
    const {panel,actions,main,signal}=dialog('sc-phonon',tr('声子与动力学稳定性','Phonons and dynamical stability'),
        (api.local?tr('本机','Local'):api.title)+'   ·   '+initial,direct?.parent);
    const tip=s=>el('p','rs-sub',s);
    const nameOf=e=>e.issue?(msg[e.issue]||e.issue)+(e.subject?' · '+e.subject:''):text(e.message);
    const notice=ref(el('p','rs-note'),'ph-status');notice.setAttribute('role','status');
    const source=el('details','sc-fold'),sourceBody=el('section','sc-box sc-ph-sources');
    const names=el('datalist');names.id='sc-ph-sources';
    const file=k=>{
        const n=input('text','ph-'+k,{maxLength:240});
        n.setAttribute('list',names.id);n.spellcheck=false;return n;
    };
    const disp=file('source'),dosFile=file('dos'),primitive=file('primitive');
    const unitOptions=Object.keys(phononFactor).map(k=>[k,k]);
    const rawUnit=select('ph-original',unitOptions,'THz'),unit=select('ph-unit',unitOptions,'THz');
    const verify=input('checkbox','ph-verify'),accept=field(tr('已确认原胞的原子顺序与质量一致','I verified primitive site order and masses'),verify);
    disp.placeholder='band.yaml / mesh.yaml / qpoints.yaml / OUTCAR';
    dosFile.placeholder='total_dos.dat / projected_dos.dat';primitive.placeholder='phonopy.yaml';
    const reload=btn(tr('载入数据','Load data'),'ph-load',load,'primary');
    source.append(el('summary','',tr('数据来源与单位','Sources and units')),
        row(field(tr('声子文件','Phonon file'),disp),field(tr('态密度文件','DOS file'),dosFile),
            field(tr('原始频率单位','Source frequencies'),rawUnit)),
        row(field(tr('缺少原胞时可关联','Optional missing primitive'),primitive),accept,reload),
        tip(tr('路径选 band.yaml，网格选 mesh.yaml，指定 q 点选 qpoints.yaml（均为纯文本）。含振动表的 OUTCAR 仅读取当前晶胞 Γ 点的 THz 列。',
            'Use plain Phonopy YAML: band.yaml for paths, mesh.yaml for grids or qpoints.yaml for selected points. A vibrational OUTCAR gives Γ only, from its THz column.')),
        tip(tr('只看态密度：清空声子文件，选择 total_dos.dat 或 projected_dos.dat。首列频率递增，后接一列或多列态密度。',
            'For DOS alone, clear the phonon file and select total_dos.dat or projected_dos.dat. List increasing frequencies first, followed by one or more DOS columns.')),
        tip(tr('同目录，每个文件最多 96 MiB，长度用 Å。按原文件选择 THz、cm⁻¹ 或 meV 后载入。图中切换显示单位不会修正原始单位。',
            'Same folder, up to 96 MiB each. Lengths in Å. Set THz, cm⁻¹ or meV to match the source before loading. Changing display units cannot fix a wrong input unit.')),names);
    const card=(cls,...nodes)=>{const c=el('section','rs-card sc-box '+cls);c.append(...nodes);return c;};
    const kind=ref(el('strong','sc-count'),'ph-kind'),headline=ref(el('strong','sc-ph-result'),'ph-min');
    const alert=ref(el('p','sc-alert'),'ph-result'),scope=ref(tip(''),'ph-scope');
    const limit=input('number','ph-limit',{value:.1,min:0,step:'any'});
    const limitField=field(tr('虚频容差 (THz)','Tolerance (THz)'),limit,tr('低于负容差才标记。小负频仍可查阅。','Flags values below minus this tolerance. Small negatives remain visible.'));
    // Only these four controls switch views. Re-entering the current branch would
    // silently use the point now under inspection as a new trace seed.
    const menu=ref(el('nav','sc-tabs sc-ph-views'),'ph-views');
    menu.setAttribute('aria-label',tr('声子分析视图','Phonon analysis views'));
    function viewButton(label,key,...args){
        const control=btn(label,key,()=>{
            if(control.getAttribute('aria-pressed')!=='true')switchTo(...args);
        },'plain');
        return control;
    }
    const bandButton=viewButton(tr('频率与模态','Frequencies'),'ph-bands',false);
    const dosButton=viewButton(tr('振动态密度','Vibrational DOS'),'ph-density',true);
    const columns=select('ph-columns',[]);
    const cols=field(tr('数据列','Columns'),columns);
    const prButton=viewButton(tr('模态参与率','Participation'),'ph-participation',false,true);
    const trackButton=viewButton(tr('分支追踪','Trace branch'),'ph-track',false,false,true);
    const views=[bandButton,prButton,trackButton,dosButton];
    menu.append(...views,kind);
    menu.addEventListener('keydown',event=>{
        if(event.altKey||event.ctrlKey||event.metaKey||event.isComposing)return;
        const enabled=views.filter(b=>!b.disabled),i=enabled.indexOf(event.target);
        if(i<0)return;
        const n=enabled.length;
        const next={Home:0,End:n-1,ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n}[event.key];
        if(next===undefined)return;
        event.preventDefault();enabled[next].focus();
    });
    const thermal=btn(tr('热力学与内置计算','Thermal & compute'),'ph-thermal',async()=>{
        setPlaying(false);
        try{
            const {showSpectra}=await import('./spectra-view.mjs');
            const name=primaryName||dosName||initial;
            if(!signal.aborted)await showSpectra(doc,api,{family:'thermal',parent:panel,name,compute:/^mesh\.ya?ml$/i.test(name)});
        }catch(e){if(!signal.aborted)setNote(notice,nameOf(e),true);}
    },'plain');
    thermal.title=tr('打开独立的热力学与计算窗口','Open thermodynamics and calculations in a separate dialog');
    thermal.setAttribute('aria-haspopup','dialog');
    thermal.hidden=!!direct;
    sourceBody.append(source,thermal,notice);
    const plot=sciencePlot(ui,{key:'ph-plot',signal,onPick:pick});
    const guide=el('details','sc-fold');
    guide.append(el('summary','',tr('如何判断虚频','Interpreting imaginary frequencies')),
        tip(tr('负值代表虚频。先看最负频率、所在 q 点和对应位移。接近 Γ 的小负声学频率可能来自数值误差，需检查弛豫、受力精度、位移幅度、超胞大小及声学和规则。','Negative values indicate imaginary modes. Inspect the minimum, q point and displacement. Small acoustic negatives near Γ may be numerical. Check relaxation, force accuracy, displacement, supercell size and the acoustic sum rule.')),
        tip(tr('一条路径或单个 Γ 点不能代表整个布里渊区。态密度曲线展宽可延伸到负值，不用来计数虚频。虚频动画只展示位移方向。','A path or Γ alone cannot cover the Brillouin zone. DOS broadening can extend below zero and is excluded from the count. Imaginary-mode playback illustrates displacement directions.')));
    const flags=select('ph-flags',[]);
    const jump=btn(tr('最小频率','Minimum'),'ph-minimum',()=>selectMode(stats.minimum.i,stats.minimum.j),'plain');
    const markers=row(field(tr('超出容差的模态','Flagged modes'),flags),jump);
    const displayUnit=field(tr('显示单位','Display unit'),unit);
    const axisOptions=row(displayUnit,limitField,cols,headline);
    const left=card('sc-ph-data',menu,axisOptions,alert,plot.box,markers,scope,guide);
    const iq=input('number','ph-q',{min:1,step:1}),im=input('number','ph-mode',{min:1,step:1});
    const caption=ref(el('strong','sc-ph-result'),'ph-frequency'),position=ref(tip(''),'ph-position');
    const canvas=ref(el('canvas','swb-canvas sc-ph-canvas'),'ph-canvas');canvas.tabIndex=0;
    canvas.setAttribute('aria-label',tr('振动模态，拖动旋转，滚轮缩放','Mode animation. Drag to rotate and scroll to zoom.'));
    const disabled=ref(el('p','sc-alert'),'ph-unavailable');
    let repairField=disp;
    const review=btn(tr('核对数据来源','Review sources'),'ph-review-source',()=>{
        source.open=true;repairField.focus();
    },'plain');
    review.hidden=true;
    const play=btn(tr('播放','Play'),'ph-play',()=>setPlaying(!playing),'primary');
    const center=btn(tr('适应窗口','Fit'),'ph-fit',()=>viewport?.fit(),'plain');
    const phase=input('range','ph-phase',{min:0,max:360,step:1,value:0});
    phase.setAttribute('aria-label',tr('相位','Phase'));
    const amplitude=input('number','ph-amplitude',{min:0,max:3,step:'any',value:.25});
    const speed=input('number','ph-speed',{min:.05,max:3,step:'any',value:.5});
    const repeats=[0,1,2].map(i=>input('number','ph-repeat-'+i,{min:1,max:6,step:1,value:1}));
    const arrows=input('checkbox','ph-arrows');
    const picked=ref(tip(''),'ph-picked');picked.hidden=true;
    const repeatNote=ref(tip(''),'ph-repeat-note');
    const motion=el('div','sc-box sc-ph-motion');
    const detail=el('details','sc-fold');
    detail.append(el('summary','',tr('振幅、速度与扩胞','Amplitude, speed and repeats')),
        row(field(tr('最大振幅 (Å)','Peak amplitude (Å)'),amplitude),field(tr('播放周期数 / 秒','Cycles per second'),speed)),
        row(...repeats.map((n,i)=>field('abc'[i]+' ×',n))),
        tip(tr('按同一比例缩放原子位移。振幅与速度只影响显示，不是实际轨迹或振动周期。扩胞改变显示范围。',
            'All displacements share one scale. Amplitude and speed are for visualization, not a measured trajectory or period. Repeats change the viewing range.')));
    const controls=row(play,phase,center,field(tr('位移箭头','Arrows'),arrows));
    const movie=btn(tr('振型动画','Mode animation'),'ph-movie',()=>{
        if(!mode || !viewport || signal.aborted || canvas.hidden || onlyDos)return;
        setPlaying(false);
        try{
            const point=data.qs[qi],shownMode=branch.preview(qi,mi)??mi;
            showPhononMovie(ui,panel,signal,{mode,qi,mi:shownMode,q:point.q.slice(),phase:angle,
                frequency:point.modes[shownMode].frequency*scale,
                amplitude:amplitude.valueAsNumber,speed:speed.valueAsNumber,
                repeats:repeats.map(n=>n.valueAsNumber),arrows:arrows.checked,view:viewport.publicationView()});
            setNote(disabled,'');
        }catch{
            detail.open=true;
            setNote(disabled,tr('请确认振幅大于零且速度有效，三维视图已显示。','Use a positive amplitude and valid speed with the 3D view visible.'),true);
        }
    });
    motion.append(canvas,controls,picked,repeatNote,detail,movie);
    const right=card('sc-ph-mode',row(field(tr('q 点编号','q index'),iq),field(tr('模态编号','Mode index'),im)),
        caption,position,disabled,review,motion);
    const participation=participationPanel(ui,{nameOf,change:participationView,pickMode:selectMode,
        pickSite:i=>{
            if(!mode)return;
            selected=mode.sites.findIndex(s=>s.k===i);updateTint();paint();
        },
        mark:direct?.mark?indices=>{
            try{direct.mark(indices);panel.close();}
            catch(e){setNote(notice,nameOf(e),true);}
        }:null});
    plot.box.before(participation.head);plot.box.after(participation.ranking);
    const branch=branchPanel(ui,{signal,plot,selectMode,nameOf,restoreMotion:()=>displayMotion(),
        state:()=>({data,qi,mi,scale,name:primaryName,unit:unit.value}),
        changed:()=>{
            updateTint();paint();exportsForView();
            if(showTrack)studio.disabled=!branch.result;
        }});
    plot.box.before(branch.top);plot.box.after(branch.bottom);
    const grid=el('div','sc-ph-grid');grid.append(left,right);
    main.append(sourceBody,grid);
    const exportType=select('ph-export-type',[
        ['modes',tr('全部模态','All modes')],['negative',tr('标记的虚频','Flagged modes')],
        ['pr',tr('全部模态的参与率','PR for individual modes')],
        ['branch',tr('当前分支与置信提示','Branch and review flags')],
        ['sites',tr('当前原子贡献','Site contributions')],['elements',tr('当前元素贡献','Element contributions')],
        ['vector',tr('当前位移','Current motion')],['dos',tr('态密度','DOS')]]);
    const save=btn(tr('导出 DAT','Export DAT'),'ph-save',saveDat);
    const studio=btn(tr('科研绘图','Plot studio'),'ph-studio',()=>{
        const m=plot.model();
        if(!m)return;
        try{
            const curves=showTrack?branch.studioCurves(m.curves):onlyDos||showPR?m.curves:m.curves.map((c,i)=>data.kind==='gamma'?c:
                {...c,label:i===mi?'#'+(mi+1):tr('其他模态','Other modes'),band:true});
            const fig=spectraFigure({...m,curves});
            if(fig.curves.length>64)throw Error('plotLimit');
            showFigureStudio(doc,{...fig,kind:'phonons'},api.saveChart,panel);
        }catch{setNote(notice,tr('图中数据量过大，请缩小网格或选择单条曲线。','Too much data. Use a smaller mesh or a single series.'),true);}
    });
    exportType.setAttribute('aria-label',tr('导出内容','Data to export'));
    actions.prepend(exportType,save,studio);
    let data,dos,stats,dosName='',unitScale=1,scale=1,threshold=.1,onlyDos=false,job;
    let qi=0,mi=0,mode,viewport,raf,playing=false,angle=0,time=0,selected=-1,bonds=[],shown=false;
    let autoLoad=true,primaryName='';
    let showPR=false,showTrack=false,highlight,tint,saving;
    function updateTint(){
        highlight=mode&&(showTrack?branch.highlights(mode.sites):participation.highlights(mode.sites));
        tint=participation.tint();
    }
    function participationView(keep=false,follow=false){
        participation.update({data,qi,mi,scale,unit:unit.value,name:primaryName,active:showPR,keep});
        updateTint();paint();
        if(showPR)plot.set(participation.chart);
        studio.disabled=showPR&&!participation.chart;
        if(follow&&participation.result&&['pr','sites','elements'].includes(exportType.value))exportType.value=participation.exportType;
        exportsForView();
    }
    function toggle(visible){
        grid.hidden=save.hidden=studio.hidden=exportType.hidden=!visible;
    }
    function setPlaying(state){
        playing=!!state && speed.checkValidity() && speed.valueAsNumber>0 && amplitude.checkValidity() && !!amplitude.value && !!mode && !!viewport && !signal.aborted;
        play.textContent=playing?tr('暂停','Pause'):tr('播放','Play');
        win.cancelAnimationFrame(raf);time=0;
        if(playing)raf=win.requestAnimationFrame(tick);
    }
    function tick(now){
        if(!playing||signal.aborted)return;
        if(!doc.hidden && (!time||now-time>=32)){
            if(time)angle=(angle+Math.min(now-time,100)*.002*Math.PI*speed.valueAsNumber)%(Math.PI*2);
            time=now;phase.value=Math.round(180*angle/Math.PI);paint();
        }
        raf=win.requestAnimationFrame(tick);
    }
    function paint(){
        if(!viewport||!mode)return;
        if(!Number.isFinite(amplitude.valueAsNumber)||!amplitude.checkValidity()||!Number.isFinite(angle))return;
        const frame=mode.frame(angle,amplitude.valueAsNumber);
        const site=mode.sites[selected],atom=frame.atoms[selected];
        if(atom && site){
            picked.textContent=site.element+'  #'+(site.k+1)+'  ·  Δr (Å)   '+atom.position.map((x,d)=>fmt(x-site.origin[d],4)).join('   ');
        }
        picked.hidden=!atom;
        const vectors=arrows.checked?frame.atoms.map((a,index)=>({from:mode.sites[index].origin,to:a.position})):undefined;
        viewport.update(frame,selected,[],{angstrom:true,vectors,
            selectionHighlight:highlight,atomColor:tint?(_,i)=>tint[mode?.sites[i]?.k]:undefined,
            bonds,renderMode:'ball-stick',lighting:{material:'satin',intensity:.85,direction:'left'},projection:'orthographic'});
    }
    function motionData(fit=false){
        const resume=playing;setPlaying(false);mode=null;review.hidden=true;
        try{
            if(!speed.checkValidity() || !amplitude.checkValidity() || !(speed.valueAsNumber>0) || !Number.isFinite(amplitude.valueAsNumber))throw Error(msg.amplitude);
            mode=makePhononMode(data,qi,branch.preview(qi,mi)??mi,repeats.map(n=>n.valueAsNumber));
            const frame=mode.frame(0,0);
            try{bonds=findBonds(frame,new Map(),false).bonds;}catch{bonds=[];}
            canvas.hidden=motion.hidden=controls.hidden=false;
            setNote(disabled,'');
            setNote(repeatNote,mode.commensurate?'':tr('当前复制范围不满一个波长。可按 q 分量的分母设置各方向倍数。','The preview does not repeat periodically. Try the denominators of the q components for the repeat counts.'));
            if(!viewport)viewport=mountViewport(canvas,{onPick:i=>{selected=i;if(i>=0&&mode){participation.picked(mode.sites[i].k);updateTint();}paint();},onUnavailable:()=>{canvas.hidden=true;setNote(disabled,tr('三维预览不可用。','3D preview unavailable.'),true);}});
            updateTint();paint();if(fit || !shown)viewport.fit();
            shown=true;if(resume)setPlaying(true);
        }catch(e){
            mode=null;
            const adjustable=['replicas','amplitude'].includes(e.issue)||e.message===msg.amplitude;
            motion.hidden=!adjustable;
            controls.hidden=canvas.hidden=repeatNote.hidden=true;
            if(adjustable)detail.open=true;
            let message=nameOf(e);
            if(!direct && ['noGeometry','noVectors','mass'].includes(e.issue)){
                const canLink=e.issue==='noGeometry' && data.source==='phonopy' && data.reciprocal?.length;
                repairField=canLink?primitive:disp;review.hidden=false;
                if(canLink)message=tr('主文件缺少原胞。请关联同次计算的 phonopy.yaml、band.yaml 或 mesh.yaml，核对原子顺序与质量后重新载入。',
                    'Link phonopy.yaml, band.yaml or mesh.yaml from the same calculation. Verify primitive site order and masses, then reload.');
                else if(e.issue==='noGeometry')message=data.source==='vasp'?
                    tr('缺少结构信息。请载入含晶格、原子种类和振动表的完整 OUTCAR。','Load a complete OUTCAR with the cell, species and vibrational modes.'):
                    tr('缺少原胞和倒易晶格，无法关联。请载入含原胞和本征矢的完整 YAML。','No primitive or reciprocal lattice to match. Load a complete YAML with the primitive and eigenvectors.');
            }
            setNote(disabled,message,true);
        }
        exportsForView();
    }
    function exportsForView(){
        movie.hidden=onlyDos || !mode || !viewport || canvas.hidden;
        const pr=participation.result;
        for(const o of exportType.options)o.disabled=({modes:!data,negative:!stats?.imaginary.length,
            branch:!showTrack||!branch.result,pr:!pr,sites:!pr,elements:!pr?.elements.length,vector:!mode,dos:!dos})[o.value];
        if(showTrack&&!branch.result)exportType.value='branch';
        else if(exportType.selectedOptions[0]?.disabled)exportType.value=data?'modes':'dos';
        if(!saving)save.disabled=showTrack&&!branch.result;
    }
    function readout(i,j){
        const f=data.qs[i].modes[j].frequency*scale;
        return 'q '+(i+1)+'  ·  #'+(j+1)+'  ·  '+fmt(f*phononFactor[unit.value],7)+' '+unit.value;
    }
    function selectMode(i,j,fit=false){
        if(!data||!Number.isInteger(i)||!Number.isInteger(j)||!data.qs[i]?.modes[j]){
            iq.value=qi+1;im.value=mi+1;return;
        }
        qi=i;mi=j;iq.value=qi+1;im.value=mi+1;
        flags.value=i+'-'+j;
        displayMotion(fit);
        graph();
    }
    function displayMotion(fit=false){
        const p=data.qs[qi],j=branch.preview(qi,mi)??mi;
        caption.textContent=(j===mi?'':tr('次选预览 · ','Runner-up preview · '))+readout(qi,j);
        position.textContent='q = ('+p.q.map(x=>fmt(x,6)).join(', ')+')'+(p.weight?'  ·  '+tr('权重 ','Weight ')+p.weight:'')+
            (p.modes[j].frequency<0?'  ·  '+tr('虚频位移示意','Imaginary displacement'):'');
        motionData(fit);
    }
    function pick({i,j,x}){
        if(showTrack){branch.chartPick(j,i);return;}
        if(showPR){participation.chartPick(j);return;}
        if(!data)return;
        if(!onlyDos){
            if(data.kind==='gamma')selectMode(0,j);
            else selectMode(j,i);
        }else{
            let distance=Infinity,best;
            for(const [k,q] of data.qs.entries())for(const [m,v] of q.modes.entries()){
                const d=Math.abs(x-v.frequency*scale*phononFactor[unit.value]);
                if(d<distance){distance=d;best=[k,m];}
            }
            if(best)selectMode(...best);
        }
    }
    function graph(){
        if(showTrack){branch.sync();return;}
        if(showPR){participationView();return;}
        const u=unit.value;
        if(onlyDos){
            const r=unitScale*phononFactor[u];
            const curves=dos.curves.flatMap((y,i)=>columns.value==='all'||Number(columns.value)===i?
                [{x:dos.x.map(x=>x*r),y:y.map(v=>v/r),xUnit:u,unit:'1/'+u,
                    label:dos.curves.length===1?'DOS':dos.labels?.[i]||'#'+(i+1),color:seriesColor(i)}]:[]);
            const vlines=[{value:0}];
            if(data)vlines.push({value:data.qs[qi].modes[mi].frequency*scale*phononFactor[u],color:'#dd553c'});
            plot.set({title:dosName,xLabel:tr('频率','Frequency')+' ('+u+')',yLabel:'DOS (1/'+u+')',curves,vlines,
                hint:data?tr('单击频率定位最接近的采样模态。此对应不唯一。','Click a frequency for the closest sampled mode. The match is not unique.'):
                    tr('仅有态密度，不能播放振型。请在「数据来源与单位」载入含本征矢的声子文件。','DOS alone cannot animate a mode. Add a phonon file with eigenvectors under Sources and units.')});
            return;
        }
        const chart=phononSpectrum(data,{unit:u,scale,threshold,selected:mi});
        const gamma=data.kind==='gamma';
        const xLabel=gamma?tr('模态序号','Mode index'):data.kind==='band'?tr('倒易路径','Reciprocal path'):tr('q 点编号','q index');
        const f=data.qs[qi].modes[mi].frequency*scale*phononFactor[u];
        const x=gamma?mi+1:data.qs[qi].x;
        plot.set({...chart,title:primaryName,xLabel,yLabel:tr('频率','Frequency')+' ('+u+')',
            overlay(ctx,geo){
                chart.overlay(ctx,geo);
                ctx.beginPath();ctx.arc(geo.px(x),geo.py(f),5,0,2*Math.PI);ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.stroke();
                ctx.strokeStyle='#e48019';ctx.lineWidth=2;ctx.stroke();
            },
            describe:({i,j})=>gamma?readout(0,j):readout(j,i),
            hint:mode?tr('单击模态查看振动。橙红色表示超出负频容差。','Pick a mode to view its motion. Red marks values below the negative tolerance.'):
                tr('单击模态查看 q 点和频率。橙红色表示超出负频容差。','Pick a mode for its q point and frequency. Red marks values below the negative tolerance.')});
    }

    function summary(reset=false){
        if(!data)return;
        threshold=limit.valueAsNumber;
        if(!Number.isFinite(threshold)||threshold<0){threshold=.1;limit.value=threshold;}
        stats=inspectModes(data,threshold,scale);
        const n=stats.imaginary.length;
        flags.replaceChildren(new win.Option(n?tr('选择模态…','Choose a mode…'):tr('没有超限模态','None flagged'),''));
        for(const {i,j} of stats.imaginary.slice(0,500))flags.add(new win.Option(readout(i,j),i+'-'+j));
        if(n>500)flags.add(new win.Option(tr('下拉框列出最负的 500 个，其余可导出','Most negative 500 listed. Export for all.'),''));
        headline.textContent=tr('最低 ','Min ')+fmt(stats.minimum.frequency*phononFactor[unit.value],6)+' '+unit.value;
        alert.classList.toggle('is-error',n>0);
        alert.textContent=(n?tr('虚频超限 ','Flagged ')+n+' / '+stats.count+'  ·  '+stats.affected+tr(' 个 q 点',' q points'):
            tr('已读取的采样点未发现超限虚频','No flagged frequencies at sampled points'))+
            '  ·  '+tr('容差内负频 ','Small negatives ')+stats.small;
        flags.disabled=!n;
        scope.textContent=({band:tr('仅检查当前路径，分段端点分别计数。','Only this path was checked. Endpoints count per segment.'),
            qpoints:tr('离散 q 点，按输入顺序显示。','Discrete q points in file order.'),
            mesh:tr('按网格文件的 q 点顺序显示，统计未按权重展开。','Mesh samples are shown in file order. Counts exclude multiplicities.'),
            gamma:tr('OUTCAR 仅代表当前晶胞的 Γ 点。','OUTCAR represents Γ of this cell only.')})[data.kind]+
            (!data.complete?tr(' 缺少总数或部分自由度，检查是否有约束或截断。',' Missing count or degrees of freedom. Check constraints and truncation.'):'')+
            (data.companion?tr(' 已关联外部原胞。',' External primitive attached.'):'');
        const {i,j}=reset?stats.minimum:{i:qi,j:mi};selectMode(i,j,reset);
    }
    function switchTo(v,pr=false,trace=false){
        branch.leave();
        showTrack=!!trace&&!!data;
        showPR=!!pr&&!!data;
        trackButton.disabled=!data;trackButton.setAttribute('aria-pressed',String(showTrack));
        prButton.disabled=!data;prButton.setAttribute('aria-pressed',String(showPR));
        guide.hidden=axisOptions.hidden=showPR||showTrack;
        (showPR?participation.settings:showTrack?branch.view:axisOptions).prepend(displayUnit);
        onlyDos=!!v;
        bandButton.setAttribute('aria-pressed',String(!onlyDos&&!showPR&&!showTrack));
        dosButton.setAttribute('aria-pressed',String(onlyDos));
        bandButton.disabled=!data;dosButton.disabled=!dos;
        limitField.hidden=markers.hidden=alert.hidden=headline.hidden=scope.hidden=onlyDos||showPR||showTrack;
        cols.hidden=!onlyDos||dos.curves.length===1;
        kind.textContent=onlyDos?dosName:({gamma:'Γ',band:tr('路径','Path'),mesh:tr('网格','Mesh'),qpoints:'q'})[data.kind]+
            '  ·  '+data.qs.length+' q × '+data.qs[0].modes.length;
        if(!showPR)participationView();
        if(showTrack){branch.enter();return;}
        exportType.value=onlyDos?'dos':showPR?'sites':'modes';graph();exportsForView();
        if(showPR&&participation.result)exportType.value=participation.exportType;
    }
    async function saveDat(){
        save.disabled=true;
        const ac=saving=new AbortController(),stop=AbortSignal.any([signal,ac.signal]);
        try{
            const type=exportType.value;
            const body=type==='branch'?branch.dat():['pr','sites','elements'].includes(type)?await participation.dat(type,stop,f=>
                setNote(notice,tr('正在汇总模态 ','Collecting modes ')+Math.round(100*f)+'%')):
                type==='dos'?phononDosDat(dos,unit.value,unitScale):type==='vector'?mode.dat():
                phononModesDat(data,{threshold,scale,onlyFlagged:type==='negative'});
            stop.throwIfAborted();
            const result=await api.save('phonon-'+type+'.dat','# '+(type==='dos'?dosName:primaryName).replace(/[\r\n]/g,' ')+'\n'+body);
            if(!stop.aborted)setNote(notice,result?.cancelled?tr('已取消保存。','Save cancelled.'):tr('已导出到本机。','Saved locally.'));
        }catch(e){if(!stop.aborted)setNote(notice,nameOf(e),true);}
        finally{if(saving===ac){save.disabled=showTrack&&!branch.result;saving=null;}}
    }
    async function load(){
        autoLoad=false;
        job?.abort();const local=job=new AbortController();
        const stop=AbortSignal.any([signal,local.signal]);
        saving?.abort();branch.leave(true);showTrack=showPR=false;highlight=tint=undefined;
        participation.update({data:undefined,active:false});
        toggle(false);setPlaying(false);shown=false;mode=null;stats=null;data=dos=undefined;
        const name=disp.value.trim(),side=dosFile.value.trim(),extra=primitive.value.trim();
        const read=(file,kind)=>parseScienceFile(api,file,kind,stop,{parse:{outcar:/^OUTCAR/i.test(file)},
            progress:f=>setNote(notice,(f>=1?tr('正在解析 ','Parsing '):Math.round(100*f)+'%   ')+file)});
        let warning='';
        try{
            if(!name&&!side)throw Error(tr('请至少选择一份文件。','Choose at least one file.'));
            if(name){
                const next=await read(name,'phonon');stop.throwIfAborted();data=next;
                if(data.source==='vasp' && !data.complete)warning=tr('模态数少于 3N，请核对固定自由度和输出完整性。','Fewer than 3N modes. Check frozen degrees of freedom and output completeness.');
                if(extra){
                    if(!verify.checked)throw Error(tr('关联前请核对原胞的原子顺序和质量。','Confirm primitive site order and masses first.'));
                    const host=await read(extra,'phonon-geometry');stop.throwIfAborted();
                    data=attachPhononGeometry(data,host);
                }
            }
            if(side){
                try{const parsed=await read(side,'phonon-dos');stop.throwIfAborted();dos=parsed;}
                catch(e){
                    if(!data||stop.aborted)throw e;
                    warning=side+' · '+nameOf(e);
                }
            }
            stop.throwIfAborted();
            unitScale=1/phononFactor[rawUnit.value];scale=data?.source==='vasp'?1:unitScale;
            primaryName=name;dosName=side;
            panel.querySelector('.rs-heading .rs-sub').textContent=(api.local?tr('本机','Local'):api.title)+'   ·   '+
                [name,dos?side:'',extra].filter(Boolean).join('   +   ');
            selected=-1;angle=0;phase.value=0;for(const n of repeats)n.value=1;
            columns.replaceChildren();
            if(dos){
                if(dos.curves.length<=10)columns.add(new win.Option(tr('全部数据列','All columns'),'all'));
                dos.curves.forEach((_,i)=>columns.add(new win.Option('#'+(i+1),String(i))));
            }
            right.hidden=!data;grid.classList.toggle('is-single',!data);
            source.open=false;toggle(true);
            onlyDos=!!dos && (!data || initial===side);
            if(data){
                iq.max=data.qs.length;im.max=data.qs[0].modes.length;
                summary(true);
            }
            switchTo(onlyDos);
            setNote(notice,warning,!!warning);
        }catch(e){
            if(stop.aborted)return;
            toggle(false);source.open=true;setNote(notice,nameOf(e),true);
        }finally{if(job===local)job=null;}
    }
    async function start(){
        if(dosNames.test(initial))dosFile.value=initial;
        else disp.value=initial;
        let info;
        try{info=await scienceEntries(api,api.folder,signal);}
        catch{if(signal.aborted)return;}
        if(signal.aborted)return;
        const files=(info?.files||[]).map(f=>f.name);
        for(const name of files.filter(n=>sourceNames.test(n)||dosNames.test(n)||/^phonopy.*\.ya?ml$/i.test(n)).slice(0,250))
            names.append(new win.Option(name,name));
        if(info?.truncated)disp.title=tr('目录条目不全，可手动填文件名。','Listing is partial. Enter filenames manually.');
        // A late directory reply may still supply suggestions, never overwrite edits or an explicit load.
        if(!autoLoad)return;
        if(/^(?:band|mesh|qpoints)\.yaml$/i.test(initial))dosFile.value=files.find(n=>/^total_dos\.dat$/i.test(n))||'';
        await load();
    }
    toggle(false);
    setNote(notice,tr('正在读取目录…','Reading folder…'));
    phase.oninput=()=>{setPlaying(false);angle=phase.valueAsNumber*Math.PI/180;paint();};
    unit.onchange=()=>data?summary():graph();
    columns.onchange=graph;
    arrows.onchange=paint;
    limit.onchange=()=>summary();
    flags.onchange=()=>{if(flags.value)selectMode(...flags.value.split('-').map(Number));};
    iq.onchange=()=>{if(!showTrack||!branch.jump(iq.valueAsNumber-1))selectMode(iq.valueAsNumber-1,mi);};
    im.onchange=()=>selectMode(qi,im.valueAsNumber-1);
    for(const n of repeats)n.onchange=()=>{selected=-1;motionData(true);};
    amplitude.onchange=speed.onchange=()=>motionData();
    for(const n of [speed,amplitude])n.oninput=()=>{if(!n.value||!n.checkValidity())setPlaying(false);};
    for(const n of [disp,dosFile,primitive,rawUnit,verify])n.addEventListener('input',()=>{
        autoLoad=false;
        if(n===disp || n===primitive)verify.checked=false;
        job?.abort();saving?.abort();branch.leave(true);setPlaying(false);toggle(false);
        setNote(notice,tr('来源已更改，请载入数据。','Sources changed. Load data to apply.'));
    });
    signal.addEventListener('abort',()=>{setPlaying(false);viewport?.dispose();},{once:true});
    panel.showModal();
    if(direct){
        source.hidden=true;
        data=direct.data;dos=direct.dos;primaryName=initial;
        dosName=dos?'DOS · σ '+dos.width+' THz':'';
        if(dos){
            if(dos.curves.length<=10)columns.add(new win.Option(tr('全部数据列','All columns'),'all'));
            dos.curves.forEach((_,i)=>columns.add(new win.Option(dos.labels?.[i]||'#'+(i+1),String(i))));
        }
        iq.max=data.qs.length;im.max=data.qs[0].modes.length;
        toggle(true);summary(true);
        if(direct.focus)selectMode(...direct.focus,true);
        switchTo(!!dos&&direct.showDos);
        setNote(notice,'');
    }else void start();
    return panel;
}
