// Only copy indexed numeric spans. Never deserialize the checkpoint archive.
import kernel from './potential-gemm-code.mjs';
import {readModelFile} from './potential-files.mjs';
import {cspLayouts} from './potential-csp-index.mjs';
import {dpaLayouts} from './potential-dpa-index.mjs';
import {chgnetLayout} from './potential-chgnet-index.mjs';
import {sourceFor} from './potential-sources.mjs';
import {layouts,covalentRadii} from './potential-weights-index.mjs';

function ensure(ok){
  if(!ok)throw new Error('Invalid graph potential data');
}
function decode(s){
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(s);
  const out=new Uint8Array(s.length/4*3-(s.endsWith('==')?2:s.endsWith('=')?1:0));
  for(let i=0,j=0;i<s.length;i+=65536){
    const str=atob(s.slice(i,i+65536));
    for(let k=0;k<str.length;k++)out[j++]=str.charCodeAt(k);
  }
  return out;
}

// Run the same dense layer in both directions without keeping a second,
// transposed copy of the weights. The only padded dimension is the row tile.
const tile=256,width=4096;
function engine(exports,base,floats){
  const mem=exports.memory;
  const start=(base+floats*4+63)&~63;
  const src=start, dst=src+tile*width*4, block=dst+tile*width*4;
  const end=block+8*width*4;
  mem.grow(Math.max(0,Math.ceil((end-mem.buffer.byteLength)/65536)));
  const x=new Float32Array(mem.buffer,src,tile*width), y=new Float32Array(mem.buffer,dst,tile*width);
  const arrays=Object.create(null);
  function tensor(name){
    const a=arrays[name];
    if(!a)throw new Error('Missing model tensor '+name);
    return a.data;
  }
  function mul(a,w,c,transposed=false){
    const k=w.shape[transposed?0:1],n=w.shape[transposed?1:0],rows=a.length/k;
    ensure(k>0&&k<=width&&n>0&&n<=width&&Number.isInteger(rows)&&c.length===rows*n);
    if(n%8||k%4){
      // Final scalar readout, attention gates and species features.
      const b=w.data;
      for(let i=0;i<rows;i++)for(let j=0;j<n;j++){
        let sum=0;
        if(transposed)for(let l=0;l<k;l++)sum+=a[i*k+l]*b[l*n+j];
        else for(let l=0;l<k;l++)sum+=a[i*k+l]*b[j*k+l];
        c[i*n+j]=sum;
      }
      return;
    }
    ensure(w.data.buffer===mem.buffer);
    for(let r=0;r<rows;r+=tile){
      const m=Math.min(tile,rows-r);
      x.set(a.subarray(r*k,(r+m)*k));
      exports.linear(src,w.data.byteOffset,dst,block,(m+3)&~3,k,n,+transposed);
      c.set(y.subarray(0,m*n),r*n);
    }
  }
  return {arrays,tensor,mul};
}
let compiled,slot;
async function read(id,progress){
  const {table}=sourceFor(id),layout=table==='chgnet'?chgnetLayout:dpaLayouts[table]??cspLayouts[table]??layouts[table];
  const csp=Object.hasOwn(cspLayouts,table);
  let raw=await readModelFile(id);
  if(csp)raw=await (await import('./potential-csp.mjs')).cspCheckpoint(id,raw);
  const View=csp?Float64Array:Float32Array, width=View.BYTES_PER_ELEMENT;
  progress?.(.6);
  const floats=layout.reduce((sum,[,,shape])=>sum+shape.reduce((a,b)=>a*b,1),0);
  compiled??=new WebAssembly.Module(decode(kernel));
  const {exports}=new WebAssembly.Instance(compiled);
  const base=(exports.__heap_base.value+63)&~63;
  const result=engine(exports,base,floats);
  const space=new Float32Array(exports.memory.buffer,base,floats);
  let offset=0;
  for(const [name,pos,shape] of layout){
    const count=shape.reduce((a,b)=>a*b,1);
    ensure(!Object.hasOwn(result.arrays,name)&&count>0&&pos>=0&&pos%width===0&&pos+width*count<=raw.byteLength);
    const source=new View(raw,pos,count);
    // Keep elemental offsets in double precision without retaining the full archive.
    const bias=csp&&name==='out_bias';
    const data=bias?source.slice():space.subarray(offset,offset+count);
    if(!bias)data.set(source);
    result.arrays[name]={shape,data};
    offset+=count;
  }
  ensure(offset===floats);
  if(id.startsWith('orb'))result.arrays['zbl.radii']={shape:[covalentRadii.length],data:new Float32Array(covalentRadii)};
  progress?.(1);
  return result;
}

export async function loadGraphModel(id,progress){
  const {table}=sourceFor(id);
  ensure(table==='chgnet'||Object.hasOwn(dpaLayouts,table)||Object.hasOwn(cspLayouts,table)||Object.hasOwn(layouts,table));
  if(slot?.id!==id){
    slot=null; // allow the previous model to be collected before allocating
    const pending=read(id,progress);
    slot={id,pending};
    pending.catch(()=>{if(slot?.pending===pending)slot=null;});
  }
  return slot.pending;
}
