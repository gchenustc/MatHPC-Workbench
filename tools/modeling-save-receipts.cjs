'use strict';

const assert=require('node:assert/strict');

// Use the real packer and browser fallback, but never write to Downloads.
module.exports=async function checkModelingSave(cdp,panel,action,bridge='saveCp2kArchive'){
    const check=async (mode,reply)=>{
        const result=await cdp.eval('('+ (async (panel,action,bridge,mode,reply)=>{
            const root=document.querySelector(panel);
            const button=root.querySelector(action);
            if(!button || button.disabled)throw Error('Missing export control: '+action);
            const native=window.rdtNative, original=native[bridge], click=HTMLAnchorElement.prototype.click;
            let calls=0, download='';
            try {
                HTMLAnchorElement.prototype.click=function(){
                    if(!this.href.startsWith('blob:')||!this.download)throw Error('Expected a local download');
                    download=this.download;
                    calls++;
                };
                native[bridge]=mode==='browser'?undefined:async()=>{calls++;return reply;};
                button.click();
                const start=performance.now();
                while(button.disabled && performance.now()-start<8000)await new Promise(r=>setTimeout(r,10));
                const feedback=[...root.querySelectorAll('p.swb-hint,p.swb-measure')].map(p=>p.textContent).join('\n');
                return {calls,download,feedback,disabled:button.disabled};
            } finally {
                native[bridge]=original;
                HTMLAnchorElement.prototype.click=click;
            }
        })+')(...'+JSON.stringify([panel,action,bridge,mode,reply])+')');
        assert.equal(result.calls,1,action+' '+mode+' '+result.feedback);
        assert.equal(result.disabled,false,action+' ready for retry');
        if(mode==='browser')assert.match(result.download,bridge==='saveCp2kArchive'?/\.zip$/i:/\.json$/i);
        else assert.equal(result.download,'');
        return result.feedback;
    };
    const pending=await check('browser');
    assert.match(pending,/已请求下载|Download requested/,action+' '+pending);
    assert.doesNotMatch(pending,/已保存|已另存|Saved/);
    assert.match(await check('unknown',null),/未确认写入|not confirmed/);
    assert.match(await check('cancel',{canceled:true,path:'stale.zip'}),/已取消|cancelled/i);
    assert.match(await check('failed',{ok:false,path:'stale.zip'}),/保存失败|Save failed/);
    const renamed=await check('saved',{path:'E:/private-marker/renamed.'+(bridge==='saveCp2kArchive'?'zip':'json')});
    assert.match(renamed,/已保存|Saved/);
    assert.match(renamed,/renamed\./);
    assert.doesNotMatch(renamed,/private-marker/);
};
