const DB_NAME='rdt-scientific-index-v1', STORE='indexes';
const MAX_FILES=8, BLOCK_SIZE=1024*1024;

function database() {
    if (!globalThis.indexedDB) return Promise.resolve(null);
    return new Promise(resolve=>{
        const req=indexedDB.open(DB_NAME,1);
        req.onupgradeneeded=()=>{
            const store=req.result.createObjectStore(STORE,{keyPath:'key'});
            store.createIndex('updated','updated');
        };
        req.onsuccess=()=>resolve(req.result);
        req.onerror=req.onblocked=()=>resolve(null);
    });
}

export async function readIndex(key) {
    if (!key) return null;
    const db=await database();
    if (!db) return null;
    try {
        return await new Promise(resolve=>{
            const req=db.transaction(STORE).objectStore(STORE).get(key);
            req.onsuccess=()=>resolve(req.result || null);
            req.onerror=()=>resolve(null);
        });
    } finally {db.close();}
}
export async function writeIndex(key,value) {
    if (!key) return;
    const db=await database();
    if (!db) return;
    try {
        await new Promise(resolve=>{
            const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
            tx.oncomplete=tx.onerror=tx.onabort=resolve;
            store.put({...value,key,updated:Date.now()});
            let n=0;
            const cursor=store.index('updated').openKeyCursor(null,'prev');
            cursor.onsuccess=()=>{
                const c=cursor.result;
                if (!c) return;
                if (++n>MAX_FILES) store.delete(c.primaryKey);
                c.continue();
            };
        });
    } catch {
        // Indexes remain reusable in memory when browser storage is unavailable.
    } finally {db.close();}
}

const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function digest(read,offset,length) {
    const bytes=await read(offset,length);
    if (bytes.byteLength!==length) throw Error('索引校验读取不完整。');
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return hex(new Uint8Array(hash));
}
// Validate every byte of the previous snapshot. For large remote files request a
// single SHA-256 over the exact prefix. SFTP-only hosts use bounded local blocks.
export async function collectAnchorHashes(read,size) {
    if (!Number.isSafeInteger(size) || size<0) throw Error('无效的结构文件读取区间');
    if (size>BLOCK_SIZE && read.prefixDigest) {
        const hash=await read.prefixDigest(size);
        if (hash?.byteLength===32) return [{offset:0,length:size,hash:hex(new Uint8Array(hash))}];
    }
    const rows=[];
    for (let offset=0;offset<size;offset+=BLOCK_SIZE) {
        const length=Math.min(BLOCK_SIZE,size-offset);
        rows.push({offset,length,hash:await digest(read,offset,length)});
    }
    return rows;
}

export async function compareSnapshot(previous,{size,mtime},read) {
    if (!previous) return 'new';
    if (!previous.anchors?.length || size<previous.size || size===previous.size && mtime!==previous.mtime) return 'replace';
    // Old indexes sampled a few windows. Never trust a gap, even for an
    // unchanged file size and second-resolution modification time.
    const rows=await collectAnchorHashes(read,previous.size);
    if (rows.length!==previous.anchors.length || rows.some(({offset,length,hash},i)=>{
        const prior=previous.anchors[i];
        return prior?.offset!==offset || prior.length!==length || prior.hash!==hash;
    })) return 'replace';
    return size===previous.size ? 'cached' : 'append';
}

// A bounded token for bookmarks. Large files can have one server-provided
// SHA-256 or an ordered set of local 1 MiB SHA-256 values. Always use the
// same representation as the source reader, and never persist the index.
export async function caseSignature(anchors) {
    if(!anchors?.length || anchors.some(a=>!/^[0-9a-f]{64}$/.test(a.hash)))return;
    if(anchors.length===1)return anchors[0].hash;
    const content=new TextEncoder().encode(anchors.map(a=>a.hash).join(''));
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',content)));
}
