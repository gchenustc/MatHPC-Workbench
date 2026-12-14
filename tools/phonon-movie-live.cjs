'use strict';
// Run with RDT_PHASE3_ONLY=1 RDT_PHONON_MOVIE_ONLY=1 node tools/test_structure_live.js <Edge>.
// The shared fixture uses a disposable profile, loopback server and synthetic files.
const fx=require('./phonon-fixtures.cjs');

module.exports=async function phononMovieLive({fs,path,assert,cdp,click,open,wait,demo}){
    const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const seen=selector=>wait(selector,'!!document.querySelector('+JSON.stringify(selector)+')?.offsetWidth');
    const enter=(key,value)=>call((key,value)=>{
        const field=document.querySelector('[data-rs='+key+']');
        field.value=value;
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.dispatchEvent(new Event('change',{bubbles:true}));
    },key,value);
    const press=async key=>{
        const selector='[data-rs='+key+']';
        await seen(selector);
        await click(selector);
    };
    const source=fx.data({n:5}),none=fx.data({n:5,vectors:false});
    await fs.writeFile(path.join(demo,'band.yaml'),source,{flag:'wx'});
    await fs.writeFile(path.join(demo,'band.zero.yaml'),none,{flag:'wx'});
    await click('#localFolder');
    await seen('.local-name[title="band.yaml"]');
    await call(()=>{
        window.fixture.movies=[];
        window.rdtNative.saveStructureMovie=async(name,format,buffer)=>{
            const bytes=new Uint8Array(buffer);
            window.fixture.movies.push({name,format,length:bytes.length,header:[...bytes.slice(0,6)],end:bytes.at(-1)});
            return {path:name};
        };
    });
    await open('band.yaml');
    await seen('[data-rs=ph-canvas]');
    await enter('ph-q',5);await enter('ph-mode',1);await enter('ph-repeat-0',2);
    await enter('ph-speed',1);
    await press('ph-movie');
    await seen('.ph-movie-dialog');
    await call(()=>{
        document.querySelector('[data-rs=ph-movie-render]').click();
        document.querySelector('[data-rs=ph-movie-stop]').click();
    });
    await wait('cancelled rendering','document.querySelector("[data-rs=ph-movie-status]").textContent.includes("取消")');
    assert.equal(await cdp.eval('fixture.movies.length'),0);
    await press('ph-movie-render');
    await seen('[data-rs=ph-movie-save]');
    await wait('decoded VP8','document.querySelector("[data-rs=ph-movie-video]")?.readyState>=2');
    const webm=await call(async()=>{
        const video=document.querySelector('[data-rs=ph-movie-video]');
        video.pause();
        const canvas=document.createElement('canvas');
        canvas.width=video.videoWidth;canvas.height=video.videoHeight;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        async function sample(t){
            await new Promise(done=>{video.onseeked=done;video.currentTime=t;});
            ctx.drawImage(video,0,0);
            return ctx.getImageData(0,0,canvas.width,canvas.height-32).data;
        }
        const a=await sample(.04),b=await sample(.54);
        let moved=0;
        for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])>20)moved++;
        return [canvas.width,canvas.height,video.duration,moved];
    });
    assert.deepEqual(webm.slice(0,3),[800,600,1]);
    assert.ok(webm[3]>20,'observable motion in decoded VP8 frames (outside caption)');
    assert.equal(await cdp.eval('fixture.movies.length'),0);
    await press('ph-movie-save');
    await wait('WebM saved','fixture.movies.length===1');
    const first=await cdp.eval('fixture.movies[0]');
    assert.equal(first.name,'phonon-q5-mode1.webm');
    assert.deepEqual(first.header.slice(0,4),[26,69,223,163]);
    assert.ok(first.length>500);
    await enter('ph-movie-format','gif');
    assert.ok(await cdp.eval('document.querySelector("[data-rs=ph-movie-save]").hidden'));
    await press('ph-movie-render');
    await seen('[data-rs=ph-movie-save]');
    await wait('decoded GIF','document.querySelector("[data-rs=ph-movie-image]")?.naturalWidth===640');
    await press('ph-movie-save');
    await wait('GIF saved','fixture.movies.length===2');
    const second=await cdp.eval('fixture.movies[1]');
    assert.equal(second.name,'phonon-q5-mode1.gif');
    assert.deepEqual(second.header,[71,73,70,56,57,97]);
    assert.equal(second.end,59);
    assert.ok(second.length>1000);
    await click('.ph-movie-dialog [data-rs=close]');
    await wait('closed movie','!document.querySelector(".ph-movie-dialog")');
    assert.equal(await cdp.eval('document.querySelector("[data-rs=ph-q]").value'),'5');
    await click('.sc-phonon [data-rs=close]');
    await wait('closed phonons','!document.querySelector(".sc-phonon")');
    await open('band.zero.yaml');
    await seen('[data-rs=ph-unavailable]');
    assert.ok(!await cdp.eval('document.querySelector("[data-rs=ph-movie]").offsetWidth'));
    assert.equal(await fs.readFile(path.join(demo,'band.yaml'),'utf8'),source);
    assert.equal(await fs.readFile(path.join(demo,'band.zero.yaml'),'utf8'),none);
    await click('.sc-phonon [data-rs=close]');
    console.log('PASS: mode animation WebM/GIF decoded, '+webm[3]+' moving pixels, cancel and missing eigenvectors blocked writes.');
};
