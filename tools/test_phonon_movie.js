'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const {data,outcar}=require('./phonon-fixtures.cjs');
const core=import('../web/structure/phonon-data.mjs');
const movie=import('../web/structure/phonon-movie.mjs');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' ≠ '+b);

test('a diatomic crystal oscillates in the selected eigenmode and q phase, never a rotating static structure',async()=>{
    const {parsePhonopy,makePhononMode}=await core;
    const {planPhononMovie}=await movie;
    const d=parsePhonopy(data()),before=structuredClone(d);
    const mode=makePhononMode(d,16,0,[2,1,1]);
    for(const format of ['webm','gif']){
        const plan=planPhononMovie({mode,format,amplitude:.7,speed:.5,phase:0});
        close(plan.seconds,2);
        const first=plan.sample(0),quarter=plan.sample(plan.count/4),half=plan.sample(plan.count/2);
        assert.deepEqual(first.cell,quarter.cell);
        close(first.atoms[0].position[0],.7);
        close(first.atoms[2].position[0],4-.7);
        close(quarter.atoms[0].position[0],0);
        close(quarter.atoms[1].position[0],2+.35);
        close(half.atoms[0].position[0],-.7);
        assert.notDeepEqual(plan.sample(plan.count-1),first);
        assert.throws(()=>plan.sample(plan.count),/sample/);
        assert.throws(()=>plan.sample(-1),/sample/);
    }
    assert.deepEqual(d,before);
});

test('preserve VASP mass scaling and starting phase; reject missing modes and invalid parameters',async()=>{
    const {makePhononMode,parsePhonopy,parseVaspPhonon}=await core;
    const {planPhononMovie,phononGifEncoder}=await movie;
    const source=parseVaspPhonon(outcar(true)),mode=makePhononMode(source,0,5);
    const options={mode,amplitude:.5,speed:1,phase:Math.PI,format:'webm'};
    const frame=planPhononMovie(options).sample(0);
    close(frame.atoms[0].position[0],-.5);
    close(frame.atoms[1].position[0],1.75);
    for(const bad of [{mode:null},{amplitude:0},{amplitude:3.01},{speed:0},{speed:3.1},{phase:NaN},{format:'avi'}])
        assert.throws(()=>planPhononMovie({...options,...bad}));
    assert.throws(()=>makePhononMode(parsePhonopy(data({vectors:false})),0,0));
    for(const speed of [.05,.083,.33,.85,1.53,3]){
        for(const format of ['webm','gif']){
            const plan=planPhononMovie({...options,speed,format});
            assert.ok(plan.count>=12 && plan.count<=240);
            assert.ok(plan.width<=800 && plan.height<=600);
            assert.ok(Math.abs(plan.seconds*speed-1)<.04);
            if(format==='gif')assert.doesNotThrow(()=>phononGifEncoder(plan));
        }
    }
    for(const bad of [{height:481},{width:641},{seconds:Infinity},{count:241}])
        assert.throws(()=>phononGifEncoder({width:300,height:300,count:24,seconds:1,...bad}),/size/);
});

test('the exporter updates per-frame arrows, fixes the camera, and aborts without a partial movie',async()=>{
    const {parsePhonopy,makePhononMode}=await core;
    const {renderPhononMovie}=await movie;
    const mode=makePhononMode(parsePhonopy(data()),0,0);
    const control=new AbortController();
    const draws=[];
    const view={settings:{vectors:['stale']},draw(canvas,settings){draws.push(settings);}};
    const ctx={save(){},restore(){},fillRect(){},fillText(){},getImageData:()=>({data:new Uint8ClampedArray(640*480*4)})};
    const canvas={getContext:()=>ctx};
    await assert.rejects(renderPhononMovie({view,mode,amplitude:.2,speed:.5,arrows:true},'gif',canvas,
        control.signal,i=>{if(i===2)control.abort();}),e=>e.name==='AbortError');
    assert.equal(draws.length,2);
    for(const draw of draws){
        assert.equal(draw.angle,undefined);
        assert.deepEqual(draw.settings.vectors[0].from,mode.sites[0].origin);
        assert.deepEqual(draw.settings.vectors[0].to,draw.source.atoms[0].position);
    }
    assert.notDeepEqual(draws[0].source,draws[1].source);
    assert.deepEqual(view.settings.vectors,['stale']);
});

// Independent GIF89a decoder for the encoder's bounded 9-bit dictionary.
function readFrame(stream){
    let pos=0,buffer=0,bits=0,next,previous;
    const table=Array.from({length:256},(_,i)=>[i]),pixels=[];
    for(;;){
        while(bits<9){assert.ok(pos<stream.length);buffer|=stream[pos++]<<bits;bits+=8;}
        const code=buffer&511;buffer>>>=9;bits-=9;
        if(code===256){next=258;previous=null;continue;}
        if(code===257)return pixels;
        assert.ok(code<=next && next<512);
        const entry=code===next?[...previous,previous[0]]:table[code];
        pixels.push(...entry);
        if(previous)table[next++]=[...previous,entry[0]];
        previous=entry;
    }
}
test('GIF frames decode across dictionary resets, preserve timing and omit any partial output',async()=>{
    const {phononGifEncoder}=await movie;
    const gif=phononGifEncoder({width:128,height:96,count:3,seconds:.16});
    assert.throws(()=>gif.finish(),/incomplete/);
    assert.throws(()=>gif.add(new Uint8Array(1)),/size/);
    const frames=[];
    for(let n=0;n<3;n++){
        const pixels=new Uint8Array(128*96*4),indices=[];
        for(let i=0;i<128*96;i++){
            const x=(i*17+i*i*31+n*11)%216,r=Math.floor(x/36),g=Math.floor(x/6)%6,b=x%6;
            pixels.set([r*51,g*51,b*51,255],i*4);
            indices.push(r===g && g===b?216+Math.round(r*39/5):x);
        }
        gif.add(pixels);frames.push(indices);
    }
    const blob=gif.finish(),bytes=Buffer.from(await blob.arrayBuffer());
    assert.equal(blob.type,'image/gif');
    assert.equal(bytes.toString('ascii',0,6),'GIF89a');
    assert.equal(bytes.readUInt16LE(6),128);
    assert.equal(bytes.readUInt16LE(8),96);
    assert.equal(bytes.toString('ascii',784,795),'NETSCAPE2.0');
    let pos=800,total=0;
    for(const expected of frames){
        assert.equal(bytes[pos],33);assert.equal(bytes[pos+1],249);total+=bytes.readUInt16LE(pos+4);
        assert.equal(bytes[pos+8],44);assert.equal(bytes[pos+18],8);pos+=19;
        const stream=[];
        while(bytes[pos]){const n=bytes[pos++];stream.push(...bytes.subarray(pos,pos+n));pos+=n;}
        pos++;
        assert.deepEqual(readFrame(stream),expected);
    }
    assert.equal(total,16);assert.equal(bytes[pos],59);assert.equal(pos+1,bytes.length);
});
