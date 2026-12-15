'use strict';
// Only Electron's native chooser supplies absolute paths. The window gets
// virtual paths under one read-only selection and never passes an OS path.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const block=1024*1024;
// Reserve three bytes within the existing cap to finish a UTF-8 character
// spanning two pages. Page navigation always uses the logical byte offset.
const previewLimit=256*1024,previewStep=previewLimit-3;
function previewOffset(args,size){
    const position=args.position??'start';
    if(position==='start')return 0;
    if(position==='end')return Math.max(0,size-previewLimit);
    if(position!=='offset'||!Number.isSafeInteger(args.offset)||args.offset<0)throw Error('无效的文本预览位置。');
    return args.offset<size?args.offset:Math.max(0,size-previewLimit);
}
function previewPage(bytes,pageOffset,info){
    const size=info.size,continuation=i=>(bytes[i]&0xc0)===0x80;
    let start=0,end=bytes.length;
    if(pageOffset)while(start<Math.min(3,bytes.length)&&continuation(start))start++;
    if(pageOffset+bytes.length<size){
        end=previewStep;
        while(end<bytes.length&&continuation(end))end++;
    }
    // A writer can stop partway through a UTF-8 character at EOF.
    if(end>start){
        let lead=end-1;
        while(lead>start&&end-lead<=3&&continuation(lead))lead--;
        const b=bytes[lead],width=b>=0xc2&&b<=0xdf?2:b>=0xe0&&b<=0xef?3:b>=0xf0&&b<=0xf4?4:1;
        if(end-lead<width)end=lead;
    }
    const hasNext=pageOffset+bytes.length<size;
    const fileId=createHash('sha256').update([info.dev,info.ino,info.birthtimeMs].join(':')).digest('hex');
    const view=bytes.subarray(start,end);
    return {size,mtime:Math.trunc(info.mtimeMs),fileId,pageOffset,offset:pageOffset+start,length:view.length,
        previousOffset:Math.max(0,pageOffset-previewStep),nextOffset:hasNext?pageOffset+previewStep:size,
        hasNext,truncated:pageOffset>0||hasNext,partial:!hasNext&&pageOffset+end<size,
        text:new TextDecoder('utf-8',{ignoreBOM:pageOffset!==0}).decode(view)};
}
const missing='本地文件不可用，请检查所选文件或重新选择目录。';
const outside='只能读取所选目录内的普通文件或明确选中的文件。';
const changed='轨迹源文件已变化，请重新打开后再读取。';
const identity=value=>process.platform==='win32' ? value.toLowerCase() : value;

