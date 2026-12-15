'use strict';
// Synthetic scheduler/transfer snapshots. Run the desktop's actual render helpers
// against inert view objects. No server, scheduler, file transfer or RPC is used.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=name=>fs.readFileSync(path.resolve(__dirname,'../web',name),'utf8');
const html=read('index.html');
const dict=JSON.parse(read('i18n/en.json')).strings;
const part=(from,to)=>{
    const start=html.indexOf('function '+from+'(');
    const end=html.indexOf('function '+to+'(',start);
    assert.ok(start>=0&&end>start,from+' to '+to);
    return html.slice(start,end).replace(/async\s*$/,'');
};
function create(){
    const s={window:{},transferRequests:new Map(),transferCancelRequests:new Set(),CSS:{escape:String},
        esc:String,sname:String,size:String,basename:String};
    vm.runInNewContext(read('interface/scheduler.js'),s);
    s.rdtScheduler=s.window.rdtScheduler;
    vm.runInNewContext(part('jobGuidance','jobsPage')+part('transferGuidance','requestTransfer')+part('transferCard','transferRow'),s);
    return s;
}
test('Scheduler state is not convergence: Slurm/PBS, terminal, queued, finishing, held and unknown',()=>{
    const {jobGuidance:j}=create();
    for(const [kind,state,word] of [
        ['pbs','R',/日志/],['pbs','F',/不能再取消/],['pbs','H',/等待调度/],['pbs','S',/挂起/],
        ['slurm','COMPLETING',/收尾/],['slurm','STAGE_OUT',/收尾/],['slurm','STOPPED',/挂起/],
        ['slurm','SUSPENDED',/挂起/],['slurm','COMPLETED',/收敛信息/],['slurm','TIMEOUT',/退出码/],
        ['slurm','PD',/等待调度/],['slurm','RUNNING',/日志/],['slurm','??',/尚未确认/]
    ]){
        const [v,...extra]=j(kind,state,'/work','/work/log');
        assert.match(v,word);assert.ok(dict[v]);assert.doesNotMatch(dict[v],/[\u3400-\u9fff]/);assert.equal(extra.length,0);
    }
    assert.match(j('slurm','R','/work','/work/%j.log')[1],/打开工作目录/);
    assert.match(j('pbs','F',null,'/work/log')[1],/工作目录的绝对路径/);
    const v=j('pbs','<script>',null,'../log');
    assert.match(v[1],/工作目录和输出路径/);assert.doesNotMatch(v.join(''),/<script>/);
});
test('Resume, cleanup, drag, verify and publish cards are distinct and localized',()=>{
    const s=create(), t={id:'x',name:'sample',status:'paused',method:'regular',done:1,total:1};
    for(const [changes,key] of [
        [{},/SHA-256/],[{cleanup:true},/不能续传/],[{status:'prepared',method:'drag'},/再次拖动/],
        [{status:'running',phase:'source'},/源文件/],[{status:'running',phase:'prefix'},/已传部分/],
        [{status:'running',phase:'single'},/重新下载/],[{status:'running',phase:'verify'},/100%/],
        [{status:'running',phase:'sftp-check'},/校验和保存/],[{status:'running',phase:'publish'},/不能暂停或取消/],
        [{status:'running',phase:'copy',canPause:true},/取消与暂停/],[{status:'running',phase:'copy',canPause:false},/续传点/]
    ]){
        const x={...t,...changes},m=s.transferGuidance(x);
        assert.match(m,key);assert(dict[m]);assert.doesNotMatch(dict[m],/[\u3400-\u9fff]/);
        assert(s.transferCard(x).includes(m));
    }
    assert.equal(s.transferGuidance({...t,status:'queued'}),'');
    s.transferRequests.set('x','resumeTransfer');assert.match(s.transferGuidance(t),/暂不可用/);
    s.transferRequests.clear();s.transferCancelRequests.add('x');assert.match(s.transferGuidance(t),/暂不可用/);
});
test('100% during verification is not a receipt; action changes require a fresh card',()=>{
    const s=create(),note={hidden:true},bar={setAttribute(k,v){this[k]=v;}},button={};
    const nodes={'[data-transfer-note]':note,'[data-transfer=pauseTransfer]':button,'.pbar':bar,'.pfill':{style:{}},'[data-progress-size]':{},'[data-progress-text]':{}};
    const card={querySelector:q=>nodes[q]};
    s.$=()=>({querySelector:()=>card});
    const t={id:'x',status:'running',phase:'copy',method:'regular',canPause:true,total:4,done:4};
    assert(s.updateTransferCard(t));assert.match(note.textContent,/取消与暂停/);
    assert(s.updateTransferCard({...t,phase:'verify'}));assert.match(note.textContent,/100%/);
    assert.equal(note.hidden,false);assert.equal(bar['aria-valuenow'],'100');
    assert.equal(s.updateTransferCard({...t,canPause:false}),false,'changed controls need a fresh card');
    assert.equal(s.updateTransferCard({...t,phase:'publish'}),false);
});
