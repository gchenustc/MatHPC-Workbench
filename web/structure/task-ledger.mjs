export const jobPrefix = 'rdt.structure.job.';
export const jobEvent = 'rdt-structure-jobs-changed';
const states = {running:'进行中',complete:'已完成',cancelled:'已停止',failed:'失败',partial:'部分成功',interrupted:'进程已中断',download:'已请求下载'};
export const jobStateLabel=status=>states[status]||status;

export function listStructureJobs(win) {
    const now = Date.now();
    try {
        const storage = win.localStorage;
        const jobs = [];
        for (let i=0;i<storage.length;i++) {
            const key = storage.key(i);
            if (!key?.startsWith(jobPrefix)) continue;
            try {
                const row = JSON.parse(storage.getItem(key));
                if (row?.id && now-row.touched < 14*86400000) jobs.push(now-row.touched > 120000 && row.status === 'running'
                    ? {...row,status:'interrupted'} : row);
            } catch { /* Ignore an incomplete or invalid record. */ }
        }
        return jobs.sort((a,b) => b.started-a.started);
    } catch { return []; }
}

export async function trackStructureJob(win,source,kind,run) {
    const now = Date.now();
    const row = {id:win.crypto.randomUUID(),server:source.server,path:source.path,kind,started:now,touched:now,
        done:0,total:0,status:'running'};
    const key = jobPrefix+row.id;
    function publish() {
        row.touched = Date.now();
        try { win.localStorage.setItem(key,JSON.stringify(row)); } catch { /* Work can run without progress storage. */ }
        win.dispatchEvent(new Event(jobEvent));
    }
    try {
        const storage = win.localStorage;
        const keep = new Set(listStructureJobs(win).filter(job => job.status === 'running').map(job => job.id));
        for (const job of listStructureJobs(win).slice(0,40)) keep.add(job.id);
        for (const key of Object.keys(storage)) if (key.startsWith(jobPrefix) && !keep.has(key.slice(jobPrefix.length)))
            storage.removeItem(key);
    } catch { /* Work can run without progress storage. */ }
    publish();
    const heartbeat = win.setInterval(publish,5000);
    try {
        const result = await run((done,total) => {
            row.done = done; row.total = total;
            if (Date.now()-row.touched >= 200 || done === total) publish();
        });
        row.status = result?.cancelled ? 'cancelled' : result?.failed?.length ? 'partial' :
            result?.downloadRequested ? 'download' : 'complete';
        if (row.status === 'complete' && row.total) row.done = row.total;
        if (result?.failed?.length) row.detail = result.failed.length+' 个文件未写入';
        return result;
    } catch (error) {
        row.status = error.name === 'AbortError' || /^已取消/.test(error.message) ? 'cancelled' : 'failed';
        row.detail = String(error.message || error).slice(0,240);
        throw error;
    } finally {
        win.clearInterval(heartbeat);
        publish();
    }
}
