// Optional loopback integration; set RDT_TEST_SSH2 to the ssh2 1.17 module directory
// and RDT_TEST_RUNTIME to a built Java runtime (with build/ and lib/).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const require=createRequire(import.meta.url);
const ssh2Path=process.env.RDT_TEST_SSH2, runtime=process.env.RDT_TEST_RUNTIME;
const wait=async predicate=>{
    for (let i=0;i<160;i++) {
        const value=await predicate();
        if (value) return value;
        await delay(50);
    }
    throw new Error('Timed out waiting for loopback fixture');
};
function putString(value) {
    const text=Buffer.from(value);
    const packet=Buffer.alloc(4+text.length);
    packet.writeUInt32BE(text.length);
    text.copy(packet,4);
    return packet;
}
function getPaths(data) {
    const paths=[];
    for(let offset=0;offset<data.length;) {
        const length=data.readUInt32BE(offset);
        paths.push(data.toString('utf8',offset+4,offset+4+length));
        offset+=4+length;
    }
    return paths;
}
async function listen(server) {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    return server.address().port;
}
async function reservePort() {
    const listener=net.createServer();
    const port=await listen(listener);
    await new Promise(resolve=>listener.close(resolve));
    return port;
}

test('SFTP writes keep existing files intact until a complete upload or text save is ready',
    {skip:!ssh2Path || !runtime,timeout:165000},async t=>{
    const {Server:SSHServer,utils:{sftp:{STATUS_CODE:S,OPEN_MODE:O}}}=require(ssh2Path);
    const secret=randomUUID(), clients=new Set();
    const directories=new Set(['/','/case']);
    const leaf=(text,mode=0o100640)=>({bytes:Buffer.from(text),mode});
    const files=new Map([
        ['/case/cancel.dat',leaf('original')],
        ['/case/blocked.dat',leaf('previous')],
        ['/case/download.dat',leaf(Buffer.alloc(512*1024,0x62))],
        ['/case/log.lammps',leaf('LAMMPS (29 Sep 2021)\nunits metal\nrun 400\nStep Temp PotEng CPU\n0 300 -10 0\n100 310 -12 8\n')],
        ['/case/colon?.txt',leaf('edited before')],
        ['/case/invalid.txt',leaf([0x61,0xff])],
        ['/case/existing.inp',leaf('&GLOBAL\n RUN_TYPE ENERGY\n&END GLOBAL\n')],
        ['/case/last.txt',leaf('editor original')]
    ]);
    let holdWrite, holdRead, rejectWrite=false, compete=false, editDuringStage=false, failReplace=false;
    const streamChecks={reads:[],writes:[],hashes:[]};
    let extensionMode='all', shell, terminalInput='';
    const scheduler={queue:'',history:'',pbs:'',checks:0,submissions:0};
    const ssh=new SSHServer({hostKeys:[generateKeyPairSync('rsa',{modulusLength:2048})
        .privateKey.export({type:'pkcs1',format:'pem'})]},client=>{
        clients.add(client);
        client.on('close',()=>clients.delete(client));
        client.on('error',()=>{});
        client.on('authentication',ctx=>{
            if(ctx.method==='password' && ctx.username==='fixture' && ctx.password===secret) ctx.accept();
            else ctx.reject(['password']);
        });
        client.on('ready',()=>client.on('session',acceptSession=>{
          const session=acceptSession();
          session.on('pty',acceptPty=>acceptPty());
          session.on('shell',acceptShell=>{
            shell=acceptShell();
            const current=shell;
            current.input='';
            current.on('data',chunk=>{terminalInput+=chunk.toString();current.input+=chunk.toString();});
            shell.write('demo prompt\r\n');
          });
          session.on('exec',(acceptExec,_,{command})=>{
            if(command.includes('rdt-transfer-digest')){
                const stream=acceptExec();
                const [,limit,remote]=command.match(/rdt-transfer-digest (\d+) '(.*)'$/);
                streamChecks.hashes.push([remote,Number(limit)]);
                if(streamChecks.noExec){stream.exit(127);stream.end();return;}
                const bytes=files.get(remote)?.bytes;
                if(!bytes){stream.exit(1);stream.end();return;}
                const hash=require('node:crypto').createHash('sha256').update(bytes.subarray(0,Number(limit))).digest('hex');
                stream.write(hash+'  -\n');stream.exit(0);stream.end();return;
            }
            if (command.includes('rdt-digest')) {
              assert.equal(command,'bash -o pipefail -c \'head -c "$1" < "$2" | sha256sum\' rdt-digest 17 \'/case/download.dat\'');
              const digest=require('node:crypto').createHash('sha256').update(files.get('/case/download.dat').bytes.subarray(0,17)).digest('hex');
              const stream=acceptExec();stream.write(digest+'  -\n');stream.exit(0);stream.end();return;
            }
            if(command==="cd -- '/case' && sbatch -- '/case/example.sh'"){
                scheduler.submissions++;
                const stream=acceptExec();stream.write('Submitted batch job 4401\n');stream.exit(0);stream.end();return;
            }
            if (command.startsWith('squeue -h -r -j ') || command.startsWith('sacct -X -n -P -j ') || command.startsWith('qstat -f ')) {
                const stream=acceptExec();scheduler.checks++;
                const text=command.startsWith('qstat')?scheduler.pbs:command.startsWith('squeue')?scheduler.queue:scheduler.history;
                if(text)stream.write(text+'\n');stream.exit(0);stream.end();return;
            }
            if (command.includes('sacct -X')) {
              assert.ok(command.includes('sacct -X -T -n -P'));
              assert.ok(command.includes("-S '2026-12-10' -E '2026-12-12T00:00:00'"));
              const stream=acceptExec();stream.write('1|job|part|COMPLETED|2026-12-10T23:00:00|2026-12-11T01:00:00|02:00:00|1|8|16:00:00\n');
              stream.exit(0);stream.end();return;
            }
            if (command.includes("'cp2k.ssmp' --check -i '/case/existing.inp'")) {
              assert.ok(command.includes("rdt_probe_library 0 basis H 'test-basis' 'my library'"),'literal KIND lookup request');
              const stream=acceptExec();
              stream.write('CP2K version 9.1\nRDT_CP2K_EXIT=0\nRDT_LIB_0=ok\t8\ttest-basis\t1\t/case/my library\n');
              stream.exit(0);stream.end();return;
            }
            if (command==="LC_ALL=C df -Pk '/case/space and '\\''quote'") {
              const stream=acceptExec();
              stream.write('Filesystem 1024-blocks Used Available Capacity Mounted on\nremote volume 8192 2048 6096 25% /case/with space\n');
              stream.exit(0);stream.end();return;
            }
            assert.equal(command,'pwd');
            const stream=acceptExec();stream.write('/fixture-home\n');stream.exit(0);stream.end();
          });
          session.on('sftp',acceptSftp=>{
            const s=acceptSftp(), handles=new Map();
            const protocol=s._protocol, original=protocol.channelData;
            // ssh2 1.17 sends v3 without server extensions. Advertise the two tested
            // operations, and handle their requests below with real SFTP status packets.
            const names=extensionMode==='all' ? ['hardlink@openssh.com','1','posix-rename@openssh.com','1']
                : extensionMode==='posix' ? ['posix-rename@openssh.com','1'] : [];
            const ext=names.map(putString);
            const version=Buffer.concat([Buffer.from([0,0,0,0,2,0,0,0,3]),...ext]);
            version.writeUInt32BE(version.length-4);
            protocol.channelData=function(channel,packet){
                if(channel===s.outgoing.id && packet.length===9 && packet[4]===2) {
                    protocol.channelData=original;
                    return original.call(this,channel,version);
                }
                return original.call(this,channel,packet);
            };
            const stat=(request,name)=>{
                const file=files.get(name);
                if(file || directories.has(name)) s.attrs(request,{mode:file?.mode ?? 0o40700,size:file?.bytes.length ?? 0,atime:1,mtime:1});
                else s.status(request,S.NO_SUCH_FILE);
            };
            s.on('REALPATH',(request,name)=>s.name(request,[{filename:name,longname:name,attrs:{}}]));
            const listings=new Map();
            s.on('OPENDIR',(request,name)=>{
                if(!directories.has(name)) return s.status(request,S.NO_SUCH_FILE);
                const handle=Buffer.from('directory-'+request);
                listings.set(handle.toString(),[...files].flatMap(([file,entry])=>path.posix.dirname(file)===name ?
                    [{filename:path.posix.basename(file),longname:file,attrs:{mode:entry.mode,size:entry.bytes.length,atime:1,mtime:1}}] : []));
                for(const dir of directories)if(dir!==name&&path.posix.dirname(dir)===name)
                    listings.get(handle.toString()).push({filename:path.posix.basename(dir),longname:dir,attrs:{mode:0o40700,size:0,atime:1,mtime:1}});
                s.handle(request,handle);
            });
            s.on('READDIR',(request,handle)=>{
                const rows=listings.get(handle.toString());
                if (!rows?.length) return s.status(request,S.EOF);
                s.name(request,rows.splice(0));
            });
            s.on('STAT',stat); s.on('LSTAT',stat);
            s.on('FSTAT',(request,handle)=>stat(request,handles.get(handle.toString())));
            s.on('MKDIR',(request,name)=>{
                if(directories.has(name)) {s.status(request,S.FAILURE);return;}
                directories.add(name);s.status(request,S.OK);
            });
            s.on('RMDIR',(request,name)=>{
                if([...files.keys()].some(p=>p.startsWith(name+'/'))) {s.status(request,S.FAILURE);return;}
                s.status(request,directories.delete(name)?S.OK:S.NO_SUCH_FILE);
            });
            s.on('OPEN',(request,name,flags)=>{
                if((flags&O.CREAT) && !files.has(name)) files.set(name,leaf(''));
                if(!files.has(name)) {s.status(request,S.NO_SUCH_FILE);return;}
                if(flags&O.TRUNC) files.get(name).bytes=Buffer.alloc(0);
                const handle=Buffer.from(String(request));
                handles.set(handle.toString(),name); s.handle(request,handle);
            });
            s.on('READ',(request,handle,offset,length)=>{
                const bytes=files.get(handles.get(handle.toString())).bytes;
                if(streamChecks.active)streamChecks.reads.push(offset);
                const reply=()=>offset>=bytes.length ? s.status(request,S.EOF) : s.data(request,bytes.subarray(offset,offset+length));
                if(streamChecks.active && streamChecks.readAt!=null && offset>=streamChecks.readAt){
                    streamChecks.replies.push(reply);return;
                }
                if(holdRead && !holdRead.release) holdRead.release=reply;
                else reply();
            });
            s.on('WRITE',(request,handle,offset,bytes)=>{
                const name=handles.get(handle.toString()), row=files.get(name);
                if(rejectWrite){s.status(request,S.FAILURE,'fixture write failed');return;}
                if(streamChecks.active)streamChecks.writes.push(offset);
                const length=Math.max(offset+bytes.length,row.bytes.length);
                const next=streamChecks.active && length<=streamChecks.total?
                    (row.storage??=Buffer.alloc(streamChecks.total)).subarray(0,length):Buffer.alloc(length);
                if(row.bytes.buffer!==next.buffer)row.bytes.copy(next);bytes.copy(next,offset);row.bytes=next;
                if(editDuringStage && name.includes('/.rdt-write-')) {
                    editDuringStage=false; files.set('/case/last.txt',leaf('another writer'));
                }
                if(streamChecks.active && streamChecks.writeAt!=null && offset>=streamChecks.writeAt){
                    streamChecks.replies.push(()=>s.status(request,S.OK));return;
                }
                if(holdWrite && !holdWrite.entered) {
                    holdWrite.entered=true;
                    holdWrite.release=()=>s.status(request,S.OK);
                } else s.status(request,S.OK);
            });
            s.on('CLOSE',(request,handle)=>{
                listings.delete(handle.toString());
                handles.delete(handle.toString());s.status(request,S.OK);
            });
            s.on('SETSTAT',(request,name,attrs)=>{
                // Directories in this fixture always have owner-only access.
                if(directories.has(name) && (attrs.mode & 0o777)===0o700) return s.status(request,S.OK);
                if(!files.has(name)){s.status(request,S.NO_SUCH_FILE);return;}
                if(attrs.mode!==undefined) files.get(name).mode=0o100000|(attrs.mode&0o777);
                s.status(request,S.OK);
            });
            s.on('REMOVE',(request,name)=>s.status(request,files.delete(name)?S.OK:S.NO_SUCH_FILE));
            s.on('RENAME',(request,source,destination)=>{
                if(!files.has(source) || files.has(destination)){s.status(request,S.FAILURE);return;}
                files.set(destination,files.get(source));files.delete(source);s.status(request,S.OK);
            });
            s.on('EXTENDED',(request,operation,data)=>{
                const [source,destination]=getPaths(data);
                if(!files.has(source)) {s.status(request,S.NO_SUCH_FILE);return;}
                if(operation==='hardlink@openssh.com') {
                    if(compete && destination==='/case/race.dat') {
                        compete=false; files.set(destination,leaf('competitor'));
                    }
                    if(files.has(destination)){s.status(request,S.FAILURE);return;}
                    files.set(destination,files.get(source));s.status(request,S.OK);
                } else if(operation==='posix-rename@openssh.com' && !failReplace) {
                    files.set(destination,files.get(source));files.delete(source);s.status(request,S.OK);
                } else s.status(request,S.FAILURE);
            });
          });
        }));
    });
    const tmpBase=await fs.realpath(os.tmpdir());
    const temp=await fs.mkdtemp(path.join(tmpBase,'rdt-sftp-fixture-'));
    let java;
    const stopJava=async()=>{
        if(java && java.exitCode===null && java.signalCode===null) {
            const exited=once(java,'exit');
            if(process.platform==='win32') {
                // The Windows JDK shim launches a child JVM.
                // Prefer the child we own when the executable is a JVM (not a JDK shim).
                const pid=await fetch(origin+'/health',{signal:AbortSignal.timeout(900)})
                    .then(r=>r.json()).then(r=>r.pid).catch(()=>undefined);
                if(pid===java.pid)java.kill();
                else {
                    const kill=spawn('taskkill.exe',['/PID',String(java.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});
                    const [code]=await once(kill,'exit');
                    if(code && java.exitCode===null)java.kill();
                }
            } else java.kill();
            await exited;
        }
    };
    t.after(async()=>{
        await stopJava();
        for(const client of clients) client.end();
        await new Promise(resolve=>ssh.close(resolve));
        if(path.dirname(temp)===tmpBase && path.basename(temp).startsWith('rdt-sftp-fixture-'))
            await fs.rm(temp,{recursive:true,force:true,maxRetries:3});
    });
    const sshPort=await listen(ssh), rpcPort=await reservePort();
    const server={id:'sftp-fixture',name:'fixture',host:'127.0.0.1',port:sshPort,user:'fixture',mode:'password'};
    await fs.mkdir(path.join(temp,'data'));
    await fs.writeFile(path.join(temp,'VERSION'),'91.2.3\r\n');
    await fs.writeFile(path.join(temp,'data','hpc-db.json'),JSON.stringify({servers:[server,{...server,id:'second'}]}));
    const boot=async()=>{
    java=spawn('java',['-Drdt.home='+temp,'-cp',['build','lib/jsch.jar','lib/bcprov.jar']
        .map(name=>name==='build' && process.env.RDT_TEST_BUILD || path.join(runtime,name)).join(path.delimiter),'cn.hpc.term.Main','--port',String(rpcPort)],
    {stdio:'ignore',windowsHide:true});
    await wait(()=>fetch(origin+'/health').then(r=>r.ok).catch(()=>false));
    };
    const origin='http://127.0.0.1:'+rpcPort;
    await boot();
    let seq=0;
    const rpc=async (action,args={})=>{
        const response=await fetch(origin+'/rpc',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({id:String(++seq),action,json:JSON.stringify({server:server.id,...args})})});
        return response.json();
    };
    const job={id:'17012',scheduler:'slurm',name:'fixture job'};
    assert.equal((await rpc('state')).value.appVersion,'91.2.3');
    assert.equal((await rpc('watchJob',{...job,watch:true})).value.watched.length,1);
    assert.equal((await rpc('watchJob',{...job,watch:true,name:'stale name'})).value.watched[0].name,job.name);
    assert.deepEqual((await rpc('unwatchJob',job)).value.watched,[]);
    assert.deepEqual((await rpc('unwatchJob',job)).value.watched,[]);
    assert.ok((await rpc('setPassword',{password:secret})).value);
    assert.deepEqual((await rpc('fileSystemCapacity',{path:"/case/space and 'quote"})).value,{used:2097152,total:8388608});
    assert.match((await rpc('fileSystemCapacity',{path:'relative'})).error,/绝对目录/);
    assert.match((await rpc('jobUsage',{scheduler:'slurm',start:'2026-12-10',end:'2026-12-12T00:00:00'})).value.text,/16:00:00/);
    // Reject unrelated accounting entries, never infer success from a missing row, deliver transitions once.
    await rpc('jobNotifications',{enabled:true});
    scheduler.queue='17012|RUNNING';
    await rpc('watchJob',{...job,watch:true});
    let poll=(await rpc('pollWatches')).value;
    assert.equal(poll.watched[0].state,'RUNNING');assert.deepEqual(poll.alerts,[]);
    scheduler.queue='';scheduler.history='17012_1|COMPLETED|0:0|yesterday|today';
    assert.equal((await rpc('pollWatches')).value.watched[0].state,'RUNNING');
    const checks=scheduler.checks;
    assert.deepEqual((await rpc('pollWatches',{background:true})).value.alerts,[]);
    assert.equal(scheduler.checks,checks);
    await rpc('backgroundJobs',{enabled:true});
    scheduler.history='17012|TIMEOUT|0:9|2026-03-11T08:00:00|2026-03-11T09:00:00';
    assert.deepEqual((await rpc('pollWatches',{background:true})).value.alerts,[{id:job.id,scheduler:'slurm',outcome:'timeout'}]);
    assert.deepEqual((await rpc('pollWatches')).value.alerts,[]);
    await rpc('unwatchJob',job);
    for(const [state,code,want] of [['COMPLETED','0:0','completed'],['COMPLETED','2:0','failed'],['FAILED','1:0','failed'],
            ['CANCELLED by 17','0:15','cancelled'],['OUT_OF_MEMORY','0:9','memory'],['NODE_FAIL','0:9','stopped']]){
        scheduler.history='17012|'+state+'|'+code+'|start|end';
        assert.equal((await rpc('jobObservation',job)).value.outcome,want);
    }
    const pbsWatch={id:'585.demo',scheduler:'pbs'};
    for(const [state,extra,want] of [['R','',''],['F','','ended'],['F','Exit_status = 0','completed'],['C','Exit_status = 2','failed'],
            ['F','Exit_status = -4\n comment = job walltime limit exceeded','timeout']]){
        scheduler.pbs='Job Id: 585.demo\n    job_state = '+state+'\n    '+extra;
        assert.equal((await rpc('jobObservation',pbsWatch)).value.outcome,want);
    }
    await rpc('watchJob',{...pbsWatch,watch:true,observedState:'R'});
    await rpc('jobNotifications',{enabled:false});
    assert.deepEqual((await rpc('pollWatches')).value.alerts,[]);
    await rpc('unwatchJob',pbsWatch);await rpc('backgroundJobs',{enabled:false});
    console.log('PASS watched job transitions, terminal exit checks, absent records, foreground and hidden-window deduplication');
    const recentBefore=(await rpc('state')).value.recent;
    assert.deepEqual(recentBefore,[]);
    const position={path:'/case/download.dat',offset:8192,scroll:12};
    await rpc('position',position);
    assert.deepEqual((await rpc('getPosition',position)).value,{offset:8192,scroll:12});
    const {calculationSource,outputCandidates}=await import('../web/structure/calculation-source.mjs');
    const {summarizeCalculation,estimateProgress}=await import('../web/structure/calculation-summary.mjs');
    const reader=calculationSource({server:server.id,join:path.posix.join,
        rpc:async(action,args)=>{
            const response=await rpc(action,args);
            if (response.error) throw Error(response.error);
            return response.value;
        },structureWorker:({read})=>({stop(){},async request(action,{engine,size}){
            assert.equal(action,'summarize');
            return {runs:await summarizeCalculation(engine,{size,read:async(pos,length)=>new Uint8Array(await read(pos,length))})};
        }})});
    const signal=new AbortController().signal;
    const listing=await reader.list('/case',signal);
    assert.deepEqual(outputCandidates(listing.entries).map(e=>e.name),['log.lammps']);
    const [calc]=await reader.read({folder:'/case',name:'log.lammps'},signal);
    reader.stop();
    assert.equal(calc.metrics.energy.value,-12);assert.equal(estimateProgress(calc).eta,24);
    assert.deepEqual((await rpc('state')).value.recent,recentBefore);
    const snap=(await rpc('structureStat',{path:'/case/download.dat'})).value;
    assert.ok((await rpc('state')).value.recent.some(item=>item.path==='/case/download.dat'));
    await reader.list('/case',signal);
    await reader.read({folder:'/case',name:'log.lammps'},signal);
    reader.stop();
    assert.deepEqual((await rpc('state')).value.recent.map(item=>item.path),['/case/download.dat']);
    const check={...snap,path:'/case/download.dat',length:17};
    assert.equal((await rpc('structureDigest',check)).value.hash,require('node:crypto').createHash('sha256').update(Buffer.alloc(17,0x62)).digest('hex'));
    assert.match((await rpc('structureDigest',{...check,path:'/case/existing.inp'})).error,/不匹配/);
    assert.match((await rpc('structureDigest',{...check,length:snap.size+1})).error,/无效/);
    await rpc('structureClose',snap);
    const libraryLookup={directory:'/case',existingInput:'/case/existing.inp',executable:'cp2k.ssmp',
      libraryChecks:[{type:'basis',element:'H',name:'test-basis',files:['my library']}]};
    assert.match((await rpc('cp2kCheck',libraryLookup)).value.text,/^RDT_LIB_0=ok\t8\ttest-basis\t1\t\/case\/my library$/m);
    libraryLookup.libraryChecks[0].files=['invalid\npath'];
    assert.match((await rpc('cp2kCheck',libraryLookup)).error,/KIND 库文件路径/);
    const upload=(name,policy,text)=>rpc('uploadData',{path:'/case',policy,
        files:[{name,data:Buffer.from(text).toString('base64')}]});
    const get=name=>files.get('/case/'+name)?.bytes.toString();
    const clean=()=>assert.ok(![...directories,...files.keys()].some(name=>name.includes('/.rdt-write-')));
    // Two independently owned SFTP channels, including a destination modified after the preview.
    directories.add('/left');directories.add('/right');directories.add('/left/sub');directories.add('/left/empty');
    files.set('/left/sub/file.dat',leaf('science'));files.set('/right/both',leaf('before'));
    files.set('/left/both',leaf('source'));files.set('/left/same',leaf('same'));files.set('/right/same',leaf('same'));
    files.set('/left/back',leaf('old'));files.set('/right/back',leaf('new'));
    // Wildcards are legitimate Unix names. The other sibling must remain untouched.
    directories.add('/left/run?');directories.add('/right/run1');
    files.set('/left/run?/model*.dat',leaf('literal'));files.set('/right/run1/model1.dat',leaf('sibling'));
    const sync=async(action,args={})=>{
        const r=await rpc('sync'+action,{operation:randomUUID(),...args});assert.equal(r.error,undefined,action+' '+r.error);return r.value;
    };
    const left=(await sync('Open',{path:'/left'})).id,right=(await sync('Open',{path:'/right'})).id;
    const ls=async root=>Object.fromEntries((await sync('List',{root,recursive:true})).entries.map(e=>[e.path,e]));
    const one=await ls(left),two=await ls(right);
    assert.equal(one['sub/file.dat'].size,7);
    const instruction=(path,way='right')=>({path,way,left:one[path],right:two[path]});
    const snapshot=(...steps)=>sync('Preview',{left,right,steps});
    const dig=await sync('Digest',{left,right,steps:[instruction('same'),instruction('both')]});
    assert.deepEqual(dig.items.map(m=>m.action),['same','replace']);
    assert.equal((await sync('Text',{root:left,path:'sub/file.dat'})).text,'science');
    assert.ok((await rpc('syncText',{operation:randomUUID(),root:left,path:'../case/last.txt'})).error);
    let proposed=await snapshot(instruction('both'));
    files.set('/right/both',leaf('mutate'));
    let applied=await sync('Apply',{plan:proposed.plan});
    assert.equal(applied.completed.length,0);assert.match(applied.reason,/已变化/);
    assert.equal(files.get('/right/both').bytes.toString(),'mutate');
    assert.ok((await rpc('syncApply',{operation:randomUUID(),plan:proposed.plan})).error);
    files.set('/right/both',leaf('before'));
    proposed=await snapshot(instruction('both'));
    holdWrite={};
    const stopId=randomUUID(),stopping=sync('Apply',{plan:proposed.plan,operation:stopId});
    await wait(()=>holdWrite.entered);
    assert.equal((await sync('Progress',{operation:stopId})).path,'both');
    await sync('Cancel',{operation:stopId});holdWrite.release();
    assert.ok((await stopping).cancelled);holdWrite=undefined;
    clean();assert.equal(files.get('/right/both').bytes.toString(),'before');
    const batch=await snapshot(instruction('empty'),instruction('sub'),instruction('sub/file.dat'),instruction('both'),instruction('same'),instruction('back','left'));
    const done=await sync('Apply',{plan:batch.plan});
    assert.equal(done.completed.length,5,JSON.stringify(done));clean();
    assert.equal(files.get('/right/sub/file.dat').bytes.toString(),'science');
    assert.equal(files.get('/right/both').bytes.toString(),'source');assert.equal(files.get('/left/back').bytes.toString(),'new');
    assert.ok(directories.has('/right/empty'));
    const quoted=await snapshot(instruction('run?'),instruction('run?/model*.dat'));
    const published=await sync('Apply',{plan:quoted.plan});
    assert.equal(published.completed.length,2,JSON.stringify(published));
    assert.equal(files.get('/right/run?/model*.dat')?.bytes.toString(),'literal');
    assert.equal(files.get('/right/run1/model1.dat')?.bytes.toString(),'sibling');
    assert.ok(![...directories].some(key=>key.includes('\\')));clean();
    await sync('Close',{root:left});await sync('Close',{root:right});
    // The test class lives in a separate output directory, never in the release runtime.
    if(process.env.RDT_TEST_SYNC){
        const home=path.join(temp,'mixed-home');
        await fs.mkdir(path.join(home,'data'),{recursive:true});
        await fs.writeFile(path.join(home,'data','hpc-db.json'),JSON.stringify({servers:[server]}));
        const cp=[process.env.RDT_TEST_SYNC,process.env.RDT_TEST_BUILD||path.join(runtime,'build'),path.join(runtime,'lib','*')];
        const child=spawn('java',['-cp',cp.join(path.delimiter),'cn.hpc.term.DirectorySyncTest',home],
            {windowsHide:true,stdio:['pipe','ignore','pipe'],timeout:30000});
        let diagnostics='';
        child.stderr.on('data',chunk=>diagnostics+=chunk);
        child.stdin.end(secret+'\n');
        assert.equal((await once(child,'exit'))[0],0,diagnostics);
        assert.equal(files.get('/left/new.txt').bytes.toString(),'upload\r\n');
        assert.equal(files.get('/left/empty.dat').bytes.length,0);
        clean();
        console.log('PASS mixed local and SFTP upload, replacement, nested download and empty objects');
    }
    for(const key of [...files.keys()])if(/^\/(left|right)\//.test(key))files.delete(key);
    for(const key of [...directories])if(/^\/(left|right)(\/|$)/.test(key))directories.delete(key);
    streamChecks.hashes.length=0;
    console.log('PASS directory previews, same-size conflicts, in-flight cancellation, empty folders, SHA-256 and both directions');
    holdWrite={};
    const pending=upload('cancel.dat','overwrite',Buffer.alloc(640*1024,0x78));
    let beforeCancel;
    try {
        await wait(()=>holdWrite.entered);
        beforeCancel=get('cancel.dat');
        const live=(await rpc('transferSnapshot')).value.live;
        assert.equal(live.length,1);
        assert.ok((await rpc('cancelUpload',{id:live[0].id})).value);
    } finally {holdWrite.release?.();}
    assert.match((await pending).error,/取消/);
    holdWrite=undefined;
    assert.ok(beforeCancel==='original','destination content must remain visible until commit');
    assert.equal(get('cancel.dat'),'original');clean();
    assert.equal((await rpc('transferHistorySnapshot')).value.uploadHistory.length,0);

    rejectWrite=true;
    assert.ok((await upload('blocked.dat','overwrite','rejected')).error);
    assert.ok((await upload('absent.dat','rename','rejected')).error);
    rejectWrite=false;
    assert.equal(get('blocked.dat'),'previous');
    assert.equal(get('absent.dat'),undefined);clean();

    assert.equal((await upload('cancel.dat','overwrite','finished')).value.done,1);
    assert.equal(get('cancel.dat'),'finished');clean();
    compete=true;
    assert.equal((await upload('race.dat','rename','wanted')).value.done,1);
    assert.equal(get('race.dat'),'competitor');
    assert.equal(get('race.dat (1)'),'wanted');clean();
    assert.equal((await upload('race.dat','skip','skip')).value.done,0);
    assert.equal(get('race.dat'),'competitor');

    extensionMode='basic';
    assert.equal((await upload('basic.dat','rename','standard rename')).value.done,1);
    assert.equal(get('basic.dat'),'standard rename');
    assert.ok((await upload('basic.dat','overwrite','rejected by standard rename')).error);
    assert.equal(get('basic.dat'),'standard rename');clean();
    extensionMode='posix';
    assert.match((await upload('unsupported.dat','rename','do not overwrite')).error,/安全创建/);
    assert.equal(get('unsupported.dat'),undefined);clean();
    extensionMode='all';

    // Exercise the Java probe and staged write over loopback, including a racing writer.
    {
        const source='/case/source.xyz',name='export.xyz',format='extxyz';
        const first='1\nA\nSi 1 2 3\n',second='1\nB\nSi 3 2 1\n';
        files.set(source,leaf(first));
        const probe=(target=name,kind=format)=>rpc('structureExportProbe',{source,name:target,format:kind});
        const put=(target,opts={})=>rpc('structureExport',{source,format,name:target,text:second,...opts});
        const fresh=await probe();assert.equal(fresh.value?.exists,false,fresh.error);
        assert.equal((await put(name)).value.replaced,false);
        const before=(await probe()).value;
        assert.equal(before.canReplace,true);assert.equal(before.sameSource,false);
        assert.ok((await put(name)).error);
        assert.equal((await probe(name,'poscar')).value.canReplace,false);
        files.set('/case/'+name,leaf(first));
        assert.ok((await put(name,{replaceConfirmed:true,expected:before.expected})).error);
        assert.equal(get(name),first);clean();
        const confirmed={replaceConfirmed:true,expected:(await probe()).value.expected};
        const saved=await put(name,confirmed);
        assert.equal(saved.value?.replaced,true,saved.error);
        assert.equal(get(name),second);assert.equal(files.get('/case/'+name).mode,0o100640);
        const self=(await probe('source.xyz')).value;
        assert.equal(self.sameSource,true);assert.equal(self.canReplace,true);
        const consent={replaceConfirmed:true,expected:self.expected};
        assert.ok((await put('source.xyz',consent)).error);assert.equal(get('source.xyz'),first);
        assert.equal((await put('source.xyz',{...consent,sourceConfirmed:true})).value.replaced,true);
        assert.equal(get('source.xyz'),second);clean();
        files.delete(source);files.delete('/case/'+name);
        console.log('PASS structure export, competing edits, format checks, mode preservation and explicit source confirmation');
    }

    const read=name=>rpc('editorRead',{path:'/case/'+name});
    files.set('/case/example.sh',leaf('#!/bin/bash\n# sample-only\n'));
    const flowTask={flow:true,scheduler:'slurm',path:'/case/example.sh',directory:'/case',hash:(await read('example.sh')).value.hash};
    assert.match((await rpc('submitJob',{...flowTask,directory:'/other'})).error,/脚本/);
    assert.match((await rpc('submitJob',{...flowTask,hash:'invalid'})).error,/变化/);
    assert.equal(scheduler.submissions,0);
    assert.match((await rpc('submitJob',flowTask)).value.text,/Submitted batch job 4401/);
    assert.equal(scheduler.submissions,1);files.delete('/case/example.sh');
    const save=(name,text,hash)=>rpc('editorSave',{path:'/case/'+name,text,hash});
    assert.match((await read('invalid.txt')).error,/UTF-8/);
    const literal=await read('colon?.txt');
    assert.equal(literal.value?.text,'edited before',literal.error);
    assert.match((await save('colon?.txt','a'.repeat(524289),literal.value.hash)).error,/512 KB/);
    assert.ok((await save('colon?.txt','修改 🧪',literal.value.hash)).value);
    assert.equal(get('colon?.txt'),'修改 🧪');
    assert.equal(files.get('/case/colon?.txt').mode,0o100640);clean();

    const rename=(from,to)=>rpc('fileOperation',{op:'rename',path:'/case/'+from,target:'/case/'+to});
    const existingTarget=get('cancel.dat');
    assert.match((await rename('colon?.txt','cancel.dat')).error,/同名文件或目录/);
    assert.equal(get('cancel.dat'),existingTarget);
    assert.equal(get('colon?.txt'),'修改 🧪');
    assert.match((await rename('colon?.txt','nested/new.txt')).error,/有效/);
    const renamed='新名字 *?.txt';
    assert.ok((await rename('colon?.txt',renamed)).value);
    assert.equal(get(renamed),'修改 🧪');
    assert.equal(get('colon?.txt'),undefined);

    const originalText=await read('last.txt');
    editDuringStage=true;
    assert.match((await save('last.txt','late editor',originalText.value.hash)).error,/其他人修改/);
    assert.equal(get('last.txt'),'another writer');clean();
    failReplace=true;
    assert.ok((await save('last.txt','replace rejected',(await read('last.txt')).value.hash)).error);
    assert.equal(get('last.txt'),'another writer');clean();

    const target=path.join(temp,'already-downloaded.dat');
    await fs.writeFile(target,'old local download');
    holdRead={};
    const queued=(await rpc('download',{path:'/case/download.dat',target})).value;
    assert.match(queued.id,/^download-[0-9a-z]+-\d+$/,'transfer ID includes a process-wide session component');
    try {
        await wait(()=>holdRead.release);
        assert.equal(await fs.readFile(target,'utf8'),'old local download');
        assert.ok((await rpc('cancelDownload',{id:queued.id})).value);
    } finally {holdRead.release?.();}
    await wait(async()=>!(await rpc('transferSnapshot')).value.live.some(item=>item.id===queued.id) &&
        !(await fs.readdir(temp)).some(name=>name.startsWith('.rdt-download-')));
    assert.equal(await fs.readFile(target,'utf8'),'old local download');
    assert.equal((await rpc('transferHistorySnapshot')).value.downloadHistory.length,0);

    const custom=path.join(temp,'custom-downloads');
    assert.ok((await rpc('setDownloadDir',{dir:custom})).value);
    const conflict=await rpc('batchDownload',{paths:['/case/download.dat','/other/download.dat']});
    assert.match(conflict.error,/同一文件名/);
    assert.equal((await rpc('transferSnapshot')).value.live.length,0);
    assert.equal((await rpc('batchDownload',{paths:['/case/download.dat']})).value.done,1);
    await wait(async()=>fs.stat(path.join(custom,'download.dat')).then(()=>true,()=>false));
    assert.equal((await fs.stat(path.join(custom,'download.dat'))).size,512*1024);
    // Two concurrent downloads to an existing local file must both survive.
    const original=path.join(custom,'download.dat');
    await fs.writeFile(original,'keep this copy');
    await Promise.all([rpc('download',{path:'/case/download.dat'}),rpc('batchDownload',{paths:['/case/download.dat']})]);
    await wait(async()=>!(await rpc('transferSnapshot')).value.live.length);
    assert.equal(await fs.readFile(original,'utf8'),'keep this copy');
    const records=(await rpc('transferHistorySnapshot')).value.downloadHistory;
    for (const name of ['download (1).dat','download (2).dat']) {
        const local=path.join(custom,name);
        assert.equal((await fs.stat(local)).size,512*1024);
        assert.ok(records.some(r=>r.path===local && r.name===name));
    }
    assert.match((await rpc('download',{path:'/case/colon?.txt'})).error,/另存为/);
    assert.match((await rpc('batchDownload',{paths:['/case/..\\escape']})).error,/无效/);
    assert.ok((await rpc('download',{path:'/case/download.dat',target:original,replaceConfirmed:true})).value.background);
    await wait(async()=>!(await rpc('transferSnapshot')).value.live.length);
    assert.equal((await fs.stat(original)).size,512*1024);
    assert.ok(!(await fs.readdir(custom)).some(name=>name.startsWith('.rdt-download-')));

    assert.match((await rpc('ptyOpen',{directory:'/'})).value.data,/demo prompt/);
    await wait(()=>terminalInput.includes("cd -- '/'"));
    assert.equal((await rpc('ptyCwd')).value.reported,false);
    assert.equal((await rpc('ptySetCwd',{cwd:'/case'})).value.cwd,'/case');
    assert.equal((await rpc('ptySetCwd',{server:'wrong',cwd:'/other'})).value.cwd,'/case');
    assert.equal((await rpc('ptySetCwd',{cwd:''})).value.cwd,'');
    const multibyte=Buffer.from('汉🧪');
    shell.write(Buffer.concat([Buffer.from('start '),multibyte.subarray(0,1)]));
    assert.equal(await wait(async()=> (await rpc('ptyRead')).value?.data),'start ');
    shell.write(Buffer.concat([multibyte.subarray(1),Buffer.from('\u001b]')]));
    assert.equal(await wait(async()=> (await rpc('ptyRead')).value?.data),'汉🧪\u001b]');
    shell.write('7;file://localhost/case/a+b%20c\u001b');
    await wait(async()=> (await rpc('ptyRead')).value?.data);
    shell.write('\\');
    await wait(async()=> (await rpc('ptyRead')).value?.data);
    assert.equal((await rpc('ptyCwd')).value.cwd,'/case/a+b c');
    assert.equal((await rpc('ptyCwd')).value.reported,true);
    assert.equal((await rpc('ptySetCwd',{cwd:'/wrong'})).value.cwd,'/case/a+b c');
    assert.equal((await rpc('ptySetCwd',{cwd:''})).value.cwd,'/case/a+b c');
    await rpc('ptyClose');
    // Named sessions must not share the file browser's SSH lifetime or a shell.
    const a={terminalId:'tab_a'},b={terminalId:'tab_b'},c={terminalId:'tab_c',server:'second'};
    assert.match((await rpc('ptyOpen',{terminalId:'../invalid'})).error,/标签/);
    assert.match((await rpc('ptyOpen',{...a,directory:'/case'})).value.data,/demo prompt/);
    const first=shell;
    assert.match((await rpc('ptyOpen',a)).error,/已连接/);
    assert.match((await rpc('ptyOpen',{...b,directory:'/'})).value.data,/demo prompt/);
    const second=shell;
    await rpc('setPassword',{server:'second',password:secret});
    assert.match((await rpc('ptyOpen',c)).value.data,/demo prompt/);
    const other=shell;
    await Promise.all([[a,'one'],[b,'two'],[c,'three']].map(async([tab,data])=>{
        assert.ok((await rpc('ptyInput',{...tab,data})).value);
    }));
    await wait(()=>first.input.endsWith('one') && second.input.endsWith('two') && other.input==='three');
    assert.equal(first.input,"cd -- '/case'\none");
    assert.equal(second.input,"cd -- '/'\ntwo");
    first.write('only-first\r\n');second.write('only-second\r\n');
    assert.equal(await wait(async()=> (await rpc('ptyRead',a)).value?.data),'only-first\r\n');
    assert.equal(await wait(async()=> (await rpc('ptyRead',b)).value?.data),'only-second\r\n');
    assert.doesNotMatch((await rpc('ptyTail',a)).value.data,/only-second/);
    assert.match((await rpc('ptyInput',{...b,server:'second',data:'wrong'})).error,/不匹配/);
    await rpc('ptySetCwd',{...b,cwd:'/case/b'});
    assert.equal((await rpc('ptyCwd',a)).value.cwd,'/case');
    assert.equal((await rpc('ptyCwd',b)).value.cwd,'/case/b');
    await rpc('ptyClose',a);
    assert.equal((await rpc('ptyRead',a)).value.alive,false);
    assert.match((await rpc('ptyInput',{...a,data:'stale'})).error,/已关闭/);
    assert.equal((await rpc('ptyRead',b)).value.alive,true);
    await rpc('deleteServer',{id:'second'});
    assert.equal((await rpc('ptyRead',c)).value.alive,false);
    assert.equal((await rpc('ptyRead',b)).value.alive,true);
    await rpc('disconnect');
    assert.equal((await rpc('ptyRead',b)).value.alive,false);
    assert.ok((await rpc('fileSystemCapacity',{path:"/case/space and 'quote"})).value);
    const {testResume}=await import('./transfers-loopback.mjs');
    await testResume({temp,rpc,wait,server,files,leaf,clients,directories,streamChecks,reboot:async()=>{
        await stopJava();await boot();
        assert.ok((await rpc('setPassword',{password:secret})).value);
    }});
});
