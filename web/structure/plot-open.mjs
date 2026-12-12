import {makeRemoteRangeReader} from './input-reader.mjs';
import {showFigureStudio} from './figure-studio.mjs';
import {readPlotArchive} from './plot-package.mjs';
import {researchUI} from './research-ui.mjs';

export async function openLocalPlot({doc,rpc,server,path,save,active}){
    const {tr}=researchUI(doc);
    const scope={server,path},controller=new AbortController();
    const snapshot=await rpc('structureStat',scope),owner={sourceToken:snapshot.source};
    try{
        const length=snapshot.size;
        if(!Number.isSafeInteger(length) || length<1 || length>64*1024*1024)throw Error('packageSize');
        const read=makeRemoteRangeReader(rpc,scope,snapshot,owner,controller.signal);
        const bytes=new Uint8Array(length);
        for(let i=0;i<length;i+=1048576){
            if(!active())return;
            bytes.set(new Uint8Array(await read(i,Math.min(1048576,length-i))),i);
        }
        const {model,settings}=await readPlotArchive(bytes);
        if(active()){
            const panel=showFigureStudio(doc,model,save,doc.body,settings);
            const note=panel.querySelector('[data-rs=status]');
            note.hidden=false;note.textContent=tr('已核对 SHA-256，已从图包恢复数据与样式。','SHA-256 verified. Data and style restored.');
        }
    }catch(e){
        const message={
            packageDigest:tr('图包校验失败，请核对文件来源或重新导出。','Plot package checksums differ. Check the file or export again.'),
            packageInvalid:tr('无法读取图包。请选择工作台直接导出的 .mathpc.zip 文件。','Select an original .mathpc.zip file exported by the workbench.'),
            packageSize:tr('图包为空或超过 64 MiB。','The plot package is empty or larger than 64 MiB.')
        }[e.message];
        if(message)throw Error(message);
        throw e;
    }finally{
        controller.abort();
        await rpc('structureClose',{source:owner.sourceToken}).catch(()=>{});
    }
}
