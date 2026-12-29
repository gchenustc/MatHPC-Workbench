import {pathData,selectionKeys} from './particle-analysis.mjs';
import {researchUI} from './research-ui.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {valueColor} from './selection-panel.mjs';
import {advancedControls,cardStatus,resultContext} from './panel-controls.mjs';

const modes = {file:'文件中的解缠坐标或镜像标志',raw:'原始坐标',mic:'逐帧最小镜像'};
const trackColors = ['#6daaf7','#fda362','#3ec6a0','#df86c9','#f3d360','#a89cf7','#70d0e2'];

export function mountTrajectoryPanel({doc,el,button,field,input,choices,onSubmit,help,frame,selected,original,selection,available,
    compute,cancel,exportData,onChange,fit,returnOriginal}) {
    const panel = el('details','swb-trajectory-paths');
    const title = el('summary','','原子迁移轨迹线');
    const badge = cardStatus(title,el);
    const describe=(...lines)=>()=>lines.map(text=>globalThis.rdtLocale?.text?.(text) ?? text).join(' ');
    help.add(title,describe('逐帧画出选中原子的连续路径，可按时间着色或随播放逐段显示。',
        '选择追踪对象和帧范围。绘制后可在主视图查看，并导出每个原子的三维路径和采样帧号。'));
    const form = el('form','swb-form');
    const range = el('div','swb-toolbar');
    const source = choices([['atom','当前选中原子'],['set','当前选择集']]);
    const start = input('number',{min:1,step:1,value:'1',required:true});
    const end = input('number',{min:2,step:1,value:'2',required:true});
    const stride = input('number',{min:1,step:1,value:'1',required:true});
    const settings = el('div','swb-toolbar');
    const coordinate = choices([['auto','自动解缠'],['file','使用文件解缠信息'],['mic','逐帧最小镜像'],['raw','原始坐标']]);
    const assume = input('checkbox');
    range.append(field('跟踪原子来源',source,'可直接使用画布或原子表的选择，也可载入已保存的选择集。'),
        field('轨迹起始帧',start),field('轨迹结束帧',end),field('轨迹采样间隔',stride,'隔几帧画一个采样点；始末帧都包含。逐帧解缠仍会检查中间帧。'));
    settings.append(field('轨迹坐标',coordinate,'自动模式优先读取文件提供的解缠坐标。若只能用最小镜像，相邻帧位移应落在最近周期镜像内。'),
        field('确认轨迹原子按顺序对应',assume,'缺少显式原子 ID 的轨迹需要确认原子行顺序一致。'));
    const actions = el('div','swb-toolbar');
    const originalButton=button('返回原始轨迹',()=>returnOriginal?.());
    originalButton.hidden=true;
    const run = el('button','swb-primary','绘制迁移轨迹'); run.type = 'submit';
    let pending;
    const stop = button('取消轨迹读取',()=>{
        stop.disabled=true;status.textContent='正在取消轨迹读取…';
        void cancel?.().catch(()=>{});pending?.abort();
    });
    const retry=button('按当前设置重试',calculate,'swb-path-retry');
    retry.hidden=true;
    const view = button('适配轨迹范围',()=>fit?.());
    const save = button('导出轨迹 DAT',write);
    const clear = button('清除轨迹线',()=>{reset(); status.textContent='已清除轨迹线。';});
    stop.hidden = view.hidden = save.hidden = clear.hidden = true;
    actions.append(run,originalButton,stop,retry,view,save,clear);
    const display = el('div','swb-toolbar');
    const colors = choices([['time','按时间着色'],['atom','区分原子']]);
    const follow = input('checkbox');
    const inspect = choices([]);
    display.append(field('轨迹线颜色',colors),field('随播放逐段显示',follow,'随当前帧累计显示路径。关闭后显示整个区间。'),
        field('高亮轨迹原子',inspect,'可在这里选择原子，也可以点击图中的轨迹线。'));
    display.hidden = true;
    const status = el('p','swb-measure'); status.setAttribute('role','status');
    const prerequisites=el('p','swb-hint');
    const progress = el('progress','swb-msd-progress'); progress.hidden = true; progress.setAttribute('aria-label','轨迹线读取进度');
    const caption = el('div','swb-particle-key'); caption.hidden = true;
    const coordinateGuide=el('details','swb-path-coordinate-guide');
    const docs=el('a','','LAMMPS dump 官方说明');
    docs.href='https://docs.lammps.org/dump.html';docs.target='_blank';docs.rel='noopener noreferrer';
    const example=el('code','','dump traj all custom 100 traj.lammpstrj id type xu yu zu');
    const guideTitle=el('summary','','变胞轨迹如何准备');
    help.add(guideTitle,describe('变胞且跨周期时，建议保存每帧晶胞、固定的原子 ID 和连续解缠坐标。LAMMPS 可用以下示例，每 100 步输出一次。',
        '也可用 x y z ix iy iz 替换 xu yu zu，保留包裹坐标和镜像标志。打开 dump 后，在「轨迹坐标」选择「自动解缠」或「使用文件解缠信息」。'));
    coordinateGuide.append(guideTitle,example,
        el('p','swb-hint rd-caution','只有包裹坐标的变胞文件通常无法可靠还原过界路径。已确认文件本身是连续坐标时，可选择「原始坐标」。'),docs);
    const markers = el('p','swb-hint rd-reading-line');
    const cursor=el('span','','○ 当前帧附近');
    help.add(cursor,'□ 起点 · ◇ 终点 · ○ 当前或最近已采样的播放位置');
    markers.append(el('strong','rd-key','□ 起点'),el('strong','rd-positive','◇ 终点'),cursor);
    markers.hidden = true;
    const details = el('p','swb-hint'), stale = el('p','swb-result-context');
    const {tr,text}=researchUI(doc);
    const exportNote=el('p','swb-hint');
    const tableSave=tableSaveFeedback({tr,text},exportNote);
    const kernel=el('span','swb-path-kernel rd-key');
    function describeKernel(){
        tableSave.refresh();
        if(result?.mode!=='mic')return;
        const {classified=0,total=0}=result.images ?? {};
        kernel.textContent=classified?'Rust/Wasm':'JS';
        kernel.title=classified ? tr(
            'Rust 确认了 '+classified+' / '+total+' 次短位移的最近镜像。其余位移逐一精算。',
            'Rust confirmed the nearest image for '+classified+' / '+total+' short steps. Other steps were solved individually.'
        ) : tr('逐一求解最近镜像。','Nearest images were solved individually.');
        kernel.setAttribute('aria-label',kernel.textContent+' · '+kernel.title);
    }
    doc.defaultView.addEventListener('rdt-language-change',describeKernel);
    const gradient = el('span','swb-particle-gradient');
    const times = el('span','');
    caption.append(el('span','','轨迹颜色'),gradient,times);
    form.append(range,prerequisites,actions,advancedControls(el,settings),display,caption,markers,status,exportNote,coordinateGuide,progress,details,stale);
    panel.append(title,form);
    onSubmit(form,calculate);
    for (const control of [colors,follow]) control.addEventListener('change',()=>{syncLegend();onChange?.();});
    let result, customEnd = false, disposed = false, running = false, generation = 0, sourceVersion = 0;
    const countGroup=group=>group?.count ?? group?.items.length ?? 0;
    const context = resultContext(stale,[source,start,end,stride,coordinate,assume],()=>Boolean(result),
        ()=>source.value === 'set' ? selection(true) : frame()?.atoms[selected()]?.id);
    inspect.addEventListener('change',()=>onChange?.());
    form.addEventListener('input',context.update);
    form.addEventListener('change',context.update);
    for (const control of [source,assume]) control.addEventListener('change',update);
    end.addEventListener('input',()=>{customEnd = true;});
    const settingsFields = {source,start,end,stride,coordinate,assume,colors,follow};
    function update() {
        const count = available();
        start.max = Math.max(1,count-1); end.max = Math.max(2,count);
        if (!customEnd) end.value = String(Math.max(2,count));
        const workingCopy=Boolean(count>1 && frame() && !original());
        originalButton.hidden=!workingCopy || !returnOriginal;
        retry.disabled=run.disabled=count<2 || running || !compute || workingCopy;
        const current=frame();
        const requirement=workingCopy ? '迁移路径需要读取原始轨迹。可先返回原始轨迹。' : count<2 ? '需要至少两帧来绘制迁移路径。'
            : source.value==='atom' && !current?.atoms[selected()] ? '先在画布或原子表选中一个原子，再选择帧范围。'
            : source.value==='set' && !countGroup(selection(true)) ? '请先从原始轨迹帧建立一个选择集。'
            : current && !current.explicitIds && !assume.checked ? '这个文件没有显式原子 ID。确认各帧的原子顺序一致后，再勾选顺序对应。' : '';
        if (prerequisites.dataset.caption!==requirement) {
            prerequisites.dataset.caption=requirement;
            prerequisites.textContent=requirement;
        }
        prerequisites.hidden=!requirement;
        context.update();
    }
    function reset() {
        tableSave.reset();
        generation++;retry.hidden=true;
        if (running) {void cancel?.().catch(()=>{});pending?.abort();}
        result = undefined; display.hidden = clear.hidden = view.hidden = save.hidden = markers.hidden = true;
        details.textContent = ''; badge(''); context.update(); syncLegend(); onChange?.();
    }
    function syncLegend() {
        caption.hidden = !result || colors.value !== 'time';
        if (!result) return;
        const first = result.frames[0], last = result.frames.at(-1);
        times.textContent = result.useSteps ? '原始步号 '+first.step+'–'+last.step : '帧 '+(first.ordinal+1)+'–'+(last.ordinal+1);
    }
    async function calculate() {
        if (!compute || running || available()<2 || !original()) return;
        let group = source.value==='set' ? selection(true) : null;
        if (source.value === 'atom') {
            const current = frame(), index = selected();
            group = current?.atoms[index] && original() ? {items:selectionKeys(current.atoms,[index]),explicit:Boolean(current.explicitIds)} : null;
        }
        if (!countGroup(group)) { status.textContent = '请从原始轨迹帧创建选择集，或在视图里选中一个原子。'; return; }
        if (countGroup(group) > 128) { status.textContent = '每次可追踪 128 个原子，请缩小选择范围。'; return; }
        if (!form.reportValidity()) return;
        tableSave.reset();
        const recipe = {start:start.valueAsNumber-1,end:end.valueAsNumber-1,stride:stride.valueAsNumber,
            coordinates:coordinate.value,assumeOrder:assume.checked,items:group.items,explicit:group.explicit};
        const snapshot = context.start(), version = sourceVersion;
        const id = ++generation;
        pending=new AbortController();retry.hidden=true;
        running = true; stop.hidden = false; stop.disabled = false; progress.hidden = false; progress.removeAttribute('value');
        status.textContent = '正在读取轨迹帧…'; update();
        try {
            const paths = await scanInput(pending.signal,()=>compute(recipe,({done,total}) => {
                if (id !== generation || disposed || stop.disabled) return;
                progress.max = total; progress.value = done; status.textContent = '已读取 '+done+' / '+total+' 帧';
            }));
            if (id !== generation || disposed || stop.disabled || version !== sourceVersion) {
                if (id===generation && !disposed && version===sourceVersion) retry.hidden=false;
                if (id === generation && !disposed) status.textContent = result ? '已取消读取，保留上一次轨迹结果。' : '已取消读取。';
                return;
            }
            const useSteps = paths.frames.every((row,i,frames)=>Number.isSafeInteger(row.step) && (!i || row.step>frames[i-1].step));
            const sample = paths.frames.map(row => useSteps ? row.step : row.ordinal);
            tableSave.reset();
            result = {...paths,useSteps,sample,span:sample.at(-1)-sample[0] || 1,sourceVersion:version};
            const options = [['','全部轨迹'],...result.tracks.map((track,i)=>[String(i),track.element+' · ID '+track.id])];
            inspect.replaceChildren(...options.map(([value,label])=>{
                const option = el('option','',label); option.value = value; return option;
            }));
            display.hidden = view.hidden = clear.hidden = markers.hidden = false; view.disabled = false; save.hidden = !exportData;
            badge(result.tracks.length+' 个原子 · '+result.frames.length+' 个采样帧');
            details.textContent = '帧 '+(recipe.start+1)+'–'+(recipe.end+1)+' · 每 '+recipe.stride+' 帧采样 · 实际读取 '+paths.readFrames+' 帧 · '+
                (result.tracks.length*result.frames.length)+' 个采样点 · '+modes[paths.mode];
            if (paths.mode==='mic') {
                describeKernel();
                details.append(' · ',kernel);
            }
            context.complete(snapshot);
            status.textContent = result.tracks.length+' 个原子 · '+result.frames.length+' 个采样帧 · '+modes[result.mode]+
                (result.frames.length*result.tracks.length>16000 ? ' · 视图抽样，DAT 保留全部采样点' : '');
            syncLegend(); onChange?.(); fit?.();
        } catch (error) { if (!disposed && id === generation) {
            retry.hidden=version!==sourceVersion;
            status.textContent=(stop.disabled ? '已取消读取。' : error.message)+(result ? ' 保留上一次轨迹结果。' : '');
            if (!stop.disabled && /变胞|解缠坐标|镜像标志/.test(error.message)) coordinateGuide.open=true;
        }}
        finally { pending=null;running = false; stop.hidden = progress.hidden = true; if (!disposed) update(); }
    }
    async function write() {
        if (disposed || !result || !exportData) return;
        return tableSave.write(()=>exportData('paths',pathData(result)));
    }
    const currentResult = () => result && result.sourceVersion === sourceVersion && original();
    const activeTrack = () => inspect.value === '' ? -1 : Number(inspect.value);
    return {panel,settingsFields,update,
        restore(){customEnd = end.value !== String(Math.max(2,available())); context.update();},
        openWithSelection(){source.value='set';panel.open=true;update(); run.focus({preventScroll:true});},
        pick(index) {
            if (!currentResult() || !result.tracks[index]) return;
            inspect.value = inspect.value === String(index) ? '' : String(index);
            onChange?.();
        },
        highlightedAtom(current) {
            if (!currentResult()) return -1;
            const track = result.tracks[activeTrack()];
            if (!track) return -1;
            const atoms = current?.atoms || [];
            if (result.explicit) return current?.explicitIds ? atoms.findIndex(atom=>String(atom.id) === track.id && atom.element === track.element) : -1;
            return atoms[track.index]?.element === track.element ? track.index : -1;
        },
        visual(ordinal) {
            if (!currentResult()) return null;
            const next = result.frames.findIndex(row=>row.ordinal>ordinal);
            const passed = next < 0 ? result.frames.length : next;
            return {tracks:result.tracks,length:follow.checked ? passed : result.frames.length,
                current:ordinal <= result.frames.at(-1).ordinal ? passed-1 : -1,selected:activeTrack(),
                color:(i,j) => colors.value === 'atom' ? trackColors[i%trackColors.length]
                    : valueColor((result.sample[j]-result.sample[0])/result.span)};
        },
        sourceChanged(note){
            tableSave.reset();
            sourceVersion++;retry.hidden=true; context.sourceChanged(note); view.disabled = true;
            if (running) stop.click();
            onChange?.();
        },
        reset,dispose(){
            tableSave.reset();
            disposed = true; generation++;pending?.abort();
            doc.defaultView.removeEventListener('rdt-language-change',describeKernel);
        }};
}
