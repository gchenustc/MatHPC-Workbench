import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationSvg,publicationRange,plotStyle,pickPlotSetting} from '../web/structure/publication-plot.mjs';
import {plotPanel,composeBoard} from '../web/structure/figure-board.mjs';

const curve=(label,legendLabel,more={})=>({label,legendLabel,x:[0,1,2],y:[1,3,2],...more});
const model={legendTitle:'Temperature <K> & T',curves:[
    curve('first complete name','500',{legendRank:2}),
    curve('second complete name','300',{legendRank:1}),
    curve('hidden','300',{visible:false})]};
function draw(input,options={}){
    let g;const warnings=[];
    const svg=publicationSvg(input,{width:980,height:720,size:18,legend:'top',...options},
        geometry=>g=geometry,{warning:(code,count=1)=>warnings.push([code,count])});
    return {g,svg,warnings};
}

test('legend title reserves space, aliases are escaped and ordered without changing data or presets',()=>{
    const original=structuredClone(model);
    for(const legend of ['top','bottom','upper-left','upper-right']){
        const cfg={legend,legendColumns:2,legendBorder:true,legendColor:'#0044aa',legendSize:20};
        const {svg,g}=draw(model,cfg);
        const plain=draw({...model,legendTitle:''},cfg).g;
        assert.ok(g.keyBox.h>plain.keyBox.h+20);
        if(legend.startsWith('upper-'))assert.equal(g.h,plain.h);
        else assert.ok(g.h<plain.h);
        assert.match(svg,/fill="#0044aa" font-size="20" font-weight="bold">Temperature &lt;K&gt; &amp; T<\/text>/);
        assert.ok(svg.includes('>300</text>')&&svg.indexOf('>300</text>')<svg.indexOf('>500</text>'));
        assert.doesNotMatch(svg,/complete name|hidden/);
        assert.equal(g.legendIssues,undefined);
        const {x,y,w}=g.keyBox;
        assert.equal(pickPlotSetting({data:model,config:{width:980,height:720},geometry:g},
            {left:0,top:0,width:980,height:720},x+w/2,y+8),'legend');
    }
    assert.deepEqual(model,original);
    assert.doesNotMatch(JSON.stringify(plotStyle({legendTitle:model.legendTitle},model.curves)),/Temperature|legendLabel|complete name/);
    assert.deepEqual(publicationRange(model).curves.map(c=>c.label),['first complete name','second complete name']);
    const alias=draw({curves:[curve('long','x<&>'),curve('use full','  ')]});
    assert.match(alias.svg,/x&lt;&amp;&gt;/);assert.match(alias.svg,/>use full</);
});

test('warn on visible duplicates, including identical ellipses, with original visible indices',()=>{
    const prefix='非常长的测量数据'.repeat(12);
    const chart={legendTitle:prefix,curves:[curve('a','A'),curve('b','A',{visible:false}),curve('c',prefix+'1'),curve('d',prefix+'2')]};
    const cfg={width:600,legendColumns:3,legendSize:24};
    const {g,warnings}=draw(chart,cfg);
    assert.deepEqual(g.legendIssues,{title:true,shortened:[1,2],duplicates:[1,2]});
    assert.equal(warnings.filter(([k])=>k==='legend').length,2);
    assert.ok(warnings.some(([k,n])=>k==='legendDuplicate'&&n===2));
    assert.ok(warnings.some(([k])=>k==='legendTitle'));
    const off=draw(chart,{...cfg,legend:'none'});
    assert.equal(off.g.legendIssues,undefined);assert.equal(off.g.keyBox,undefined);
    assert.doesNotMatch(off.svg,/非常长/);
    assert.deepEqual(draw({curves:[curve('a','T  K'),curve('b','T K'),curve('c','T K')]}).g.legendIssues.duplicates,[0,1,2]);
    assert.equal(draw({curves:[curve('a','x²'),curve('b','x₂')]}).g.legendIssues,undefined);
    const dual=draw({curves:[curve('a','S'),curve('b','S',{yAxis:'right'})]});
    assert.equal(dual.g.legendIssues,undefined);assert.match(dual.svg,/← S/);assert.match(dual.svg,/→ S/);
});

test('board retains separate legend text, orders shared legends by full series names and reports duplicate aliases',()=>{
    const panels=[plotPanel(model,{}).panel,plotPanel({curves:[curve('second complete name','B2'),curve('first complete name','A2')]}, {}).panel];
    const settings={font:'Arial',grid:true,transparent:false,layout:'1x2',legend:'top',legendOrder:'shared',size:16,width:850,height:620};
    const {svg}=composeBoard({panels:structuredClone(panels),settings});
    assert.equal(panels[0].model.legendTitle,model.legendTitle);
    assert.equal(panels[0].model.curves[0].legendLabel,'500');
    assert.match(svg,/Temperature &lt;K&gt; &amp; T/);
    assert.ok(svg.includes('>A2<')&&svg.indexOf('>A2<')<svg.indexOf('>B2<'));
    panels[1].model.curves[0].legendLabel='A2';
    const {preflight}=composeBoard({panels,settings});
    assert.deepEqual(preflight.filter(p=>p.code==='legendDuplicate'),[{panel:1,code:'legendDuplicate',count:2}]);
});
