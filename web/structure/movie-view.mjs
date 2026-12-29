import {researchUI,setNote} from './research-ui.mjs';
import {fileSaveMessage} from './save-receipt.mjs';
import {alignMovieFrame,movieScene,planMovie} from './visual/movie-scene.mjs';
import {movieEncoder} from './visual/movie-codec.mjs';

export function showMovie(doc,{view,read,save,config,available,trace,parent,title}){
    const {win,el,ref,row,btn,tr,field,input,select,dialog,text}=researchUI(doc);
    const {panel,main,actions,signal}=dialog('sc-movie',tr('结构动画','Structure movie'),title,parent);
    const number=(key,value,min,max,step=1)=>input('number','mv-'+key,{value,min,max,step,required:true});
    const choose=(key,rows,value)=>select('mv-'+key,rows,value);
    const mode=choose('mode',[['spin',tr('旋转当前画面','Rotate this view')],...(trace?[
        ['path',tr('播放轨迹','Trajectory')],['both',tr('轨迹与旋转','Trajectory and spin')]]:[])],trace?'path':'spin');
    const fmt=choose('format',[['webm','WebM · VP8'],['apng',tr('APNG · 无损','APNG · lossless')]]);
    const fps=number('fps',24,1,60),frames=number('frames',96,2,3600);
    const first=number('start',1,1,available),last=number('end',Math.min(available,240),1,available);
    const stride=number('stride',1,1,available),axis=choose('axis',[['0','X'],['1','Y'],['2','Z']],'1');
    const angle=number('angle',360,-3600,3600,'any'),mag=number('mag',1,.1,10,'any');
    const ease=input('checkbox','mv-ease'),alpha=input('checkbox','mv-alpha'),order=input('checkbox','mv-order');
    const dims=choose('dims',[['view',tr('沿用画布比例','Canvas aspect')],['720','1280 × 720'],['1080','1920 × 1080'],['square','1080 × 1080'],['custom',tr('自定义','Custom')]]);
    const framing=choose('framing',[['contain',tr('保留完整画面','Fit entire view')],['crop',tr('居中裁剪','Center crop')]]);
    const wr=1280/Math.max(view.w,view.h),width=number('width',Math.max(160,Math.round(view.w*wr)),160,4096),
        height=number('height',Math.max(120,Math.round(view.h*wr)),120,4096);
    const stamp=choose('stamp',[['none',tr('无标注','None')],['frame',tr('帧序号','Frame')],['step',tr('帧与步号','Frame and step')],
        ['step-time',tr('按模拟步计时','Time by step')],['frame-time',tr('按原始帧计时','Time by source frame')]],'frame');
    const angleStamp=input('checkbox','mv-degrees'),dt=number('dt',1,1e-12,1e9,'any');
    const firstRow=row(field(tr('首帧','First'),first),field(tr('末帧','Last'),last),field(tr('间隔','Stride'),stride));
    const spinRow=row(field(tr('屏幕轴','Screen axis'),axis),field(tr('旋转 (°)','Rotation (°)'),angle));
    const fsField=field('fs / step',dt);
    const frameField=field(tr('帧数','Frames'),frames);
    const alphaField=field(tr('透明背景','Transparent'),alpha);
    const timeRow=row(field(tr('角标','Caption'),stamp),fsField);
    const degrees=field(tr('显示旋转角度','Show degrees'),angleStamp);
    const trust=field(tr('无显式 ID，确认各帧原子顺序一致','No explicit IDs. I verified consistent atom order.'),order);
    const form=el('fieldset','sc-movie-form');
    const info=el('p','rs-sub'),scope=el('p','rs-sub');
    const options=el('section','rs-card sc-box');
    form.append(row(field(tr('内容','Content'),mode),field(tr('格式','Format'),fmt)),firstRow,trust,scope,
        row(field(tr('帧率 (fps)','Frame rate (fps)'),fps),frameField,field(tr('结尾缩放倍数','End zoom'),mag)),spinRow,
        row(field(tr('平滑起止','Ease in and out'),ease),degrees,alphaField),
        row(field(tr('分辨率','Resolution'),dims),field(tr('取景','Framing'),framing)),row(field(tr('宽度 (px)','Width (px)'),width),field(tr('高度 (px)','Height (px)'),height)),
        timeRow,info);
    options.append(form);
    const summary=ref(el('strong'),'mv-summary'),notice=ref(el('p','rs-note'),'mv-note');
    notice.setAttribute('role','status');
    const output=el('section','rs-card sc-box sc-movie-output');
    const progress=ref(el('progress'),'mv-progress');
    progress.hidden=true;
    const scrub=input('range','mv-scrub',{min:1,value:1,step:1,max:1});
    scrub.setAttribute('aria-label',tr('预览动画帧','Preview frame'));
    const index=el('span','rs-sub'),slide=row(scrub,index);
    const screen=el('div','sc-film'),canvas=ref(el('canvas'),'mv-canvas'),video=ref(el('video'),'mv-video'),image=ref(el('img'),'mv-apng');
    image.alt=tr('动画预览','Animation preview');video.controls=true;video.loop=true;video.muted=true;video.playsInline=true;
    video.hidden=image.hidden=true;screen.append(canvas,video,image);
    const run=btn(tr('渲染动画','Render movie'),'mv-render',render,'primary');
    const cancel=btn(tr('停止渲染','Stop rendering'),'mv-cancel',()=>{stop=true;cancel.disabled=true;});
    const download=btn(tr('保存到本机','Save locally'),'mv-save',storeMovie,'primary');
    const edit=btn(tr('返回预览','Back to preview'),'mv-reset',()=>{release();preview();});
    cancel.hidden=download.hidden=edit.hidden=true;
    actions.prepend(run,cancel,edit,download);
    output.append(summary,screen,slide,progress,notice,el('p','rs-sub',tr('拖动检查构图。渲染完成后可播放并另存。单个文件最多 128 MiB，取消不会生成半份文件。',
        'Scrub to check framing. After rendering, review and save locally. Maximum 128 MiB. Cancel leaves no partial file.')));
    main.append(output,options);
    const issues={
        range:tr('只使用已读取的帧，请检查范围与间隔。','Choose at least two indexed frames and a valid stride.'),
        size:tr('宽 160–4096，高 120–4096，总计最多 8847360 像素。','Width 160–4096, height 120–4096, at most 8847360 pixels.'),
        frames:tr('请选择 2–3600 帧。','Choose 2 to 3600 frames.'),fps:tr('帧率应为 1–60 的整数。','Frame rate must be an integer from 1 to 60.'),
        angle:tr('角度应在 ±3600° 内。','Enter an angle within ±3600°.'),zoom:tr('请输入 0.1–10 的缩放倍数。','End zoom must be 0.1 to 10.'),
        time:tr('请核对时间间隔。','Check the time interval.'),step:tr('步号缺失或重置，可改用帧序号或缩小范围。','Missing or reset step. Use frame labels or a shorter interval.'),
        order:tr('请先核实原子顺序。','Verify atom order first.'),identity:tr('原子数量、ID 或元素变化，已停止。','Atom count, IDs or species changed.'),
        cell:tr('晶胞、边界或单位无法匹配。','Cell, boundary or units do not match.'),
        images:tr('边缘对象过多，降低镜像阈值后重试。','Reduce boundary copies before rendering.'),
        bonds:tr('成键不完整，请检查截断或显示模式。','Incomplete bonding. Check cutoffs or the display mode.'),
        limit:tr('动画超过 128 MiB，减少帧数或分辨率后重试。','Movie exceeds 128 MiB. Reduce frame count or resolution.'),
        webp:tr('当前环境无法编码 VP8，请改用 APNG。','VP8 is unavailable. Choose APNG.'),png:tr('无法编码 APNG。','APNG encoding failed.')
    };
    let serial=0,timer,rendering=false,stop=false,activeUrl,result,saving=false;
    const stale=t=>t!==serial||signal.aborted||!panel.open;
    const busy=()=>rendering||saving;
    function release(){
        video.pause();video.removeAttribute('src');video.load();image.removeAttribute('src');
        if(activeUrl)win.URL.revokeObjectURL(activeUrl);
        activeUrl=result=null;image.hidden=video.hidden=download.hidden=edit.hidden=true;
        canvas.hidden=run.hidden=slide.hidden=false;
    }
    function settings(){
        const path=mode.value!=='spin',spin=mode.value!=='path',apng=fmt.value==='apng';
        firstRow.hidden=timeRow.hidden=!path;spinRow.hidden=!spin;degrees.hidden=frameField.hidden=path;
        trust.hidden=!path||!!view.frame.explicitIds;
        alphaField.hidden=!apng;
        fsField.hidden=!stamp.value.endsWith('-time');
        fsField.firstChild.textContent=stamp.value==='step-time'?'fs / step':'fs / frame';
        scope.hidden=!path;
        scope.textContent=tr('沿用开窗时的视角、原子颜色和可见范围，逐帧重算晶胞、成键和剖切。省略当前帧的临时选区、测量与分析覆盖层。',
            'Uses the starting camera, atom colors and visibility. Recomputes cells, bonds and slices. Temporary selections, measurements and analysis overlays are omitted.');
        info.textContent=(!path||fsField.hidden?'':tr('时间从首帧算起。请核对间隔，默认值为 1 fs。','Elapsed time starts at the first exported frame. Verify the default 1 fs interval.')+' ')+
            tr('保留完整画面会扩展背景。帧率只影响播放速度。','Fit extends the background. Frame rate controls playback speed only.');
        const raw={mode:mode.value,format:fmt.value,width:width.valueAsNumber,height:height.valueAsNumber,
            fps:fps.valueAsNumber,frames:frames.valueAsNumber,first:first.valueAsNumber,last:last.valueAsNumber,stride:stride.valueAsNumber,
            angle:angle.valueAsNumber,axis:Number(axis.value),magnification:mag.valueAsNumber,ease:ease.checked,transparent:alpha.checked,
            stamp:path?stamp.value:angleStamp.checked?'degrees':'none',dt:dt.valueAsNumber};
        const plan=planMovie(raw,available,trace);
        summary.textContent=plan.count+tr(' 帧',' frames')+' · '+Number(plan.seconds.toFixed(3))+' s · '+plan.width+' × '+plan.height+' · '+plan.fps+' fps';
        return plan;
    }
    function shape(){
        const v=dims.value;
        const size={view:[Math.max(160,Math.round(view.w*wr)),Math.max(120,Math.round(view.h*wr))],
            '720':[1280,720],'1080':[1920,1080],square:[1080,1080]}[v];
        if(size)[width.value,height.value]=size;
        width.readOnly=height.readOnly=!!size;
    }
    const caption=(target,label)=>{
        if(!label)return;
        const c=target.getContext('2d'),size=Math.max(11,Math.round(Math.min(target.width,target.height)*.037)),d=size*.65;
        c.save();c.font='600 '+size+'px "Segoe UI",sans-serif';
        const len=Math.min(c.measureText(label).width,target.width-4*d);
        c.fillStyle='rgba(10,20,37,.78)';c.fillRect(d,d,len+d*1.4,size*1.68);
        c.fillStyle='#f7faff';c.fillText(label,1.7*d,d+1.18*size,len);c.restore();
    };
    function describe(e){return issues[e.message]||text(e.message)||tr('渲染失败。','Rendering failed.');}
    async function sample(plan,i,t,ref){
        const part=plan.sample(i);
        const frame=plan.trace?await read(part.index):view.frame;
        if(stale(t)||stop)return;
        if(plan.trace){
            const aligned=alignMovieFrame(view.frame,frame,order.checked);
            Object.assign(part,movieScene(aligned,view.settings,config));
        }
        if(stamp.value==='step-time'&&plan.trace&&ref.previous!=null&&!(frame.step>ref.previous))throw Error('step');
        if(i===0)ref.first=frame.step;
        ref.previous=frame.step;
        const label=plan.caption(i,frame,ref.first);
        view.draw(canvas,{...part,contain:framing.value==='contain',transparent:plan.transparent});
        caption(canvas,label);
        index.textContent=(i+1)+' / '+plan.count;return true;
    }
    function preview(){
        if(busy()||signal.aborted)return;
        const t=++serial;
        win.clearTimeout(timer);stop=false;
        if(result)release();
        run.disabled=true;summary.textContent='';setNote(notice,'');
        try{
            const p=settings();
            scrub.max=p.count;scrub.disabled=false;
            const i=Math.min(p.count-1,Math.max(0,scrub.valueAsNumber-1));
            const factor=Math.min(1,860/p.width,700/p.height);
            canvas.width=Math.round(p.width*factor);canvas.height=Math.round(p.height*factor);
            if(p.trace&&!view.frame.explicitIds&&!order.checked){
                scrub.disabled=true;view.draw(canvas,{contain:framing.value==='contain',transparent:p.transparent});
                setNote(notice,tr('当前帧预览。核实右侧的原子顺序选项后可预览整段轨迹。','Current view. Confirm the atom order to preview the trajectory.'),true);
                index.textContent='';return;
            }
            timer=win.setTimeout(async()=>{
                try{
                    const ref={};
                    if(i>0&&p.trace&&stamp.value==='step-time')ref.first=(await read(p.sample(0).index)).step;
                    if(!stale(t)&&await sample(p,i,t,ref)&&!stale(t))run.disabled=false;
                }catch(e){if(!stale(t))setNote(notice,describe(e),true);}
            },85);
        }catch(e){scrub.disabled=true;setNote(notice,describe(e),true);}
    }
    async function render(){
        if(busy()||run.disabled)return;
        const t=++serial;
        rendering=true;stop=false;form.disabled=true;cancel.disabled=false;run.hidden=true;
        cancel.hidden=progress.hidden=false;slide.hidden=true;progress.value=0;
        let frameNumber;
        try{
            const p=settings(),codec=movieEncoder(p),ref={};
            canvas.width=p.width;canvas.height=p.height;
            progress.max=p.count;
            for(let i=0;i<p.count;i++){
                frameNumber=(p.sample(i).index??i)+1;
                if(stale(t)||stop||!await sample(p,i,t,ref))break;
                await codec.encode(canvas);
                if(stale(t)||stop)break;
                progress.value=i+1;
                setNote(notice,(i+1)+' / '+p.count+' · '+(codec.used/1048576).toFixed(2)+' MiB');
            }
            if(stale(t))return;
            if(stop){setNote(notice,tr('已停止，未写入文件。','Stopped before writing any file.'));return;}
            const blob=codec.finish();activeUrl=win.URL.createObjectURL(blob);
            result={blob,width:p.width,height:p.height,format:p.format};
            canvas.hidden=true;download.hidden=edit.hidden=false;
            if(p.format==='webm'){
                video.hidden=false;video.src=activeUrl;video.play().catch(()=>{});
            }else{image.hidden=false;image.src=activeUrl;}
            setNote(notice,tr('渲染完成，尚未保存。','Rendered. Not saved yet.')+' '+(blob.size/1048576).toFixed(2)+' MiB');
        }catch(e){
            if(!stale(t))setNote(notice,(frameNumber?tr('帧 ','Frame ')+frameNumber+' · ':'')+describe(e),true);
        }finally{
            rendering=false;progress.hidden=cancel.hidden=true;
            if(!signal.aborted){form.disabled=false;run.hidden=slide.hidden=!!result;}
        }
    }
    async function storeMovie(){
        if(busy()||!result)return;
        saving=download.disabled=form.disabled=edit.disabled=true;
        try{
            const v=await save(result);
            if(!signal.aborted)setNote(notice,fileSaveMessage(v,tr,{
                cancelled:tr('已取消保存。','Save cancelled.'),saved:tr('动画已保存到本机。','Saved the movie locally.')}));
        }catch(e){if(!signal.aborted)setNote(notice,describe(e),true);}
        finally{saving=download.disabled=form.disabled=edit.disabled=false;}
    }
    video.onerror=()=>{if(result?.format==='webm'&&activeUrl)setNote(notice,tr('播放器无法预览本视频，请试用 APNG。','Playback is unavailable. Try APNG.'),true);};
    signal.addEventListener('abort',()=>{stop=true;serial++;win.clearTimeout(timer);release();canvas.width=canvas.height=1;},{once:true});
    form.oninput=e=>{if(e.target===dims)shape();preview();};
    scrub.oninput=preview;
    panel.showModal();shape();preview();
    return panel;
}
