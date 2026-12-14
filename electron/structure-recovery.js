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
module.exports={replaceStructure};
