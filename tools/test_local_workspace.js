import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createLocalWorkspace} from '../electron/local-workspace.js';
import {detectLocalLog} from '../web/structure/local-workspace.mjs';
import {readLammpsLog} from '../web/structure/lammps-source.mjs';
import {exportLammpsDat} from '../web/structure/lammps-thermo.mjs';
import {thermoEnvelope} from '../web/structure/lammps-rows.mjs';

async function demo(t) {
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'workbench-test-'));
    t.after(()=>fs.rm(root,{recursive:true,force:true}));
    const workspace=createLocalWorkspace();
    const dir=path.join(root,'Si case');
    await fs.mkdir(dir);
    const file=path.join(dir,'log.lammps');
    const {server}=await workspace.select([dir],'folder');
    const rpc=(a,d)=>workspace.read(a,d,42);
    return {root,dir,file,workspace,server,rpc};
}
test('Local workspace confines reads, listing and source handles to the selection and window',async t=>{
    const {root,dir,file,workspace,server,rpc}=await demo(t);
    await fs.writeFile(file,'step\n');
    await fs.writeFile(path.join(dir,'private'),'other');
    await fs.mkdir(path.join(dir,'sub'));
    const picked=await workspace.select([file],'files');
    assert.notEqual(picked.server,server);
    assert.deepEqual((await rpc('list',{...picked,path:'/'})).entries.map(e=>e.name),['log.lammps']);
    assert.equal((await rpc('list',{server,path:'/sub'})).entries.length,0);
    await assert.rejects(workspace.select([file,path.join(root,'other')],'files'));
    for (const p of ['/private','/sub/private','/../other','C:/files','/x:y','/x\\y','//log.lammps','/log.lammps.'])
        await assert.rejects(rpc('structureRead',{...picked,path:p}));
    const req={...picked,path:'/log.lammps'};
    await assert.rejects(rpc('structureExport',req));
    const snap={...req,...await rpc('structureStat',req),offset:0,length:5};
    await assert.rejects(workspace.read('structureChunk',snap,43));
    await assert.rejects(rpc('structureChunk',{...snap,server}));
    await assert.rejects(rpc('structureChunk',{...snap,length:6}));
    assert.equal((await rpc('structureDigest',snap)).hash,createHash('sha256').update('step\n').digest('hex'));
    await fs.appendFile(file,'2\n');
    await assert.rejects(rpc('structureChunk',snap),/变化/);
    assert.equal(new TextDecoder().decode((await rpc('structureChunk',{...snap,allowGrowth:true})).bytes),'step\n');
    workspace.release(42);
    await assert.rejects(rpc('structureChunk',snap),/过期/);
    workspace.discard(picked.server);
    await assert.rejects(rpc('structureStat',req));
    assert.equal((await rpc('structureRead',{...req,server})).text,'step\n2\n');
});
test('Local workspace skips links and rejects a linked subdirectory outside the case',async t=>{
    const {root,dir,rpc,server}=await demo(t);
    const other=path.join(root,'another');
    await fs.mkdir(other);await fs.writeFile(path.join(other,'input'),'other');
    await fs.symlink(other,path.join(dir,'link'),process.platform==='win32' ? 'junction' : 'dir');
    assert.equal((await rpc('list',{server,path:'/'})).skipped,1);
    await assert.rejects(rpc('structureRead',{server,path:'/link/input'}));
});
test('Safe log detection and bounded local previews handle unknown names and UTF-8',async t=>{
    assert.equal(detectLocalLog('GLOBAL| Run type   GEO_OPT'),'cp2k');
    assert.equal(detectLocalLog('vasp.5.4.4'),'vasp');
    assert.equal(detectLocalLog('Step Temp PotEng'),'lammps');
    assert.equal(detectLocalLog('Not a log'),'preview');
    const {file,rpc,server}=await demo(t);
    const req={server,path:'/log.lammps'};
    await fs.writeFile(file,'氮'.repeat(100000));
    const part=await rpc('localPreview',req);
    assert.ok(part.truncated);assert.doesNotMatch(part.text,/�/);
    await fs.writeFile(file,'\0');
    await assert.rejects(rpc('localPreview',req));
});
test('Large LAMMPS log reads 65 MiB of numeric records, appends a split tail, rereads and verifies source pages',async t=>{
    const {file,rpc,server}=await demo(t);
    const writer=await fs.open(file,'w');
    const total=65*4096;
    try {
        await writer.write('LAMMPS (test)\nunits metal\nrun 400000\nStep Temp PotEng\n');
        for (let b=0;b<65;b++) {
            const lines=[];
            for (let i=0;i<4096;i++) {
                const n=b*4096+i;
                lines.push((n+' '+(290+n%20)+' -3.125').padEnd(255)+'\n');
            }
            await writer.write(lines.join(''));
        }
        await writer.write(total+' 30');
    } finally {await writer.close();}
    const req={server,path:'/log.lammps'};
    await assert.rejects(rpc('structureRead',req),/64 MiB/);
    const signal=new AbortController().signal;
    let bytes=0;
    const options={...req,signal,rpc:async (a,d)=>{
        if (a==='structureChunk') {bytes+=d.length;assert.ok(d.length<=1048576);}
        return rpc(a,d);
    }};
    const first=await readLammpsLog(options);
    assert.equal(first.text,undefined);
    const segment=first.report.segments[0];
    assert.equal(segment.rows.length,total);
    const envelope=thermoEnvelope(segment.rows,'index',1,800);
    assert.equal(envelope[0].index,1);
    assert.equal(envelope.at(-1).index,total);
    assert.ok(envelope.length<7000);
    for (const n of [0,4095,4096,190001,total-1]) {
        assert.equal(segment.rows[n].line,n+5);
        assert.equal(segment.rows[n].step,n);
        assert.equal(segment.rows[n].values[1],290+n%20);
    }
    assert.match(exportLammpsDat(segment,[0,1],{rowIndices:[4096]}),/4097\t4101\t4096\t306/);
    assert.equal((await first.readSource(4101,4101,signal))[0].trim(),'4096 306 -3.125');
    await fs.appendFile(file,'1 -4.50\nLoop time of 1\n');
    bytes=0;
    const next=await readLammpsLog({...options,previous:first});
    assert.equal(next.mode,'append');assert.ok(bytes<100);
    assert.equal(next.report.segments[0].rows.at(-1).values[1],301);
    assert.ok(next.report.segments[0].complete);
    assert.equal(segment.rows.length,total);
    assert.equal((await readLammpsLog({...options,previous:next})).mode,'cached');
    const rebuilt=await readLammpsLog({...options,previous:next,force:true});
    assert.equal(rebuilt.mode,'reread');assert.equal(rebuilt.scannedBytes,rebuilt.size);
    assert.equal(rebuilt.report.segments[0].rows.length,total+1);
    await fs.writeFile(file,'Step Temp\n0 300\n');
    await assert.rejects(first.readSource(5,5,signal),/变化/);
    assert.equal((await readLammpsLog({...options,previous:next})).mode,'replace');
});
test('Plot envelope preserves spikes, missing values and explicit line breaks',()=>{
    const rows=Array.from({length:50000},(_,i)=>({step:i*25,values:[0]}));
    rows[112].values[0]=800;rows[113].values[0]=-500;
    rows[139].values[0]=null;rows[523].breakBefore=true;
    const points=thermoEnvelope(rows,'step',0,320);
    assert.ok(points.some(p=>p.step===112*25 && p.values[0]===800));
    assert.ok(points.some(p=>p.step===113*25 && p.values[0]===-500));
    assert.deepEqual(points.filter(p=>p.breakBefore).map(p=>p.step),[140*25,523*25]);
});
test('Log refresh around CRLF, multi-line and YAML boundaries is equivalent to a clean scan',async t=>{
    const {file,rpc,server}=await demo(t);
    const options={rpc,server,path:'/log.lammps',signal:new AbortController().signal};
    let previous;
    for (const chunk of ['Step Temp\r','\n0 300\r\n','1 310\nLoop time of 1\n','---\nkeywords: [Step, Temp]\n',
        'data:\n  - [2, 320]\n  - [3, ', '330]\n...\nLoop time of 1\n',
        '----- Step 4 ----- CPU = 0.01 (sec) -----\n','Temp = 340 Press = 1\nLoop time of 1\n']) {
        await fs.appendFile(file,chunk);
        previous=await readLammpsLog({...options,previous});
        const fresh=await readLammpsLog(options);
        assert.deepEqual(previous.report,fresh.report);
        assert.equal(previous.text,fresh.text);
    }
    await fs.writeFile(file,'#'.repeat(4*1048576+1)+'\n');
    await assert.rejects(readLammpsLog(options),/单行过长/);
});
