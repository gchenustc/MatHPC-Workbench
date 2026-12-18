import test from 'node:test';
import assert from 'node:assert/strict';
import {exportProvenanceJSON} from '../web/structure/wb11-export-provenance.mjs';
import {publicationRange,defaultPlot} from '../web/structure/publication-plot.mjs';
import {plotArchive} from '../web/structure/plot-package.mjs';

test('optional provenance includes only typed evidence, never file names or personal strings',()=>{
    const sensitive='C:\\Users\\person\\study -- host.example.org';
    const json=exportProvenanceJSON({engine:'lammps',kind:'dat',title:sensitive,fields:[
        {key:'etotal',unit:'eV',name:sensitive},{key:sensitive,unit:sensitive}],
        source:{sizeBytes:123,sha256:sensitive,path:sensitive,hostname:sensitive},
        selection:{segment:2,rowCount:3,stepRange:{min:2,max:6},firstLine:10,lastLine:12,path:sensitive},
        reference:{kind:'fermi',value:0,unit:'eV'},filters:{columns:'all',x:{basis:'step',range:{min:2,max:6},unit:'step'},
            visibleSeries:1,notes:sensitive}});
    assert.doesNotMatch(json,/person|Users|host\.example|study/i);
    const parsed=JSON.parse(json);
    assert.deepEqual(parsed.fields,[{key:'etotal',unit:'eV'},{key:null,unit:null}]);
    assert.deepEqual(parsed.selection.stepRange,{min:2,max:6});
    assert.deepEqual(parsed.source,{sha256:null,sizeBytes:123});
    assert.deepEqual(parsed.reference,{kind:'fermi',value:0,unit:'eV'});
    assert.equal(parsed.filters.columns,'all');
});
test('unreported or invalid fields remain explicit nulls',()=>{
    const parsed=JSON.parse(exportProvenanceJSON({engine:'unverified',kind:'aaa',reference:{kind:'made-up'},
        source:{},selection:{stepRange:{min:9,max:2}},filters:{x:{basis:'frame',range:{min:NaN,max:2}}}}));
    assert.equal(parsed.reference,null);assert.equal(parsed.source,null);assert.equal(parsed.filters.x.range,null);
    assert.equal(parsed.selection.stepRange,null);assert.equal(parsed.engine,null);
});
test('using the provenance helper does not mutate or change normal figure package bytes',async()=>{
    const model={curves:[{x:[0,1,2],y:[2,3,4],label:'fixture'}]};
    const before=await plotArchive(model,defaultPlot);
    const bounds=publicationRange(model,defaultPlot);
    const json=JSON.parse(exportProvenanceJSON({engine:'lammps',kind:'zip',filters:
        {visibleSeries:bounds.curves.length,x:{range:{min:bounds.xmin,max:bounds.xmax}}}}));
    assert.deepEqual(json.filters.x.range,{min:0,max:2});
    assert.equal(json.filters.visibleSeries,1);
    assert.deepEqual(await plotArchive(model,defaultPlot),before);
});
