'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const {COPYFILE_EXCL} = require('node:fs').constants;
const {validBatchName} = require('./structure-batch.js');

const LIMIT = 64 * 1024 * 1024;
const MAGIC = Buffer.from('MHP1');
const pending = new Set();
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const identity = file => process.platform==='win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
const sameNode = (a,b) => a.dev===b.dev && a.ino===b.ino;
const unchanged = (a,b) => sameNode(a,b) && ['size','mode','mtimeNs','ctimeNs','birthtimeNs','nlink'].every(k=>a[k]===b[k]);
const privateMode = stat => process.platform==='win32' || (stat.uid===BigInt(process.getuid()) && !(stat.mode & 0o077n));
const statOf = (fs,file) => fs.lstat(file,{bigint:true});
const canonical = async (fs,file) => path.relative(file,await fs.realpath(file))==='';
const validTarget = name => validBatchName(name) && (/^(?:POSCAR|CONTCAR)(?:[._-].+)?$/i.test(name) ||
    /\.(?:vasp|poscar|contcar|xyz|extxyz|pdb|ent|cif|data)$/i.test(name));

// A record belongs only to the exact output file, not just another file with its name.
// A rename preserves this identity but can change ctime. Drift checks also compare ctime.
function version({stat,digest}) {
    return hash([stat.dev,stat.ino,stat.size,stat.mtimeNs,digest].join(':'));
}

async function readExact(fs,file,expected,limit,managed=false) {
    const check = stat => {
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1n || !unchanged(expected,stat) ||
            stat.size>BigInt(limit) || (managed && !privateMode(stat))) throw Error('Unsafe or modified file');
    };
    check(await statOf(fs,file));
    if (!await canonical(fs,file)) throw Error('Unexpected alias');
    const handle = await fs.open(file,'r');
    try {
        check(await handle.stat({bigint:true}));
        const bytes = Buffer.allocUnsafe(Number(expected.size));
        for (let i=0;i<bytes.length;) {
            const {bytesRead} = await handle.read(bytes,i,Math.min(bytes.length-i,1024*1024),i);
            if (!bytesRead) throw Error('Short read');
            i+=bytesRead;
        }
        check(await handle.stat({bigint:true}));
        check(await statOf(fs,file));
        return {bytes,stat:expected,digest:hash(bytes)};
    } finally {await handle.close();}
}

// The profile stores no plaintext structure or path. The OS protects only a fresh
// random AES key; even a 64 MiB structure never passes through the string API.
function seal(storage,bytes,aad) {
    const key=crypto.randomBytes(32), iv=crypto.randomBytes(12);
    try {
        const wrapped=storage.encryptString(key.toString('hex'));
        if (!Buffer.isBuffer(wrapped) || !wrapped.length || wrapped.length>65535) throw Error('Cannot protect key');
        const length=Buffer.alloc(2);
        length.writeUInt16BE(wrapped.length);
        const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
        cipher.setAAD(aad);
        const body=cipher.update(bytes);
        cipher.final();
        return Buffer.concat([MAGIC,length,wrapped,iv,cipher.getAuthTag(),body]);
    } finally {key.fill(0);}
}
function unseal(storage,bytes,aad) {
    if (!bytes.subarray(0,4).equals(MAGIC)) throw Error('Invalid backup');
    const end=6+bytes.readUInt16BE(4);
    if (end===6 || bytes.length<end+28 || bytes.length>end+28+LIMIT) throw Error('Invalid record length');
    const key=Buffer.from(storage.decryptString(bytes.subarray(6,end)),'hex');
    try {
        const cipher=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(end,end+12));
        cipher.setAAD(aad);
        cipher.setAuthTag(bytes.subarray(end+12,end+28));
        const result=cipher.update(bytes.subarray(end+28));
        cipher.final();
        return result;
    } finally {key.fill(0);}
}

