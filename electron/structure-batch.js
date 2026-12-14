const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');

const validBatchName = name => typeof name === 'string' && name.length > 0 && name.length <= 180 &&
    !/[\\/<>:"|?*\x00-\x1f]|[. ]$/.test(name) && !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name);

function validateStructureBatch(files) {
    if (!Array.isArray(files) || !files.length || files.length > 1000) return '每批请选择 1–1000 帧。';
    const names = new Set();
    let bytes = 0;
    for (const file of files) {
        if (!validBatchName(file?.name) ||
            names.has(file.name.toLowerCase()) || typeof file.text !== 'string' || !file.text || file.text.includes('\0'))
            return '批量导出的文件名或内容无效。';
        names.add(file.name.toLowerCase());
        bytes += Buffer.byteLength(file.text);
        if (bytes > 64 * 1024 * 1024) return '批次超过 64 MiB，请缩小帧范围。';
    }
    return null;
}

// The renderer supplies basenames and expected digests only. A live native
// picker grants access to one directory, not to a path recovered from IndexedDB.
async function batchDirectoryIdentity(directory) {
    const dir=await fs.lstat(directory,{bigint:true});
    if (!dir.isDirectory() || dir.isSymbolicLink() || path.relative(directory,await fs.realpath(directory))!=='')
        throw Error('请直接选择批量导出的原目录，不要使用链接。');
    return createHash('sha256').update([dir.dev,dir.ino,dir.birthtimeNs].join(':')).digest('hex');
}

async function auditStructureBatchFile(directory,directoryId,record) {
    const {name,bytes,sha256}=record || {};
    const uncertain={status:'unverified'};
    if (!validBatchName(name) || !/-[1-9]\d*\.(?:vasp|xyz|extxyz|cif|pdb|data)$/i.test(name) ||
        !Number.isSafeInteger(bytes) || bytes<1 || bytes>64*1024*1024 ||
        typeof sha256!=='string' || !/^[a-f0-9]{64}$/.test(sha256)) return uncertain;
    const file=path.join(directory,name);
    const sameDirectory=async()=>await batchDirectoryIdentity(directory)===directoryId;
    try {
        if (!await sameDirectory()) return uncertain;
        let before;
        try {before=await fs.lstat(file,{bigint:true});}
        catch(error) {
            return error.code==='ENOENT' && await sameDirectory() ? {status:'missing'} : uncertain;
        }
        if (!before.isFile() || before.isSymbolicLink() || before.nlink!==1n ||
            path.relative(file,await fs.realpath(file))!=='') return uncertain;
        const stable=current=>current.isFile() &&
            ['dev','ino','size','mtimeNs','ctimeNs','birthtimeNs','nlink'].every(k=>before[k]===current[k]);
        if (before.size!==BigInt(bytes)) return {status:'modified'};
        const handle=await fs.open(file,'r');
        try {
            if (!stable(await handle.stat({bigint:true}))) return uncertain;
            const hash=createHash('sha256');
            for await (const block of handle.createReadStream({autoClose:false,end:bytes-1})) hash.update(block);
            if (!stable(await handle.stat({bigint:true})) || !stable(await fs.lstat(file,{bigint:true})) ||
                !await sameDirectory()) return uncertain;
            return {status:hash.digest('hex')===sha256 ? 'verified' : 'modified'};
        } finally {await handle.close();}
    } catch {return uncertain;}
}

async function writeStructureBatch(directory, files, directoryId) {
    const invalid = validateStructureBatch(files);
    if (invalid) return {error:invalid};
    const links = [];
    let temp, current;
    try {
        if (directoryId && await batchDirectoryIdentity(directory)!==directoryId) throw Error('批量导出目录已变化。');
        temp = await fs.mkdtemp(path.join(directory,'.rdt-structure-'));
        for (const file of files) await fs.writeFile(path.join(temp,file.name),file.text,{flag:'wx'});
        for (const {name} of files) {
            current = name;
            const source = path.join(temp,name), target = path.join(directory,name);
            if (directoryId && await batchDirectoryIdentity(directory)!==directoryId) throw Error('批量导出目录已变化。');
            await fs.link(source,target);
            links.push({source,target});
        }
        return {path:directory,count:files.length};
    } catch (error) {
        let remaining = 0;
        for (const {source,target} of links.reverse()) {
            try {
                const written = await fs.stat(source,{bigint:true});
                const present = await fs.lstat(target,{bigint:true});
                if (written.dev === present.dev && written.ino === present.ino) await fs.unlink(target);
            } catch (failure) { if (failure.code !== 'ENOENT') remaining++; }
        }
        const reason = error.code === 'EEXIST' ? '目标已存在：'+current : '无法安全保存：'+(error.code || error.message);
        return {error:remaining ? reason+'；有 '+remaining+' 个文件未能清理。' : reason};
    } finally {
        if (temp) {
            for (const {name} of files) await fs.unlink(path.join(temp,name)).catch(() => {});
            await fs.rmdir(temp).catch(() => {});
        }
    }
}

module.exports = {validBatchName,validateStructureBatch,writeStructureBatch,batchDirectoryIdentity,auditStructureBatchFile};
