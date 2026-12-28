// Describes what an already validated local preview plans to make. This
// module never receives or reads source files, bytes, solver inputs/outputs,
// save handlers, or connection capabilities. It consumes display metadata only.
import {runReceipt} from './wb11-input-receipt.mjs';

const groups=['generated','required','expected'];
const rowBudget=128;
const disallowed=/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/;
const activeFields=(value,key)=>Object.getOwnPropertyDescriptor(value,key)?.value;
function line(value,limit){
    if(typeof value!=='string'||!value.length||value.length>limit||disallowed.test(value))return '';
    return value.trim();
}
function label(value,limit){
    if(typeof value==='string')return line(value,limit);
    if(!value||typeof value!=='object')return '';
    const zh=line(activeFields(value,'zh'),limit),en=line(activeFields(value,'en'),limit);
    return zh||en?{zh:zh||en,en:en||zh}:'';
}
function generatedName(value){
    // Names come from the archive/input planner, but the renderer still never
    // treats a rooted name, path traversal, or invalid Windows name as a file.
    if(value!==value.trim()||/[:*?"<>|\\]/.test(value))return '';
    return value.split('/').every(part=>part!=='.'&&part!=='..'&&part&&part===part.trim()&&!part.endsWith('.'))?value:'';
}
const identity=value=>typeof value==='string'?value:JSON.stringify(value);
const shown=(value,english)=>typeof value==='string'?value:value?.[english?'en':'zh']||'';

function normalizeRows(values,key){
    const rows=[],seen=new Set();
    let omitted=0;
    if(!Array.isArray(values))return {rows,omitted};
    for(const value of values){
        const object=value&&typeof value==='object';
        const raw=object?activeFields(value,'name'):value;
        const name=key==='generated'?
            generatedName(typeof raw==='string'?line(raw,512)&&raw:''):
            label(raw,512);
        const title=key==='generated'?name:label(object?activeFields(value,'label'):null,512)||name;
        if(!title)continue;
        const detail=label(object?activeFields(value,'detail'):null,768);
        // Duplicates within a category add no information. An input and output
        // may intentionally share a name; no deduplication across categories.
        const id=JSON.stringify([identity(name),identity(title),identity(detail)]);
        if(seen.has(id))continue;
        if(rows.length>=rowBudget){omitted++;continue;}
        seen.add(id);
        rows.push({title,detail,literal:typeof name==='string'&&title===name});
    }
    return {rows,omitted};
}

/** Pure metadata normalization. null means no valid preview, not an empty job. */
export function summarizeInputPackage(model){
    if(!model||typeof model!=='object')return null;
    const mode=activeFields(model,'mode');
    if(mode!=='zip'&&mode!=='input')return null;
    const data=Object.fromEntries(groups.map(key=>[key,normalizeRows(activeFields(model,key),key)]));
    // Every supported builder contributes at least one known generated file.
    // A failed caller or a malformed list must not display previous results.
    if(!data.generated.rows.length)return null;
    return {mode,note:label(activeFields(model,'note'),768),...data};
}

let summaryCount=0;
export function mountInputPackageSummary({parent,engine,english,signal}){
    const doc=parent.ownerDocument,win=doc.defaultView;
    english??=()=>String(win.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en');
    const tr=(zh,en)=>english()?en:zh;
    const make=(tag,key,cls)=>{
        const node=doc.createElement(tag);
        if(key)node.dataset.rs='ip-'+key;
        if(cls)node.className=cls;
        return node;
    };
    const panel=make('section','summary','ip-summary'),heading=make('h3','title');
    const status=make('p','status','ip-status'),context=make('p',null,'ip-note'),grid=make('div','','ip-grid');
    context.dataset.packageNote='';
    panel.dataset.engine=['cp2k','vasp','lammps'].includes(engine)?engine:'input';
    panel.dataset.inputPackageSummary=panel.dataset.engine;
    panel.dataset.rdtVerbatim='';heading.id='ip-title-'+(++summaryCount);
    panel.setAttribute('aria-labelledby',heading.id);
    status.setAttribute('role','status');status.tabIndex=-1;
    const cards=Object.fromEntries(groups.map(key=>{
        const card=make('details',key,'ip-group');
        const disclosure=make('summary',key+'-title'),caption=make('span',null,'ip-caption');
        const count=make('span',null,'ip-count'),note=make('p',null,'ip-note');
        const empty=make('p',key+'-empty','ip-empty'),list=make('ul',key+'-files');
        const more=make('p',key+'-more','ip-note');
        card.dataset.kind=key;card.dataset.packageGroup=key;card.open=true;
        disclosure.append(caption,count);card.append(disclosure,note,empty,list,more);
        grid.append(card);
        return [key,{card,caption,count,note,empty,list,more}];
    }));
    const receipt=make('button','save-receipt','small');receipt.type='button';
    const receiptNote=make('p',null,'ip-note');receiptNote.setAttribute('role','status');
    const header=make('div',null,'rd-reading-actions');
    const scope=win.rdtReading?.details('',()=>heading.textContent,()=>[
        {label:tr('当前预览','Current preview'),text:status.textContent},
        ...groups.map((key,i)=>({label:cards[key].caption.textContent,
            text:cards[key].note.textContent,tone:['ok','risk','value'][i]}))
    ]);
    header.append(heading);
    if(scope)header.append(scope);
    panel.append(header,status,context,grid,receipt,receiptNote);
    let data=null,closed=false,receiptNoteCode='';
    const urls=new Set();
    receipt.addEventListener('click',()=>{
        if(!data||closed)return;
        try{
            const runId=[...win.crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');
            const value=runReceipt(engine,data,runId);
            if(!value)throw Error();
            const url=win.URL.createObjectURL(new win.Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json;charset=utf-8'}));
            urls.add(url);
            const link=make('a');link.href=url;link.download='mathpc-'+engine+'-run-receipt.json';link.hidden=true;panel.append(link);
            try{link.click();}finally{link.remove();win.setTimeout(()=>{if(urls.delete(url))win.URL.revokeObjectURL(url);},2000);}
            receiptNoteCode='saved';
        }catch{receiptNoteCode='error';}
        render();
    });
    function set(node,value){if(node.textContent!==value)node.textContent=value;}
    function render(){
        if(closed)return;
        const active=doc.activeElement;
        set(heading,tr('输入包清单','Input package contents'));
        panel.dataset.state=data?'ready':'invalid';
        grid.hidden=!data;
        status.hidden=Boolean(scope&&data);
        if(scope){
            scope.hidden=!data;
            set(scope.firstElementChild,tr('清单说明','What is included?'));
        }
        receipt.hidden=!data;receipt.disabled=!data;
        set(receipt,tr('另存运行清单 JSON','Save separate run receipt JSON'));
        set(receiptNote,receiptNoteCode==='saved'?
            tr('已请求另存清单，不修改输入 ZIP。运行编号仅供核对，不会由求解器自动写出。','Receipt download requested. The input ZIP is unchanged. The solver does not automatically echo the run ID.'):
            receiptNoteCode==='error'?tr('未能保存清单。','Could not save the receipt.'):'');
        receiptNote.hidden=!receiptNoteCode;
        set(context,shown(data?.note,english()));context.hidden=!data?.note;
        set(status,data?tr('按当前预览列出。此清单不保存文件，也不启动计算。','Based on the current preview. This inventory does not save files or start a calculation.'):
            tr('暂无清单。生成有效预览后，这里会显示输入文件和运行说明。',
                'No inventory yet. Generate a valid preview to see its input files and run notes.'));
        const captions={
            generated:data?.mode==='zip'?tr('计划放入 ZIP','Planned ZIP contents'):tr('计划生成的输入','Planned input files'),
            required:tr('运行前另备或核对','Supply or verify before running'),
            expected:tr('预计输出 · 不打包','Expected outputs · excluded')
        };
        const notes={
            generated:data?.mode==='zip'?tr('只列当前有效的 ZIP 计划，不代表已保存。','Contents of the valid ZIP plan, not a saved archive.'):
                tr('只列当前有效预览生成的独立输入文件。','Only the standalone inputs generated by the current valid preview.'),
            required:tr('另行准备。不读取或确认这些文件。','Prepare these separately. The inventory does not read or verify them.'),
            expected:tr('不当作结果打包。是否产生和实际名称以运行结果为准。','Not packaged as results. The actual run determines what is written and how it is named.')
        };
        const empty={
            generated:tr('没有已确认的生成文件。','No generated files confirmed.'),
            required:tr('未列出需另备的文件。不代表运行条件已核实。','No separate files listed. This does not verify the run requirements.'),
            expected:tr('当前预览未列出预计输出。不代表不会写文件。','No outputs listed by this preview. The run may still write files.')
        };
        for(const key of groups){
            const card=cards[key],{rows=[],omitted=0}=data?.[key]||{};
            set(card.caption,captions[key]);set(card.count,String(rows.length+(omitted||0)));
            set(card.note,notes[key]);card.note.hidden=Boolean(scope);
            set(card.empty,empty[key]);
            card.empty.hidden=!!rows.length;card.list.hidden=!rows.length;card.more.hidden=!omitted;
            set(card.more,omitted?tr('另有 '+omitted+' 项未展开。','Additional entries not shown: '+omitted+'.'):'');
            card.list.replaceChildren(...rows.map(({title,detail,literal})=>{
                const entry=make('li'),name=make(literal?'code':'span',null,'ip-name');
                entry.dataset.packageEntry='';name.dir='auto';name.textContent=shown(title,english());entry.append(name);
                const extra=shown(detail,english());
                if(extra){const note=make('p',null,'ip-detail');note.textContent=extra;entry.append(note);}
                return entry;
            }));
        }
        // Avoid losing a keyboard user to the document when a focused group
        // disappears on invalidation. Never steal focus from the form.
        if(!data&&grid.contains(active))status.focus({preventScroll:true});
    }
    function update(value){
        if(closed)return;
        data=summarizeInputPackage(value);receiptNoteCode='';render();
    }
    function dispose(){
        if(closed)return;
        closed=true;data=null;panel.remove();
        for(const url of urls)win.URL.revokeObjectURL(url);
        urls.clear();
        win.removeEventListener('rdt-language-change',render,true);
        signal?.removeEventListener('abort',dispose);
    }
    if(signal?.aborted){dispose();return {element:panel,update,dispose};}
    parent.append(panel);render();
    win.addEventListener('rdt-language-change',render,true);
    signal?.addEventListener('abort',dispose,{once:true});
    return {element:panel,update,dispose};
}
