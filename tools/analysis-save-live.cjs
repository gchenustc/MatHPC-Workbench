'use strict';
// RDT_ANALYSIS_SAVE_ONLY=1. Simulate a storage quota failure in the isolated
// profile; a pending browser download must not release the close guard.
module.exports=async({cdp,wait,assert,click})=>{
    const q=JSON.stringify,call=(fn,...args)=>cdp.eval('('+fn+')(...'+q(args)+')');
    const field=k=>'dialog[open] [data-rs="'+k+'"]',press=k=>click(field(k));
    const note=k=>call(s=>document.querySelector(s)?.textContent,field(k));
    const edit=(k,value)=>call((s,v)=>{
        const n=document.querySelector(s);n.value=v;n.dispatchEvent(new Event('input',{bubbles:true}));
    },field(k),value);
    const close=async cls=>{
        await click(cls+'[open] [data-rs=close]');
        await wait('closed '+cls,'!document.querySelector('+q(cls)+')');
    };
    const exportAs=async(button,status,reply,expected)=>{
        const initial=await call(reply=>{fixture.output.reply=reply;return fixture.output.writes.length;},reply);
        await press(button);
        await wait('saved '+button,'fixture.output.writes.length==='+String(initial+1)+'&&!document.querySelector('+q(field(button))+').disabled');
        const label=await note(status);
        assert.match(label,expected,button+' · '+label);
        assert.doesNotMatch(label,/private-folder|never-saved/);
    };
    await wait('language ready','!!window.rdtLocale');
    await require('./electronic-save-live.cjs')({assert,call});
    for(const locale of ['zh-CN','en']){
        const en=locale==='en',pending=en?/Download requested/:/已请求下载/,absent=en?/not confirmed/:/未确认写入/;
        const cancelled=en?/cancelled/i:/已取消/,browser={downloadRequested:true,path:'never-saved.json'};
        await call(async lang=>{
            window.rdtLocale.setLanguage(lang);
            const {showReactionFreeEnergy}=await import('/structure/reaction-free-energy-view.mjs');
            const {reactionDraftKey}=await import('/structure/custom-reaction-draft.mjs');
            localStorage.removeItem(reactionDraftKey);
            const f=fixture.output={writes:[],confirm:window.confirm,set:Storage.prototype.setItem,asked:0};
            window.confirm=()=>{f.asked++;return false;};
            Storage.prototype.setItem=function(k,v){
                if(k===reactionDraftKey)throw Error('quota');
                return f.set.call(this,k,v);
            };
            f.save=async(name,text)=>{
                f.writes.push({name,text});
                if(f.reply==='wait')return new Promise((resolve,reject)=>{f.finish=resolve;f.reject=reject;});
                return f.reply;
            };
            showReactionFreeEnergy(document,{save:f.save});
        },locale);
        const draft='custom-draft-export',state='custom-draft-status';
        const guarded=async()=>{
            const kept=await call(()=>{
                const f=fixture.output,count=f.asked,editor=document.querySelector('.rs-custom-reaction');
                const stop=!editor.dispatchEvent(new Event('cancel',{cancelable:true}));
                return stop&&editor.open&&f.asked===count+1;
            });
            assert.ok(kept,'Unsaved draft must still be guarded');
        };
        await edit('custom-row-1-energy','-1');await edit('custom-row-2-energy','-0.8');
        await guarded();
        for(const [reply,expected] of [[browser,pending],[null,absent],[false,cancelled],
            [{canceled:true,path:'never-saved.json'},cancelled],[{error:'disk full',path:'never-saved.json'},/disk full/]]){
            await exportAs(draft,state,reply,expected);await guarded();
        }
        await press('custom-confirm');await press('custom-run');
        await exportAs('custom-dat','custom-note',browser,pending);
        await exportAs('custom-svg','custom-note',{path:'/private-folder/profile.svg'},/profile\.svg/);
        await guarded();
        for(const error of [true,false]){
            await call(()=>{fixture.output.reply='wait';});await press(draft);
            await wait('in-flight draft','!!fixture.output.finish');
            await edit('custom-row-2-energy',error?'-.7':'-.6');
            const warning=await note(state);
            await call(fail=>{
                const f=fixture.output;
                if(fail)f.reject(Error('old failure'));else f.finish({path:'old.json'});
                delete f.finish;delete f.reject;
            },error);
            await wait('draft ready','!document.querySelector('+q(field(draft))+').disabled');
            assert.equal(await note(state),warning);await guarded();
        }
        await exportAs(draft,state,{path:'/private-folder/updated.json'},/updated\.json/);
        assert.equal(Number(await call(()=>JSON.parse(fixture.output.writes.at(-1).text).states[1].G)),-.6);
        // A delayed disk read must not undo an edit, a reset or a more recent choice.
        const races=await call(async()=>{
            const editor=document.querySelector('.rs-custom-reaction');
            const node=key=>editor.querySelector('[data-rs="custom-'+key+'"]');
            const file=node('draft-file'),saved=JSON.parse(fixture.output.writes.at(-1).text);
            const choose=(text,delay=false)=>{
                const transfer=new DataTransfer();
                transfer.items.add(new File([text],'draft.json',{type:'application/json'}));
                file.files=transfer.files;
                let release;
                if(delay)file.files[0].text=()=>new Promise(resolve=>{release=()=>resolve(text);});
                const done=file.onchange();
                return {release,done};
            };
            const original=window.confirm,checks=[];
            let asks=0;
            try{
                window.confirm=()=>{asks++;return true;};
                const snapshot=()=>[node('temperature').value,node('draft-status').textContent,asks];
                for(const next of ['edit','corrupt','replace','late-invalid','reset']){
                    const old=choose(next==='late-invalid'?'{':JSON.stringify({...saved,T:'441'}),true);
                    if(next==='edit'){
                        const t=node('temperature');
                        t.value='376';t.dispatchEvent(new Event('input',{bubbles:true}));
                    }else if(next==='reset')node('draft-new').click();
                    else await choose(next==='corrupt'?'{':JSON.stringify({...saved,T:'552'})).done;
                    const before=snapshot();
                    old.release();await old.done;
                    checks.push({next,before,after:snapshot()});
                }
            }finally{window.confirm=original;}
            return checks;
        });
        assert.equal(races[0].before[0],'376');
        assert.equal(races[2].before[0],'552');
        for(const {before,after,next} of races)assert.deepEqual(after,before,'stale read after '+next);
        await press('custom-template');
        await wait('template','!!document.querySelector('+q(field('che-example'))+')');
        await press('che-example');await press('che-confirm');await press('che-run');
        await exportAs('che-save','che-note',browser,pending);
        await exportAs('che-svg','che-note',{path:'/private-folder/plot.svg'},/plot\.svg/);
        await close('.rs-reaction-energy');
        await call(async()=>{
            const f=fixture.output;
            Storage.prototype.setItem=f.set;window.confirm=f.confirm;
            const {showVaspThermal}=await import('/structure/vasp-thermal-view.mjs');
            showVaspThermal(document,{save:f.save});
        });
        await edit('thermal-source','300 450 900');await press('thermal-parse');await press('thermal-calc');
        const thermal='thermal-save',info='thermal-status';
        await exportAs(thermal,info,browser,pending);
        await exportAs(thermal,info,{},absent);
        await exportAs(thermal,info,{cancelled:true},cancelled);
        await exportAs(thermal,info,{error:'disk full'},/disk full/);
        await call(()=>{fixture.output.reply='wait';});await press(thermal);
        await wait('pending report','!!fixture.output.finish');
        assert.ok(await call(s=>document.querySelector(s).disabled,field(thermal)));
        await edit('thermal-source','300 450 -40');await press('thermal-parse');await press('thermal-calc');
        const error=await note(info);assert.ok(error);
        await call(()=>{fixture.output.finish({path:'old.dat'});});
        assert.equal(await note(info),error);
        assert.ok(await call(s=>document.querySelector(s).disabled,field(thermal)));
        await edit('thermal-source','300 450 900');await press('thermal-parse');await press('thermal-calc');
        await exportAs(thermal,info,{path:'/private-folder/retry.dat'},/retry\.dat/);
        await close('.rs-thermal');
    }
    console.log('PASS reaction drafts, CO2RR tables and VASP thermal corrections · denied storage, closing, retry and out-of-order writes, zh/en');
};
