import {setNote} from './research-ui.mjs';

export const tableByteLimit=12*1024*1024;

export function pastedTable(text){
    if(text.length>tableByteLimit)throw Error('fileSize');
    const size=new TextEncoder().encode(text).byteLength;
    if(size>tableByteLimit)throw Error('fileSize');
    if(!text.trim())throw Error('empty');
    return {text,size};
}

// Parser locations count physical records, including comments and blank lines.
// Return textarea offsets without allocating an array of every row.
export function pastedLine(text,line){
    if(!Number.isSafeInteger(line)||line<1)return;
    const eol=/\r\n?|\n/g;
    for(let n=1;n<line;n++)if(!eol.test(text))return;
    const start=eol.lastIndex;
    return [start,eol.exec(text)?.index??text.length];
}

// setSelectionRange does not scroll an already focused textarea. Measure just
// the prefix of the failed line, using the same font and tab stops as the editor.
function revealIssue(area,line,range){
    area.setSelectionRange(...range);
    const doc=area.ownerDocument,style=doc.defaultView.getComputedStyle(area);
    const height=parseFloat(style.lineHeight);
    area.scrollTop=(line-.5)*height+parseFloat(style.paddingTop)-area.clientHeight/2;
    const first=area.value.lastIndexOf('\n',range[0]-1)+1;
    if(first>=range[0]||area.scrollWidth<=area.clientWidth){
        area.scrollLeft=0;
        return;
    }
    // Chromium may return an empty computed font shorthand on Windows.
    const measure=doc.createElement('span');
    Object.assign(measure.style,{position:'fixed',visibility:'hidden',whiteSpace:'pre',
        fontSize:style.fontSize,fontFamily:style.fontFamily,fontWeight:style.fontWeight,
        fontStyle:style.fontStyle,letterSpacing:style.letterSpacing,tabSize:style.tabSize,width:'max-content'});
    measure.textContent=area.value.slice(first,range[0]);
    area.after(measure);
    try{area.scrollLeft=measure.offsetWidth+parseFloat(style.paddingLeft)-area.clientWidth/3;}
    finally{measure.remove();}
}

export function pasteTable(ui,{parent=ui.doc.body,signal,active=()=>true,overlay=false,accept}){
    if(signal?.aborted||!active())return;
    const {tr,el,ref,btn,row,dialog}=ui;
    const {panel,main,signal:lifetime}=dialog('rs-plot-paste',
        overlay?tr('粘贴叠加','Paste overlay'):tr('粘贴数据表','Paste data table'),
        tr('Ctrl+V 粘贴，Ctrl+Enter 确认。只在本机处理。','Paste with Ctrl+V, confirm with Ctrl+Enter. Processed locally.'),parent);
    const area=ref(el('textarea'),'paste-text');
    area.spellcheck=false;area.wrap='off';area.autocapitalize='off';area.autocomplete='off';
    area.setAttribute('aria-label',tr('数据表原文','Table text'));
    area.placeholder=tr('在此粘贴数据，可带列名','Paste data here, with optional headers')+'\n\nX\tY\n0\t2.6\n1\t4.1';
    const note=ref(el('p','rs-note'),'paste-status');
    note.setAttribute('role','status');
    const explain=tr('制表符、逗号或空格分列，最多 12 MiB。','Tabs, commas or spaces. Up to 12 MiB.');
    const sample=btn(tr('填入示例','Try sample'),'paste-example',()=>{
        if(area.value||busy)return;
        area.value='Time (ps)\tA\tB\n0\t0.2\t0.8\n1\t1.7\t2.6\n2\t3.8\t3.1\n3\t2.3\t1.4\n4\t0.6\t0.9';
        refresh();area.focus();area.select();
    },'plain');
    const apply=btn(overlay?tr('添加曲线','Add curves'):tr('开始绘图','Plot data'),'paste-apply',submit,'primary');
    apply.setAttribute('aria-keyshortcuts','Control+Enter');
    const footer=row(sample,apply);
    let busy=false;
    function sync(){
        area.readOnly=busy;sample.disabled=busy||!!area.value;apply.disabled=busy||!area.value;
    }
    function refresh(){
        sync();area.removeAttribute('aria-invalid');setNote(note,explain);
    }
    async function submit(){
        if(busy||!panel.open||!active()||!area.value)return;
        busy=true;sync();
        let range,line;
        try{
            const result=await accept(pastedTable(area.value),panel,lifetime);
            if(result&&panel.open)panel.close();
        }catch(error){
            if(!panel.open||!active())return;
            const message=error.message==='fileSize'?tr('数据超过 12 MiB。请减少行数或列数。','Over 12 MiB. Paste fewer rows or columns.'):
                error.message==='empty'?tr('请粘贴包含数值的数据表。','Paste a table with numeric values.'):error.message;
            setNote(note,message,true);area.setAttribute('aria-invalid','true');
            line=error.line;
            range=error.selection??pastedLine(area.value,line);
        }finally{
            if(panel.open&&!lifetime.aborted){
                busy=false;sync();area.focus();
                if(range)revealIssue(area,line,range);
            }
        }
    }
    area.oninput=refresh;
    panel.addEventListener('keydown',event=>{
        if(event.target.closest('dialog')!==panel||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
        if(event.key==='Escape'){
            event.preventDefault();event.stopPropagation();
            if(!event.repeat)panel.close();
        }else if(event.target===area&&event.ctrlKey&&event.key==='Enter'){
            event.preventDefault();event.stopPropagation();
            if(!event.repeat)submit();
        }
    },{signal:lifetime});
    signal?.addEventListener('abort',()=>panel.close(),{once:true,signal:lifetime});
    lifetime.addEventListener('abort',()=>{area.value='';},{once:true});
    main.append(area,note,footer);refresh();panel.showModal();area.focus();
    return panel;
}
