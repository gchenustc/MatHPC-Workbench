// Test-only adapter. The default worker and the distributed web tree never load Wasm.
import {fail} from '../../web/structure/spectra-core.mjs';

export async function createSolver(bytes){
    const {instance,module}=await WebAssembly.instantiate(bytes,{});
    if(WebAssembly.Module.imports(module).length)throw Error('Unexpected module imports');
    const {memory,prepare,run}=instance.exports;
    function solve({n,re,im},vectors=true){
        if(!Number.isInteger(n)||n<1||n>384||re.length!==n*n||im.length!==n*n)fail('matrixSize');
        const v=vectors?1:0,ptr=prepare(n,v),len=n*n;
        if(!ptr||ptr%8)fail('matrixSize');
        const a=new Float64Array(memory.buffer,ptr,len*(v?4:2)+n);
        a.set(re);a.set(im,len);
        const status=run(n,v);
        if(status)fail(['','matrixSize','numeric','eigen'][status]||'eigen');
        // Make all returned arrays independent of linear memory and of later calls.
        const values=a.slice(len*2,len*2+n),start=2*len+n;
        const eigen=vectors?Array.from({length:n},(_,j)=>a.slice(start+2*j*n,start+2*(j+1)*n)):null;
        return {values,eigen};
    }
    return {solve,bytes:()=>memory.buffer.byteLength};
}
