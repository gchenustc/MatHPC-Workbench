import test from 'node:test';
import assert from 'node:assert/strict';
import {exportProvenanceJSON} from '../web/structure/wb11-export-provenance.mjs';
import {publicationRange,defaultPlot} from '../web/structure/publication-plot.mjs';
import {plotArchive} from '../web/structure/plot-package.mjs';

test('standalone energy metadata follows visible series and never includes arbitrary strings',async()=>{
    const {plotFilters}=await import('../web/structure/plot-ordinate-controls.mjs');
    const energyReference={file:'secret.dat',axis:'x',mode:'absolute',shift:2.5,notes:'secret'};
    const c={x:[0,1],y:[2,3],xUnit:'eV',energyReference};
    const model={curves:[c,{...c,visible:false},{...c,energyReference:undefined},
        {...c,energyReference:{...energyReference,mode:'relative',shift:0,headerEF:-4}}]};
    const filters=plotFilters(publicationRange(model,defaultPlot),defaultPlot);
    const json=exportProvenanceJSON({filters});
    assert.doesNotMatch(json,/secret|\.dat/);
    const copy=JSON.parse(json).filters;
    assert.equal(copy.energyUnit,'eV');
    assert.deepEqual(copy.energyReferences,[{axis:'x',mode:'absolute',shift:2.5},null,
        {axis:'x',mode:'relative',shift:0,headerEF:-4}]);
    for(const entries of [[energyReference],[{axis:'secret'},null,null],Array(65).fill(energyReference)]){
        const text=exportProvenanceJSON({filters:{...filters,energyReferences:entries,visibleSeries:entries.length===65?65:3}});
        assert.doesNotMatch(text,/secret|energyReferences|energyUnit/);
    }
});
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
test('axis presentation records keep original units and exclude arbitrary style text',()=>{
    const {filters}=JSON.parse(exportProvenanceJSON({filters:{
        x:{scale:'log10',reverse:true,unit:'ps',range:{min:1,max:1000}},
        y:{scale:'C:/private/path',reverse:'user-provided caption'}
    }}));
    assert.deepEqual(filters.x,{basis:null,range:{min:1,max:1000},unit:'ps',scale:'log10',reverse:true});
    assert.deepEqual(filters.y,{basis:null,range:null,unit:null});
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
