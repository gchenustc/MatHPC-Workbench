import {readScalarField} from './density-field.mjs';

let serial=0;
const pending=new Map();
self.onmessage=async({data})=>{
    if(data.chunk!=null){
        const pair=pending.get(data.chunk);
        if(!pair)return;
        pending.delete(data.chunk);
        if(data.error)pair.reject(Error(data.error));
        else pair.resolve(new Uint8Array(data.buffer));
        return;
    }
    const {size,kind,id}=data;
    const read=(offset,length)=>new Promise((resolve,reject)=>{
        const chunk=++serial;
        pending.set(chunk,{resolve,reject});
        self.postMessage({chunk,offset,length});
    });
    try{
        const progress=(loaded,total)=>self.postMessage({progress:{loaded,total}});
        const value=await readScalarField({kind,size,read,progress});
        self.postMessage({id,value},[value.values.buffer]);
    }catch(error){self.postMessage({id,error:error.message});}
};
