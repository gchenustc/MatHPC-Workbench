// Keep the trajectory index off the UI thread. Only the requested frame is cloned.
import {inputSource,inputFrame,inputSourceDetail} from './input-start.mjs';

let source;
self.onmessage=async({data:{file,ordinal,id,potential}})=>{
    try{
        if(potential){
            const {potentialInputFrame}=await import('./potential-structure-io.mjs');
            if(potential.sidecar)potential.sidecar=await potential.sidecar.text();
            const selected=potentialInputFrame(file.name,await file.text(),ordinal,potential);
            self.postMessage({id,selected});
            return;
        }
        if(file)source=inputSource(file.name,await file.text());
        const selected=inputFrame(source,ordinal);
        if(selected.frame.atoms.length>50000){
            throw Object.assign(Error('超过 50,000 个原子，请在结构工作台打开。'),
                {english:'Over 50,000 atoms. Open the file in the structure workbench.'});
        }
        self.postMessage({id,selected});
    }catch(e){
        const message=String(e.message||e);
        const error={message,zh:e.zh||e.message,en:e.en||e.english};
        if(potential&&!error.en&&!e.zh){
            error.zh=inputSourceDetail(message,zh=>zh);
            error.en=inputSourceDetail(message,(_,en)=>en);
        }
        self.postMessage({id,error,count:source?.count});
    }
};
