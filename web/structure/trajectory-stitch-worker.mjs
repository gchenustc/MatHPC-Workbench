import {previewStitch,STITCH_LIMITS} from './trajectory-stitch.mjs';

// Files are structured clones; no paths, filesystem writes or network requests.
self.onmessage=async({data:{files,options}})=>{
    if(files.length<2||files.length>STITCH_LIMITS.files||
        files.reduce((n,file)=>n+file.size,0)>STITCH_LIMITS.bytes){
        self.postMessage({error:'limits'});return;
    }
    const segments=[];
    for(const file of files){
        try{
            const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
            segments.push({name:file.name,text});
        }catch{
            self.postMessage({error:'text',segment:segments.length+1});return;
        }
    }
    self.postMessage(previewStitch(segments,options));
};
