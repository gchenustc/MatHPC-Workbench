const DB_NAME='rdt-scientific-index-v1', STORE='indexes';
const MAX_FILES=8, ANCHOR_BYTES=2048;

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

function windows(size,lastBoundary) {
    const length=Math.min(size,ANCHOR_BYTES);
    if (!(length>0)) return [];
    const high=size-length;
    const offsets=[0,Math.floor(high/4),Math.floor(high/2),Math.floor(high*.75),high];
    if (lastBoundary>0) offsets.push(Math.max(0,Math.min(high,lastBoundary-Math.floor(length/2))));
    return [...new Set(offsets)].sort((a,b)=>a-b).map(offset=>({offset,length}));
}
async function digest(read,offset,length) {
    const bytes=await read(offset,length);
    if (bytes.byteLength!==length) throw Error('索引校验读取不完整。');
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function collectAnchorHashes(read,size,lastBoundary) {
    return Promise.all(windows(size,lastBoundary).map(async ({offset,length})=>({offset,length,hash:await digest(read,offset,length)})));
}

export async function compareSnapshot(previous,{size,mtime},read) {
    if (!previous) return 'new';
    if (!previous.anchors?.length || size<previous.size || size===previous.size && mtime!==previous.mtime) return 'replace';
    const matches=await Promise.all(previous.anchors.map(async row=>row.hash===await digest(read,row.offset,row.length)));
    if (matches.some(match=>!match)) return 'replace';
    return size===previous.size ? 'cached' : 'append';
}
