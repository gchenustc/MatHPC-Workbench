// A browser request can carry a suggested path before anything reaches disk.
// Embedded callbacks may complete without returning a receipt at all.
const hasPath=reply=>typeof reply?.path==='string'&&!!reply.path.trim();
function state(reply){
    if(reply===false||reply?.cancelled||reply?.canceled)return 'cancelled';
    if(reply?.error||reply?.ok===false||reply?.saved===false)return 'failed';
    if(reply?.downloadRequested)return 'download';
    if(reply===true||reply?.saved===true||reply?.ok===true||hasPath(reply))return 'saved';
    return 'requested';
}

// Only a confirmed destination can clear a draft or create a timeline record.
export function hasSavedPath(reply){
    return hasPath(reply)&&state(reply)==='saved';
}

// The browser owns the final destination and may still reject the request.
export function requestBlobDownload(win,name,blob){
    const link=win.document.createElement('a'),url=URL.createObjectURL(blob);
    try{
        link.href=url;
        link.download=name;
        win.document.body?.append(link);
        link.click();
    }catch(error){
        URL.revokeObjectURL(url);
        throw error;
    }finally{link.remove?.();}
    win.setTimeout(()=>URL.revokeObjectURL(url),30000);
    return {downloadRequested:true};
}

export function saveReceipt(reply,tr=zh=>zh){
    const result=state(reply);
    if(result==='failed')throw Error(reply.error||tr('保存失败，请检查保存位置。','Save failed. Check the destination.'));
    return result;
}

export function inputSaveError(error,tr=zh=>zh){
    const message=String(error?.message||error||'');
    if(error?.code==='EEXIST'||/^(?:EEXIST\b|目标已存在|(?:The )?(?:target|file) already exists)/i.test(message))
        return tr('目标已存在，原文件未改动。请换个文件名再保存。','The target already exists. Choose a new name to keep the original.');
    return message||tr('保存失败，请检查保存位置。','Save failed. Check the destination.');
}

function savedName(reply,tr,zip,savedLabel){
    const leaf=typeof reply?.path==='string'?reply.path.split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f]/g,'').trim():'';
    const label=leaf?' · '+leaf:'';
    return (savedLabel??(zip?tr('已保存本机 ZIP','Local ZIP saved'):tr('已保存','Saved')))+label+tr('。','.');
}

export function fileSaveMessage(reply,tr=zh=>zh,{saved,savedLabel,cancelled,changed=false,reminder=''}={}){
    const result=saveReceipt(reply,tr);
    if(result==='cancelled')return cancelled??tr('已取消。','Cancelled.');
    const edits=changed?tr('本次导出未包含后续修改。',' Later edits are not included.'):'';
    if(result==='download')return tr('已请求下载，请在浏览器中确认。','Download requested. Check your browser.')+edits;
    if(result==='requested')return tr('已提交导出请求，未确认写入。','Export requested. File write not confirmed.')+edits;
    return (saved??savedName(reply,tr,false,savedLabel))+edits+reminder;
}

export function inputSaveMessage(reply,tr=zh=>zh,{zip=false,vasp=false,changed=false}={}){
    return fileSaveMessage(reply,tr,{changed,saved:savedName(reply,tr,zip),
        reminder:vasp?tr('运行前请补齐所需文件。',' Supply the required files before running.'):''});
}

// The analysis and its chart can export the same snapshot. Share one receipt
// between them without replacing the current calculation or its diagnostics.
export function tableSaveFeedback({tr,text=value=>value},...notes){
    let current;
    for(const note of notes){
        note.classList.add('swb-table-save');
        note.setAttribute('role','status');
        note.dataset.rdtVerbatim='';
    }
    function refresh(){
        let message='',failed=false;
        if(current?.pending)message=tr('正在导出…','Exporting…');
        else if(current){
            try{
                if(current.failed)throw current.error;
                message=fileSaveMessage(current.reply,tr,{changed:current.changed,
                    cancelled:tr('已取消导出。','Export cancelled.')});
            }catch(error){
                failed=true;
                message=text(inputSaveError(error,tr));
            }
        }
        for(const note of notes){
            note.hidden=!message;
            note.classList.toggle('swb-error',failed);
            note.textContent=message;
        }
    }
    function reset(){current=undefined;refresh();}
    function edited(){
        if(current?.pending)current.changed=true;
        else if(current)reset();
    }
    async function write(action){
        if(current?.pending)return;
        const job=current={pending:true};
        refresh();
        try{job.reply=await action();}
        catch(error){job.failed=true;job.error=error;}
        if(current!==job)return;
        job.pending=false;
        refresh();
    }
    refresh();
    return {write,reset,edited,refresh,get pending(){return !!current?.pending;}};
}

// Related table buttons share a receipt and one in-flight write. Evaluate
// availability again when the dialog closes: the source may have changed.
export function tableExportGroup({button,saveData,...locale},note){
    const feedback=tableSaveFeedback(locale,note),actions=[];
    function sync(){
        for(const {control,ready} of actions)control.disabled=feedback.pending||!ready();
    }
    function action(label,name,format,ready){
        const control=button(label,async()=>{
            if(control.disabled||!ready())return;
            const job=feedback.write(()=>saveData(name,format()));
            sync();
            await job;
            sync();
        });
        control.disabled=true;
        actions.push({control,ready});
        return control;
    }
    return {note,action,sync,edited:feedback.edited,refresh:feedback.refresh,
        reset(){feedback.reset();sync();}};
}
