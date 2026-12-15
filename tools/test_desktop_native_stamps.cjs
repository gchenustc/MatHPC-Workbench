'use strict';
// Synthetic files only. The QA caller supplies the expected commit independently.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {expectedCommits,checkStamps}=require('./test_desktop_native.cjs');
const sha='a12bc3d4'.repeat(5);
const empty=expectedCommits([]);
const local=expectedCommits(['--local-commit',sha]);
const release=expectedCommits(['--release-commit',sha.toUpperCase()]);
function scratch(t){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'mathpc-qa-stamps-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    return {root,localFile:path.join(root,'LOCAL-SOURCE-COMMIT.txt'),releaseFile:path.join(root,'RELEASE-COMMIT.txt')};
}
test('native QA: full SHA must be supplied explicitly, one origin only',()=>{
    assert.deepEqual(empty,{localCommit:'',releaseCommit:''});
    assert.deepEqual(local,{localCommit:sha,releaseCommit:''});
    assert.deepEqual(release,{localCommit:'',releaseCommit:sha});
    for(const args of [['--commit',sha],['--local-commit'],['--local-commit',sha.slice(0,7)],
        ['--local-commit','g'.repeat(40)],['--release-commit',sha+' '],
        ['--release-commit',sha,'--local-commit',sha],['--local-commit',sha,'--local-commit',sha]])
        assert.throws(()=>expectedCommits(args),/exactly one/);
});
test('native QA: unstamped is default, local stamp must match the requested commit',t=>{
    const {root,localFile}=scratch(t);
    checkStamps(root,empty);
    assert.throws(()=>checkStamps(root,local),/Missing/);
    fs.writeFileSync(localFile,sha+'\r\n');
    checkStamps(root,local);
    assert.throws(()=>checkStamps(root,empty),/Unexpected/);
    assert.throws(()=>checkStamps(root,release),/Unexpected/);
    fs.writeFileSync(localFile,'b'.repeat(40));
    assert.throws(()=>checkStamps(root,local),/Wrong/);
});
test('native QA: a release stamp cannot hide a local, malformed or extra marker',t=>{
    const {root,localFile,releaseFile}=scratch(t);
    for(const bad of ['',sha+'x',' '.repeat(129)+sha]){
        fs.writeFileSync(releaseFile,bad);
        assert.throws(()=>checkStamps(root,empty),/Unexpected/);
        assert.throws(()=>checkStamps(root,release),/Wrong|invalid/);
    }
    fs.writeFileSync(releaseFile,sha.toUpperCase()+'\n');
    checkStamps(root,release);
    assert.throws(()=>checkStamps(root,local),/Missing/);
    fs.writeFileSync(localFile,sha);
    for(const expected of [local,release,empty])assert.throws(()=>checkStamps(root,expected),/Unexpected/);
});
