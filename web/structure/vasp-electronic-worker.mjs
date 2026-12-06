import {parseElectronicSource} from './vasp-electronic.mjs';
import {parseLocpot} from './vasp-locpot.mjs';

let sequence=0;
const pending=new Map();
function read(offset,length) {
    return new Promise((resolve,reject)=>{
        const chunk=++sequence;
        pending.set(chunk,{resolve,reject});
        self.postMessage({chunk,offset,length});
    });
}
self.onmessage=async ({data})=>{
    if (data.chunk!=null) {
        const request=pending.get(data.chunk);
        if (!request) return;
        pending.delete(data.chunk);
        if (data.error) request.reject(Error(data.error));
        else request.resolve(new Uint8Array(data.buffer));
        return;
    }
    const {id,format,size,config}=data;
    try {
        const progress=(loaded,total)=>self.postMessage({progress:{loaded,total}});
        const value=format==='locpot' ? await parseLocpot({size,read,progress,...config}) :
            await parseElectronicSource(format,{size,config,read,progress});
        self.postMessage({id,value});
    } catch (error) {
        self.postMessage({id,error:error.message});
    }
};
