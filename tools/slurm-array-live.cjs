'use strict';
module.exports=async({sid,exec,cdp,wait,assert,click,press,field,seen,fit,lang,screenshot,settle})=>{
    await exec(id=>{
        const original=rpc;
        window.arrQA={history:0,archives:[],submits:0};
        rpc=async(op,data,...args)=>{
            if(op==='submitJob'){arrQA.submits++;throw Error('Unexpected submission');}
            if(op==='jobHistory'){
                arrQA.history++;
                if(data.server!==id||data.scheduler!=='slurm')throw Error('target');
                return {text:['COMPLETED','TIMEOUT','CANCELLED','RUNNING','FAILED'].map((s,i)=>
                    '351_'+i+'|demo|'+s+'|0:0|01:11:02|example|1|1|node|400').join('\n')};
            }
            return original(op,data,...args);
        };
        window.rdtNative.saveCp2kArchive=async(name,bytes,kind)=>{
            arrQA.archives.push({name,kind,raw:new TextDecoder().decode(bytes)});return {cancelled:false};
        };
        db.connectedId=serverId=id;jobsPage();
    },sid);
    assert.equal(await exec(()=>!!document.querySelector('#jobFlow')),false);
    for(const locale of ['zh-CN','en']){
        await lang(locale);await click('#jobArray');await seen('.rd-array');
        const value=s=>exec(k=>document.querySelector('[data-rs=array-'+k+']').textContent,s);
        await field('array-cases','0|one\n1|../two');
        assert.ok(await exec(()=>document.querySelector('[data-rs=array-export]').disabled));
        const list=Array.from({length:6},(_,i)=>i+'|run '+i+'|T='+(300+i*50)).join('\n');
        await field('array-cases',list);await field('array-after','350');
        assert.match(await value('preview'),/--array=0-5%4/);
        await press('array-export');await settle();
        const map=await exec(()=>{
            const raw=arrQA.archives.at(-1).raw;
            return JSON.parse(raw.slice(raw.indexOf('{\n  "schema"'),raw.indexOf('\n}\n')+2));
        });
        assert.equal(map.cases.length,6);
        await field('array-mode','retry');await field('array-parent','351');
        await exec(data=>{
            const file=document.querySelector('[data-rs=array-import]'),dt=new DataTransfer();
            dt.items.add(new File([JSON.stringify(data)],'array-map.json'));
            file.files=dt.files;file.dispatchEvent(new Event('change'));
        },map);
        await wait('read mapped history','!document.querySelector("[data-rs=array-read]").disabled');
        await press('array-read');await wait('retry only','!document.querySelector("[data-rs=array-export]").disabled');
        const preview=await value('preview');
        assert.match(preview,/--array=1-2,4%3/);
        assert.match(preview,/--dependency=afterok:350/);
        assert.doesNotMatch(preview,/run [035]/);
        assert.match(await value('review'),/UNKNOWN/);
        await screenshot('30-array-'+locale,'.rd-array',true);
        await fit('.rd-array',[[1360,850,1],[390,740,1],[320,640,1]]);
        await press('array-export');await settle();
        const archive=await exec(()=>arrQA.archives.at(-1));
        assert.equal(archive.kind,'campaign');assert.ok(archive.raw.includes(preview));
        await field('array-parent','352');
        assert.equal(await value('preview'),'');
        assert.ok(await exec(()=>document.querySelector('[data-rs=array-export]').disabled));
        await press('close','.rd-array');await settle();
    }
    assert.deepEqual(await cdp.eval('[arrQA.history,arrQA.archives.length,arrQA.submits]'),[2,4,0]);
    console.log('PASS Slurm array ZIP, independent cases, history-only retries, narrow layout and no submissions');
};
