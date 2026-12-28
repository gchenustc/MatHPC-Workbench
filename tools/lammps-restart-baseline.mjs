import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

// Keep the old whole-project digests. Check the exact added script and
// checklist bytes independently before removing only those two insertions.
export function beforeRestartChecks(files,expectedDigest){
    const script=files.find(f=>f.name==='in.continue').text;
    const checklist=files.find(f=>f.name==='CHECKLIST.txt').text;
    const guards=/^read_restart restart\.final\n((?:if "[^\n]+\n)+)/m.exec(script)?.[1];
    const advice=/^Continuation checks [^\n]+\nContinuation stops [^\n]+\nVerify unit style [^\n]+\n/m.exec(checklist)?.[0];
    assert.ok(guards&&advice,'Missing continuation checks or instructions');
    assert.equal(createHash('sha256').update(guards+'\0'+advice).digest('hex'),expectedDigest);
    return files.map(f=>{
        if(f.name==='in.continue')return {...f,text:f.text.replace(guards,'')};
        if(f.name==='CHECKLIST.txt')return {...f,text:f.text.replace(advice,'')};
        return f;
    });
}
