import {movieEncoder,movieLimit} from './visual/movie-codec.mjs';
import {setNote,prettyNumber as fmt} from './research-ui.mjs';

// Use the same mass-corrected complex eigenmode as the phonon viewport.
// One cycle, half-open in phase: the loop never repeats the first sample twice.
export function planPhononMovie({mode,amplitude,speed,phase=0,format}){
    if(!mode?.sites?.length || mode.sites.length>3000 || typeof mode.frame!=='function')throw Error('mode');
    if(!(amplitude>0&&amplitude<=3) || !(speed>=.05&&speed<=3) ||
        ![phase,speed,amplitude].every(Number.isFinite))throw Error('motion');
    if(!['webm','gif'].includes(format))throw Error('format');
    const gif=format==='gif',width=gif?640:800,height=gif?480:600;
    const count=Math.max(12,Math.min(240,Math.round((gif?20:24)/speed)));
    const fps=Math.round(count*speed);
    const seconds=gif?Math.round(100/speed)/100:count/fps;
    return {format,width,height,count,fps,seconds,
        sample(i){
            if(!Number.isInteger(i)||i<0||i>=count)throw Error('sample');
            const source=mode.frame(phase+2*Math.PI*i/count,amplitude);
            if(source.atoms.length!==mode.sites.length ||
                source.atoms.some(a=>a.position.length!==3||!a.position.every(Number.isFinite)))throw Error('mode');
            return source;
        }};
}

// Fixed global palette: 6³ colors plus 40 neutral grays. Using the same
// palette for all frames keeps quiet regions stable as atoms move.
function palette(){
    const bytes=new Uint8Array(768);
    for(let i=0;i<216;i++)bytes.set([Math.floor(i/36)*51,Math.floor(i/6)%6*51,(i%6)*51],3*i);
    for(let i=0;i<40;i++)bytes.fill(Math.round(255*i/39),648+3*i,651+3*i);
    return bytes;
}
function gifPixels(rgba){
    // Clear the LZW table before code width increases. All codes use nine
    // bits and each frame starts with its own clear code and dictionary.
    const table=new Map(),bytes=new Uint8Array(Math.ceil(rgba.length/4*1.15)+16);
    let used=0,bits=0,buffer=0,prev=-1;
    function emit(code){
        buffer|=code<<bits;bits+=9;
        while(bits>=8){bytes[used++]=buffer&255;buffer>>>=8;bits-=8;}
    }
    emit(256);
    for(let p=0;p<rgba.length;p+=4){
        const r=rgba[p],g=rgba[p+1],b=rgba[p+2];
        const index=Math.max(r,g,b)-Math.min(r,g,b)<16
            ?216+Math.round((r+g+b)*13/255)
            :Math.round(r/51)*36+Math.round(g/51)*6+Math.round(b/51);
        if(prev===-1){prev=index;continue;}
        const key=prev*256+index,next=table.get(key);
        if(next!==undefined){prev=next;continue;}
        emit(prev);
        table.set(key,258+table.size);
        if(table.size===252){emit(256);table.clear();}
        prev=index;
    }
    emit(prev);emit(257);
    if(bits)bytes[used++]=buffer;
    if(used>bytes.length)throw Error('limit');
    // Subblocks of up to 255 bytes and a terminating zero-length block.
    const blocks=new Uint8Array(used+Math.ceil(used/255)+1);
    for(let i=0,pos=0;i<used;i+=255){
        const n=Math.min(255,used-i);
        blocks[pos++]=n;blocks.set(bytes.subarray(i,i+n),pos);pos+=n;
    }
    return blocks;
}

export function phononGifEncoder({width,height,count,seconds}){
    if(![width,height,count].every(n=>Number.isInteger(n)&&n>0) || width>640 || height>480 || count>240 ||
        !Number.isFinite(seconds)||seconds>20||seconds*100<count*2)throw Error('size');
    const short=n=>[n&255,n>>>8];
    const parts=['GIF89a',Uint8Array.of(...short(width),...short(height),247,0,0),palette(),
        Uint8Array.of(33,255,11),'NETSCAPE2.0',Uint8Array.of(3,1,0,0,0)];
    let index=0,used=800;
    const centis=i=>Math.round(seconds*100*i/count);
    return {
        get used(){return used;},
        add(pixels){
            if(index>=count || pixels?.length!==4*width*height)throw Error('size');
            const delay=centis(index+1)-centis(index);
            const header=Uint8Array.of(33,249,4,4,...short(delay),0,0,
                44,0,0,0,0,...short(width),...short(height),0,8);
            const blocks=gifPixels(pixels);
            used+=header.length+blocks.length;
            if(used>movieLimit-1)throw Error('limit');
            parts.push(header,blocks);index++;
        },
        async encode(canvas){
            this.add(canvas.getContext('2d').getImageData(0,0,width,height).data);
            // Yield to cancellation and progress between CPU-encoded frames.
            await new Promise(resolve=>setTimeout(resolve,0));
        },
        finish(){
            if(index!==count)throw Error('incomplete');
            return new Blob([...parts,Uint8Array.of(59)],{type:'image/gif'});
        }
    };
}