async function storeFor(fs,profile,slot,create) {
    const root=path.join(profile,'structure-recovery-v1'),dir=path.join(root,slot);
    const expected=[];
    for (const folder of [profile,root,dir]) {
        if (create && folder!==profile) {
            try {await fs.mkdir(folder,{mode:0o700});}
            catch(e){if(e.code!=='EEXIST') throw e;}
        }
        const stat=await statOf(fs,folder);
        if (!stat.isDirectory() || stat.isSymbolicLink() || (folder!==profile && !privateMode(stat)) ||
            !await canonical(fs,folder)) throw Error('Unsafe recovery folder');
        expected.push([folder,stat]);
    }
    async function verify() {
        for (const [folder,expectedStat] of expected) {
            const actual=await statOf(fs,folder);
            if (!actual.isDirectory() || actual.isSymbolicLink() || !sameNode(actual,expectedStat) ||
                (folder!==profile && !privateMode(actual))) throw Error('Recovery folder changed');
        }
    }
    const file = id=>path.join(dir,id+'.mhp');
    const aad = id=>Buffer.from('MatHPC:structure:v1:'+slot+':'+id);
    async function load(id,storage) {
        await verify();
        const record=await readExact(fs,file(id),await statOf(fs,file(id)),LIMIT+65569,true);
        return {...record,bytes:unseal(storage,record.bytes,aad(id))};
    }
    async function discard(id,stat,exact=false) {
        await verify();
        const present=await statOf(fs,file(id));
        if (present.isFile() && present.nlink===1n && sameNode(stat,present) &&
            (!exact || unchanged(stat,present))) await fs.unlink(file(id));
    }
    async function write(id,storage,original) {
        const bytes=seal(storage,original.bytes,aad(id));
        await verify();
        let stat;
        try {
            const handle=await fs.open(file(id),'wx',0o600);
            try {
                stat=await handle.stat({bigint:true});
                await handle.writeFile(bytes);
                await handle.sync();
            } finally {await handle.close();}
            const verified=await load(id,storage);
            if (!sameNode(verified.stat,stat) || !verified.bytes.equals(original.bytes)) throw Error('Backup verification failed');
            return verified.stat;
        } catch(e) {
            if (stat) await discard(id,stat).catch(()=>{});
            throw e;
        }
    }
    return {verify,load,write,discard,dir,file};
}

async function stageReplacement(fs,target,staged,original,content) {
    const windows=process.platform==='win32',mode=Number(original.mode & 0o777n);
    // Start with a copy of the target on Windows to retain its file security
    // attributes. Write only to this private staging file, never to the target.
    if (windows) await fs.copyFile(target,staged,COPYFILE_EXCL);
    const handle=await fs.open(staged,windows?'r+':'wx',mode);
    try {
        const stat=await handle.stat({bigint:true});
        if (!stat.isFile() || stat.nlink!==1n || sameNode(stat,original) || !unchanged(stat,await statOf(fs,staged)))
            throw Error('Unsafe staging file');
        if (windows) await handle.truncate(0);
        await handle.writeFile(content);
        if (!windows) await handle.chmod(mode);
        await handle.sync();
    } finally {await handle.close();}
    const output=await readExact(fs,staged,await statOf(fs,staged),LIMIT);
    if (output.digest!==hash(content)) throw Error('Staged output mismatch');
    return output;
}

