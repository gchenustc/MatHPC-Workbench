const fs = require('node:fs/promises');
const path = require('node:path');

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

async function writeStructureBatch(directory, files) {
    const invalid = validateStructureBatch(files);
    if (invalid) return {error:invalid};
    const links = [];
    let temp, current;
    try {
        temp = await fs.mkdtemp(path.join(directory,'.rdt-structure-'));
        for (const file of files) await fs.writeFile(path.join(temp,file.name),file.text,{flag:'wx'});
        for (const {name} of files) {
            current = name;
            const source = path.join(temp,name), target = path.join(directory,name);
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

module.exports = {validBatchName,validateStructureBatch,writeStructureBatch};
