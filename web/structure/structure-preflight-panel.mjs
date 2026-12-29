import {tableSaveFeedback} from './save-receipt.mjs';
import {structurePreflight,preflightDat} from './structure-preflight.mjs';

// Embedded in Export → Current frame, never attached to the writer itself.
// The host supplies navigation callbacks; the only output is a local DAT.
export function mountStructurePreflight({doc,frame,format,basis,options,stop,pick,focusCell,save}) {
    const tr=(zh,en)=>(doc.defaultView?.rdtLocale?.language||doc.documentElement?.lang||'').startsWith('en')?en:zh;
    const captions=[];
    const label=(zh,en)=>()=>tr(zh,en);
    const el=(tag,cls='',text='')=>{
        const node=doc.createElement(tag);node.className=cls;
        if(typeof text==='function'){
            const refresh=()=>{node.textContent=text();};
            captions.push(refresh);refresh();
        }else node.textContent=text;
        return node;
    };
    const ref=(node,id)=>{node.dataset.rs='preflight-'+id;return node;};
    const row=(...nodes)=>{const out=el('div','swb-toolbar');out.append(...nodes);return out;};
    const field=(label,control)=>{
        const out=el('label','swb-field');out.append(el('span','',label),control);return out;
    };
    const number=(id,min,max,value)=>Object.assign(ref(el('input'),id),
        {type:'number',min,max,step:'any',required:true,value});
    const button=(label,id,action,cls='')=>{
        const b=ref(el('button',cls,label),id);b.type='button';b.addEventListener('click',action);return b;
    };
    const panel=ref(el('details','swb-bond-settings'),'panel');
    panel.dataset.rdtVerbatim='';
    const axis=ref(el('select'),'axis');
    for(const [key,caption] of [['auto',label('依 slab 记录','From slab metadata')],['2','a × b'],['1','c × a'],['0','b × c'],['off',label('不检查','Skip')]]){
        const option=el('option','',caption);option.value=key;axis.append(option);
    }
    axis.value='auto';
    const cutoff=number('cutoff',0.000001,10,'0.7'),minimum=number('minimum',0,1000,'10');
    const spec=ref(el('textarea'),'spec');
    Object.assign(spec,{maxLength:4096,rows:2,wrap:'soft',placeholder:'Cu_pv O H',spellcheck:false});
    const specField=field(label('POTCAR.spec 元素或势名（可选，勿粘贴 POTCAR 正文）','POTCAR.spec labels only (optional; do not paste POTCAR)'),spec);
    const output=ref(el('div','swb-review'),'results'),status=ref(el('p','swb-hint'),'status');
    const exportNote=el('p','swb-hint'),tableSave=tableSaveFeedback({tr},exportNote);
    status.setAttribute('role','status');
    let current=null,disposed=false,saving=false;
    const start=button(label('开始体检','Run checks'),'run',run,'swb-primary');
    const download=button(label('保存本地 DAT','Save local DAT'),'save',downloadDat);
    download.hidden=!save;
    panel.append(el('summary','',label('导出前体检','Export preflight')),
        el('p','swb-hint',label('只读，按当前帧舍入前的坐标检查。阈值可调，不代表物理收敛。','Read-only checks on the current frame before rounding. Thresholds are not convergence criteria.')),
        row(field(label('短接触阈值 (Å)','Contact cutoff (Å)'),cutoff),field(label('表面法向','Surface normal'),axis),
            field(label('最小空隙 (Å)','Min. gap (Å)'),minimum)),
        el('p','swb-hint',label('空隙取原子中心沿法向的投影，不含原子半径；周期轴取最大空隙。','Gaps use projected atom centers without radii. A periodic axis uses its largest gap.')),
        specField,row(start,download),status,exportNote,output);
    const fixedCount=captions.length;
    let statusText;

    function settings(){
        const value=control=>control.value.trim()?Number(control.value):NaN;
        return {...options?.(),format:format(),basis:basis?.(),axis:axis.value==='auto'?'auto':axis.value==='off'?null:Number(axis.value),
            cutoff:value(cutoff),minVacuum:value(minimum),spec:format()==='poscar'?spec.value:''};
    }
    function note(text,error=false){
        statusText=text;status.textContent=text?.()||'';status.hidden=!text;status.classList.toggle('swb-error',error);
    }
    function clearReport(){
        current=null;captions.length=fixedCount;
        output.replaceChildren();tableSave.reset();
    }
    function update(){
        if(disposed)return;
        const f=frame();
        start.disabled=!f||saving;
        minimum.disabled=axis.value==='off';
        specField.hidden=format()!=='poscar';
        if(current&&(f!==current.frame||current.key!==JSON.stringify(settings()))){
            clearReport();
            note(label('结构或设置已变化，请重新体检。','Structure or settings changed. Run checks again.'));
        }
        download.disabled=!current||saving;
        output.hidden=!current;
    }
    function jump(item,index){
        update();
        if(disposed||current!==item)return;
        stop?.();
        if(index===null)focusCell?.();
        else if(pick?.(index)===false)note(label('无法定位，请检查隐藏、筛选或编辑预览。','Cannot focus this row. Check visibility, filters and edit preview.'),true);
    }
    function render(item){
        const r=item.result;
        note(()=>r.format.toUpperCase()+' · '+r.total+tr(' 个原子 · 必须修正 ',' atoms · Required ')+r.errors.length+
            tr(' · 需核对 ',' · Review ')+r.warnings.length,!!r.errors.length);
        for(const [key,caption] of [['errors',label('必须修正','Must fix')],['warnings',label('需要人工核对','Review manually')],['info',label('检查说明','Check details')]]){
            if(!r[key].length)continue;
            const section=el('details','swb-bond-settings');
            section.open=key!=='info'||!r.errors.length&&!r.warnings.length;
            section.append(el('summary','',()=>caption()+' ('+r[key].length+')'));
            for(const issue of r[key]){
                const block=el('div','swb-review');
                block.dataset.preflightCode=issue.code;
                const text=()=>tr(issue.zh,issue.en)+(issue.total>issue.indices.length?tr('（共 ',' (')+issue.total+tr(' 行，仅列示例）',' rows; sample only)'):'');
                block.append(el('p',key==='errors'?'swb-error':'swb-hint',text));
                const links=[];
                if(pick)for(const index of issue.indices){
                    const b=button(()=>tr('原子 #','Atom #')+(index+1),'atom',()=>jump(item,index));
                    b.dataset.preflightAtom=String(index);
                    const title=()=>{b.title=tr('定位当前结构的原子行。','Focus the source atom row.');};
                    captions.push(title);title();
                    links.push(b);
                }
                if(issue.cell&&focusCell)links.push(button(label('定位晶胞','Show cell'),'cell',()=>jump(item,null)));
                if(links.length)block.append(row(...links));
                section.append(block);
            }
            output.append(section);
        }
    }
    function run(){
        if(disposed||saving)return;
        stop?.();update();
        const f=frame();
        if(!f)return;
        clearReport();
        const config=settings();
        try{
            const result=structurePreflight(f,config);
            current={frame:f,key:JSON.stringify(config),result};
            render(current);update();return result;
        }catch{
            clearReport();update();
            note(label('体检未完成，请检查当前结构及导出设置。','Check interrupted. Review the structure and export settings.'),true);
        }
    }
    async function downloadDat(){
        update();
        if(disposed||saving||!current||!save)return;
        const item=current;
        saving=true;update();
        try{await tableSave.write(()=>save(preflightDat(item.result)));}
        finally{saving=false;update();}
    }
    function translate(){
        for(const refresh of captions)refresh();
        if(statusText)status.textContent=statusText();
        tableSave.refresh();
    }
    doc.defaultView?.addEventListener('rdt-language-change',translate);
    function changed(event){
        if(panel.contains(event.target)||panel.parentElement?.contains(event.target))update();
    }
    doc.addEventListener('change',changed);
    doc.addEventListener('input',changed);
    function dispose(){
        disposed=true;clearReport();spec.value='';
        doc.defaultView?.removeEventListener('rdt-language-change',translate);
        doc.removeEventListener('change',changed);
        doc.removeEventListener('input',changed);
        panel.remove();
    }
    note();update();
    return {panel,update,dispose,run};
}
