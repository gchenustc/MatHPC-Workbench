// Keep strict parsing for programmatic callers. Only an interactive local
// import can opt in to interpreting an ambiguous record as column names.
export async function withTableHeader(ui,read,{parent=ui.doc.body,signal,active=()=>true}={}){
    try{return read();}
    catch(error){
        if(!error.headerCandidate||!active()||signal?.aborted)throw error;
        const {line,names}=error.headerCandidate;
        const {el,btn,ref,row,tr,dialog}=ui;
        const {panel,main,signal:lifetime}=dialog('rs-plot-header',tr('确认表头','Check the header'),
            tr('第 '+line+' 行的首列不是有效数值。','The first value on line '+line+' is not a number.'),parent);
        const note=el('p','rs-sub',tr('这一行是列名吗？选用后，数据从下一行开始读取。','Are these column names? Data will start on the next line.'));
        const columns=ref(el('ol','rs-header-columns'),'header-columns');
        for(const [i,name] of names.entries()){
            const item=el('li');
            item.append(el('span','rs-sub',tr('列 '+(i+1),'Column '+(i+1))),el('strong','',name));
            columns.append(item);
        }
        let use=false;
        const accept=btn(tr('用作列名','Use as column names'),'header-use',()=>{use=true;panel.close();},'primary');
        const cancel=btn(tr('取消导入','Cancel import'),'header-cancel',()=>panel.close(),'plain');
        const actions=row(cancel,accept);
        main.append(note,columns,actions);
        const closed=new Promise(resolve=>lifetime.addEventListener('abort',resolve,{once:true}));
        signal?.addEventListener('abort',()=>panel.close(),{once:true,signal:lifetime});
        // File selection can open this dialog in the same browser close
        // group as its parent. One Escape must never discard the chart.
        panel.addEventListener('keydown',event=>{
            if(event.key!=='Escape'||event.isComposing||event.defaultPrevented)return;
            event.preventDefault();event.stopPropagation();
            if(!event.repeat)panel.close();
        },{signal:lifetime});
        panel.showModal();cancel.focus();
        await closed;
        if(use&&active()&&!signal?.aborted)return read(line);
    }
}
