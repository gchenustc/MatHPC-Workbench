import {researchUI,setNote,prettyNumber} from './research-ui.mjs';
import {fileSaveMessage,saveReceipt} from './save-receipt.mjs';
import {checkedReactionDraft,parseReactionDraft,reactionDraftKey,maxDraftBytes} from './custom-reaction-draft.mjs';
import {calculateCustomReaction,customReactionDat,customReactionSvg,MAX_REACTION_STATES} from './custom-reaction-energy.mjs';

export function showCustomReactionEnergy(doc,api,parent,openCO2RR) {
    const ui=researchUI(doc),{el,ref,btn,row,select,input,field,tr,dialog,win}=ui;
    const {panel,main,actions,signal}=dialog('rs-reaction-energy rs-custom-reaction',tr('自定义反应自由能图','Custom reaction free-energy diagram'),
        tr('定义一条有序路径，输入相同参照基准的自由能；不自动配平，也不计算势垒。',
            'Define one ordered path. Use a shared energy reference. No automatic balancing or kinetic barriers.'),parent);
    const section=()=>el('section','rs-card');
    const note=(zh,en)=>el('p','rs-sub',tr(zh,en));
    const num=(key,attrs={})=>input('number',key,{step:'any',...attrs});
    const prefs=section(),data=section(),results=ref(section(),'custom-results');
    const mode=select('custom-mode',[['state',tr('各态自由能 G','Free energy per state')],['step',tr('相邻两态 ΔG','ΔG from previous state')]],'state');
    const useCHE=input('checkbox','custom-che');
    const potential=num('custom-potential',{value:'0',min:-10,max:10});
    const T=num('custom-temperature',{value:'298.15',min:1,max:5000}), ph=num('custom-ph',{value:'0',min:-5,max:20});
    const scale=select('custom-scale',[['RHE','RHE'],['SHE','SHE']],'RHE');
    const chargeSettings=el('div');
    chargeSettings.append(row(field('U (V)',potential),field(tr('参比','Scale'),scale),field('T (K)',T),field('pH',ph)),
        note('输入值须已按 0 V vs RHE 及 H₂ 参照计算。只修正 1:1 的 H⁺/e⁻ 对：正数为消耗，负数为释放，0 为无转移。输入在目标电位下的 ΔG 时不要再勾选。',
            'Inputs must already use the 0 V RHE and H₂ reference. Enter positive counts for consumed H⁺/e⁻ pairs, negative for released, and 0 for none. Do not enable this for energies already evaluated at the target potential.'));
    let dirty=false,result,saving=false,activeId=0;
    const items=[];
    prefs.append(row(field(tr('输入类型','Energy input'),mode),
        field(tr('添加 CHE 电位修正','Apply CHE potential correction'),useCHE)),
        note('可填整条反应的各态自由能，或直接填每步 ΔG；单位为 eV，首次状态设为相对零点。原子、溶剂及气相等参考均由你计入。',
            'Enter the state free energies or each step ΔG in eV. The first state is the reference. Include all species and reservoirs on a consistent basis yourself.'),
        chargeSettings);
    const template=btn(tr('CO₂RR 模板','CO₂RR template'),'custom-template',()=>{
        if(!canLeave())return;
        panel.close();openCO2RR();
    },'plain');
    actions.prepend(template);
    const table=el('table','rs-table'),head=table.createTHead().insertRow(),body=table.createTBody();
    const cells=[tr('顺序','Order'),tr('状态名称','State label'),'G (eV)',tr('本步转移对数','Pairs this step'),tr('调整顺序','Reorder')];
    for(const label of cells)head.append(el('th','',label));
    const tableBox=el('div','rs-table-box');
    Object.assign(tableBox.style,{flex:'none',maxHeight:'390px'});tableBox.append(table);
    const add=btn(tr('添加反应态','Add state'),'custom-add',()=>{
        addState().label.focus();invalidate();
    },'plain');
    const confirm=input('checkbox','custom-confirm');
    const plot=btn(tr('生成自由能图','Plot free energy'),'custom-run',draw,'primary');
    const warning=ref(el('p','rs-note'),'custom-note');warning.setAttribute('role','status');
    const saveDat=btn(tr('导出 DAT','Export DAT'),'custom-dat',()=>save('dat'),'plain');
    const saveSvg=btn(tr('导出 SVG','Export SVG'),'custom-svg',()=>save('svg'),'plain');
    actions.prepend(saveDat,saveSvg);
    const confirmation=field(tr('已核对状态顺序、反应基准与能量（含所需物种和修正）',
        'I verified state order, the reaction basis, required species and corrections'),confirm);
    data.append(tableBox,add,row(confirmation,plot),warning);
    main.append(prefs,data,results);
    let lastSaved, draftChanged=false, exporting=false,draftRevision=0,importSequence=0;
    const draftStatus=ref(note('草稿仅自动保存在本机，重开自动恢复。','Drafts are saved locally and restored on reopen.'),'custom-draft-status');
    draftStatus.setAttribute('role','status');
    const file=input('file','custom-draft-file',{accept:'.json,application/json',hidden:true});
    const exportDraft=btn(tr('导出草稿 JSON','Export draft JSON'),'custom-draft-export',async()=>{
        if(exporting||!api.save)return;
        const text=snapshot();if(!text)return;
        const revision=draftRevision;
        const current=()=>!signal.aborted&&revision===draftRevision;
        exporting=true;exportDraft.disabled=true;
        try{
            const response=await api.save('reaction-draft.json',text+'\n');
            if(current()&&text===snapshot()){
                const message=fileSaveMessage(response,tr,{cancelled:tr('已取消导出，当前输入不变。','Export cancelled. Inputs unchanged.')});
                if(saveReceipt(response,tr)==='saved')dirty=false;
                setNote(draftStatus,message);
            }
        }catch(e){if(current())setNote(draftStatus,ui.text(e.message),true);}
        finally{exporting=false;exportDraft.disabled=false;}
    },'plain');
    exportDraft.hidden=!api.save;
    const importDraft=btn(tr('导入草稿 JSON','Import draft JSON'),'custom-draft-import',()=>file.click(),'plain');
    const clearDraft=btn(tr('新建路径','New path'),'custom-draft-new',()=>{
        if(!win.confirm(tr('清除本机草稿和当前输入，重新开始？需要保留时请先导出 JSON。',
            'Clear the local draft and current inputs? Export JSON first if you need a copy.')))return;
        try{
            const storage=win.localStorage;
            if(storage.getItem(reactionDraftKey)!==lastSaved){conflict();return;}
            storage.removeItem(reactionDraftKey);lastSaved=null;
        }catch{unavailable();return;}
        restore(initial);draftChanged=false;
        setNote(draftStatus,tr('已清除本机草稿。','Local draft cleared.'));
    },'plain');
    const restoreDraft=btn(tr('恢复本机草稿','Restore local draft'),'custom-draft-restore',()=>recover(false),'plain');
    prefs.append(row(restoreDraft,exportDraft,importDraft,clearDraft,file),draftStatus);

    function snapshot(){
        try{
            if([...panel.querySelectorAll('input[type=number]')].some(n=>n.validity.badInput))throw Error('badInput');
            return JSON.stringify(checkedReactionDraft({format:'MatHPC.custom-reaction',version:1,
                mode:mode.value,useCHE:useCHE.checked,scale:scale.value,potential:potential.value,T:T.value,pH:ph.value,
                states:items.map(({label,G,dG,pairs})=>({label:label.value,G:G.value,dG:dG.value,pairs:pairs.value}))}));
        }catch{
            setNote(draftStatus,tr('数值输入尚未完成，草稿未更新。请补全该值或留空。',
                'Number unfinished. Complete it or leave it blank to save this draft.'),true);
            return null;
        }
    }
    function unavailable(){
        setNote(draftStatus,tr('本机草稿存储不可用。关闭前请导出 JSON。','Local storage unavailable. Export JSON before closing.'),true);
    }
    function conflict(){
        setNote(draftStatus,tr('另一窗口已更新草稿，未覆盖。请先导出当前 JSON，再恢复本机草稿。',
            'Another window changed this draft. Export your JSON before restoring the local draft.'),true);
    }
    function autosave(){
        const text=snapshot();
        if(!text)return;
        try{
            const storage=win.localStorage;
            if(storage.getItem(reactionDraftKey)!==lastSaved){conflict();return;}
            if(lastSaved!==text)storage.setItem(reactionDraftKey,text);
            lastSaved=text;dirty=false;
            setNote(draftStatus,tr('草稿已自动保存在本机，重开自动恢复。','Draft auto-saved locally. It will reopen automatically.'));
        }catch{unavailable();}
    }
    function restore(value){
        draftRevision++;
        mode.value=value.mode;useCHE.checked=value.useCHE;scale.value=value.scale;
        potential.value=value.potential;T.value=value.T;ph.value=value.pH;
        body.replaceChildren();items.length=0;activeId=0;
        for(const state of value.states){
            const item=addState(state.label);
            for(const k of ['G','dG','pairs'])item[k].value=state[k];
        }
        renderRows();invalidate(false,false);dirty=false;draftChanged=true;
    }
    function replaceOK(){
        return !draftChanged||win.confirm(tr('替换当前输入？如需保留，请先导出草稿 JSON。',
            'Replace the current inputs? Export a JSON draft first to keep a copy.'));
    }
    function invalidDraft(){
        setNote(draftStatus,tr('无法识别此草稿。请使用 MatHPC 反应路径 JSON；当前输入未替换。',
            'Invalid MatHPC reaction draft JSON. Current inputs have not been replaced.'),true);
    }
    function recover(startup){
        let text;
        try{text=win.localStorage.getItem(reactionDraftKey);}
        catch{unavailable();return;}
        if(startup)lastSaved=text;
        if(text===null){
            if(!startup){
                if(!replaceOK())return;
                restore(initial);lastSaved=null;draftChanged=false;
                setNote(draftStatus,tr('本机没有草稿，已重置为空白路径。','No local draft. Reset to an empty path.'));
            }
            return;
        }
        let value;
        try{value=parseReactionDraft(text);}catch{invalidDraft();return;}
        if(!startup&&!replaceOK())return;
        restore(value);lastSaved=text;
        setNote(draftStatus,tr('已恢复本机草稿，请重新核对后出图。','Local draft restored. Review the inputs before plotting.'));
    }
    file.onchange=async()=>{
        const selected=file.files[0];file.value='';
        if(!selected)return;
        const request=++importSequence,revision=draftRevision;
        const current=()=>!signal.aborted&&panel.open&&request===importSequence&&revision===draftRevision;
        let value;
        try{
            if(selected.size>maxDraftBytes)throw Error('size');
            value=parseReactionDraft(await selected.text());
        }catch{if(current())invalidDraft();return;}
        if(!current()||!replaceOK())return;
        restore(value);dirty=true;autosave();
        if(!dirty)setNote(draftStatus,tr('已导入并保存在本机，请重新核对后出图。','Imported and saved locally. Review the inputs before plotting.'));
    };
    function canLeave(){
        if(dirty)autosave();
        return !dirty||win.confirm(tr('当前输入没能自动保存。仍要放弃并离开吗？取消后可导出草稿 JSON。',
            'This draft was not saved. Discard the changes and leave? Cancel to export JSON.'));
    }
    actions.querySelector('[data-rs="close"]').onclick=()=>{if(canLeave())panel.close();};
    panel.addEventListener('cancel',event=>{if(!canLeave())event.preventDefault();});

    function addState(label='') {
        if(items.length>=MAX_REACTION_STATES)return;
        const id=++activeId,k='custom-row-'+id+'-';
        const trNode=body.insertRow(),idx=trNode.insertCell(),name=trNode.insertCell(),energy=trNode.insertCell(),pairCell=trNode.insertCell(),ops=trNode.insertCell();
        const labelInput=input('text',k+'label',{maxLength:60,value:label});
        const G=num(k+'energy'),dG=num(k+'delta'),pairs=num(k+'pairs',{value:'0',min:-100,max:100});
        for(const node of [labelInput,G,dG,pairs])node.style.maxWidth=node===labelInput?'240px':'112px';
        pairs.style.width='84px';
        name.append(labelInput);energy.append(G,dG);pairCell.append(pairs);
        const item={trNode,idx,label:labelInput,G,dG,pairs,pairCell};
        function move(direction) {
            const i=items.indexOf(item),target=i+direction;
            if(target<0||target>=items.length)return;
            [items[i],items[target]]=[items[target],items[i]];
            renderRows();invalidate(true);item.label.focus();
        }
        const up=btn('↑',k+'up',()=>move(-1),'plain'),down=btn('↓',k+'down',()=>move(1),'plain');
        const remove=btn(tr('移除','Remove'),k+'remove',()=>{
            if(items.length<=2)return;
            const pos=items.indexOf(item);
            items.splice(pos,1);trNode.remove();renderRows();invalidate(true);
            items[Math.min(pos,items.length-1)]?.label.focus();
        },'plain');
        Object.assign(item,{up,down,remove});ops.append(row(up,down,remove));
        items.push(item);renderRows();return item;
    }
    function renderRows() {
        const step=mode.value==='step',charged=useCHE.checked;
        chargeSettings.hidden=!charged; head.cells[2].textContent=step?'ΔG (eV)':'G (eV)';
        head.cells[3].hidden=!charged;
        for(const [i,item] of items.entries()) {
            body.append(item.trNode);
            item.idx.textContent=i+1;
            item.pairCell.hidden=!charged;
            item.pairs.disabled=i===0;
            item.G.hidden=step;
            item.dG.hidden=!step;item.dG.disabled=i===0;
            item.dG.placeholder=i===0?'0':'';
            item.up.disabled=i===0;item.down.disabled=i===items.length-1;item.remove.disabled=items.length<=2;
            const tag=tr('第 ','State ')+(i+1);
            for(const [node,title] of [[item.label,tr('名称','label')],[item.G,'G (eV)'],[item.dG,'ΔG (eV)'],
                [item.pairs,tr('本步 H⁺/e⁻ 对数','H⁺/e⁻ pairs in this step')],[item.up,tr('上移','Move up')],
                [item.down,tr('下移','Move down')],[item.remove,tr('移除','Remove')]])node.setAttribute('aria-label',tag+' · '+title);
        }
        add.disabled=items.length>=MAX_REACTION_STATES;
    }
    function enable(){saveDat.disabled=saveSvg.disabled=!api.save||!result||saving;}
    function invalidate(reordered=false,save=true) {
        confirm.checked=false;result=undefined;results.replaceChildren();results.hidden=true;enable();
        if(save){draftRevision++;dirty=draftChanged=true;autosave();}
        setNote(warning,reordered===true&&mode.value==='step'?tr('顺序已变，请复核每个 ΔG 仍对应上一态到当前态。',
            'Order changed. Recheck each ΔG against the new preceding state.'):'');
    }
    prefs.addEventListener('change',e=>{if(e.target!==file){renderRows();invalidate();}});
    prefs.addEventListener('input',e=>{if(e.target!==file)invalidate();});
    data.addEventListener('input',e=>{if(e.target!==confirm)invalidate();});
    confirm.addEventListener('change',()=>{if(!confirm.checked&&result)invalidate(false,false);});
    function draw() {
        result=undefined;results.replaceChildren();results.hidden=true;enable();
        const isStep=mode.value==='step';
        try {
            const out=calculateCustomReaction({states:items.map(({label,G,dG,pairs})=>({
                label:label.value,energy:(isStep?dG:G).valueAsNumber,pairs:pairs.valueAsNumber})),
                mode:mode.value,confirmed:confirm.checked,
                che:useCHE.checked?{T:T.valueAsNumber,pH:ph.valueAsNumber,potential:potential.valueAsNumber,scale:scale.value}:undefined});
            const chart=customReactionSvg(out,{english:ui.english});
            const xml=new win.DOMParser().parseFromString(chart,'image/svg+xml');
            if(xml.querySelector('parsererror'))throw Error('svg');
            const visual=doc.importNode(xml.documentElement,true);
            Object.assign(visual.style,{display:'block',width:'100%',minWidth:Math.max(650,out.levels.length*70)+'px',height:'auto'});
            const scroll=el('div');scroll.style.overflowX='auto';scroll.append(visual);
            const steps=el('table','rs-table'), columns=steps.createTHead().insertRow(), entries=steps.createTBody();
            for(const title of [tr('步骤','Step'),tr('从 → 到','From → to'),
                ...(out.che?[tr('本步转移对数','Pairs'),'ΔG (0 V RHE, eV)']:[]),
                'ΔG (eV)',tr('累计 ΔG (eV)','Cumulative ΔG (eV)')])columns.append(el('th','',title));
            for(const s of out.steps){
                const r=entries.insertRow();
                for(const val of [s.i,s.from+' → '+s.to,...(out.che?[s.pairs,s.delta0]:[]),s.delta,s.g])
                    r.insertCell().textContent=typeof val==='number'?prettyNumber(val):val;
            }
            const wrap=el('div','rs-table-box');wrap.style.flex='none';wrap.append(steps);
            results.append(scroll,wrap);results.hidden=false;
            result={out,chart};enable();
            const voltage=out.che?' · '+prettyNumber(out.che.U_RHE)+' V vs RHE':'';
            setNote(warning,tr('已绘制 ','Plotted ')+out.levels.length+tr(' 个反应态',' states')+voltage);
            results.scrollIntoView({block:'nearest'});
        } catch(error) {
            const item=items[error.index];
            const messages={
                label:tr('请为此反应态输入 1 至 60 个字符。','Enter a label of 1–60 characters for this state.'),
                energy:tr('请填有效自由能，空白不视为 0。','Enter a finite energy. Blank does not mean zero.'),
                pairs:tr('请填有效的 H⁺/e⁻ 对数（−100 至 100）。','Enter a valid H⁺/e⁻ pair count (−100 to 100).'),
                potential:tr('请核对电位（±10 V）、温度（1–5000 K）和 pH（−5 至 20）。','Check potential (±10 V), temperature (1–5000 K) and pH (−5 to 20).'),
                confirm:tr('先核对能量和反应参照，再勾选确认。','Verify the reaction basis and energies and check the box.')
            };
            ({label:item?.label,energy:isStep?item?.dG:item?.G,pairs:item?.pairs,potential,confirm})[error.message]?.focus();
            setNote(warning,(item?tr('第 ','State ')+(error.index+1)+' · ':'')+(messages[error.message]??tr('未能绘图，请核对输入。','Could not plot. Check the inputs.')),true);
        }
    }
    async function save(ext){
        if(!result||saving||!api.save)return;
        const saved=result;saving=true;enable();
        try{
            const status=await api.save('reaction-free-energy.'+ext,ext==='svg'?saved.chart:customReactionDat(saved.out));
            if(!signal.aborted&&result===saved)setNote(warning,fileSaveMessage(status,tr));
        }catch(error){
            if(!signal.aborted&&result===saved)setNote(warning,ui.text(error.message),true);
        }finally{saving=false;enable();}
    }
    addState(tr('反应物','Reactants'));addState(tr('产物','Products'));
    const initial=parseReactionDraft(snapshot());
    recover(true);results.hidden=true;enable();panel.showModal();return panel;
}
