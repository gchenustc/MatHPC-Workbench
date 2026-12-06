export function makeRemoteRangeReader(rpc,source,snapshot,owner,signal,{allowGrowth=false}={}) {
    let queue = Promise.resolve();
    const recent = [];
    const cached = (offset,length) => {
        const entry = recent.find(({start,bytes}) => offset >= start && offset+length <= start+bytes.byteLength);
        return entry?.bytes.slice(offset-entry.start,offset-entry.start+length);
    };
    async function fetchRange(offset,length) {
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
    return async (offset,length) => {
        signal.throwIfAborted();
        const hit = cached(offset,length);
        if (hit) return hit;
        const task = queue.then(async () => {
            signal.throwIfAborted();
            const hit = cached(offset,length);
            if (hit) return hit;
            const result = await fetchRange(offset,length);
            const binary = atob(result.base64);
            if (binary.length !== length) throw Error('轨迹分段读取不完整，请重新打开。');
            const bytes = new Uint8Array(length);
            for (let i=0;i<length;i++) bytes[i] = binary.charCodeAt(i);
            if (length >= 512*1024) {
                recent.unshift({start:offset,bytes:bytes.buffer.slice(0)});
                if (recent.length > 2) recent.pop();
            }
            return bytes.buffer;
        });
        queue = task.catch(()=>{});
        return task;
    };
}
