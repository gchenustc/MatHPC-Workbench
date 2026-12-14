'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

test('portable update: Windows PowerShell 5.1 isolated staging, rejection, rollback and restart', {
    skip:process.platform!=='win32'
},()=>{
    const shell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const file=path.join(__dirname,'test_update_portable.ps1');
    const p=spawnSync(shell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],
        {windowsHide:true,shell:false,encoding:'utf8',timeout:120000});
    if(p.error) throw p.error;
    assert.equal(p.status,0,p.stdout+'\n'+p.stderr);
    assert.equal((p.stdout.match(/^PASS:/gm)||[]).length,4,p.stdout);
});