export async function renderPhononMovie(snapshot,format,canvas,signal,progress=()=>{}){
    const plan=planPhononMovie({...snapshot,format});
    const codec=format==='gif'?phononGifEncoder(plan):movieEncoder(plan);
    const {view,mode,arrows,caption}=snapshot;
    canvas.width=plan.width;canvas.height=plan.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:format==='gif'});
    if(!ctx)throw Error('canvas');
    for(let i=0;i<plan.count;i++){
        signal.throwIfAborted();
        const source=plan.sample(i);
        const vectors=arrows?source.atoms.map((a,k)=>({from:mode.sites[k].origin,to:a.position})):undefined;
        // No rotation, camera edits, live-player seeks, file reads or writes.
        view.draw(canvas,{source,settings:{...view.settings,vectors},contain:true,clean:true});
        ctx.save();
        ctx.fillStyle='#122038dc';ctx.fillRect(0,plan.height-32,plan.width,32);
        ctx.fillStyle='#fff';ctx.font='15px "Segoe UI", sans-serif';
        ctx.fillText(caption,12,plan.height-11,plan.width-24);
        ctx.restore();
        await codec.encode(canvas);
        signal.throwIfAborted();
        progress(i+1,plan.count);
    }
    return codec.finish();
}

async function saveLocal(win,doc,name,format,blob,signal){
    signal.throwIfAborted();
    if(win.rdtNative?.saveStructureMovie){
        const bytes=await blob.arrayBuffer();
        signal.throwIfAborted();
        const result=await win.rdtNative.saveStructureMovie(name,format,bytes);
        if(result?.cancelled)return 'cancel';
        if(result?.error || !result?.path)throw Error('save');
        return 'saved';
    }
    const link=doc.createElement('a'),url=win.URL.createObjectURL(blob);
    try{
        link.href=url;link.download=name;
        doc.body.append(link);link.click();
    }finally{
        link.remove();win.setTimeout(()=>win.URL.revokeObjectURL(url),30000);
    }
    return 'download';
}

