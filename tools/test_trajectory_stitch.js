'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const modules=Promise.all([import('../web/structure/trajectory-stitch.mjs'),import('../web/structure/md.mjs')]);
function frame(step,{units='metal',time,id='9007199254740993',type=2,x=2,y=1,z=0,custom='keep',reverse=false,
    box='pp pp pp',size=10,columns='id type x y z c_value'}={}){
    const rows=['1 1 0 0 0 A',[id,type,x,y,z,custom].join(' ')];
    return [
        ...(units?['ITEM: UNITS',units]:[]),
        ...(time!=null?['ITEM: TIME',time]:[]),
        'ITEM: TIMESTEP',step,'ITEM: NUMBER OF ATOMS',2,'ITEM: BOX BOUNDS '+box,'0 '+size,'0 10','0 10',
        'ITEM: ATOMS '+columns,...(reverse?rows.reverse():rows),''
    ].join('\n');
}
const dump=(...steps)=>steps.map(s=>frame(s)).join('');
const files=(...texts)=>texts.map((text,i)=>({name:'piece-'+(i+1)+'.dump',text}));
async function blocked(a,b,code,options){
    const [{previewStitch,stitchReady}]=await modules;
    const {report,blob}=previewStitch(files(a,b),options);
    assert.equal(report.complete,false,code);
    assert.equal(blob,null);
    assert.equal(report.conflict.code,code,JSON.stringify(report.conflict));
    assert.equal(stitchReady(report,{units:true,gaps:true}),false);
    return report.conflict;
}

