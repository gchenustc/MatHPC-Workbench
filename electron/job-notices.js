'use strict';
const http=require('node:http');
const captions={
    completed:['已完成','completed'],failed:['失败','failed'],timeout:['超时','timed out'],memory:['内存不足','out of memory'],
    stopped:['异常停止','stopped unexpectedly'],cancelled:['已取消','cancelled'],ended:['已结束，退出状态未知','ended, exit status unknown']
};
function noticeText(rows,locale,probe=false){
    const en=locale==='en',seen=new Map();
    if(probe)return {title:'MatHPC Workbench',content:en?'Job alerts are available.':'可以接收作业通知。',iconType:'info'};
    if(!Array.isArray(rows))return;
    for(const item of rows){
        // No server addresses, paths, command output or job names on the lock screen.
        if(!item||typeof item.id!=='string'||item.id.length>160||!Object.hasOwn(captions,item.outcome))continue;
        const pbs=item.scheduler==='pbs';
        if(pbs?!/^\d+(?:\[\d*\])?(?:\.[A-Za-z0-9_-]+)*$/.test(item.id):item.scheduler!=='slurm'||!/^\d+(?:_\d+)?$/.test(item.id))continue;
        const key=(pbs?'PBS ':'Slurm ')+item.id.split('.')[0];
        seen.set(key,{label:key+' · '+captions[item.outcome][en?1:0],ok:item.outcome==='completed'});
    }
    if(!seen.size)return;
    const entries=[...seen.values()].sort((a,b)=>Number(a.ok)-Number(b.ok));
    const lines=entries.slice(0,3).map(e=>e.label.slice(0,68));
    if(entries.length>3)lines.push(en?'+'+(entries.length-3)+' more':'另有 '+(entries.length-3)+' 项');
    return {title:'MatHPC Workbench · '+(en?'Job status':'作业状态'),content:lines.join('\n'),iconType:entries[0].ok?'info':'warning'};
}
function backgroundPoll(port){
    const body=Buffer.from(JSON.stringify({action:'pollWatches',json:'{"background":true}',id:'desktop-job-poll'}));
    return new Promise(resolve=>{
        const req=http.request({host:'127.0.0.1',port,path:'/rpc',method:'POST',timeout:90000,
            headers:{'Content-Type':'application/json','Content-Length':body.length}},res=>{
            let result='';
            res.setEncoding('utf8');
            res.on('data',chunk=>{result+=chunk;if(result.length>256*1024)req.destroy();});
            res.on('aborted',()=>resolve());res.on('error',()=>resolve());
            res.on('end',()=>{try{resolve(JSON.parse(result).value?.alerts);}catch{resolve();}});
        });
        req.on('error',()=>resolve());req.on('timeout',()=>req.destroy(Error('timeout')));
        req.end(body);
    });
}
function jobNotices({port,language,hidden,display,poll=backgroundPoll}){
    let enabled=false,background=false,checking=false,timer;
    function announce(rows,test=false){
        if(!enabled&&!test)return false;
        const info=noticeText(rows,language(),test);
        if(!info)return false;
        try{return display({...info,respectQuietTime:true})===true;}catch{return false;}
    }
    async function check(){
        if(checking||!background||!hidden())return;
        checking=true;
        try{
            const events=await poll(port);
            if(background)announce(events);
        }finally{checking=false;}
    }
    function configure(settings){
        enabled=settings?.enabled===true;background=settings?.background===true;
        if(background&&!timer){timer=setInterval(check,60000);timer.unref();}
        if(!background&&timer){clearInterval(timer);timer=undefined;}
    }
    return {announce,configure,check};
}
module.exports={jobNotices,noticeText};