async function replaceStructure({fs,profile,storage,owner,dialog,text,target,content,expected}) {
    const restore=content===undefined;
    const slot=hash(identity(target));
    const cancel={cancelled:true};
    if (!path.isAbsolute(target) || !validTarget(path.basename(target)))
        return {error:text('请选取已覆盖的结构文件。','Choose a previously replaced structure file.')};
    if (pending.has(slot)) return {error:text('此文件正在等待覆盖确认。','An overwrite is already pending for this file.')};
    pending.add(slot);
    let store,tmp,tmpStat,staged,newId,newRecord;
    let reason=text('只能覆盖可写的普通文件，不能覆盖链接。','Only writable regular files can be replaced, not links.');
    try {
        const stat=expected || await statOf(fs,target);
        if (!(stat.mode & 0o222n)) return {error:reason};
        if (stat.size>BigInt(LIMIT)) return {error:text('目标超过 64 MiB，请另存为新文件。','The target exceeds 64 MiB. Save under a new name.')};
        const current=await readExact(fs,target,stat,LIMIT);
        const oldId=version(current);
        reason=text('系统无法安全保护上一版，未覆盖。请另存为新文件。','Secure storage is unavailable. Nothing was replaced. Save under a new name.');
        if (!storage?.isEncryptionAvailable()) return {error:reason};
        if (process.platform==='linux') {
            const backend=storage.getSelectedStorageBackend?.();
            if (!backend || backend==='basic_text' || backend==='unknown') return {error:reason};
        }
        let previous;
        const noBackup=text('找不到匹配的上一版。请选取原路径下未经改动的文件，并使用原系统账户和应用配置。',
            'No matching previous version. Select the unchanged file in its original location using the same system account and app profile.');
        if (restore) {
            reason=noBackup;
            store=await storeFor(fs,profile,slot,false);
            previous=await store.load(oldId,storage);
        }
        if (owner.isDestroyed()) return cancel;
        const choice=await dialog.showMessageBox(owner,{
            type:'warning',defaultId:0,cancelId:0,noLink:true,
            title:restore ? text('恢复结构文件上一版','Restore previous structure file') : text('确认覆盖结构文件','Confirm structure replacement'),
            message:restore ? text('用上一版替换以下文件？','Replace this file with its previous version?') :
                text('用当前帧覆盖以下文件？','Replace this file with the current frame?'),
            detail:target+'\n\n'+(restore ?
                text('恢复后，当前文件将成为可找回的上一版。工作台中已打开的内容不会自动刷新。',
                    'The current file will become the previous version. Reopen any open view to see the restored file.') :
                text('只写入当前帧。其他轨迹帧和未导出的信息不会写入新文件。应用会在本机加密保留该文件的上一版，替换更早的备份。',
                    'Only the current frame will be saved. Other frames and omitted properties will not be written. One encrypted previous version will be kept on this computer, replacing the older backup.')),
            buttons:[text('取消','Cancel'),restore ? text('恢复上一版','Restore previous version') : text('覆盖文件','Replace file')]
        });
        if (choice.response!==1 || owner.isDestroyed()) return cancel;
        const drift=text('文件或上一版已变化，未覆盖。请重新选择。','The file or its previous version changed. Nothing was replaced. Select it again.');
        reason=drift;
        if ((await readExact(fs,target,stat,LIMIT)).digest!==current.digest) return {error:reason};
        if (restore && (await store.load(oldId,storage)).digest!==previous.digest) return {error:reason};
        reason=text('无法安全保存上一版，未覆盖。请检查本机存储空间和权限。','Could not preserve the previous version. Nothing was replaced. Check local space and permissions.');
        store ??= await storeFor(fs,profile,slot,true);
        await store.verify();
        // Limit cleanup to already-present, authenticated records for this path. This
        // also retires interrupted saves and an older record after an external edit.
        const earlier=(await fs.readdir(store.dir)).filter(n=>/^[0-9a-f]{64}\.mhp$/.test(n)).map(n=>n.slice(0,64));
        tmp=await fs.mkdtemp(path.join(path.dirname(target),'.rdt-structure-'));
        tmpStat=await statOf(fs,tmp);
        if (!tmpStat.isDirectory() || tmpStat.isSymbolicLink() || !await canonical(fs,tmp)) return {error:reason};
        staged=path.join(tmp,'content');
        const output=await stageReplacement(fs,target,staged,stat,restore ? previous.bytes : content);
        // The future record is inert until the atomic rename activates its file identity.
        // Never modify the prior record before that commit point.
        newId=version(output);
        newRecord=await store.write(newId,storage,current);
        reason=drift;
        if (restore && (await store.load(oldId,storage)).digest!==previous.digest) return {error:reason};
        if ((await readExact(fs,target,stat,LIMIT)).digest!==current.digest || !sameNode(tmpStat,await statOf(fs,tmp)) ||
            !unchanged(await statOf(fs,staged),output.stat)) return {error:reason};
        await store.verify();
        if (!unchanged(await statOf(fs,store.file(newId)),newRecord) ||
            !unchanged(await statOf(fs,target),stat)) return {error:reason};
        if (owner.isDestroyed()) return cancel;
        reason=text('无法替换文件，请检查文件占用和权限。','Could not replace the file. Check whether it is open or locked.');
        await fs.rename(staged,target);
        newRecord=undefined;
        staged=undefined;
        // The new identity is already usable. Never roll it back on a cleanup error.
        for (const id of earlier) {
            if (id===newId) continue;
            try {
                const old=(id===oldId && previous) || await store.load(id,storage);
                await store.discard(id,old.stat,true);
            } catch { /* Do not touch unrelated, altered or inaccessible records. */ }
        }
        return {path:target,replaced:true,recoverable:true,...(restore && {restored:true})};
    } catch { return {error:reason}; }
    finally {
        if (newRecord) await store.discard(newId,newRecord).catch(()=>{});
        if (tmpStat && tmpStat.isDirectory() && await statOf(fs,tmp).then(s=>sameNode(s,tmpStat)).catch(()=>false)) {
            if (staged) await fs.unlink(staged).catch(()=>{});
            await fs.rmdir(tmp).catch(()=>{});
        }
        pending.delete(slot);
    }
}

