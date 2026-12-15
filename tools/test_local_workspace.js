import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createLocalWorkspace} from '../electron/local-workspace.js';
import {fileRoles,pairingIssue,pairMode} from '../web/structure/local-pairing.mjs';
import {detectStructure} from '../web/structure/filename.mjs';
import {detectLocalLog} from '../web/structure/local-workspace.mjs';
import {readLammpsLog} from '../web/structure/lammps-source.mjs';
import {exportLammpsDat,parseLammpsThermo} from '../web/structure/lammps-thermo.mjs';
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
test('Synthetic Local pairing: filename hints only, explicit ambiguous roles, one model/trajectory/log',()=>{
    const role=(name,kind)=>fileRoles({name,kind},detectStructure(name))[0];
    assert.equal(role('POSCAR','structure'),'model');
    assert.equal(role('dump.production','structure'),'trajectory');
    assert.equal(role('XDATCAR','structure'),'trajectory');
    assert.equal(role('log.lammps','lammps'),'lammps');
    for (const name of ['sample.xyz','a.pdb','data.out','log.lammps.gz','notes.txt'])
        assert.equal(role(name,'detect'),'skip');
    assert.ok(pairingIssue(['vasp','lammps']));
    assert.ok(pairingIssue(['model','input']));
    assert.ok(pairingIssue(['trajectory']));
    assert.ok(pairingIssue(['support','support']));
    assert.equal(pairingIssue(['trajectory','model','cp2k','support']),'');
    assert.equal(pairMode('trajectory'),'structure');
    assert.equal(pairMode('cp2k'),'cp2k');
});
test('Synthetic Local pairing: only confirmed names remain, original room and missing rows survive', async t=>{
    const {workspace,server,dir,rpc}=await demo(t);
    const names=['POSCAR','XDATCAR','OUTCAR','OUTCAR.old','missing.xyz'];
    const paths=names.map(n=>path.join(dir,n));
    await Promise.all(paths.slice(0,-1).map(file=>fs.writeFile(file,'fixture')));
    const parent=await workspace.select(paths,'files');
    const list=scope=>rpc('list',{...scope,path:'/'});
    assert.deepEqual((await list(parent)).unavailable,['missing.xyz']);
    const selected=names.slice(0,3);
    assert.throws(()=>workspace.group(server,selected));
    assert.throws(()=>workspace.group(parent.server,['POSCAR','POSCAR']));
    assert.throws(()=>workspace.group(parent.server,['POSCAR','not-picked.xyz']));
    const pair=workspace.group(parent.server,selected);
    assert.notEqual(pair.server,parent.server);
    assert.deepEqual((await list(pair)).entries.map(e=>e.name),selected);
    await assert.rejects(rpc('structureRead',{...pair,path:'/OUTCAR.old'}));
    assert.equal((await list(parent)).entries.length,4,'existing window still has its original scope');
    await fs.rename(paths[1],path.join(dir,'changed'));
    assert.deepEqual((await list(pair)).unavailable,['XDATCAR']);
    assert.deepEqual((await list(parent)).unavailable,['XDATCAR','missing.xyz']);
    assert.equal((await list({server})).unavailable,undefined);
});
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
test('Local log pages stay under 256 KiB and join UTF-8 safely; stale offsets fall back to a fresh tail',async t=>{
    const {file,rpc,server,dir,workspace}=await demo(t);
    const limit=256*1024,step=limit-3;
    const read=(position,offset)=>rpc('localPreview',{server,path:'/log.lammps',position,offset,length:Number.MAX_SAFE_INTEGER});
    for(const character of ['α','晶','🧪']){
        const text='x'.repeat(step-1)+character+'分段\n'+'y'.repeat(limit)+'tail text';
        await fs.writeFile(file,text);
        const first=await read('start'),second=await read('offset',first.nextOffset),third=await read('offset',second.nextOffset);
        assert.equal(first.offset,0);assert.equal(first.hasNext,true);assert.equal(second.hasNext,true);
        assert.equal(first.text+second.text+third.text,text);
        assert.equal(second.previousOffset,0);assert.equal(second.offset,first.offset+first.length);
        assert.equal(third.hasNext,false);
        const end=await read('end');
        assert.ok(end.text.endsWith('tail text'));
        for(const value of [first,second,third,end]){
            assert.ok(value.length<=limit);assert.doesNotMatch(value.text,/�/);
            assert.equal(value.fileId,first.fileId);
        }
    }
    for(const offset of [-1,1.2,'20',2**53])await assert.rejects(read('offset',offset));
    await assert.rejects(read('unsupported'));
    await fs.writeFile(file,Buffer.from('氮').subarray(0,2));
    const partial=await read('end');
    assert.equal(partial.text,'');assert.ok(partial.partial);
    await fs.appendFile(file,Buffer.from('氮').subarray(2));
    assert.equal((await read('offset',1234)).text,'氮');
    const other=path.join(dir,'new.txt');
    await fs.writeFile(other,'new');
    const picked=await workspace.select([other],'files');
    await assert.rejects(rpc('localPreview',{...picked,path:'/log.lammps',position:'end'}));
    await fs.rename(other,file);
    const fresh=await read('end');assert.notEqual(fresh.fileId,partial.fileId);assert.equal(fresh.text,'new');
    await fs.writeFile(file,'\0');await assert.rejects(read('end'));
});
test('Reopening LAMMPS analyses verifies the saved log, including edits behind an unchanged first row',async t=>{
    const {file,rpc,server}=await demo(t);
    const options={rpc,server,path:'/log.lammps',signal:new AbortController().signal};
    const original='Step Temp\n0 305\n10 320\n';
    await fs.writeFile(file,original);
    const first=await readLammpsLog(options);
    const savedStamp=JSON.parse(JSON.stringify(first.stamp));
    const reopen=previous=>readLammpsLog({...options,previous,savedStamp});
    assert.equal((await reopen()).matchesSaved,true);
    await fs.utimes(file,new Date(),new Date(Date.now()+5000));
    assert.equal((await reopen(first)).mode,'reread');
    await fs.appendFile(file,'20 306\n');
    const next=await reopen();
    assert.equal(next.matchesSaved,true);
    assert.equal((await reopen(next)).matchesSaved,true);
    await fs.writeFile(file,original.replace('320','321')+'20 306\n');
    const changed=await reopen(next);
    assert.equal(changed.mode,'replace');
    assert.equal(changed.matchesSaved,false);
    assert.equal((await reopen(changed)).matchesSaved,false);
    await fs.writeFile(file,original.slice(0,-2));
    assert.equal((await reopen()).matchesSaved,false);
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
    assert.ok(JSON.stringify(first.stamp).length<200);
    assert.ok((await readLammpsLog({...options,previous:next,savedStamp:first.stamp})).matchesSaved);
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
test('Every incremental LAMMPS byte preserves section boundaries, UTF-8 warnings and error ownership',async t=>{
    const input=['LAMMPS (demo)','units metal','run 20','Step Temp Press','0 292 1',
        'WARNING on proc 2: 跨块提示','10 295 2','Loop time of 1','run 50','ERROR: cannot start',
        'LAMMPS (demo)','units real','minimize 0 0 100 1000','Step Temp','0 300','2 298','Loop time of 1',
        'Minimization stats:','  Stopping criterion = max iterations','  Energy initial, next-to-last, final =',
        ' -1 -1.03 -1.04','clear','thermo_style custom step time temp','thermo_modify colname 2 Clock',
        'run 100','Step Clock Temp','0 0 310','100 .01 312','ERROR on proc 0: lost atoms',
        'LAMMPS (demo)','---','keywords: [Step, Temp]','data:','  - [2, 320]','  - [3, 330]','...',
        '----- Step 4 ----- CPU = 0.01 (sec) -----','Temp = 340 Press = 1',
        '----- Step 5 ----- CPU = 0.02 (sec) -----','Temp = 343 Press = 1.2','Loop time of 1',''];
    let checked=0;
    for (const newline of ['\n','\r','\r\n']) {
        const bytes=Buffer.from(input.join(newline));
        let size=0,previous;
        const rpc=async (action,{offset,length})=>{
            if (action==='structureStat') return {source:'fixture',size,mtime:size};
            if (action==='structureChunk') return {bytes:bytes.subarray(offset,offset+length)};
            assert.equal(action,'structureClose');
        };
        const signal=new AbortController().signal;
        for (size=1;size<=bytes.length;size++) {
            previous=await readLammpsLog({rpc,path:'/demo',server:'fixture',previous,signal});
            const text=bytes.toString('utf8',0,size);
            assert.equal(previous.text,text);
            assert.deepEqual(previous.report,parseLammpsThermo(text,{sourceName:'demo',incompleteTail:true}));
            checked++;
        }
    }
    t.diagnostic(checked+' incremental snapshots agree with the full parser');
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
test('local reopen compares complete original bytes even at equal size and mtime',async t=>{
    const {dir,rpc,server}=await demo(t);
    const file=path.join(dir,'Cu.vasp');
    const text='Cu FCC\r\n1\r\n3 0 0\r\n0 3 0\r\n0 0 3\r\nCu\r\n1\r\nDirect\r\n0 0 0\r\n';
    // Include a BOM and enough harmless trailing whitespace to span two reads.
    const bytes=Buffer.from('\ufeff'+text+' '.repeat(1024*1024));
    const payload={server,path:'/Cu.vasp'};
    const stamp=new Date(1700000000000);
    await fs.writeFile(file,bytes);await fs.utimes(file,stamp,stamp);
    const regular=await rpc('structureRead',payload);
    assert.equal(regular.localSha256,undefined);
    const first=await rpc('structureRead',{...payload,localReopen:true});
    assert.equal(first.localSha256,createHash('sha256').update(bytes).digest('hex'));
    const {compareLocalInput}=await import('../web/structure/local-reopen.mjs');
    const baseline={...payload,size:first.size,hash:first.localSha256};
    assert.equal(await compareLocalInput(baseline,rpc),'same');
    const other=Buffer.from(bytes.toString().replaceAll('Cu','Ag'));
    await fs.writeFile(file,other);await fs.utimes(file,stamp,stamp);
    const updated=await rpc('structureRead',payload);
    assert.equal(updated.size,first.size);assert.equal(updated.mtime,first.mtime);
    assert.equal(await compareLocalInput(baseline,rpc),'changed');
});
test('failed local structure preview ignores late replies after closing or retrying the file',async()=>{
    const {previewLocalStructure}=await import('../web/structure/local-workspace.mjs');
    for(const fail of [false,true])for(const abort of [false,true]){
        const controller=new AbortController(),calls=[];
        let settle,alive=true;
        const rpc=(action,args,signal)=>{
            calls.push({action,args});
            assert.equal(signal,controller.signal);
            return new Promise((resolve,reject)=>{
                settle=()=>fail?reject(Error('late read')):resolve({text:'incomplete file'});
            });
        };
        const input={server:'local:fixture',path:'/POSCAR',rpc,active:()=>alive,signal:controller.signal,
            container:{get isConnected(){assert.fail('must not inspect the replacement page');}}};
        const result=previewLocalStructure(input);
        if(abort)controller.abort();else alive=false;
        settle();
        await result;
        await previewLocalStructure(input);
        assert.deepEqual(calls,[{action:'localPreview',args:{server:'local:fixture',path:'/POSCAR',position:'start',offset:0}}]);
    }
});
test('a current preview read failure remains visible to its caller, without a remote fallback',async()=>{
    const {previewLocalStructure}=await import('../web/structure/local-workspace.mjs');
    let calls=0;
    const input={server:'local:fixture',path:'/POSCAR',active:()=>true,signal:new AbortController().signal,
        rpc:async action=>{calls++;assert.equal(action,'localPreview');throw Error('unavailable');}};
    await assert.rejects(previewLocalStructure(input),/unavailable/);
    await previewLocalStructure({...input,server:'remote'});
    assert.equal(calls,1);
});
