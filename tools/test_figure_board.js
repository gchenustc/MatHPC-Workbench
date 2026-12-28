import test from 'node:test';
import assert from 'node:assert/strict';
import {composeBoard,blankBoard,plotPanel,nearestSample,gridCount,suggestInset} from '../web/structure/figure-board.mjs';

const curve={x:[0,1,2],y:[-1,3,5],label:'energy · a',color:'#112233',markers:true};
const chart=(patch={})=>plotPanel({xLabel:'Time (ps)',yLabel:'E (eV)',curves:[curve],...patch},{}).panel;
const png='data:image/png;base64,iVBORw0KGgo=';
const build=(panels,settings)=>({panels,settings:{...blankBoard().settings,...settings}});
test('publication layout shares only like axes, preserves actual samples and disambiguates plot clips',()=>{
    const first=chart(),second=chart({curves:[{...curve,x:[0,3,4],y:[0,5,18]}]});
    const b=build([first,second],{shareX:true,shareY:true});
    const {svg,positions:[a,z]}=composeBoard(b);
    assert.deepEqual([a.plot.xmax,z.plot.xmax],[4,4]);
    assert.equal(a.plot.ymax,z.plot.ymax);
    assert.ok(a.plot.ymax>18);
    assert.match(svg,/id="plot-1"/);assert.match(svg,/url\(#plot-0\)/);assert.doesNotMatch(svg,/url\(#plot\)/);
    assert.deepEqual(nearestSample(first,a.plot,a.plot.px(1.04),a.plot.py(2.92)),{curve:0,index:1});
    second.model.xLabel='Time (fs)';
    assert.throws(()=>composeBoard(b),/xLabel/);
    b.settings.shareX=false;
    assert.equal(composeBoard(b).positions[0].plot.xmax,2);
    first.model.yLabel='';assert.throws(()=>composeBoard(b),/yLabel/);
});
test('point leader follows the real transform after panel resizing and rejects missing or clipped rows',()=>{
    const p=chart(),inset={curve:0,index:1,x:12,y:5,size:40,shot:{png},label:'α · sampled P = 22.55 GPa'};
    p.insets.push(inset);
    for(const width of [610,1024,1324]){
        const {svg,positions:[{plot}]}=composeBoard(build([p],{width}));
        assert.ok(svg.includes('d="M'+plot.px(1)+' '+plot.py(3)+'L'));
        assert.match(svg,/22.55 GPa/);
    }
    p.config.xmax=.9;assert.throws(()=>composeBoard(build([p])),/point/);
    p.config.xmax='';p.model.curves[0].y[1]=NaN;assert.throws(()=>composeBoard(build([p])),/point/);
});
test('board copies only the visible source arrays and never resolves an imported curve by row number',()=>{
    const data={curves:[{...curve,visible:false},curve,{...curve,imported:true}],path:'/not/retained',boardFrame:(i,j)=>[i,j]};
    const result=plotPanel(data,{});
    assert.deepEqual(result.getFrame(0,2),[1,2]);assert.equal(result.getFrame(1,2),undefined);
    const safe=structuredClone(result.panel);
    assert.equal(safe.model.path,undefined);assert.equal(safe.model.boardFrame,undefined);
    assert.equal(safe.model.curves.length,2);
    result.panel.model.curves[0].x[0]=100;assert.equal(curve.x[0],0);
});
test('data stays inert in SVG and saved structures use PNG only',()=>{
    const s={kind:'structure',shot:{png,label:'<svg onload="bad()"/>'}};
    const b=build([s,chart({title:'<img>'})]);
    const {svg}=composeBoard(b);
    assert.match(svg,/&lt;/);assert.doesNotMatch(svg,/<img|<svg onload/);
    for(const url of [png+'" onload="bad()','data:image/svg+xml,<svg>','https://example.org/']){
        s.shot.png=url;assert.throws(()=>composeBoard(b),/image/);
    }
});
test('empty slots are preview-only and oversized layouts are refused',()=>{
    assert.equal(gridCount('3x2'),6);
    const board=build([chart()],{layout:'2x2'});
    assert.match(composeBoard(board,{preview:true}).svg,/#f4f7f9/);assert.doesNotMatch(composeBoard(board).svg,/#f4f7f9/);
    assert.throws(()=>composeBoard(build([chart(),chart()],{layout:'1x1'})),/capacity/);
    assert.throws(()=>composeBoard(build([chart()],{layout:'3x2',height:2000})),/dimensions/);
});
test('automatic insets avoid a line even across a sparse interval, the legend, other sample dots and previous insets',()=>{
    const p=chart({curves:[{...curve,x:[0,1.5,3],y:[3,1.5,0]}]});
    const b=build([p],{layout:'1x1',legend:'upper-right'});
    const initial=composeBoard(b).positions[0].plot;
    const place=i=>{
        const item={index:i,curve:0,shot:{png},label:'MD',size:26};
        Object.assign(item,suggestInset(p,initial,item,b.settings.size));p.insets.push(item);
        return item;
    };
    place(2);place(1);
    const used=composeBoard(b).positions[0];
    const [a,z]=used.boxes;
    const away=(r,s)=>r.x+r.w<s.x||s.x+s.w<r.x||r.y+r.h<s.y||s.y+s.h<r.y;
    assert.ok(away(a,z)&&away(a,initial.legendBox)&&away(z,initial.legendBox));
    for(let i=0;i<101;i++){
        const dot={x:initial.px(3*i/100),y:initial.py(3-3*i/100),w:0,h:0};
        assert.ok(away(a,dot)&&away(z,dot));
    }
    p.insets[0].x=41;p.insets[0].y=33;
    composeBoard(b);composeBoard(b,{preview:true});assert.deepEqual([p.insets[0].x,p.insets[0].y],[41,33]);
});
test('shared legend order is based on the first appearance of an identical name and does not reorder data',()=>{
    const a={...curve,label:'first',color:'#112233'},b={...curve,label:'second',color:'#774433'};
    const first=chart({curves:[a,b]}), second=chart({curves:[b,a]});
    const previous=second.model.curves.map(c=>[c.label,c.color,[...c.x]]);
    const groups=svg=>svg.split(/<svg xmlns=/).slice(2);
    function order(panel){return [...panel.matchAll(/>(first|second)<\/text>/g)].map(x=>x[1]);}
    assert.deepEqual(groups(composeBoard(build([first,second])).svg).map(order),[['first','second'],['second','first']]);
    assert.deepEqual(groups(composeBoard(build([first,second],{legendOrder:'shared'})).svg).map(order),[['first','second'],['first','second']]);
    assert.deepEqual(second.model.curves.map(c=>[c.label,c.color,[...c.x]]),previous);
});
test('preflight separates real samples outside the view from shortened title and figure annotations',()=>{
    const a=chart({title:'A very long figure heading '.repeat(10),note:'A long annotation '.repeat(15)});
    a.config.xmax=1.5;
    const b=build([a],{layout:'1x1',width:650,height:540});
    const active=composeBoard(b);
    assert.deepEqual(active.preflight.filter(x=>x.code==='samples'),[{panel:0,code:'samples',count:1}]);
    assert.ok(active.preflight.some(x=>x.code==='title'));
    assert.ok(active.preflight.some(x=>x.code==='note'));
    assert.equal(a.model.curves[0].x[2],2,'preflight cannot change a value or axis limits');
    a.config.xmax='';
    assert.equal(composeBoard(b).preflight.filter(x=>x.code==='samples').length,0);
});
test('board keeps independent scatter markers, projected weights and path annotations without retaining source handles',()=>{
    const ticks=['G','K','X'].map((label,value)=>({value,label,source:'private'}));
    const annotations={xTicks:ticks,vlines:[{value:1,color:'#443322',source:'private'}],hlines:[{value:0,color:'#331122'}]};
    const c={...curve,pointsOnly:true,radii:Float32Array.of(1,0,5),y:[1,4,0]};
    const p=chart({axisAnnotations:annotations,curves:[c]});
    c.radii[0]=9;ticks[1].label='other';annotations.vlines[0].value=-1;
    const draft=structuredClone(p);
    assert.deepEqual(draft.model.axisAnnotations,{
        xTicks:[{value:0,label:'G'},{value:1,label:'K'},{value:2,label:'X'}],
        vlines:[{value:1,color:'#443322'}],hlines:[{value:0,color:'#331122'}]
    });
    for(const preview of [true,false]){
        const {svg,positions:[{plot}]}=composeBoard(build([draft],{layout:'1x1'}),{preview});
        const drawn=svg.split('clip-path="url(#plot-0)">')[1].split('</g>')[0];
        assert.deepEqual([...svg.matchAll(/>([GKX])<\/text>/g)].map(m=>m[1]),['G','K','X']);
        assert.match(drawn,/#443322/);assert.match(drawn,/#331122/);
        assert.doesNotMatch(svg,/stroke="#112233"/,'the data and swatch must not acquire a connecting line');
        assert.deepEqual([...drawn.matchAll(/r="([\d.]+)" fill="#112233"/g)].map(m=>m[1]),['1.333','6.667']);
        assert.notEqual(nearestSample(draft,plot,plot.px(1),plot.py(4)).index,1,'cannot pick a missing zero-weight dot');
    }
    const band=chart({curves:[{...c,pointsOnly:false,gaps:[0,0,1]}]});
    const {svg}=composeBoard(build([band]));
    assert.match(svg,/<path d="M[^"]+ L[^"]+ M[^"]+" fill="none" stroke="#112233"/);
    assert.match(svg,/r="12.000" fill="#112233"/);
});
test('shared axes compare full studio labels, even when the suffix falls outside the drawn space',()=>{
    for(const k of ['x','y']){
        const base='Time series for '+ 'A'.repeat(196),label=k+'Label';
        const panel=unit=>chart({[label]:base+' ('+unit+')'});
        const a=panel('fs'),b=panel('ps'),opts={['share'+k.toUpperCase()]:true};
        assert.throws(()=>composeBoard(build([a,b],opts)),new RegExp(label));
        assert.ok(composeBoard(build([a,panel('fs')],opts)).preflight.some(s=>s.code===label));
    }
});
test('shared legend ranks retain scientific subscript and superscript identities',()=>{
    const names=['x\u2082','x\u00b2'];
    const panel=labels=>chart({curves:labels.map(label=>({...curve,label}))});
    const b=build([panel(names),panel([...names].reverse())],{legendOrder:'shared'});
    const order=composeBoard(b).svg.split(/<svg xmlns=/).slice(2).map(p=>[...p.matchAll(/>(x[\u2082\u00b2])<\/text>/g)].map(m=>m[1]));
    assert.deepEqual(order,[names,names]);
});


test('sparse VASP temperature events stay hollow and discrete in quick exports, the studio and figure boards',async()=>{
    const {figureSvg}=await import('../web/structure/analysis-figure.mjs');
    const {publicationSvg,publicationRange}=await import('../web/structure/publication-plot.mjs');
    const event={label:'Estimated rescale target',x:[0,1,2,3],y:[375,undefined,525,undefined],color:'#228f75',pointsOnly:true,hollow:true};
    const model={title:'Temperature',xLabel:'Ionic step',yLabel:'K',curves:[event]};
    const panel=chart(model);
    assert.ok(panel.model.curves[0].hollow);
    assert.ok(Number.isNaN(panel.model.curves[0].y[1]));
    for(const svg of [figureSvg(model),publicationSvg(model),composeBoard(build([panel])).svg]){
        assert.equal((svg.match(/<circle [^>]*fill="none" stroke="#228f75"/g)||[]).length,3,'two events and one legend key');
        assert.doesNotMatch(svg,/<(?:path|line) [^>]*stroke="#228f75"|NaN|undefined/);
    }
    const dense={...event,y:[375,410,490,525]};
    assert.doesNotMatch(figureSvg({...model,curves:[dense]}),/<path [^>]*stroke="#228f75"/);
    const many={...event,x:new Float64Array(120001),y:new Float64Array(120001).fill(525)};
    assert.throws(()=>publicationRange({curves:[many]}),/packageSize/);
    many.y.fill(NaN,1);
    assert.doesNotThrow(()=>publicationRange({curves:[many]}));
});
