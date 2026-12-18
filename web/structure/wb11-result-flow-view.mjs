import {assessRunReceipt,parseRunReceipt,plannedOutputCandidate,runReceiptLimit,logicalPath} from './wb11-input-receipt.mjs';

const statusText={
    missing:['所选范围内未找到','Not found in selection'],notInspected:['范围不全或文件未读','Selection incomplete or unreadable'],
    ambiguous:['多个候选，未配对','Multiple candidates, not linked'],unrecognized:['同名或候选文件的内容不符／无识别规则','Candidate contents do not match or are unsupported'],
    incomplete:['未见完整结束记录，可能中断或仍在运行','No completion evidence; may be interrupted or still running'],
    conflict:['运行编号冲突，未配对','Conflicting run ID, not linked'],recognized:['疑似该输出类型（完整性由分析页判断）','Likely output type; validate in the analysis view']
};
function panel(root,kind,closing){
    const doc=root.ownerDocument,win=doc.defaultView,dialog=doc.createElement('dialog');
    const t=(zh,en)=>(win.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en')?en:zh;
    const el=(tag,text='',cls='')=>Object.assign(doc.createElement(tag),{textContent:text,className:cls});
    const btn=(zh,en,action)=>{
        const b=el('button',t(zh,en),'small');
        b.type='button';b.onclick=action;
        b.relabel=()=>{b.textContent=t(zh,en);};
        return b;
    };
    const life=new AbortController(),title=el('h2'),status=el('p','','muted'),body=el('div','', 'local-list');
    const header=el('header'),bar=el('div','','row');
    title.id='wb11-'+kind+'-title';dialog.setAttribute('aria-labelledby',title.id);
    dialog.className='local-preview';dialog.dataset.rdtVerbatim='';dialog.dataset.wb11Flow=kind;
    status.setAttribute('role','status');status.tabIndex=-1;
    header.append(title,btn('关闭','Close',()=>dialog.close()));
    dialog.append(header,bar,status,body);
    win.addEventListener('rdt-language-change',()=>{for(const b of dialog.querySelectorAll('button'))b.relabel?.();},{signal:life.signal});
    const origin=doc.activeElement;
    let observer;
    const dispose=()=>{
        if(life.signal.aborted)return;
        life.abort();observer?.disconnect();dialog.remove();closing?.();
        if(origin?.isConnected&&doc.activeElement===doc.body)origin.focus({preventScroll:true});
    };
    dialog.addEventListener('close',dispose,{once:true});
    observer=new win.MutationObserver(()=>{if(!root.isConnected)dispose();});
    if(root.parentElement)observer.observe(root.parentElement,{childList:true});
    root.append(dialog);dialog.showModal();
    return {doc,win,dialog,t,el,btn,title,status,bar,body,signal:life.signal};
}
const viewLimit=96;
export async function readSelectedRunOutputs({receipt,room,rpc,join,signal}){
    const result={files:[],complete:true};
    if(!room?.server?.startsWith('local:'))throw Error('Unexpected source');
    const seen=new Set();
    const dirs=new Set(receipt.outputs.filter(x=>!/[?*]/.test(x)).flatMap(x=>{
        const pieces=x.split('/');
        return pieces.slice(1).map((_,i)=>pieces.slice(0,i+1).join('/'));
    }));
    async function inspect(folder,depth=0){
        signal.throwIfAborted();
        const listing=await rpc('list',{server:room.server,path:folder},signal);
        if(listing.truncated||listing.skipped||listing.unavailable?.length)result.complete=false;
        for(const entry of listing.entries||[]){
            if(result.files.length>=viewLimit){result.complete=false;break;}
            const name=(folder==='/'?'':folder.slice(1)+'/')+entry.name;
            if(!logicalPath(name)||entry.link){result.complete=false;continue;}
            const path=join(folder,entry.name);
            if(entry.dir){if(dirs.has(name)&&depth<3)try{await inspect(path,depth+1);}catch{result.complete=false;}continue;}
            if(!plannedOutputCandidate(receipt,name)&&folder==='/'&&!(room.kind==='files'&&receipt.engine==='cp2k'&&receipt.outputs.includes('STDOUT')))continue;
            if(!plannedOutputCandidate(receipt,name)&&folder!=='/')continue;
            if(seen.has(path)||result.files.length>=viewLimit){result.complete=false;continue;}
            seen.add(path);
            const source={name,path};
            result.files.push(source);
            try{
                const scope={server:room.server,path},a=await rpc('localPreview',{...scope,position:'start',offset:0},signal);
                if(typeof a.text!=='string'||a.partial||!Number.isSafeInteger(a.size)){source.unreadable=true;continue;}
                const b=a.hasNext?await rpc('localPreview',{...scope,position:'end',offset:0},signal):a;
                if(a.size!==b.size||a.fileId!==b.fileId||a.mtime!==b.mtime||b.partial){source.unreadable=true;continue;}
                Object.assign(source,{head:a.text,tail:b.text,sampleComplete:!a.hasNext});
            }catch{source.unreadable=true;}
        }
    }
    await inspect('/');
    signal.throwIfAborted();
    return result;
}
export function showRunReceiptAudit(root,{pick,rpc,join,onPick,onClose,open}){
    let refresh=false,opened=false,room,receipt,samples,serial=0,code='chooseReceipt';
    const p=panel(root,'receipt',()=>{if(refresh&&!opened)onClose?.();});
    const {doc,dialog,t,el,btn,title,status,bar,body,signal,win}=p;
    const file=el('input');file.type='file';file.accept='.json,application/json';file.hidden=true;
    const choose=btn('选择运行清单…','Choose a run receipt…',()=>{file.value='';file.click();});
    const selectFiles=btn('选择结果文件…','Choose output files…',()=>void select('files'));
    const selectFolder=btn('选择结果目录…','Choose a result folder…',()=>void select('folder'));
    bar.append(choose,selectFiles,selectFolder,file);
    let busy=false;
    function render(){
        title.textContent=t('从输入核对结果','Check results against input');
        const states={
            chooseReceipt:t('先选择从输入预览另存的清单。','Choose the receipt saved separately from the input preview.'),
            chooseResult:t('请选择本地结果文件或目录。文件名只是线索，不会自动打开。','Select local output files or a folder. Names are hints and nothing opens automatically.'),
            invalid:t('未读到有效的运行清单。','No valid run receipt was read.'),
            reading:t('正在核对所选范围…','Checking the selected scope…'),
            readError:t('所选目录不可读，请重试。','Selection could not be read. Try again.'),
            incomplete:t('所选范围有未读或超限项；未检查不等于缺失。','Some items are unreadable or beyond the inspection limit. Not checked does not mean missing.'),
            success:t('已检查所选范围；识别格式并不能证明与输入同源。','Selection inspected. Recognized format does not prove the result came from this input.')
        };
        status.textContent=states[code];
        choose.disabled=busy;selectFiles.disabled=selectFolder.disabled=busy||!receipt||typeof pick!=='function';
        body.replaceChildren();
        if(!receipt)return;
        body.append(el('p',t('运行编号：','Run ID: ')+receipt.runId));
        body.append(el('p',t('自备或核对：','Supply or verify: ')+(receipt.requirements.join(', ')||'—')));
        if(!samples){
            const list=el('ul');list.append(...receipt.outputs.map(x=>el('li',x)));body.append(list);
            return;
        }
        for(const row of assessRunReceipt(receipt,samples.files,{complete:samples.complete})){
            const line=el('div','', 'row');
            line.dataset.receiptStatus=row.status;
            line.append(el('strong',row.name),el('span',t(...statusText[row.status])));
            if(row.source)line.append(el('span',t('所选：','Selected: ')+row.source.name+' · '+(row.origin==='declared'?
                t('输出声明编号一致，仍需核实来源','ID agrees as declared; verify provenance independently'):
                t('不能确认同源','Common source unconfirmed'))));
            if(row.kind&&row.source)line.append(btn('打开分析','Open analysis',async()=>{
                if(!dialog.open||signal.aborted||!room)return;
                opened=true;dialog.close();
                try{await open?.(row.kind,room,row.source.path);}finally{onClose?.();}
            }));
            body.append(line);
        }
    }
    file.onchange=async()=>{
        const selected=file.files?.[0];if(!selected||busy)return;
        const id=++serial;busy=true;receipt=null;samples=null;code='reading';render();
        try{if(selected.size<=runReceiptLimit)receipt=parseRunReceipt(await selected.text());}
        catch{receipt=null;}
        if(signal.aborted||id!==serial)return;
        code=receipt?'chooseResult':'invalid';busy=false;render();status.focus({preventScroll:true});
    };
    async function select(kind){
        if(busy||!receipt||typeof pick!=='function')return;
        const before=code,id=++serial;busy=true;code='reading';render();
        try{
            const selected=await pick(kind);
            if(!selected||selected.cancelled)return;
            if(selected.error||!selected.server?.startsWith('local:'))throw Error();
            // Native chooser replaces the previous source even if the UI
            // closed in the interim. Reflect that fact in workspace state.
            room=selected;refresh=true;onPick?.(room);
            if(signal.aborted){onClose?.();return;}
            samples=null;
            samples=await readSelectedRunOutputs({receipt,room,rpc,join,signal});
            code=samples.complete?'success':'incomplete';
        }catch{if(!signal.aborted){samples=null;code='readError';}}
        finally{
            if(!signal.aborted&&serial===id){if(code==='reading')code=before;busy=false;render();status.focus({preventScroll:true});}
        }
    }
    win.addEventListener('rdt-language-change',render,{signal});render();choose.focus();
}
export async function showCaseBatch(root){
    const {summarizeLocalCase,groupLocalCases,caseCountLimit,caseFileLimit,caseTotalLimit}=await import('./wb11-result-batch.mjs');
    if(!root.isConnected||root.querySelector('dialog[open]'))return;
    const {dialog,t,el,btn,title,status,bar,body,signal,win}=panel(root,'batch');
    const picker=el('input');picker.type='file';picker.webkitdirectory=true;picker.multiple=true;picker.hidden=true;
    const pick=btn('添加目录…','Add folder…',()=>{picker.value='';picker.click();});
    const reset=btn('清空列表','Clear list',()=>{rows=[];count=bytes=folderCount=0;limited=false;render();});
    bar.append(pick,reset,picker);
    let rows=[],count=0,bytes=0,folderCount=0,busy=false,limited=false;
    function render(){
        title.textContent=t('跨目录批量对照结果','Compare output across directories');
        status.textContent=(busy?t('正在读取明确选择的本地算例…','Reading explicitly selected local cases…'):
            t('每次添加一个目录。只读候选日志，不写文件、不排序优劣。','Add one directory at a time. Reads candidate logs only; no writes or ranking.'))+
            (limited?t(' 达到安全扫描或体积上限；有条目未读。',' A read or size limit was reached; some entries were not read.'):'');
        pick.disabled=busy||folderCount>=12||count>=caseCountLimit;reset.disabled=busy||!rows.length;
        const terms={
            comparable:t('可对照','Comparable'),incompatible:t('依据不足／没有同组目录','Insufficient evidence or no matching directory'),
            unreported:t('未报告','Not reported')
        };
        const labels={energy:t('能量','Energy'),force:t('最大力','Max force'),wall:t('墙钟耗时','Wall time')};
        body.replaceChildren();
        for(const row of groupLocalCases(rows)){
            const item=el('article','','rs-card');
            item.dataset.batchDirectory=row.folderId;
            item.append(el('strong',row.folderId+' · '+(row.name||'—')+' · '+(row.engine||'—')+(row.segment?' #'+row.segment:'')));
            if(row.error){
                item.append(el('p',t('无法读取或确认此文件的输出内容。','Could not read or verify output content.')));
            }else{
                const values=el('ul');
                values.append(...Object.keys(labels).map(key=>{
                    const m=row.metrics[key],v=m.state==='comparable'?String(m.value)+' '+m.unit+' · '+t('组 ','Group ')+m.group:terms[m.state];
                    const li=el('li',labels[key]+': '+v);li.dataset.caseMetric=m.state;return li;
                }));
                item.append(values);
            }
            body.append(item);
        }
    }
    picker.onchange=async()=>{
        if(!picker.files?.length||busy||folderCount>=12)return;
        const folderId=String(++folderCount);
        const files=Array.from(picker.files).slice(0,10000).filter(f=>
            /^(?:OUTCAR(?:[._-].*)?|log\.lammps(?:[._-].*)?)$|\.(?:out|log)$/i.test(f.name));
        if(picker.files.length>10000)limited=true;
        if(!files.length)rows.push({folderId,error:'records'});
        busy=true;render();
        try{
            for(const f of files){
                if(signal.aborted)return;
                if(count>=caseCountLimit||bytes+f.size>caseTotalLimit){limited=true;break;}
                if(f.size>caseFileLimit){rows.push({folderId,name:f.webkitRelativePath||f.name,error:'size'});count++;continue;}
                count++;bytes+=f.size;
                rows.push(...(await summarizeLocalCase(f,{folderId,signal})).slice(0,100));
            }
        }catch{if(!signal.aborted)rows.push({folderId,error:'records'});}
        finally{if(!signal.aborted){busy=false;render();status.focus({preventScroll:true});}}
    };
    dialog.dataset.caseBatch='';win.addEventListener('rdt-language-change',render,{signal});render();pick.focus();
}