// The previous version is plaintext only in this native operation. The parser
// runs off the UI thread, with bounded input, time and memory. Nothing from a
// filename, title, comment, warning or parser error is used as scientific data.
const SUMMARY_LIMIT = 1024 * 1024;
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
async function parseSummaries([kind,...files]) {
    const {pathToFileURL}=require('node:url');
    const root=path.resolve(__dirname,'..');
    const base=path.join(root,require('node:fs').existsSync(path.join(root,'runtime')) ? 'runtime' : '','web','structure');
    const moduleFor=name=>import(pathToFileURL(path.join(base,name)).href);
    const [{parseStructure},{normalizeElementSymbol}]=await Promise.all([moduleFor('index.mjs'),moduleFor('md.mjs')]);
    return files.map(bytes=>{
        if (!bytes) return null;
        try {
            const source=parseStructure(new TextDecoder('utf-8',{fatal:true}).decode(bytes),kind);
            // Do not call a partial trajectory complete. PDB alternative sites
            // are also not a count of every record in the input.
            if (!Number.isSafeInteger(source.count) || source.count<1 ||
                source.warnings?.some(w=>/incomplete|未闭合|已跳过|替代构象/i.test(w))) return null;
            const frame=source.getFrame(0);
            if (!frame?.atoms?.length) return null;
            const elements=new Map();
            for (const atom of frame.atoms) {
                const symbol=normalizeElementSymbol(atom.element);
                if (!symbol) {elements.clear();break;}
                elements.set(symbol,(elements.get(symbol)||0)+1);
            }
            const lengths=frame.units==='angstrom' && frame.cell?.length===3 ?
                frame.cell.map(row=>Math.hypot(...row)) : null;
            return {frames:source.count,atoms:frame.atoms.length,
                elements:elements.size ? [...elements].map(([s,n])=>s+': '+n).join(', ') : null,
                lengths:lengths?.every(n=>Number.isFinite(n) && n>0) ? lengths.map(n=>+n.toPrecision(8)).join(', ') : null};
        } catch {return null;}
    });
}
if (!isMainThread && workerData?.job==='local-structure-comparison') {
    parseSummaries(workerData.input).then(rows=>parentPort.postMessage(rows),()=>parentPort.postMessage(null));
}
async function summaries(kind,files) {
    const parts=files.map(bytes=>bytes.length<=SUMMARY_LIMIT ? bytes : null);
    if (!parts.some(Boolean)) return [];
    try {
        const worker=new Worker(__filename,{workerData:{job:'local-structure-comparison',input:[kind,...parts]},
            resourceLimits:{maxOldGenerationSizeMb:96,maxYoungGenerationSizeMb:16}});
        return await new Promise(resolve=>{
            const timer=setTimeout(()=>finish(),4000);
            function finish(result) {
                clearTimeout(timer);
                resolve(Array.isArray(result) ? result : []);
            }
            worker.once('message',finish);
            worker.once('error',()=>finish());
            worker.once('exit',()=>finish());
        }).finally(()=>worker.terminate().catch(()=>{}));
    } catch {return [];}
}
const knownSuffix = new Map([['.vasp','poscar'],['.poscar','poscar'],['.contcar','poscar'],
    ['.xyz','xyz'],['.extxyz','xyz'],['.pdb','pdb'],['.ent','pdb'],['.cif','cif'],['.data','lammps-data']]);
