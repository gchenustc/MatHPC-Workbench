'use strict';
// Exercise WB10's actual five result routes/ZIP saves, adding visibility and
// language assertions for the WB11 practice card. No edits to the shared runner.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),Module=require('node:module');
if(require.main===module&&!process.env.NODE_TEST_CONTEXT){
    process.env.RDT_WB10_MULTIWFN_ONLY='1';
    const program=path.join(__dirname,'test_structure_live.js');
    const suite=path.join(__dirname,'wb10-multiwfn-live.cjs'),source=fs.readFileSync(suite,'utf8');
    const marker='        await shown(save);';
    assert.ok(source.includes(marker));
    const extension=[
        '        const exercise = \'[data-mw-practice=\'+id+\']\';',
        '        await shown(exercise+\' summary\'); await click(exercise+\' summary\');',
        '        await wait(\'exercise opened\', \'document.querySelector(\'+q(exercise)+\').open\');',
        '        await shown(exercise+\' button\'); await click(exercise+\' button\');',
        '        const checked = await cdp.eval(\'document.querySelector(\'+q(exercise+\' [role=status]\')+\').textContent\');',
        '        assert.match(checked,en ? /The source-file readings match/ : /示例文件读数核对通过/);'
    ].join('\n');
    const fixture=new Module(suite,module);fixture.filename=suite;fixture.paths=module.paths;
    fixture._compile(source.replace(marker,marker+'\n'+extension),suite);
    require.cache[suite]=fixture;
    require(program);
}
