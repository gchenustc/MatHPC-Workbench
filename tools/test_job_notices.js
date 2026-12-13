const test=require('node:test'),assert=require('node:assert/strict');
const {jobNotices,noticeText}=require('../electron/job-notices.js');
const rows=[{scheduler:'pbs',id:'14.site',outcome:'completed',address:'private',name:'private'},
    {scheduler:'slurm',id:'10_1',outcome:'failed'},{scheduler:'pbs',id:'14.site',outcome:'completed'}];
test('job notices expose only job numbers and known outcomes',()=>{
    assert.equal(noticeText(rows,'en').content,'Slurm 10_1 · failed\nPBS 14 · completed');
    assert.match(noticeText(rows,'zh-CN').content,/失败/);
    assert.equal(noticeText([{id:'14.somewhere',outcome:'unknown',scheduler:'pbs'}],'en'),undefined);
    assert.equal(noticeText([{id:'15;test',outcome:'failed',scheduler:'slurm'}],'en'),undefined);
});
test('foreground checks, disabled alerts and overlapping background requests are suppressed',async()=>{
    let polls=0,hidden=false,shown=[];
    const api=jobNotices({hidden:()=>hidden,display:v=>{shown.push(v);return true;},language:()=>'en',poll:async()=>{polls++;return rows;}});
    assert.equal(api.announce(rows),false);
    api.configure({enabled:true,background:true});
    await api.check();assert.equal(polls,0);
    hidden=true;await Promise.all([api.check(),api.check()]);
    assert.equal(polls,1);assert.equal(shown.length,1);assert.equal(shown[0].respectQuietTime,true);
    api.configure({enabled:false,background:true});await api.check();assert.equal(shown.length,1);
    api.configure({});await api.check();assert.equal(polls,2);
    assert.equal(api.announce([],true),true);assert.equal(shown.length,2);
});
