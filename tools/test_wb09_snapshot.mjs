import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureInputSnapshot,inputSnapshotFiles,inputSnapshotDiff,inputSnapshotContext,inputSnapshotMatchRows} from '../web/structure/input-guide.mjs';

const file=(text,name='input')=>({name,text});
const diff=(left,right)=>inputSnapshotDiff(left,right,{withContext:true});
const rows=side=>side.rows.map(row=>[row.line,row.text,row.selected]);

test('F07 frozen A → B operands are independent of the current preview and preserve file direction',()=>{
    for(const engine of ['cp2k','vasp','lammps']){
        const live=[file('start\nA-val\nlast','main'),file('A only','former')];
        const a=captureInputSnapshot(live,engine).files;
        live[0].text='start\nB-val\nlast';live[1]=file('B only','new');
        const b=captureInputSnapshot(live,engine).files;
        live[0].text='last unpinned';live.length=1;
        assert.deepEqual(inputSnapshotFiles(a,b),[
            {name:'main',kind:'changed'},{name:'former',kind:'removed'},{name:'new',kind:'added'}
        ]);
        assert.deepEqual(inputSnapshotFiles(b,a).slice(1),[{name:'new',kind:'removed'},{name:'former',kind:'added'}]);
        assert.deepEqual(diff(a.get('main'),b.get('main')).rows,[
            {line:2,text:'A-val\n',change:'remove'},{line:2,text:'B-val\n',change:'add'}
        ]);
        assert.deepEqual(inputSnapshotFiles(a,a).map(row=>row.kind),['same','same']);
    }
});

test('F08 correct source line numbers for first insertion and trailing deletion, retaining CRLF / LF / CR / no terminator',()=>{
    const result=diff('x\r\ny\nz\rend','head\nx\r\ny\nz\r');
    assert.deepEqual(result.rows,[{line:1,text:'head\n',change:'add'},{line:4,text:'end',change:'remove'}]);
    const head=inputSnapshotContext(result,0),tail=inputSnapshotContext(result,1);
    assert.deepEqual(rows(head.left),[[1,'x\r\n',false],[2,'y\n',false]]);
    assert.deepEqual(rows(head.right),[[1,'head\n',true],[2,'x\r\n',false],[3,'y\n',false]]);
    assert.equal(head.left.gap,0);assert.equal(head.right.gap,null);
    assert.deepEqual(rows(tail.left),[[2,'y\n',false],[3,'z\r',false],[4,'end',true]]);
    assert.deepEqual(rows(tail.right),[[3,'y\n',false],[4,'z\r',false]]);
    assert.equal(tail.right.gap,4);assert.equal(tail.right.total,4);
});

test('F08 middle rows use real shifted line numbers, not equal-number matches; searched text excludes context',()=>{
    const left='alpha\nprevious\ndrop!\nAFTER\nend\n';
    const right='insert!\nalpha\nprevious\nAFTER\nend\n';
    const result=diff(left,right);
    const drop=inputSnapshotContext(result,1);
    assert.deepEqual(result.rows.map(r=>[r.change,r.line]),[['add',1],['remove',3]]);
    assert.deepEqual(rows(drop.left),[[1,'alpha\n',false],[2,'previous\n',false],[3,'drop!\n',true],[4,'AFTER\n',false],[5,'end\n',false]]);
    assert.deepEqual(rows(drop.right),[[2,'alpha\n',false],[3,'previous\n',false],[4,'AFTER\n',false],[5,'end\n',false]]);
    assert.equal(drop.right.gap,3);
    assert.deepEqual(inputSnapshotMatchRows(result,'previous'),[]);
    assert.deepEqual(inputSnapshotMatchRows(result,'drop!'),[1]);
});

test('F08 handles entirely absent side, present blank line and changed newline without phantom rows',()=>{
    const blank=inputSnapshotContext(diff('','\n'),0);
    assert.deepEqual(blank.left,{gap:0,total:0,rows:[]});
    assert.deepEqual(blank.right,{gap:null,total:1,rows:[{line:1,text:'\n',selected:true}]});
    const newline=diff('x\r\n','x\n');
    assert.deepEqual(rows(inputSnapshotContext(newline,0).left),[[1,'x\r\n',true]]);
    assert.deepEqual(rows(inputSnapshotContext(newline,1).right),[[1,'x\n',true]]);
    assert.equal(inputSnapshotContext(diff('same','same'),0),null);
    assert.equal(inputSnapshotContext(inputSnapshotDiff('a','b'),0),null);
    for(const i of [-1,0.5,undefined,NaN,1e20])assert.equal(inputSnapshotContext(newline,i),null);
});

test('F08 respects existing bounds and only yields bounded context, even with positional fallback',()=>{
    assert.equal(diff('x'.repeat(65537),'y'),null);
    assert.equal(diff('x\n'.repeat(40001),''),null);
    assert.equal(diff('x'.repeat(2_000_001),''),null);
    const value=diff('x\n'.repeat(1001),'y\n'.repeat(1001));
    assert.equal(value.coarse,true);
    const context=inputSnapshotContext(value,1000);
    assert.equal(context.left.gap,null);assert.equal(context.right.gap,500);
    assert.deepEqual(context.left.rows.map(row=>row.line),[499,500,501,502,503]);
    assert.deepEqual(context.right.rows.map(row=>row.line),[499,500,501,502]);
});
