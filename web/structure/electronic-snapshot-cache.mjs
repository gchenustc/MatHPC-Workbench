const budget=192*1048576;

function bytes(value) {
    if (ArrayBuffer.isView(value)) return value.byteLength;
    if (Array.isArray(value)) return 24+value.reduce((sum,item)=>sum+bytes(item),0);
    if (value && typeof value==='object') return 64+Object.values(value).reduce((sum,item)=>sum+bytes(item),0);
    return typeof value==='string' ? 16+2*value.length : 8;
}

export function createElectronicSnapshotCache(capacity=budget) {
    const entries=new Map();
    let used=0;
    function discard(key,entry) {entries.delete(key);used-=entry.cost;}
    return {
        get(key,version) {
            const entry=entries.get(key);
            if (!entry) return;
            if (entry.version!==version) {discard(key,entry);return;}
            entries.delete(key);entries.set(key,entry);
            return entry.value;
        },
        set(key,version,value) {
            const before=entries.get(key),cost=bytes(value);
            if (before) discard(key,before);
            if (cost>capacity) return;
            while (used+cost>capacity || entries.size>=48) {
                const [old,entry]=entries.entries().next().value;
                discard(old,entry);
            }
            entries.set(key,{version,value,cost});used+=cost;
        }
    };
}