test('Multi-frame overlaps respect order, exact large IDs, extra fields, and originals',async()=>{
    const [{previewStitch,stitchReady},{parseLammps}]=await modules;
    const input=files('\uFEFF'+dump(0,10,20).replace(/\n/g,'\r\n'),
        frame(10,{reverse:true})+frame(20,{x:2.0000001})+frame(30,{units:''}),
        frame(30)+frame(40,{size:12}).trimEnd());
    const copy=structuredClone(input),{report,blob}=previewStitch(input);
    assert.deepEqual(input,copy);
    assert.equal(stitchReady(report),true,JSON.stringify(report.conflict));
    assert.deepEqual(report.output,{frames:5,first:0,last:40});
    assert.deepEqual(report.duplicates.map(v=>v.step),[10,20,30]);
    assert.deepEqual(report.segments.map(r=>r.kept),[3,1,1]);
    assert.equal(report.stride,10);
    assert.equal(report.strideSource,'inferred');
    const text=await blob.text();
    assert.equal(text,dump(0,10,20)+frame(30,{units:''})+frame(40,{size:12}));
    const read=parseLammps(text);
    assert.deepEqual([0,1,2,3,4].map(i=>read.stepAt(i)),[0,10,20,30,40]);
    assert.equal(read.getFrame(4).atoms[1].id,'9007199254740993');
    assert.equal(read.getFrame(4).cell[0][0],12);
});
test('Geometry uses native Cartesian distance, including scaled and image coordinates',async()=>{
    const [{previewStitch}]=await modules;
    const scaled=(step,x)=>frame(step,{x,columns:'id type xs ys zs c_value'});
    await blocked(scaled(0,.2),scaled(0,.2000005),'position');
    await blocked(frame(0),frame(0,{x:2.0000008,y:1.0000008}),'position');
    await blocked(frame(0),frame(0,{x:2.000001}),'position',{tolerance:0});
    await blocked(frame(0),frame(0,{size:10.01}),'box');
    const images=(n,size)=>frame(n,{size,columns:'id type x y z c_value ix iy iz'})
        .replace('0 0 0 A','0 0 0 A 10 0 0').replace('0 keep','0 keep 10 0 0');
    await blocked(images(0,10),images(0,10.0000005),'position');
    assert.equal(previewStitch(files(frame(0),frame(0,{x:2.0000005}))).report.complete,true);
});
test('Conflicting overlaps cannot drop custom values; step and segment are reported',async()=>{
    const conflict=await blocked(dump(0,10),frame(10,{custom:'different'})+frame(20),'properties');
    assert.equal(conflict.segment,2);
    assert.equal(conflict.step,10);
    assert.equal(conflict.detail,'9007199254740993');
    await blocked(dump(0,10),frame(10,{x:3}),'position');
    await blocked(dump(0,10),frame(20,{columns:'id type x y z c_new'}),'columns');
});
test('First conflict points to the retained source, exact large IDs, physical lines and original tokens',async()=>{
    const [{previewStitch,stitchReady}]=await modules;
    const input=files(dump(0,10,20),dump(10,20),frame(10,{custom:'other',reverse:true})+frame(20));
    input[0].name='C:\\private\\first.dump';input[2].name='/local/restart.dump';
    const before=structuredClone(input),{report,blob,excerpts}=previewStitch(input);
    assert.deepEqual(input,before);
    assert.equal(blob,null);
    assert.equal(stitchReady(report,{units:true,gaps:true}),false);
    const c=report.conflict.comparison;
    assert.equal(c.column,'c_value');
    assert.equal(c.rule,'exact-token');
    assert.deepEqual([c.left.segment,c.left.name,c.left.frame,c.left.step,c.left.atomId,c.left.value],
        [1,'first.dump',2,10,'9007199254740993','keep']);
    assert.deepEqual([c.right.segment,c.right.name,c.right.frame,c.right.step,c.right.atomId,c.right.value],
        [3,'restart.dump',1,10,'9007199254740993','other']);
    assert.equal('tolerance' in c,false);
    assert.equal('difference' in c,false);
    for(const [key,i] of [['left',0],['right',2]]){
        assert.equal(input[i].text.split('\n')[c[key].line-1],excerpts[key][1]);
        assert.match(excerpts[key][1],/^9007199254740993 /);
    }
    assert.doesNotMatch(JSON.stringify(report),/private|\/local|9007199254740993 2 2 1 0/);
});
test('Geometry diagnostics compare the real Cartesian norm or box component, never single-axis tolerances',async()=>{
    const pair=await blocked(dump(0,10),frame(10,{x:2.0000008,y:1.0000008,reverse:true}),'position');
    const c=pair.comparison;
    assert.equal(c.column,'x, y');
    assert.deepEqual(c.left.value,[2,1,0]);
    assert.deepEqual(c.right.value,[2.0000008,1.0000008,0]);
    assert.equal(c.rule,'cartesian-distance');
    assert.equal(c.tolerance,1e-6);
    assert.ok(c.difference>c.tolerance&&c.difference<1.14e-6);
    const scaled=x=>frame(10,{x,columns:'id type xs ys zs c_value'});
    const {comparison:scaledConflict}=await blocked(scaled(.2),scaled(.2000005),'position');
    assert.equal(scaledConflict.column,'xs');
    assert.deepEqual(scaledConflict.left.tokens,[{name:'xs',value:'0.2'}]);
    assert.deepEqual(scaledConflict.right.tokens,[{name:'xs',value:'0.2000005'}]);
    assert.equal(scaledConflict.left.value[0],2);
    assert.ok(Math.abs(scaledConflict.difference-5e-6)<1e-12);
    const image=ix=>frame(10,{columns:'id type x y z c_value ix iy iz'})
        .replace('0 0 0 A','0 0 0 A 0 0 0').replace('0 keep','0 keep '+ix+' 0 0');
    const {comparison:unwrapped}=await blocked(image(0),image(1),'position');
    assert.equal(unwrapped.column,'ix');
    assert.equal(unwrapped.rule,'unwrapped-distance');
    assert.equal(unwrapped.difference,10);
    const {comparison:box}=await blocked(frame(0),frame(0,{size:11}),'box',{tolerance:0});
    assert.deepEqual([box.column,box.left.value,box.right.value,box.difference,box.tolerance],['BOX BOUNDS · a.x',10,11,1,0]);
    assert.equal('atomId' in box.left,false);
});
test('Exact fields remain strict across TIME, token formatting, identity and schema changes',async()=>{
    const exact=await blocked(frame(0,{custom:'1.0'}),frame(0,{custom:'1.00'}),'properties',{tolerance:20});
    assert.deepEqual([exact.comparison.left.value,exact.comparison.right.value,exact.comparison.difference],['1.0','1.00',0]);
    assert.equal('tolerance' in exact.comparison,false);
    for(const [opts,code,column] of [[{type:3},'identity','type'],[{id:'9007199254740994'},'identity','id'],
        [{columns:'id type x y z c_new'},'columns','ITEM: ATOMS #6'],[{units:'real'},'units','UNITS']]){
        const {comparison}=await blocked(dump(0,10),frame(10,opts),code);
        assert.equal(comparison.column,column);
        assert.deepEqual([comparison.left.frame,comparison.right.frame],[2,1]);
        assert.equal('difference' in comparison,false);
        assert.equal('tolerance' in comparison,false);
    }
    const {comparison}=await blocked(frame(0,{time:1}),frame(0,{time:2}),'time');
    assert.deepEqual([comparison.column,comparison.difference,comparison.rule],['TIME',1,'exact']);
    assert.equal('tolerance' in comparison,false);
});
test('Identity, duplicate IDs, boundary flags, declared units and counts are mandatory checks',async()=>{
    await blocked(frame(0),frame(10,{id:'9007199254740992'}),'identity');
    await blocked(frame(0),frame(10,{type:4}),'identity');
    await blocked(frame(0),frame(10,{id:1}),'parse');
    await blocked(frame(0),frame(10,{id:0}),'ids');
    await blocked(frame(0),frame(10,{columns:'index type x y z c_value'}),'ids');
    await blocked(frame(0),frame(10,{box:'ff pp pp'}),'boundary');
    await blocked(frame(0),frame(10,{box:''}),'boundary');
    await blocked(frame(0),frame(10,{units:'real'}),'units');
    await blocked(frame(0),frame(10,{units:''}),'units');
    await blocked(frame(0),frame(10)+frame(20,{units:'real'}),'units');
    await blocked(frame(0),frame(10).replace('ATOMS\n2','ATOMS\n1').replace(/9007199.*\n/,'') ,'count');
});
test('No inferred offset, internal resets or skipped steps within an overlap',async()=>{
    await blocked(dump(10,20),dump(0,10),'order');
    await blocked(dump(0,10,20),dump(10,30),'order');
    await blocked(dump(0,10,20),dump(0,10),'order');
    await blocked(dump(0,10),dump(20,15),'step');
    await blocked(dump(0,10),dump(20,20),'step');
    await blocked(frame(0,{time:1}),frame(10,{time:0}),'time');
    await blocked(frame(0,{time:1}),frame(10),'time');
    await blocked(frame(0,{time:1}),frame(0,{time:2}),'time');
});
test('Irregular stride/unknown units require separate acknowledgement, never insert frames',async()=>{
    const [{previewStitch,stitchReady}]=await modules;
    const native=n=>frame(n,{units:''});
    const input=files(native(0)+native(10),native(30)+native(43));
    const {report,blob}=previewStitch(input,{stride:10});
    assert.equal(report.strideSource,'explicit');
    assert.deepEqual(report.gaps.map(g=>g.missing),[1,null]);
    assert.deepEqual(report.requires,['units','gaps']);
    assert.equal(stitchReady(report,{units:true}),false);
    assert.equal(stitchReady(report,{gaps:true}),false);
    assert.equal(stitchReady(report,{units:true,gaps:true}),true);
    assert.equal(await blob.text(),input.map(s=>s.text).join(''));
    assert.deepEqual(previewStitch(files(frame(0),frame(40))).report.requires,['gaps']);
    assert.equal(previewStitch(files(dump(0,10),dump(40,50))).report.gaps[0].missing,2);
});
test('Reject truncated tails, binary data, unsafe budgets and invalid options',async()=>{
    const [{previewStitch,STITCH_LIMITS}]=await modules;
    await blocked(frame(0),frame(10)+'ITEM: TIMESTEP\n20\n','incomplete');
    await blocked(frame(0),'\0bad','text');
    await blocked(frame(0),frame(10),'stride',{stride:0});
    await blocked(frame(0),frame(10),'tolerance',{tolerance:NaN});
    await blocked(frame(0),frame(10),'tolerance',{tolerance:-1});
    await blocked(frame(0),frame(10).replace('ATOMS\n2','ATOMS\n100001'),'limits');
    await blocked(frame(0),'x'.repeat(STITCH_LIMITS.lineLength+1),'limits');
    assert.equal(previewStitch(files(frame(0))).report.conflict.code,'files');
    assert.equal(previewStitch(files(...Array(STITCH_LIMITS.files+1).fill(frame(0)))).report.conflict.code,'files');
});

test('Preview worker reads local File clones, returns a Blob, rejects corrupt UTF-8',async()=>{
    const {File}=require('node:buffer');
    const original=globalThis.self;
    let message;
    try{
        globalThis.self={postMessage:value=>{message=structuredClone(value);}};
        await import('../web/structure/trajectory-stitch-worker.mjs');
        const a=new File([dump(0,10)],'a.dump'),b=new File([dump(10,20)],'b.dump');
        await self.onmessage({data:{files:[a,b],options:{}}});
        assert.equal(message.report.complete,true);
        assert.equal(await message.blob.text(),dump(0,10,20));
        const corrupt=new File([new Uint8Array([255])],'invalid.dump');
        await self.onmessage({data:{files:[a,corrupt],options:{}}});
        assert.deepEqual(message,{error:'text',segment:2});
    }finally{
        if(original===undefined)delete globalThis.self;
        else globalThis.self=original;
    }
});
