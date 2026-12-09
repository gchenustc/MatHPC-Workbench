export function openDraftStore(win) {
    let database;
    function open() {
        if (!database) database = new Promise((resolve,reject) => {
            const request = win.indexedDB.open('rdt-structure-recovery',2);
            request.onupgradeneeded = () => {
                if (!request.result.objectStoreNames.contains('drafts')) request.result.createObjectStore('drafts');
                request.result.createObjectStore('versions');
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(Error('工作副本存储当前不可用。'));
        }).catch(error => { database = undefined; throw error; });
        return database;
    }
    function legacyEntry(draft) {
        return draft?.frame ? [{id:'legacy',ordinal:draft.ordinal,saved:draft.saved,note:'第二版保存的编辑副本'}] : [];
    }
    async function access(mode,action) {
        const db = await open();
        return new Promise((resolve,reject) => {
            const transaction = db.transaction(['drafts','versions'],mode);
            transaction.onabort = transaction.onerror = () => reject(transaction.error || Error('工作副本写入失败。'));
            let result;
            transaction.oncomplete = () => resolve(result);
            action(transaction.objectStore('versions'),transaction.objectStore('drafts'),value => { result = value; });
        });
    }
    return {
        list:key => access('readonly',(versions,drafts,set) => {
            const index = versions.get([key,'index']);
            index.onsuccess = () => {
                if (index.result) { set(index.result); return; }
                const legacy = drafts.get(key);
                legacy.onsuccess = () => set(legacyEntry(legacy.result));
            };
        }),
        load:(key,id) => access('readonly',(versions,drafts,set) => {
            const item = id === 'legacy' ? drafts.get(key) : versions.get([key,'snapshot',id]);
            item.onsuccess = () => set(item.result);
        }),
        loadSession:(key,id)=>access('readonly',(versions,_drafts,set)=>{
            const item=versions.get([key,'session',id]);
            item.onsuccess=()=>set(item.result);
        }),
        saveSession:(key,id,draft)=>access('readwrite',versions=>versions.put(draft,[key,'session',id])),
        deleteSession:(key,id)=>access('readwrite',versions=>versions.delete([key,'session',id])),
        save:(key,draft) => access('readwrite',(versions,drafts) => {
            const index = versions.get([key,'index']);
            const item = {id:draft.id,ordinal:draft.ordinal,saved:draft.saved,note:draft.note};
            function append(previous) {
                const entries = [item,...previous];
                versions.put(draft,[key,'snapshot',draft.id]);
                versions.put(entries.slice(0,8),[key,'index']);
                for (const retired of entries.slice(8)) {
                    if (retired.id === 'legacy') drafts.delete(key);
                    else versions.delete([key,'snapshot',retired.id]);
                }
            }
            index.onsuccess = () => {
                if (index.result) { append(index.result); return; }
                const legacy = drafts.get(key);
                legacy.onsuccess = () => append(legacyEntry(legacy.result));
            };
        })
    };
}

export async function sourceFrameHash(frame, crypto) {
    if (!frame?.atoms || !crypto?.subtle) return null;
    const data = JSON.stringify([frame.cell,frame.origin,frame.pbc,frame.pbcKnown,frame.units,frame.step,
        frame.atoms.map(atom => [atom.id,atom.element,atom.position,atom.movable,atom.type,atom.mass,atom.label])]);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data)));
    return Array.from(hash,value => value.toString(16).padStart(2,'0')).join('');
}
