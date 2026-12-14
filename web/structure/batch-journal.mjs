export function openBatchJournal(win) {
    let database;
    function open() {
        if (!database) database = new Promise((resolve,reject) => {
            const request = win.indexedDB.open('rdt-structure-batches',1);
            request.onupgradeneeded = () => {
                request.result.createObjectStore('plans');
                request.result.createObjectStore('outcomes',{keyPath:['job','name']}).createIndex('job','job');
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(Error('导出记录存储当前不可用。'));
        }).catch(error => { database = undefined; throw error; });
        return database;
    }
    async function access(mode,action) {
        const db = await open();
        return new Promise((resolve,reject) => {
            const transaction = db.transaction(['plans','outcomes'],mode);
            transaction.onerror = transaction.onabort = () => reject(transaction.error || Error('导出记录写入失败。'));
            let result;
            transaction.oncomplete = () => resolve(result);
            action(transaction.objectStore('plans'),transaction.objectStore('outcomes'),value => { result = value; });
        });
    }
    return {
        start(key,plan,initial=[],{onlyIfEmpty=false}={}) {
            return access('readwrite',(plans,outcomes) => {
                const previous = plans.get(key);
                // Preserve the last local proof across a newer remote export,
                // without duplicating large plans or changing the resume key.
                const localKey=['local',key], archived=plans.get(localKey);
                const retire=old=>{
                    if (!old?.id || old.id===plan.id) return;
                    const cursor=outcomes.index('job').openKeyCursor(old.id);
                    cursor.onsuccess=()=>{
                        if (!cursor.result) return;
                        outcomes.delete(cursor.result.primaryKey);cursor.result.continue();
                    };
                };
                archived.onsuccess = () => {
                    // A failed first attempt may offer a retry, but may not
                    // supersede a prior plan, including one from another window.
                    if (onlyIfEmpty && (previous.result || archived.result)) return;
                    if (previous.result?.destination==='local' && plan.destination==='remote') {
                        retire(archived.result);plans.put(previous.result,localKey);
                    } else {
                        retire(previous.result);
                        if (plan.destination==='local' && archived.result) {
                            retire(archived.result);plans.delete(localKey);
                        }
                    }
                    plans.put(plan,key);
                    for (const change of initial) outcomes.put({...change,job:plan.id});
                };
            });
        },
        record(key,id,changes) {
            if (!changes.length) return Promise.resolve();
            return access('readwrite',(plans,outcomes) => {
                const current = plans.get(key);
                current.onsuccess = () => {
                    if (current.result?.id !== id) return;
                    for (const change of changes) outcomes.put({...change,job:id});
                };
            });
        },
        load(key,localOnly=false) {
            return access('readonly',(plans,outcomes,set) => {
                function fetch(plan) {
                    if (!plan) { set(null); return; }
                    const records = outcomes.index('job').getAll(plan.id);
                    records.onsuccess = () => set({plan,records:records.result});
                }
                const entry = plans.get(key);
                entry.onsuccess = () => {
                    if (localOnly && entry.result?.destination!=='local') {
                        const archived=plans.get(['local',key]);
                        archived.onsuccess=()=>fetch(archived.result);
                    } else fetch(entry.result);
                };
            });
        }
    };
}

export function remainingBatchEntries(entries,records) {
    const completed = new Set(records.filter(row => row.status === 'written' || row.status === 'skipped').map(row => row.name));
    return entries.filter(entry => !completed.has(entry.name));
}
