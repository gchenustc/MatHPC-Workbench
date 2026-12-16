'use strict';
// Run by the sync flow in test_structure_live.js; all I/O below is synthetic.
module.exports=async({exec,sid,wait,assert,click,seen,settle})=>{
    await exec(async id=>{
        const previous=rpc;
        const q=window.fileQA={lists:0,downloads:[],uploads:[],plans:0,files:[],server:id,previous,confirm:window.confirm,
            pick:HTMLInputElement.prototype.click,queue:window.rdtNative.queueUpload};
        const rows=Array.from({length:240},(_,i)=>({name:'file-'+String(i).padStart(3,'0'),size:i,modified:5000,dir:false}));
        window.confirm=()=>true;
        rpc=async(a,p,...extra)=>{
            if(a==='list'&&p.path.startsWith('/receipts')){
                q.lists++;
                if(q.lists===2)rows[105].size++;
                return {path:p.path,entries:p.path==='/receipts'?structuredClone(rows):[]};
            }
            if(a==='batchDownload'){
                q.downloads.push(p);
                const ids=p.paths.map((path,i)=>'download-'+q.downloads.length+'-'+i);
                ids.forEach((key,i)=>window.onNative('transferProgress',{id:key,server:id,method:'regular',direction:'download',
                    status:i?'failed':'completed',error:i?'disk full':'',name:'fixture'}));
                return {done:ids.length,ids};
            }
            if(a==='uploadPlan'){q.plans++;return {existing:['b.txt']};}
            if(a==='transferHistorySnapshot')return {downloadHistory:[],uploadHistory:[]};
            if(a==='transferSnapshot'&&q.hold){q.hold=false;return new Promise(resolve=>{q.release=resolve;});}
            if(a==='transferSnapshot')return {live:[],paused:[]};
            return previous(a,p,...extra);
        };
        window.rdtNative.queueUpload=async(file,server,folder,policy)=>{
            q.uploads.push([file.name,policy]);
            if(q.uploads.length===2)return {error:'fixture failure',rejected:true};
            const key='upload-'+q.uploads.length;
            window.onNative('transferProgress',{id:key,server,method:'regular',direction:'upload',status:'completed',name:file.name});
            return {queued:1,ids:[key]};
        };
        HTMLInputElement.prototype.click=function(){
            if(this.type!=='file')return q.pick.call(this);
            Object.defineProperty(this,'files',{value:q.files});
            this.dispatchEvent(new Event('change'));
        };
        await loadDir(id,'/receipts');
    },sid);
    try{
        const filter=term=>exec(t=>{
            const field=document.querySelector('#filter');
            field.value=t;field.dispatchEvent(new Event('input'));
        },term);
        await filter('file-');await click('#multi');await click('#more');
        const mark=n=>click('[data-file-name="file-'+n+'"] input[type=checkbox]');
        await mark('105');await mark('106');
        await exec(()=>document.querySelector('[data-file-name="file-110"]').scrollIntoView());
        await settle();
        const top=()=>exec(()=>document.querySelector('[data-file-name="file-110"]').getBoundingClientRect().top);
        const before=await top();
        await click('#refresh');await wait('refresh files','fileQA.lists===2 && document.querySelectorAll("#fileList input:checked").length===1');
        await settle();assert.ok(Math.abs(before-await top())<4,'visible row restored');
        await exec(async()=>{await loadDir(fileQA.server,'/receipts/other');});
        assert.deepEqual(await exec(()=>[document.querySelector('#filter').value,selectedPaths.size]),['',0]);
        await exec(()=>goBack());await wait('return to exact folder','fileQA.lists===4 && !!document.querySelector("[data-file-name=file-110]")');
        await settle();assert.ok(Math.abs(before-await top())<4,'position restored on return');
        assert.deepEqual(await exec(()=>[document.querySelector('#filter').value,[...selectedPaths]]),['file-',['/receipts/file-106']]);
        await filter('file-109');await mark('109');await click('#onlySelected');
        assert.deepEqual(await exec(()=>[...document.querySelectorAll('[data-file-name]')].map(n=>n.dataset.fileName)),['file-106','file-109']);
        await click('#batchDl');await seen('#bdDefault');await click('#bdDefault');
        await wait('first batch acknowledged','fileQA.downloads.length===1 && transferBook.db.all()[0].rows[1].status==="failed"');
        await exec(()=>openTransfers());await seen('[data-retry-batch]');
        await click('[data-retry-batch]');await wait('only unfinished download retried','fileQA.downloads.length===2');
        assert.deepEqual(await exec(()=>fileQA.downloads.map(p=>p.paths)),[['/receipts/file-106','/receipts/file-109'],['/receipts/file-109']]);
        await exec(()=>{
            fileQA.files=['a.txt','b.txt','c.txt'].map(n=>new File(['content'],n,{lastModified:6000}));
            void uploadFiles(fileQA.files,{server:fileQA.server,folder:'/receipts'}).catch(e=>{fileQA.error=e.message;});
        });
        await seen('#upOverwrite');await click('#upOverwrite');
        await wait('upload rejection is visible','fileQA.error==="fixture failure" && !!document.querySelector("[data-retry-batch]")');
        assert.deepEqual(await exec(()=>transferBook.db.all()[0].rows.map(r=>r.status)),['completed','failed','unstarted']);
        await exec(()=>{fileQA.files=fileQA.files.slice(1);});
        await click('[data-retry-batch]');await seen('#upRename');
        assert.deepEqual(await exec(()=>[fileQA.plans,fileQA.uploads.length]),[2,2]);
        await click('#upRename');await wait('pending upload tail queued','fileQA.uploads.length===4 && !transferBook.busy.size');
        assert.deepEqual(await exec(()=>fileQA.uploads),[['a.txt','rename'],['b.txt','overwrite'],['b.txt','rename'],['c.txt','rename']]);
        assert.deepEqual(await exec(()=>rdtFiles.ledger(localStorage).db.all().map(b=>b.rows.map(r=>r.status))),
            [['completed','completed','completed'],['completed','completed']]);
        console.log('PASS file list filter, anchor, multi-selection, changed files, batch results, download retry and fresh upload conflict dialog');

        // A mixed synthetic report: preserve prior completions, skips and
        // non-failures. A repeated path must not become a second output.
        await exec(()=>{
            const batch=fileQA.mixed=transferBook.start('download',fileQA.server,'/receipts',
                ['keep','omit','redo','later','cancel','retry2','unknown','collision','collision'].map(p=>'/receipts/'+p));
            ['completed','skipped','failed','unstarted','cancelled','failed','unknown','completed','failed']
                .forEach((status,i)=>transferBook.change(batch,batch.rows[i],status,status==='failed'?'fixture disk full':''));
            transfersPage();
        });
        const mixed=await exec(()=>fileQA.mixed.id),scope='[data-batch="'+mixed+'"] ';
        await seen(scope+'[data-retry-failed]');
        const lines=await exec(sel=>document.querySelector(sel).innerText,scope.trim());
        assert.match(lines,/fixture disk full/);
        assert.match(lines,/Duplicate path|路径重复/);
        assert.match(lines,/Existing file kept|同名文件已保留/);
        await click(scope+'[data-retry-row="/receipts/retry2"]');
        await wait('only the chosen failure','fileQA.downloads.length===3&&!transferBook.busy.size&&!busyCount');
        await click(scope+'[data-retry-failed]');
        await wait('remaining failure only','fileQA.downloads.length===4&&!transferBook.busy.size&&!busyCount');
        assert.deepEqual(await exec(()=>fileQA.downloads.slice(2).map(x=>x.paths)),[['/receipts/retry2'],['/receipts/redo']]);
        assert.deepEqual(await exec(()=>fileQA.mixed.rows.map(r=>r.status)),
            ['completed','skipped','completed','unstarted','cancelled','completed','unknown','completed','failed']);
        assert.equal(await exec(sel=>!!document.querySelector(sel),scope+'[data-retry-failed]'),false);
        const upload=await exec(()=>{
            const batch=fileQA.extra=transferBook.start('upload',fileQA.server,'/receipts',fileQA.files);
            transferBook.change(batch,batch.rows[0],'failed','fixture');
            transfersPage();return batch.id;
        });
        const failure='[data-batch="'+upload+'"] [data-retry-failed]';
        await seen(failure);await click(failure);await settle();
        assert.equal(await exec(()=>fileQA.plans),2,'a failed + unstarted mixed selection must not be queued');
        await exec(()=>{fileQA.files=fileQA.files.slice(0,1);});
        await click(failure);await seen('#upSkip');
        assert.equal(await exec(()=>!!document.querySelector('#upOverwrite')),false,'retries cannot overwrite namesakes');
        await click('#upSkip');await wait('skip retained','!transferBook.busy.size&&fileQA.extra.rows[0].status==="skipped"');
        assert.deepEqual(await exec(()=>[fileQA.uploads.length,fileQA.extra.rows.map(r=>r.status)]),[4,['skipped','unstarted']]);
        console.log('PASS synthetic failed-only retry: per-row reason, selected retry, prior outputs, duplicate path, upload reselection and no overwrite');
        // A snapshot sent before a pause must not regress the receipt or
        // lock out the retry of a different file in the same batch.
        const pauseResult=await exec(async()=>{
            const q=fileQA,b=transferBook.start('download',q.server,'/receipts',['/receipts/one','/receipts/two']);
            const t={id:'pause-fixture',status:'running',direction:'download',server:q.server,
                method:'regular',name:'one',total:4096,done:128};
            transferBook.bind(b,b.rows,[t.id,'failure-fixture']);
            transferBook.event({id:'failure-fixture',status:'failed',error:'fixture'});
            window.onNative('transferProgress',t);
            q.hold=true;
            const pending=refreshTransferSnapshot();
            window.onNative('transferProgress',{...t,status:'paused'});
            q.release({live:[t],paused:[]});await pending;
            const retry=document.querySelector('[data-retry-failed="'+b.id+'"]');
            return [liveTransfers.get(t.id)?.status,b.rows.map(r=>r.status),retry?.disabled];
        });
        assert.deepEqual(pauseResult,['paused',['paused','failed'],false]);
        console.log('PASS synthetic late transfer snapshot preserves pause and leaves failed-only retry available');
    }finally{
        await exec(()=>{
            const q=fileQA;rpc=q.previous;window.confirm=q.confirm;window.rdtNative.queueUpload=q.queue;HTMLInputElement.prototype.click=q.pick;
        });
    }
};