function structureKind(file,output=false) {
    const name=path.basename(file);
    if (!validBatchName(name) || /[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(name)) return;
    const suffix=path.extname(name).toLowerCase(),kind=knownSuffix.get(suffix);
    // A generated POSCAR-derived.xyz is XYZ, not POSCAR. Keep the native
    // write allowlist narrower than the reader: no trajectory or archive.
    if (kind) return kind;
    if (/^\.(?:xdatcar|lammpstrj|dump|lmp|lammps|gz|bz2|xz|zip|zst|7z)$/.test(suffix)) return;
    if (/^(?:POSCAR|CONTCAR)(?:[._-].+)?$/i.test(name)) {
        // Never extend the native picker into a way to publish POSCAR.cmd, etc.
        if (output && suffix) return;
        return 'poscar';
    }
}
function sameStructureFormat(name,target) {
    // Only extensions actually emitted by the single-frame exporter may opt
    // into replacement. Reading a known alias does not authorize writing it.
    const suffix=path.extname(name).toLowerCase();
    return /^\.(?:vasp|xyz|extxyz|pdb|cif|data)$/.test(suffix) && knownSuffix.get(suffix)===structureKind(target);
}
function summaryText(text,label,bytes,digest,meta) {
    const lines=[label+' · '+bytes.length+text(' 字节',' bytes'),'SHA-256: '+digest];
    if (meta) {
        lines.push(text('帧数：','Frames: ')+meta.frames+' · '+text('首帧原子数：','Atoms (first frame): ')+meta.atoms,
            text('首帧元素：','Elements (first frame): ')+(meta.elements || text('未核实','unverified')),
            text('首帧晶胞长度 a, b, c：','Cell lengths a, b, c (first frame): ')+
                (meta.lengths ? meta.lengths+' Å' : text('未核实','unverified')));
    } else lines.push(bytes.length>SUMMARY_LIMIT ?
        text('文件超过 1 MiB，仅核对字节与摘要。','Over 1 MiB. Only size and digest were checked.') :
        text('结构字段未核实，仅核对字节与摘要。','Structure fields unverified. Only size and digest were checked.'));
    return lines.join('\n');
}

function localAbsolute(file) {
    return typeof file==='string' && path.isAbsolute(file) && path.resolve(file)===file &&
        (process.platform!=='win32' || /^[a-z]:\\/i.test(file)) &&
        !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(file);
}
function outsideProfile(profile,file) {
    const relative=path.relative(identity(profile),identity(file));
    return path.isAbsolute(relative) || relative==='..' || relative.startsWith('..'+path.sep);
}
async function inspectStructure({fs,profile,storage,owner,dialog,text,target}) {
    const cancel={cancelled:true},kind=localAbsolute(target) && structureKind(target);
    const unavailable=text('找不到匹配的上一版。请核对原路径、文件和本机账户。','No matching previous version. Check the original path, file and local account.');
    if (!kind || !validTarget(path.basename(target)) || !outsideProfile(profile,target)) return {error:unavailable};
    const slot=hash(identity(target));
    if (pending.has(slot)) return {error:text('此文件正在等待确认。','Another operation is pending for this file.')};
    pending.add(slot);
    const protectedHere=()=>storage?.isEncryptionAvailable() && (process.platform!=='linux' ||
        ![undefined,'unknown','basic_text'].includes(storage.getSelectedStorageBackend?.()));
    const drift=text('文件或上一版已变化，请重新比较。','The file or its previous version changed. Compare again.');
    const collision=text('请选择同格式的新文件名。不会覆盖任何已有文件。','Choose a new name in the same format. Existing files will not be replaced.');
    const failed=text('无法安全另存上一版，请检查目标目录和权限。','Could not safely save a copy. Check the folder and permissions.');
    let reason=unavailable,current,previous,tmp,tmpStat,staged,stagedStat,published=false;
    try {
        if (owner.isDestroyed()) return cancel;
        if (!protectedHere()) return {error:unavailable};
        current=await readExact(fs,target,await statOf(fs,target),LIMIT);
        const id=version(current),store=await storeFor(fs,profile,slot,false);
        previous=await store.load(id,storage);
        // store.load().digest fingerprints the sealed record, not the file the user will receive.
        const previousHash=hash(previous.bytes);
        async function unchangedPair(checkBytes=false) {
            await store.verify();
            if (!protectedHere() || !unchanged(current.stat,await statOf(fs,target)) ||
                !unchanged(previous.stat,await statOf(fs,store.file(id)))) throw Error('Changed');
            if (checkBytes) {
                const input=await readExact(fs,target,current.stat,LIMIT);
                input.bytes.fill(0);
                if (input.digest!==current.digest) throw Error('Changed');
                const record=await store.load(id,storage);
                try {
                    if (record.digest!==previous.digest || !unchanged(previous.stat,record.stat) ||
                        hash(record.bytes)!==previousHash) throw Error('Changed');
                } finally {record.bytes.fill(0);}
            }
        }
        const [now,prior]=await summaries(kind,[current.bytes,previous.bytes]);
        reason=drift;
        await unchangedPair();
        if (owner.isDestroyed()) return cancel;
        const choice=await dialog.showMessageBox(owner,{
            type:'info',defaultId:0,cancelId:0,noLink:true,
            title:text('比较本机上一版','Compare previous local version'),
            message:current.digest===previousHash ? text('两版文件内容相同','The files are identical') :
                text('两版文件内容不同','The files differ'),
            detail:[target,summaryText(text,text('当前文件','Current file'),current.bytes,current.digest,now),
                summaryText(text,text('上一版','Previous version'),previous.bytes,previousHash,prior),
                text('另存会写出未加密的独立副本，不会替换当前文件或备份。','Save a separate, unencrypted copy without changing the current file or backup.')].join('\n\n'),
            buttons:[text('关闭','Close'),text('上一版另存为…','Save previous version as…')]
        });
        if (owner.isDestroyed()) return cancel;
        if (choice.response!==1) return {inspected:true};
        await unchangedPair();
        const ext=path.extname(target),base=path.basename(target,ext).slice(0,120);
        const suffix=knownSuffix.get(ext.toLowerCase())===kind ? ext : '.vasp';
        reason=failed;
        const save=await dialog.showSaveDialog(owner,{
            title:text('上一版另存为新文件','Save previous version as a new file'),
            defaultPath:path.join(path.dirname(target),'previous-'+base+suffix),
            properties:['dontAddToRecent']
        });
        if (save.canceled || !save.filePath || owner.isDestroyed()) return cancel;
        const output=save.filePath;
        if (!localAbsolute(output) || identity(output)===identity(target) || !outsideProfile(profile,output) ||
            structureKind(output,true)!==kind) return {error:collision};
        const dir=path.dirname(output),dirStat=await statOf(fs,dir);
        if (!dirStat.isDirectory() || dirStat.isSymbolicLink() || !await canonical(fs,dir)) return {error:failed};
        try {await statOf(fs,output);return {error:collision};} catch(e) {if (e.code!=='ENOENT') throw e;}
        reason=drift;
        await unchangedPair(true);
        if (owner.isDestroyed()) return cancel;
        reason=failed;
        tmp=await fs.mkdtemp(path.join(dir,'.rdt-structure-'));
        tmpStat=await statOf(fs,tmp);
        if (!tmpStat.isDirectory() || tmpStat.isSymbolicLink() || !await canonical(fs,tmp) ||
            !sameNode(dirStat,await statOf(fs,dir))) return {error:failed};
        staged=path.join(tmp,'content');
        const handle=await fs.open(staged,'wx',0o600);
        try {
            stagedStat=await handle.stat({bigint:true});
            if (!stagedStat.isFile() || stagedStat.nlink!==1n || !unchanged(stagedStat,await statOf(fs,staged))) throw Error('Unsafe output');
            await handle.writeFile(previous.bytes);
            await handle.sync();
            stagedStat=await handle.stat({bigint:true});
        } finally {await handle.close();}
        const check=await readExact(fs,staged,stagedStat,LIMIT);
        check.bytes.fill(0);
        if (check.digest!==previousHash) return {error:failed};
        reason=drift;
        await unchangedPair(true);
        reason=failed;
        if (!sameNode(dirStat,await statOf(fs,dir)) || !sameNode(tmpStat,await statOf(fs,tmp)) ||
            !await canonical(fs,tmp) || !unchanged(stagedStat,await statOf(fs,staged))) return {error:failed};
        reason=drift;
        await unchangedPair();
        if (owner.isDestroyed()) return cancel;
        reason=failed;
        // Never rename over a late arrival. Filesystems without exclusive linking fail closed.
        try {await fs.link(staged,output);} catch(e) {if (e.code==='EEXIST') return {error:collision}; throw e;}
        published=true;
        if (!sameNode(stagedStat,await statOf(fs,output)) || !sameNode(tmpStat,await statOf(fs,tmp)) ||
            !sameNode(stagedStat,await statOf(fs,staged))) throw Error('Publication changed');
        await fs.unlink(staged);
        staged=undefined;
        const finalStat=await statOf(fs,output);
        if (!sameNode(stagedStat,finalStat)) throw Error('Publication changed');
        const saved=await readExact(fs,output,finalStat,LIMIT);
        saved.bytes.fill(0);
        if (saved.digest!==previousHash) throw Error('Publication changed');
        return {inspected:true,saved:true};
    } catch {
        return {error:published ? text('已创建新文件，但未能核实结果，请检查另存位置。','A new file was created, but verification failed. Check the destination.') : reason};
    } finally {
        current?.bytes.fill(0);
        previous?.bytes.fill(0);
        if (tmpStat?.isDirectory() && await statOf(fs,tmp).then(s=>sameNode(s,tmpStat)).catch(()=>false)) {
            if (staged && stagedStat && await statOf(fs,staged).then(s=>sameNode(s,stagedStat)).catch(()=>false))
                await fs.unlink(staged).catch(()=>{});
            await fs.rmdir(tmp).catch(()=>{});
        }
        pending.delete(slot);
    }
}
module.exports={replaceStructure,inspectStructure,sameStructureFormat};
