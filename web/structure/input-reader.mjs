export function makeRemoteRangeReader(rpc,source,snapshot,owner,signal,{allowGrowth=false}={}) {
    let queue = Promise.resolve();
    const recent = [];
    const cached = (offset,length) => {
        const entry = recent.find(({start,bytes}) => offset >= start && offset+length <= start+bytes.byteLength);
        return entry?.bytes.slice(offset-entry.start,offset-entry.start+length);
    };
    async function fetchRange(offset,length,signal) {
        signal.throwIfAborted();
        const request = () => rpc('structureChunk',{...source,source:owner.sourceToken,
            size:snapshot.size,mtime:snapshot.mtime,offset,length,...(allowGrowth ? {allowGrowth:true} : {})},signal);
        try { return await request(); }
        catch (error) {
            signal.throwIfAborted();
            if (!String(error.message).includes('结构读取会话已过期')) throw error;
            const previous = owner.sourceToken;
            const fresh = await rpc('structureStat',source,signal);
            if (signal.aborted || fresh.size !== snapshot.size || fresh.mtime !== snapshot.mtime) {
                rpc('structureClose',{source:fresh.source}).catch(()=>{});
                signal.throwIfAborted();
                throw Error('轨迹源文件已变化，请重新打开后再读取。');
            }
            owner.sourceToken = fresh.source;
            if (previous && previous !== fresh.source) rpc('structureClose',{source:previous}).catch(()=>{});
            return request();
        }
    }
    const read=async (offset,length,options) => {
        // A cancelled index must not poison the session used by the viewer.
        // The parser bridge also uses this argument for a generation id.
        const active=options?.signal ? AbortSignal.any([signal,options.signal]) : signal;
        active.throwIfAborted();
        const hit = cached(offset,length);
        if (hit) return hit;
        const task = queue.then(async () => {
            active.throwIfAborted();
            const hit = cached(offset,length);
            if (hit) return hit;
            const result = await fetchRange(offset,length,active);
            active.throwIfAborted();
            let bytes=result.bytes;
            if (!bytes) {
                const binary = atob(result.base64);
                if (binary.length!==length) throw Error('轨迹分段读取不完整，请重新打开。');
                bytes=new Uint8Array(binary.length);
                for (let i=0;i<length;i++) bytes[i] = binary.charCodeAt(i);
            }
            if (bytes.byteLength !== length) throw Error('轨迹分段读取不完整，请重新打开。');
            if (bytes.byteOffset || bytes.buffer.byteLength!==length) bytes=Uint8Array.from(bytes);
            if (length >= 512*1024) {
                recent.unshift({start:offset,bytes:bytes.buffer.slice(0)});
                if (recent.length > 2) recent.pop();
            }
            return bytes.buffer;
        });
        queue = task.catch(()=>{});
        return task;
    };
    read.prefixDigest=async length=>{
        signal.throwIfAborted();
        const result=await rpc('structureDigest',{...source,source:owner.sourceToken,
            size:snapshot.size,mtime:snapshot.mtime,length,allowGrowth},signal).catch(()=>null);
        signal.throwIfAborted();
        if (!/^[a-f0-9]{64}$/.test(result?.hash ?? '')) return new ArrayBuffer(0);
        return Uint8Array.from(result.hash.match(/../g),pair=>parseInt(pair,16)).buffer;
    };
    return read;
}
