import test from 'node:test';
import assert from 'node:assert/strict';
import {pastedTable,pastedLine,tableByteLimit} from '../web/structure/plot-paste.mjs';
import {readPlotTable,plotTableCurves} from '../web/structure/plot-data.mjs';

test('the entry accepts a typed table unchanged and caps the UTF-8 byte length',()=>{
    const raw='\ufeff# 行号\t信号\r\n0\t-1.2D-3\r\n1\t0.3\r\n';
    assert.deepEqual(pastedTable(raw),{text:raw,size:Buffer.byteLength(raw)});
    assert.throws(()=>pastedTable(' \n\t '),/^Error: empty$/);
    const limit='值'.repeat(tableByteLimit/3);
    assert.equal(pastedTable(limit).size,tableByteLimit);
    assert.throws(()=>pastedTable(limit+'x'),/^Error: fileSize$/);
    assert.throws(()=>pastedTable('x'.repeat(tableByteLimit+1)),/^Error: fileSize$/);
});

test('line selections use physical lines and UTF-16 indexes, preserving whitespace',()=>{
    for(const eol of ['\r\n','\r','\n']){
        const rows=['# 📊 测量','Time\ta\tb','0\t-3\t4','','1\tbad\t5  ','2\t4\t3'];
        const text=rows.join(eol);
        rows.forEach((r,i)=>assert.equal(text.slice(...pastedLine(text,i+1)),r));
        assert.throws(()=>readPlotTable(text),{message:'line:5'});
        for(const invalid of [0,-1,1.5,7,NaN,'2',undefined])assert.equal(pastedLine(text,invalid),undefined);
    }
});

test('empty edge units and headers in TSV do not shift or disappear for import and paste',()=>{
    for(const names of [['','E','T'],['Time','','T'],['Time','E','']]){
        for(const units of [['','eV','K'],['ps','','K'],['ps','eV',''],['','eV','']]){
            const raw='# columns: '+names.join('\t')+'\r\n# units: '+units.join('\t')+'\r\n0\t1\t-2\r\n1\t-3\t4';
            const table=readPlotTable(pastedTable(raw).text);
            assert.deepEqual(table.units,units);
            names.forEach((name,i)=>{if(name)assert.equal(table.names[i],name);});
            const curves=plotTableCurves(table);
            assert.deepEqual(curves.map(c=>[c.xUnit,c.unit]),units.slice(1).map(unit=>[units[0],unit]));
        }
    }
    assert.deepEqual(readPlotTable('# units:\tps\teV\t\n0\t1\n').units,['ps','eV']);
});

test('paste keeps tab gaps, explicit sweep breaks and quoted spreadsheet labels',()=>{
    const raw='"X"\t"signal, ""a"""\t"ref"\n0\t4\t1\n1\t\t3\n\n2\t-1\t9';
    const [a,b]=plotTableCurves(readPlotTable(pastedTable(raw).text));
    assert.equal(a.label,'signal, "a"');
    assert.deepEqual([...a.y],[4,NaN,-1]);
    assert.deepEqual([...b.y],[1,3,9]);
    assert.deepEqual([...b.gaps],[0,0,1]);
});
