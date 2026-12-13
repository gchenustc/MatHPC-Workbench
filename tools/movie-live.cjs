'use strict';
module.exports=async ctx=>{
    const {cdp,exec,assert,field,press,wait,clickText,click,lang,screenshot,fit,no,settle,fs,path,seen}=ctx;
    const get=key=>exec(k=>document.querySelector('[data-rs=mv-'+k+']')?.textContent,key);
    const set=(key,v)=>field('mv-'+key,v),tap=k=>press('mv-'+k);
    const can=()=>wait('frame ready','document.querySelector(".sc-movie[open] [data-rs=mv-render]:enabled:not([hidden])")',4000);
    const before=await exec(()=>{
        window.fixture.movies=[];
        window.rdtNative.saveStructureMovie=async(name,format,bytes)=>{
            const encoded=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(new Blob([bytes]));});
            window.fixture.movies.push({format,name,encoded});
            return {path:'/fixture-local/'+name};
        };
        return document.querySelector('.swb-frames input[type=range]').value;
    });
    await clickText('.swb [role=tab]','Export');await click('[data-work-tool=movie]');
    await click('.swb [data-work-panel=movie] .swb-primary');
    try{
        await seen('.sc-movie[open]');await set('order',true);
        await set('end',11);await set('mode','both');await set('angle',85);await set('axis','2');
        await set('fps',8);await set('stamp','frame-time');await set('dt',5);
        await set('dims','custom');await set('width',512);await set('height',320);await set('stride',2);
        await set('scrub',3);await can();await fit('.sc-movie');
        assert.match(await get('summary'),/6 frames.*0.75 s/);
        await screenshot('movie-en','.sc-movie',true);
        await tap('render');await tap('cancel');
        await wait('cancelled without a save','/Stopped/.test(document.querySelector("[data-rs=mv-note]").textContent)');
        assert.equal(await exec(()=>window.fixture.movies.length),0);
        await tap('render');await seen('[data-rs=mv-save]');
        await wait('seekable VP8','document.querySelector("[data-rs=mv-video]").readyState>=2');
        assert.ok(Math.abs((await exec(()=>document.querySelector('[data-rs=mv-video]').duration))-.75)<.01);
        await tap('save');await wait('WebM saved','fixture.movies.length===1');
        await tap('reset');await set('mode','spin');await set('format','apng');await set('alpha',true);
        await set('frames',8);await set('angle',360);await set('degrees',true);
        await can();await tap('render');await seen('[data-rs=mv-save]');
        await wait('APNG loaded','document.querySelector("[data-rs=mv-apng]").naturalWidth===512');
        await tap('save');await wait('APNG saved','fixture.movies.length===2');
        const films=await exec(()=>fixture.movies);
        for(const [i,m] of films.entries()){
            const bytes=Buffer.from(m.encoded.split(',')[1],'base64');
            assert.equal(m.format,i===0?'webm':'apng');
            if(i===0)assert.equal(bytes.readUInt32BE(0),0x1a45dfa3);
            else{assert.equal(bytes.readUInt32BE(41),8);assert.equal(bytes[25],6);}
            if(process.env.RDT_MOVIE_CHECK)await fs.writeFile(path.join(process.env.RDT_MOVIE_CHECK,'test-scene.'+m.format),bytes);
        }
        await press('close','.sc-movie');await no('.sc-movie');await lang('zh-CN');
        assert.equal(await exec(()=>document.querySelector('.swb-frames input[type=range]').value),before);
        await click('.swb [data-work-panel=movie] .swb-primary');await seen('.sc-movie[open]');
        await set('order',true);await set('mode','both');await set('angle',35);await set('stamp','frame-time');
        await set('dt',10);await set('scrub',6);await can();await settle();
        await screenshot('movie-zh','.sc-movie',true);await press('close','.sc-movie');await no('.sc-movie');
    }catch(e){console.error('MOVIE',await exec(()=>document.querySelector('[data-rs=mv-video]')?.error?.message),await get('note'),await get('summary'),await exec(()=>document.querySelector('.sc-movie')?.innerText?.slice(-380)));throw e;}
    console.log('PASS spin, time-tagged trajectory, immutable view, WebM, transparent APNG, cancellation, layouts');
}
