import {casePoint,recordCase,shortFile} from './case-ledger.mjs';
import {researchUI} from './research-ui.mjs';

export function createCaseLink({session,storage,engine,open,showError}){
    const name=shortFile(session.path);
    const folder=session.path.slice(0,session.path.lastIndexOf('/')) || '/';
    const remember=record=>recordCase(storage,session.server,folder,{engine,name,...record});
    let selection;
    const current=()=>casePoint(selection?.());
    function save(type,result,point=current()){
        if(result?.path && !result.cancelled && !result.error)remember({type,artifact:shortFile(result.path),point});
        return result;
    }
    function controls(doc,getPoint){
        selection=getPoint;
        const {btn,tr,el,row}=researchUI(doc);
        const status=el('span','rs-point-feedback');status.setAttribute('role','status');
        const pin=btn(tr('标记此点','Bookmark point'),'case-pin',()=>{
            const point=current();
            if(!point){status.textContent=tr('请选择日志中有来源的记录。','Select a source log record.');return;}
            status.textContent=remember({type:'point',point}) ? tr('已记入时间线','Added to timeline') :
                tr('本机记录不可写','Cannot save to this profile');
        },'plain small');
        const browse=btn(tr('算例时间线','Case timeline'),'case-timeline',()=>open(session.server,folder,{name,engine,point:current()}),'plain small');
        const bar=row(pin,browse,status);bar.classList.add('rs-record-link');
        return {bar,reset(){status.textContent='';pin.disabled=!current();}};
    }
    const missing=()=>showError('算例记录与当前文件或运行段不一致，请重新核对来源。');
    return {controls,remember,save,current,missing,name,folder,engine};
}

export async function readLogExcerpt(item,ref){
    if(!item?.readRecord || !Number.isSafeInteger(ref?.start) || !Number.isSafeInteger(ref.end) ||
        ref.end<=ref.start || ref.start<0 || ref.end>item.version.size)throw Error('此记录没有可核对的原文位置。');
    const length=Math.min(65536,ref.end-ref.start);
    const bytes=await item.readRecord(ref.start,length);
    const value=new TextDecoder().decode(bytes).replace(/[\r\n]+$/,'');
    return value+(ref.end-ref.start>length?'\n…':'');
}