export function showPhononMovie(ui,parent,parentSignal,snapshot){
    const {tr,row,btn,el,ref,field,select,dialog,win,doc}=ui;
    const {mode,qi,mi,frequency,q,amplitude,repeats}=snapshot;
    planPhononMovie({...snapshot,format:'webm'});
    const heading='q '+(qi+1)+' ('+q.map(x=>fmt(x,4)).join(', ')+')  ·  #'+(mi+1)+'  ·  '+fmt(frequency,6)+' THz';
    const caption=heading+'  ·  '+fmt(amplitude,4)+' Å  ·  '+tr(frequency<0?'虚频位移示意':'振型示意',
        frequency<0?'Imaginary mode illustration':'Mode illustration');
    const {panel,main,signal}=dialog('ph-movie-dialog',tr('振型动画','Mode animation'),heading,parent);
    panel.style.width='min(820px,96vw)';
    const format=select('ph-movie-format',[['webm','WebM · VP8'],['gif','GIF']],'webm');
    const info=ref(el('p','rs-sub'),'ph-movie-info');
    const canvas=ref(el('canvas'),'ph-movie-canvas'),video=ref(el('video'),'ph-movie-video'),image=ref(el('img'),'ph-movie-image');
    video.controls=video.loop=video.muted=true;
    video.setAttribute('aria-label',caption);image.alt=caption;
    for(const item of [canvas,video,image]){
        item.hidden=true;
        item.style.cssText='max-width:100%;max-height:46vh;border-radius:8px';
    }
    const notice=ref(el('p','rs-note'),'ph-movie-status');notice.setAttribute('role','status');
    const progress=ref(el('progress'),'ph-movie-progress');
    progress.setAttribute('aria-label',tr('渲染进度','Render progress'));
    const render=btn(tr('渲染','Render'),'ph-movie-render',run,'primary');
    const stop=btn(tr('取消渲染','Cancel render'),'ph-movie-stop',()=>controller?.abort());
    const save=btn(tr('保存到本机','Save locally'),'ph-movie-save',store,'primary');
    stop.hidden=progress.hidden=save.hidden=true;
    main.append(row(field(tr('格式','Format'),format),render,stop,save,progress),info,
        el('p','rs-sub',tr('按当前相位、振幅与视角采样一个完整周期。播放速度仅供观察，不代表真实时间。',
            'One cycle from the current phase, amplitude and camera. Playback speed is illustrative, not physical time.')));
    if(frequency<0)main.append(el('p','sc-alert',tr('虚频仅演示位移方向，不表示稳定振动。',
        'An imaginary mode illustrates displacements, not a stable vibration.')));
    if(!mode.commensurate)main.append(el('p','sc-alert',tr('当前复制范围与 q 点不相容，边界处位移不连续。',
        'The repeats are not commensurate with q. The motion does not repeat across these boundaries.')));
    main.append(notice,canvas,video,image);
    let controller,result,url,saving=false;
    function release(){
        if(url){
            video.pause();video.removeAttribute('src');video.load();
            image.removeAttribute('src');win.URL.revokeObjectURL(url);
        }
        url=result=undefined;
        video.hidden=image.hidden=save.hidden=true;
    }
    function update(){
        release();
        const p=planPhononMovie({...snapshot,format:format.value});
        info.textContent=p.width+' × '+p.height+'  ·  '+p.count+tr(' 帧',' frames')+'  ·  '+fmt(p.seconds,4)+' s  ·  '+
            fmt(amplitude,4)+' Å  ·  '+repeats.join(' × ');
        setNote(notice,'');
    }
    async function run(){
        if(controller||saving||signal.aborted)return;
        release();
        controller=new AbortController();
        format.disabled=render.disabled=true;stop.hidden=progress.hidden=canvas.hidden=false;
        progress.value=0;
        const kind=format.value;
        try{
            const active=AbortSignal.any([controller.signal,signal,parentSignal]);
            const blob=await renderPhononMovie({...snapshot,caption},kind,canvas,active,(i,count)=>{
                progress.max=count;progress.value=i;
                setNote(notice,tr('正在渲染 ','Rendering ')+i+' / '+count);
            });
            active.throwIfAborted();
            url=win.URL.createObjectURL(blob);
            result={blob,kind};save.hidden=false;
            const player=kind==='gif'?image:video;
            player.src=url;player.hidden=false;
            if(player===video)video.play().catch(()=>{});
            setNote(notice,tr('已渲染，尚未保存。','Rendered, not saved. ')+(blob.size/1048576).toFixed(2)+' MiB');
        }catch(e){
            if(!signal.aborted)setNote(notice,controller.signal.aborted?
                tr('已取消，未写入文件。','Cancelled. No file was written.'):
                e.message==='limit'?tr('动画超过 128 MiB 上限。','The movie exceeds 128 MiB.'):
                tr('渲染失败，请检查振型参数或更换格式。','Rendering failed. Check the mode settings or change format.'),!controller.signal.aborted);
        }finally{
            controller=null;format.disabled=render.disabled=false;stop.hidden=progress.hidden=canvas.hidden=true;
            canvas.width=canvas.height=1;
        }
    }
    async function store(){
        if(controller||saving||!result||signal.aborted||parentSignal.aborted)return;
        saving=save.disabled=render.disabled=format.disabled=true;
        try{
            const {kind,blob}=result;
            const name='phonon-q'+(qi+1)+'-mode'+(mi+1)+'.'+kind;
            const status=await saveLocal(win,doc,name,kind,blob,AbortSignal.any([parentSignal,signal]));
            if(!signal.aborted)setNote(notice,({
                cancel:tr('已取消保存。','Save cancelled.'),download:tr('已请求下载，请核对保存位置。','Download requested. Check the destination.'),
                saved:tr('动画已保存到本机。','Movie saved locally.')
            })[status]);
        }catch{if(!signal.aborted)setNote(notice,tr('未能保存动画，请重试。','Could not save the movie. Please try again.'),true);}
        finally{saving=save.disabled=render.disabled=format.disabled=false;}
    }
    format.onchange=update;
    video.onerror=image.onerror=()=>{if(result)setNote(notice,tr('无法预览，请尝试另一种格式。','Cannot preview. Try the other format.'),true);};
    parentSignal.addEventListener('abort',()=>panel.close(),{once:true,signal});
    signal.addEventListener('abort',()=>{controller?.abort();release();},{once:true});
    update();panel.showModal();
    return panel;
}
