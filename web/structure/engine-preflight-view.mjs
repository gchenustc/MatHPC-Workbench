import {researchUI,setNote} from './research-ui.mjs';
import {preflightRequest,cp2kPreflightResult,engineChecks} from './engine-preflight.mjs';

const messages={
    none:['未检查','Not checked'],old:['输入已更改','Input changed'],ok:['预检通过','Check passed'],
    running:['正在本机检查…','Checking locally…'],cancelled:['已取消','Cancelled'],
    unsupported:['未确认此版本支持该选项，已停止。','Option support not confirmed. Stopped.'],
    missing:['找不到程序，请填写 Linux 可执行文件路径。','Executable not found. Specify the Linux path.'],
    name:['核对可执行文件名和 Linux 路径。','Check the executable name and Linux path.'],
    unavailable:['需 Windows 桌面端、WSL、Python 3 和本机计算程序。','Requires the Windows app, WSL, Python 3 and a local engine.'],
    potential:['需在 WSL 指定已获授权且与结构匹配的 POTCAR。','Specify a matching licensed POTCAR in WSL.'],
    files:['请先导入结构并检查预览。','Load a structure and check the preview.'],
    library:['语法通过，以下文件或库条目待核对。','Syntax passed. Verify these files or library entries.'],
    scope:['含未支持的命令或外部依赖，未执行。','Unsupported commands or external dependencies. Not run.'],
    large:['文件或程序输出超限。','Input or engine output exceeds limits.'],
    unverified:['未找到完成证据。','No completion evidence.'],failed:['程序报告错误，请核对输入。','Engine error. Check the input.'],
    timeout:['预检超时。','Check timed out.'],warning:['预检完成，有警告。','Completed with warnings.']
};
const limits={
    cp2k:['检查语法、依赖和 KIND 库。不会运行 SCF。','Checks syntax, dependencies and KIND libraries. No SCF.'],
    vasp:['只让 VASP 在临时目录读取指定的 POTCAR，不复制、不打包。未确认支持干跑时停止。','Only VASP reads the selected POTCAR in a temporary folder. Never copied or packed. Stops if dry-run support is uncertain.'],
    lammps:['只检查快速生成的 LJ 脚本，跳过最小化与时间推进。其他命令仍由 LAMMPS 解析。','Quick LJ scripts only. Skips minimization and integration. LAMMPS still processes other commands.']
};

export function createPreflight(doc,lifetime){
    const {dialog,btn,field,input,el,row,tr,ref,win}=researchUI(doc);
    const state=new Map(),options=new Map();
    const label=key=>tr(...(messages[key]??messages.failed));
    function show(engine,files){
        const {panel,main,signal,actions}=dialog('rs-engine-check',tr('程序预检','Engine checks'),
            tr('仅检查当前预览，不验证精度或收敛。','Current preview only. Accuracy and convergence are not tested.'));
        const native=win.rdtNative,cp=engine==='cp2k',vasp=engine==='vasp';
        const bridge=cp?native?.checkCp2kWsl:native?.checkEngineWsl;
        const settings=options.get(engine)??{};
        const exe=input('text','check-exe',{value:settings.executable??'auto',maxLength:1024,spellcheck:false});
        const lib=input('text','check-lib',{value:settings.library??'',maxLength:1024,spellcheck:false});
        const summary=ref(el('section','rs-card'),'check-summary');
        const note=ref(el('p','rs-note'),'check-result');note.setAttribute('role','status');
        const details=el('pre');details.hidden=true;
        const run=btn(tr('开始预检','Check now'),'check-run',execute,'primary');
        const name=el('strong','',engine.toUpperCase()+' '+engineChecks[engine].flag);
        const fields=row(field(tr('WSL 程序','WSL executable'),exe,tr('auto 自动查找，或填 Linux 绝对路径。','Use auto for discovery or specify the absolute Linux path.')));
        if(cp||vasp)fields.append(field(vasp?'POTCAR':tr('数据库目录（可选）','Data folder (optional)'),lib));
        lib.placeholder=vasp?'/…/POTCAR':'/…/data';
        const info=el('details','rs-card');
        info.append(el('summary','',tr('检查范围','Scope')),el('p','rs-note',tr(...limits[engine])),
            el('code','',engineChecks[engine].names.join(' · ')));
        main.append(summary,name,fields,info,note,details);
        actions.prepend(run);
        function render(){
            summary.replaceChildren();
            for(const key of Object.keys(engineChecks)){
                const result=state.get(key)??{state:'none'};
                const line=row(el('strong','',key.toUpperCase()),el('span','',label(result.state)),
                    el('small','',result.version??''));
                line.dataset.verdict=result.state;
                summary.append(line);
            }
            const current=state.get(engine)??{state:'none'};
            const running=current.state==='running';
            exe.disabled=lib.disabled=running;
            run.disabled=!bridge||running;
            const caption=[label(bridge?current.state:'unavailable'),current.code!=null?'exit '+current.code:'',
                current.checked?tr('依赖与库检查项 ','Library and dependency checks ')+current.checked:'',
                current.warnings?'⚠ '+current.warnings:''].filter(Boolean).join(' · ');
            setNote(note,caption,!bridge||!['ok','none','cancelled','running'].includes(current.state));
            details.textContent=current.detail??'';details.hidden=!details.textContent;
        }
        async function execute(){
            if(run.disabled)return;
            const pending={state:'running'};
            state.set(engine,pending);render();
            try{
                const req=preflightRequest(engine,files,options.get(engine));
                const reply=await bridge(req);
                if(lifetime.aborted||signal.aborted||state.get(engine)!==pending)return;
                const report=reply?.cancelled?{state:'cancelled'}:cp?cp2kPreflightResult(req,reply):reply;
                state.set(engine,report?.state?report:{state:'unavailable'});
            }catch(err){
                if(state.get(engine)===pending)state.set(engine,{state:err.message==='files'?'files':'unavailable'});
            }finally{if(!signal.aborted)render();}
        }
        fields.oninput=()=>{
            options.set(engine,{executable:exe.value,library:lib.value});invalidate(engine);render();
        };
        const onEnd=()=>panel.close();
        lifetime.addEventListener('abort',onEnd,{once:true});
        signal.addEventListener('abort',()=>{
            lifetime.removeEventListener('abort',onEnd);
            if(state.get(engine)?.state==='running')state.delete(engine);
        },{once:true});
        render();panel.showModal();
    }
    function invalidate(engine){
        if(state.has(engine))state.set(engine,{state:'old'});
    }
    function changedFrame(){for(const key of state.keys())invalidate(key);}
    return {invalidate,show,changedFrame};
}
