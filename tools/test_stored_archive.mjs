import assert from 'node:assert/strict';
import {batchArchive,readStoredArchive,zipCrc32} from '../web/structure/batch.mjs';

const pack=async files=>new Uint8Array(await batchArchive(files).arrayBuffer());
const entry=(name,text='payload')=>({name,text});
const code=(bytes,expected,options)=>assert.throws(()=>readStoredArchive(bytes,options),error=>error.message===expected);
function firstOffsets(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=bytes.length-22;
    const central=view.getUint32(end+16,true),local=view.getUint32(central+42,true);
    return {view,end,central,local,nameLength:view.getUint16(central+28,true),localNameLength:view.getUint16(local+26,true)};
}

assert.equal(zipCrc32(new TextEncoder().encode('123456789')),0xcbf43926);
const bytes=await pack([entry('case/figure.json','{}'),entry('case/series-01.dat','0\t1\n')]);
const wrapped=new Uint8Array(bytes.length+9);wrapped.set(bytes,4);
const result=readStoredArchive(wrapped.subarray(4,4+bytes.length));
assert.deepEqual([...result.keys()],['case/figure.json','case/series-01.dat']);
assert.equal(new TextDecoder().decode(result.get('case/figure.json')),'{}');
assert.equal(result.get('case/series-01.dat').byteLength,4);

for(const name of ['../escape','/absolute','C:/absolute','a//b','a/./b','a/../b','a\\b','folder/','con.txt','a.','a '])
    code(await pack([entry(name)]),'packageInvalid');
code(await pack([entry('Data.txt'),entry('data.txt')]),'packageInvalid');
code(bytes,'packageInvalid',{allowName:name=>name==='other'});
code(bytes,'packageSize',{limit:bytes.length-1});
code(await pack([entry('one'),entry('two')]),'packageSize',{maxEntries:1});

const crc=bytes.slice();
{
    const {view,local,localNameLength}=firstOffsets(crc);
    const data=local+30+localNameLength;
    view.setUint8(data,view.getUint8(data)^1);
}
code(crc,'packageDigest');

for(const [label,edit] of [
    ['method',({view,local,central})=>{view.setUint16(local+8,8,true);view.setUint16(central+10,8,true);} ],
    ['flags',({view,local,central})=>{view.setUint16(local+6,1,true);view.setUint16(central+8,1,true);} ],
    ['local-name',({view,local})=>{view.setUint8(local+30,view.getUint8(local+30)^1);} ],
    ['central-name',({view,central})=>{view.setUint8(central+46,view.getUint8(central+46)^1);} ],
    ['directory',({view,central})=>{view.setUint32(central+38,0x10,true);} ],
    ['unix-link',({view,central})=>{view.setUint16(central+4,0x0314,true);view.setUint32(central+38,0xa1ff0000,true);} ],
    ['comment',({view,end})=>{view.setUint16(end+20,1,true);} ],
    ['extra',({view,central})=>{view.setUint16(central+30,1,true);} ],
]){
    const altered=bytes.slice();edit(firstOffsets(altered));
    code(altered,'packageInvalid');
    assert.ok(label);
}

console.log('PASS stored ZIP reader: nested paths, byte views, allowlist, limits, CRC, metadata and path/type rejection');
