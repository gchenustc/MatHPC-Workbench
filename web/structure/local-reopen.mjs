// Only a main-window re-selection of the same local file reaches this code.
// Neither a clock nor a size match alone establishes that its bytes are current.
export async function compareLocalInput(opened,rpc,signal) {
    const {server,path,size,hash}=opened;
    if (!server?.startsWith('local:') || !path || !Number.isSafeInteger(size) || size<=0 ||
        size>64*1024*1024 || !/^[0-9a-f]{64}$/.test(hash)) return 'unknown';
    let source;
    try {
        const next=await rpc('structureStat',{server,path},signal);
        source=next.source;
        if (!source?.startsWith('local-source:') || !Number.isSafeInteger(next.size) || next.size<0) return 'unknown';
        if (next.size!==size) return 'changed';
        const result=await rpc('structureDigest',{server,path,source,mtime:next.mtime,size,length:size},signal);
        if (!/^[0-9a-f]{64}$/.test(result?.hash)) return 'unknown';
        return result.hash===hash ? 'same' : 'changed';
    } catch { return 'unknown'; }
    finally {
        if (source?.startsWith('local-source:')) {
            try { await rpc('structureClose',{source}); } catch { /* Window release also drops its source handles. */ }
        }
    }
}

// Keep one in-flight check and only the latest pending intent. Failed parses
// have no editor to replace; a mounted workbench must never be reloaded here.
export function watchLocalReopen({active,retry,check,show,reveal}) {
    let phase='opening',pending,busy=false;
    function request(focus) {
        if (!active() || phase==='retired') return;
        pending={focus};
        if (phase!=='opening' && !busy) return drain();
    }
    async function drain() {
        busy=true;
        try {
            while (pending && active()) {
                const {focus}=pending;
                pending=null;
                if (phase==='failed') {
                    phase='retired';
                    retry(focus);
                    return;
                }
                if (phase==='stream') {
                    if (focus) reveal(focus);
                    continue;
                }
                show('checking');
                let status;
                try { status=await check(); } catch { status='unknown'; }
                if (!active() || pending) continue;
                show(status);
                if (status==='same' && focus) reveal(focus);
            }
        } finally { busy=false; }
    }
    return {
        request,
        pending:()=>!!pending,
        settle(result) {
            if (phase!=='opening') return;
            phase=result;
            if (pending && active()) return drain();
        }
    };
}
