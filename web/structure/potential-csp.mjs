// OpenCSP-models by Yinan Wang, CC BY 4.0. Inference uses the Default
// model and the polynomial switches from DeePMD-kit 3.1.0.
import {cspIndices} from './potential-csp-index.mjs';
import {repflowKernel} from './potential-dpa.mjs';

function invalid(){
  return Object.assign(Error('OpenCSP 权重校验失败，请重新获取原始压缩包。'),
    {code:'invalid',english:'Cannot verify OpenCSP weights. Get the original archive again.'});
}

// readModelFile has already verified the complete ZIP. Inflate one fixed
// compressed span without reading any archive paths or checkpoint metadata.
// Bound both the input chunks and the output buffer, then check the inner
// digest before allowing the runtime to view any numeric spans.
export async function cspCheckpoint(id,raw){
  if(!Object.hasOwn(cspIndices,id))throw invalid();
  const {bytes,member}=cspIndices[id];
  if(!(raw instanceof ArrayBuffer)||raw.byteLength!==bytes)throw invalid();
  const source=new Uint8Array(raw,member.offset,member.compressed);
  const data=new Uint8Array(member.bytes);
  let start=0,end=0;
  const compressed=new ReadableStream({
    pull(controller){
      const block=source.subarray(start,start+131072);
      controller.enqueue(block);
      start+=block.length;
      if(start===source.length)controller.close();
    }
  });
  const reader=compressed.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      if(end+value.length>data.length)throw invalid();
      data.set(value,end);
      end+=value.length;
    }
  }catch{
    await reader.cancel().catch(()=>{});
    throw invalid();
  }finally{reader.releaseLock();}
  if(end!==member.bytes)throw invalid();
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==member.sha256)throw invalid();
  return data.buffer;
}

export function cspKernel(engine,z,shell,gradient,progress){
  const layers=engine.arrays['layers.23.node_self_mlp.matrix']?24:
    engine.arrays['layers.11.node_self_mlp.matrix']?12:6;
  return repflowKernel(engine,z,shell,gradient,progress,{
    layers,threshold:10,radialStart:3,angularStart:2,
    exponential:false,distanceInput:false,sequential:false,std:0.3
  });
}
