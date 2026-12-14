const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const window={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/interface/scheduler.js'),'utf8'),{window});
const {status,parse,actionable,watchEvidence}=window.rdtScheduler;
test('watched jobs distinguish verified, old and missing data and expire without guessing an outcome',()=>{
    const current={server:'s',state:'RUNNING',verifiedAt:179000};
    const read=(fields={},server='s',now=180000)=>watchEvidence({...current,...fields},server,now,true);
    assert.equal(read().label,'Verified');
    assert.equal(read().expiresAt,269000);
    assert.equal(read({},'s',269000).label,'Last known');
    assert.equal(read({outcome:'completed'}).expiresAt,Infinity);
    assert.equal(read({verifiedAt:undefined}).label,'Unverified');
    assert.equal(read({state:''}).verified,false);
    assert.match(read({state:''}).detail,/State missing/);
    for(const [checkIssue,reason] of [['missing',/scheduler record/],['permission',/Permission/],['offline',/Disconnected/],['error',/Check failed/]]){
        const row=read({checkIssue});
        assert.equal(row.label,'Last known');assert.match(row.detail,reason);assert.match(row.detail,/Last verified/);
    }
    assert.equal(read({},'different').verified,false);
    assert.match(read({},'s',270000).detail,/overdue/);
    const end=read({state:'COMPLETED',outcome:'completed'},'',9999999);
    assert.equal(end.verified,true);assert.match(end.detail,/Exit code missing/);
    assert.equal(read({state:'F',outcome:'ended'},'').verified,false);
    assert.equal(watchEvidence(current,'s',180000).label,'已核实');
});
test('Slurm queue and scheduler accounting preserve names, separate steps, messages and partial output',()=>{
    const line='41|simulation|A|RUNNING|compute|2|n[0-1]|32|10:02|N/A';
    const partial=parse(line+'\r\nnote from controller\n42|test|RUNNING|normal|2|n|16|00:02|N/A\n... (输出超过 4 MB，已截断)\n','slurm');
    assert.equal(partial.rows.length,1);
    assert.equal(partial.rows[0][1],'simulation|A');
    assert.equal(partial.rows[0][6],'32');
    assert.ok(partial.truncated && partial.notes.includes('note from controller'));
    const line2='41_4|stage|COMPLETED|0:0|00:10:00|dev|1|3|node1|00:30:00';
    const data=parse([line2,line2.replace('41_4','41_4.batch'),line2.replace('41_4','41_4.0'),line2.replace('41_4','42')+'|'].join('\n'),'slurm',10);
    assert.equal(data.rows.length,2);assert.equal(data.notes.length,0);
    assert.equal(data.rows[1][9],'00:30:00');
    const combo='70_[1-40%4]';
    assert.equal(parse(line.replace('41',combo),'slurm').rows[0][0],combo);
    assert.equal(actionable('slurm',combo),false);
    assert.equal(actionable('slurm','70_4'),true);
    assert.equal(actionable('slurm','70+2'),false);
});
test('Queue, terminal and unknown job states cannot be conflated',()=>{
    for(const s of ['COMPLETED','FAILED','OUT_OF_MEMORY','CANCELLED by 4','CANCELLED+','TIMEOUT']){
        const result=status('slurm',s);
        assert.ok(result.ended && !result.cancel && !result.occupied);
    }
    assert.ok(status('slurm','RUNNING').occupied);
    assert.ok(status('slurm','REQUEUE_HOLD').queued);
    assert.ok(!status('slurm','SUSPENDED').occupied);
    assert.ok(!status('slurm','COMPLETING').cancel);
    assert.ok(!status('slurm','').cancel);
    assert.ok(!status('pbs','F').cancel);
    assert.ok(status('pbs','R').cancel);
});
test('PBS compact and extended qstat layouts keep queue, name and display time',()=>{
    const data=parse('demo:\nJob ID   Username Queue ...\n--------- ---------\n24[2].server test batch short 11 2 12 4gb 24:00 R 02:30\n25.demo phase user 00:02:00 Q hi\nnotice','pbs');
    assert.equal(data.rows.length,2);assert.equal(data.notes.length,1);
    assert.equal(data.rows[0].join('|'),'24[2].server|short|test|02:30|R|batch');
    assert.equal(data.rows[1].join('|'),'25.demo|phase|user|00:02:00|Q|hi');
});