function createLocalWorkspace() {
    const rooms=new Map(), sources=new Map();
    async function select(picked,kind) {
        if (!['files','folder'].includes(kind) || !Array.isArray(picked) || !picked.length ||
            picked.some(p=>typeof p!=='string' || !path.isAbsolute(p)) || kind==='folder' && picked.length!==1) throw Error(outside);
        const dir=kind==='folder' ? picked[0] : path.dirname(picked[0]);
        if (kind==='files' && picked.some(p=>identity(path.dirname(p))!==identity(dir))) throw Error(outside);
        const root=await fs.realpath(dir);
        if (!(await fs.stat(root)).isDirectory()) throw Error(missing);
        const names=kind==='files' ? new Set(picked.map(p=>path.basename(p))) : null;
        return register(root,names,kind);
    }
    function register(root,names,kind) {
        const server='local:'+createHash('sha256').update(JSON.stringify([identity(root),names && [...names].sort()])).digest('hex');
        if (!rooms.has(server)) rooms.set(server,{root,names});
        return {server,kind,label:path.basename(root) || root};
    }
    // Keep the original selection immutable: open windows may still use it.
    // A confirmed group is a subset of explicit file names, never a directory.
    function group(server,pair) {
        const room=rooms.get(server);
        if (!room?.names || !Array.isArray(pair) || pair.length<2 || pair.length>100 ||
            new Set(pair).size!==pair.length || pair.some(name=>!room.names.has(name))) throw Error(outside);
        return register(room.root,new Set(pair),'files');
    }
    function release(owner) {
        for (const [id,source] of sources) if (source.owner===owner) sources.delete(id);
    }
    function discard(server) {
        rooms.delete(server);
        for (const [id,source] of sources) if (source.server===server) sources.delete(id);
    }
    async function resolve(room,virtual,directory=false) {
        if (typeof virtual!=='string' || !virtual.startsWith('/') || virtual.length>4096) throw Error(outside);
        if (directory && virtual==='/') {
            if (identity(await fs.realpath(room.root))!==identity(room.root)) throw Error(outside);
            return room.root;
        }
        const parts=virtual.slice(1).split('/');
        if (parts.some(p=>!p || p==='.' || p==='..' || /[\\:\0]/.test(p) || /[. ]$/.test(p)) ||
            (room.names && (parts.length!==1 || !room.names.has(parts[0])))) throw Error(outside);
        let file=room.root;
        for (const part of parts) {
            file=path.join(file,part);
            if ((await fs.lstat(file)).isSymbolicLink()) throw Error(outside);
        }
        const real=await fs.realpath(file);
        const relative=path.relative(room.root,real);
        if (!relative || relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative) ||
            room.names && identity(file)!==identity(real)) throw Error(outside);
        return real;
    }
    async function listing(room,virtual) {
        const folder=await resolve(room,virtual,true);
        const names=room.names ? [...room.names] : await fs.readdir(folder);
        const entries=[],unavailable=[];
        for (let i=0;i<Math.min(20000,names.length);i+=32) {
            const batch=await Promise.all(names.slice(i,Math.min(20000,i+32)).map(async name=>{
                try {
                    const stat=await fs.lstat(path.join(folder,name));
                    if (!stat.isFile() && !(stat.isDirectory() && !room.names)) return;
                    if (room.names) {
                        const handle=await fs.open(path.join(folder,name),'r');
                        await handle.close();
                    }
                    return {name,dir:stat.isDirectory(),link:false,size:stat.size,modified:Math.trunc(stat.mtimeMs)};
                } catch {return;}
            }));
            if (room.names) batch.forEach((entry,index)=>{if(!entry)unavailable.push(names[i+index]);});
            entries.push(...batch.filter(Boolean));
        }
        return {path:virtual,entries,...(unavailable.length ? {unavailable} : {}),truncated:names.length>20000,skipped:Math.min(names.length,20000)-entries.length};
    }
    async function read(action,args,owner) {
        const {server,path:virtual,source}=args;
        const previous=sources.get(source);
        if (action==='structureClose') {
            if (previous?.owner===owner) sources.delete(source);
            return {closed:true};
        }
        const room=rooms.get(server);
        if (!room) throw Error(missing);
        if (action==='list') return listing(room,virtual);
        if (!['structureRead','structureStat','structureChunk','structureDigest','localPreview'].includes(action)) throw Error(outside);
        const range=action==='structureChunk' || action==='structureDigest';
        if (range && !previous) throw Error('结构读取会话已过期，请重新打开文件');
        if (range && (previous.owner!==owner || previous.server!==server || previous.path!==virtual ||
            previous.size!==args.size || previous.mtime!==args.mtime)) throw Error(outside);
        const filename=await resolve(room,virtual);
        const file=await fs.open(filename,'r');
        try {
            const info=await file.stat();
            if (!info.isFile()) throw Error(outside);
            const size=info.size, mtime=Math.trunc(info.mtimeMs);
            if (action==='structureStat') {
                const token='local-source:'+randomUUID();
                sources.set(token,{owner,server,path:virtual,mtime,size,ino:info.ino,modified:info.mtimeMs});
                return {source:token,size,mtime};
            }
            const expected=range ? previous : {ino:info.ino,size,modified:info.mtimeMs};
            const check=stat=>{
                const growth=range && args.allowGrowth && stat.size>expected.size && stat.mtimeMs>=expected.modified;
                if (stat.ino!==expected.ino || (!growth && (stat.size!==expected.size || stat.mtimeMs!==expected.modified))) throw Error(changed);
            };
            check(info);
            const digest=action==='structureDigest', preview=action==='localPreview';
            const offset=action==='structureChunk' ? args.offset : preview ? previewOffset(args,size) : 0;
            const length=range ? args.length : preview ? Math.min(size-offset,previewLimit) : size;
            if (range && (![length,offset].every(Number.isSafeInteger) || offset<0 || length<1 ||
                offset+length>expected.size || !digest && length>block)) throw Error('无效的结构文件读取区间');
            if (!range && length>64*block) throw Error('单结构文本读取上限为 64 MiB。请用轨迹或日志分析打开大文件。');
            const revision=action==='structureRead' && args.localReopen===true;
            const hash=(digest || revision) && createHash('sha256');
            const bytes=Buffer.alloc(digest ? Math.min(length,block) : length);
            for (let read=0;read<length;) {
                const {bytesRead}=await file.read(bytes,digest ? 0 : read,Math.min(length-read,block),offset+read);
                if (!bytesRead) throw Error(changed);
                if (hash) {
                    if (digest && !sources.has(source)) throw Error(missing);
                    hash.update(bytes.subarray(digest ? 0 : read,digest ? bytesRead : read+bytesRead));
                }
                read+=bytesRead;
            }
            check(await file.stat());
            if (digest) return {hash:hash.digest('hex')};
            if (range) return {bytes:new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.length)};
            if (bytes.includes(0)) throw Error('请选择文本格式的计算文件。');
            if (preview){
                if(rooms.get(server)!==room)throw Error(missing);
                return previewPage(bytes,offset,info);
            }
            return {text:new TextDecoder().decode(bytes,{stream:length<size}),size,mtime,truncated:length<size,
                ...(revision ? {localSha256:hash.digest('hex')} : {})};
        } finally {await file.close();}
    }
    return {select,group,read,release,discard};
}
module.exports={createLocalWorkspace};
