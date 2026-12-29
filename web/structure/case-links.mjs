import {casePoint,recordCase,shortFile} from './case-ledger.mjs';
import {researchUI} from './research-ui.mjs';
import {hasSavedPath} from './save-receipt.mjs';

export function createCaseLink({session,storage,engine,open,showError}){
    const name=shortFile(session.path);
    const folder=session.path.slice(0,session.path.lastIndexOf('/')) || '/';
    const remember=record=>recordCase(storage,session.server,folder,{engine,name,...record});
    let selection;
    const current=()=>casePoint(selection?.());
    function save(type,result,point=current()){
        if(hasSavedPath(result))remember({type,artifact:shortFile(result.path),point});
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
        const locator=el('span','rs-point-locator');
        pin.dataset.glyph='pin';browse.dataset.glyph='history';locator.dataset.glyph='target';
        const bar=row(locator,pin,browse,status);
        bar.classList.add('rs-record-link');bar.setAttribute('role','group');
        bar.setAttribute('aria-label',tr('当前记录与时间线','Selected record and timeline'));
        let lastId;
        return {bar,reset(){
            const point=current();
            pin.disabled=!point;
            const id=JSON.stringify(point);
            if(id===lastId && locator.textContent)return;
            lastId=id;status.textContent='';
            locator.textContent=point ? [tr('第 ','Run ')+point.run+tr(' 段',''),
                point.step==null ? tr('记录 ','Record ')+(point.index+1) : tr('步 ','Step ')+point.step,
                point.line>0 ? tr('原文行 ','Line ')+point.line:''].filter(Boolean).join(' · ') :
                tr('当前记录无原始日志位置','No log position for this record');
            locator.title=tr('标记会记录当前计算段、记录位置与文件版本。','Bookmarks retain the run, record position and file version.');
        }};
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
