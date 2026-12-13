import {zipCrc32} from '../batch.mjs';

// Encode the complete frames off the playback clock. Native canvas encoders provide
// the lossless PNG streams and independent VP8 frames. No local executable needed.
export const movieLimit=128*1024*1024;
const enc=new TextEncoder();
const ascii=s=>enc.encode(s);
const be=(n,length=4)=>{
    if(!Number.isSafeInteger(n)||n<0||n>=256**length)throw Error('codec');
    const a=new Uint8Array(length);
    for(let i=length-1;i>=0;i--){a[i]=n%256;n=Math.floor(n/256);}
    return a;
};
const combine=parts=>{
    const out=new Uint8Array(parts.reduce((n,p)=>n+p.byteLength,0));
    let offset=0;for(const p of parts){out.set(p,offset);offset+=p.byteLength;}return out;
};
const byteCount=n=>n<256?1:n<65536?2:n<16777216?3:n<4294967296?4:5;
const starts=(a,p,str)=>Array.from(str).every((ch,i)=>a[p+i]===ch.charCodeAt(0));
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const asDouble=n=>{const b=new Uint8Array(8);view(b).setFloat64(0,n);return b;};
function size(n){
    let width=1;
    while(n>=128**width-1)width++;
    return be(128**width+n,width);
}
function tag(id,value){
    const byte=typeof value==='number'?be(value,byteCount(value)):typeof value==='string'?ascii(value):
        Array.isArray(value)?combine(value):value;
    return combine([be(id,byteCount(id)),size(byte.length),byte]);
}
export function webpPayload(a,width,height){
    if(!starts(a,0,'RIFF')||!starts(a,8,'WEBP')||view(a).getUint32(4,true)+8!==a.length)throw Error('webp');
    for(let k=12;k+8<=a.length;){
        const len=view(a).getUint32(k+4,true);
        if(k+8+len>a.length)break;
        if(starts(a,k,'VP8 ')){
            const b=a.subarray(k+8,k+8+len);
            if(b.length<10||(b[0]&1)||b[3]!==0x9d||b[4]!==1||b[5]!==0x2a||
                (view(b).getUint16(6,true)&16383)!==width||(view(b).getUint16(8,true)&16383)!==height)break;
            return b;
        }
        k+=8+len+(len%2);
    }
    throw Error('webp');
}
function webm(width,height,fps,count){
    const head=tag(0x1a45dfa3,[tag(0x4286,1),tag(0x42f7,1),tag(0x42f2,4),tag(0x42f3,8),
        tag(0x4282,'webm'),tag(0x4287,2),tag(0x4285,2)]);
    const info=tag(0x1549a966,[tag(0x2ad7b1,1000000),tag(0x4489,asDouble(count*1000/fps)),
        tag(0x4d80,'MatHPC'),tag(0x5741,'MatHPC Workbench')]);
    const track=tag(0x1654ae6b,[tag(0xae,[tag(0xd7,1),tag(0x73c5,1),tag(0x83,1),tag(0x9c,0),
        tag(0x86,'V_VP8'),tag(0x23e383,Math.round(1e9/fps)),tag(0xe0,[tag(0xb0,width),tag(0xba,height)])])]);
    const clusters=[],cues=[];
    let offset=info.length+track.length;
    return {
        get used(){return offset;},
        write(a,i){
            const time=Math.round(1000*i/fps);
            const data=webpPayload(a,width,height);
            const cluster=tag(0x1f43b675,[tag(0xe7,time),tag(0xa3,[new Uint8Array([129,0,0,128]),data])]);
            clusters.push(cluster);
            cues.push(tag(0xbb,[tag(0xb3,time),tag(0xb7,[tag(0xf7,1),tag(0xf1,offset)])]));
            offset+=cluster.length;
        },
        done(){
            const index=tag(0x1c53bb6b,cues);
            return new Blob([head,be(0x18538067),size(offset+index.length),info,track,...clusters,index],{type:'video/webm'});
        }
    };
}
const pngSignature=Uint8Array.of(137,80,78,71,13,10,26,10);
function chunk(type,...pieces){
    const data=combine([ascii(type),...pieces]);
    return combine([be(data.length-4),data,be(zipCrc32(data))]);
}
function apng(width,height,fps,count){
    let order=0,used=8,header;
    const parts=[pngSignature];
    const push=x=>{parts.push(x);used+=x.byteLength;};
    return {
        get used(){return used;},
        write(a,i){
            if(!pngSignature.every((v,j)=>a[j]===v))throw Error('png');
            const data=[];
            let finished=false;
            for(let p=8;p+12<=a.length;){
                const length=view(a).getUint32(p);
                if(p+12+length>a.length)throw Error('png');
                const payload=a.subarray(p+8,p+8+length);
                if(starts(a,p+4,'IHDR')){
                    if(p!==8||length!==13||view(payload).getUint32(0)!==width||view(payload).getUint32(4)!==height||
                        ![2,6].includes(payload[9])||header&&!header.every((x,j)=>x===payload[j]))throw Error('png');
                    if(i===0){header=payload.slice();push(chunk('IHDR',header));push(chunk('acTL',be(count),be(0)));}
                }else if(starts(a,p+4,'IDAT'))data.push(payload);
                else if(starts(a,p+4,'IEND')){finished=true;break;}
                p+=length+12;
            }
            if(!header||!data.length||!finished)throw Error('png');
            push(chunk('fcTL',be(order++),be(width),be(height),be(0),be(0),be(1,2),be(fps,2),Uint8Array.of(0,0)));
            for(const b of data)push(i===0?chunk('IDAT',b):chunk('fdAT',be(order++),b));
        },
        done(){return new Blob([...parts,chunk('IEND')],{type:'image/apng'});}
    };
}
export function movieEncoder({format,width,height,fps,count}){
    if(!['webm','apng'].includes(format)||![width,height,fps,count].every(x=>Number.isInteger(x)&&x>=1)||
        Math.max(width,height)>4096 || width*height>8847360 || count>3600 || fps>60)throw Error('size');
    const codec=(format==='webm'?webm:apng)(width,height,fps,count);
    let index=0;
    return {
        get used(){return codec.used;},
        add(bytes){
            if(index>=count)throw Error('count');
            if(bytes.byteLength+codec.used>movieLimit)throw Error('limit');
            codec.write(bytes,index);index++;
        },
        async encode(canvas){
            const mime=format==='webm'?'image/webp':'image/png';
            const blob=await new Promise(r=>canvas.toBlob(r,mime,.944));
            if(!blob||blob.type!==mime)throw Error(format==='webm'?'webp':'png');
            this.add(new Uint8Array(await blob.arrayBuffer()));
        },
        finish(){
            if(index!==count)throw Error('incomplete');
            const blob=codec.done();if(blob.size>movieLimit)throw Error('limit');return blob;
        }
    };
}
