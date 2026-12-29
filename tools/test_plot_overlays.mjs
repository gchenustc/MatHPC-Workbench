import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareOverlay} from '../web/structure/plot-overlays.mjs';
import {readPlotTable,plotTableCurves} from '../web/structure/plot-data.mjs';
import {displayColumns} from '../web/structure/plot-column-controls.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {errorColumn} from '../web/structure/plot-uncertainty.mjs';
import {publicationSvg} from '../web/structure/publication-plot.mjs';
import {plotHistory} from '../web/structure/plot-history.mjs';

const table=text=>displayColumns(plotTableCurves(readPlotTable(text,'private-source.csv')));
test('overlay numbering protects hidden series, custom legends and literal headers without changing data',()=>{
    const base=[{label:'A',legendLabel:'e\u0301   vs   T'},{label:'B',visible:false}];
    const extra=['A','B','[4] B','é vs T','T','[4] #1 · B'].map(label=>({label,y:[1,2]}));
    const next=prepareOverlay(base,extra,4);
    assert.deepEqual(next.map(c=>c.label),['[4] A','[4] #2 · B','[4] B','[4] é vs T','T','[4] #1 · B']);
    assert.equal(base[0].legendLabel,'e\u0301   vs   T');
    assert.equal(extra[0].label,'A');
    for(const [i,c] of next.entries()){
        assert.equal(c.overlayGroup,4);
        assert.equal(c.y,extra[i].y);
        assert.ok(!('overlayGroup' in extra[i]));
    }
});
test('constrained archive labels keep the suffix and do not collide after compaction',()=>{
    const labels=['X','Y'].map(letter=>'🔥'.repeat(43)+letter+'a'.repeat(87)+' (bar)');
    const extra=labels.map(label=>({label}));
    const next=prepareOverlay(extra,extra,127);
    assert.notEqual(next[0].label,next[1].label);
    for(const {label} of next){
        assert.ok(label.length<=180);
        assert.ok(label.endsWith(' (bar)'));
        assert.equal(Buffer.from(label).toString(),label);
    }
});
test('undo and redo preserve imports, while the figure keeps only plotted data and saved error provenance',async()=>{
    const [target]=table('Time,F\n0,8\n1,9');
    const extra=prepareOverlay([target],table('Time,F,sigma\n0,4,1\n1,5,2'),1);
    target.errors={cap:5,stride:1,y:errorColumn(target,'y',{kind:'symmetric',lower:extra[1]})};
    const history=plotHistory(),record=curves=>history.record({state:{},curves});
    record([target,...extra]);record([target]);
    const restored=history.undo().curves;
    assert.deepEqual(restored.map(c=>c.overlayGroup),[undefined,1,1]);
    assert.equal(restored[1].y,extra[0].y);
    const current=history.redo().curves;
    const additional=prepareOverlay(current,table('Time,F,sigma\n0,6,9\n1,7,9'),2);
    assert.deepEqual(additional.map(c=>c.label),['[2] F','[2] sigma']);
    additional[0].legendLabel='second run';
    const model={curves:[...current,...additional]};
    const zip=await (await plotArchive(model,{})).arrayBuffer();
    assert.ok(!Buffer.from(zip).includes('private-source.csv'));
    const {model:copy,settings}=await readPlotArchive(zip);
    assert.deepEqual(copy.curves.map(c=>c.label),['F','[2] F','[2] sigma']);
    assert.equal(copy.curves[1].legendLabel,'second run');
    assert.ok(copy.curves.every(c=>!('overlayGroup' in c)));
    assert.deepEqual(Array.from(copy.curves[0].errors.y.minus),[1,2]);
    assert.deepEqual(copy.curves[0].errors.y.sources,['sigma']);
    assert.deepEqual(Array.from(copy.curves[2].y),[9,9]);
    assert.equal(publicationSvg(copy,settings),publicationSvg(model,{}));
});
