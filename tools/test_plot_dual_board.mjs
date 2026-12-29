import test from 'node:test';
import assert from 'node:assert/strict';
import {blankBoard,composeBoard,nearestSample,plotPanel,suggestInset} from '../web/structure/figure-board.mjs';

const png='data:image/png;base64,iVBORw0KGgo=';
const settings=patch=>({...blankBoard().settings,...patch});
const panel=(curves,{yLabel='Energy (eV)',rLabel='Temperature (K)',...rest}={})=>plotPanel({
    xLabel:'Step',yLabel,rLabel,curves,...rest
},{width:900,height:640,legend:'none'}).panel;
const left={label:'energy',unit:'eV',x:[0,1,2],y:[-2,0,2],color:'#17649c'};
const right={label:'temperature',unit:'K',yAxis:'right',x:[0,1,2],y:[100,180,300],color:'#db6734',markers:true};

test('right-axis samples, picks, and inset leaders use the right range and projection',()=>{
    const p=panel([left,right]);
    assert.equal(p.model.curves[1].yAxis,'right');
    assert.equal(p.model.curves[1].unit,'K');
    const board={panels:[p],settings:settings({layout:'1x1'})};
    const {svg,positions:[{plot}]}=composeBoard(board);
    assert.ok(plot.ymin<-2&&plot.ymax>2);
    assert.ok(plot.rmin<100&&plot.rmax>300);
    assert.deepEqual(nearestSample(p,plot,plot.px(1),plot.pr(180)),{curve:1,index:1});
    const item={curve:1,index:1,x:20,y:20,size:34,label:'MD frame',shot:{png}};
    Object.assign(item,suggestInset(p,plot,item,board.settings.size));
    p.insets.push(item);
    const composed=composeBoard(board);
    assert.ok(composed.svg.includes('M'+plot.px(1)+' '+plot.pr(180)+'L'));
});

test('shared axis preflight identifies each incomplete declaration without changing data or the SVG',()=>{
    const ref=panel([{...left,xUnit:'fs'},{...right,xUnit:'fs'}]);
    const data=panel([{...left,unit:''},{...right,unit:'unknown',xUnit:'fs'}]);
    const source=structuredClone(data);
    const sheet={panels:[ref,data],settings:settings({layout:'1x2',shareX:true,shareY:true})};
    const {preflight,svg}=composeBoard(sheet);
    assert.deepEqual(preflight,[
        {panel:1,code:'unitMissing',axis:'x',unit:'fs',count:1},
        {panel:1,code:'unitMissing',axis:'y',unit:'eV',count:1},
        {panel:1,code:'unitMissing',axis:'r',unit:'K',count:1}
    ]);
    assert.deepEqual(composeBoard(sheet,{preview:true}).preflight,preflight);
    assert.deepEqual(data,source);
    const filled=composeBoard({...sheet,panels:[ref,ref]});
    assert.deepEqual(filled.preflight,[]);
    assert.equal(filled.svg,svg);
    assert.deepEqual(composeBoard({...sheet,settings:{...sheet.settings,shareY:false}}).preflight,preflight.slice(0,1));
    assert.deepEqual(composeBoard({...sheet,settings:{...sheet.settings,shareX:false}}).preflight,preflight.slice(1));
});

test('unit checks follow plotted series, panel order and shared sides. Titles never supply missing units',()=>{
    const make=(unit,xUnit)=>panel([{...right,unit,xUnit},{...left,visible:false,unit:'Pa',xUnit:'ps'}],{xLabel:'Time (fs)'});
    const settingsAB=settings({layout:'1x2',shareX:true,shareY:true});
    const read=(a,b)=>composeBoard({panels:[a,b],settings:settingsAB}).preflight;
    const empty=make(),known=make('K','fs');
    assert.deepEqual(read(empty,empty),[]);
    assert.deepEqual(read(empty,known).map(i=>[i.panel,i.axis]),[[0,'x'],[0,'r']]);
    assert.deepEqual(read(known,empty).map(i=>[i.panel,i.axis]),[[1,'x'],[1,'r']]);
    assert.deepEqual(read(make('Å','fs'),make('A\u030a','fs')),[]);
    assert.throws(()=>read(known,make('K','ps')),e=>e.message==='xUnit'&&e.units.join('/')==='fs/ps');
    assert.throws(()=>read(make('meV','fs'),make('MeV','fs')),/rUnit/);
    const mixed=panel([{...left,xUnit:'fs'},{...right,xUnit:'ps'}]);
    assert.deepEqual(composeBoard({panels:[mixed],settings:settingsAB}).preflight,[{panel:0,code:'xUnitMixed',count:2}]);
});

test('shared Y requires matching active sides, labels, units, scale, and reverse',()=>{
    const a=panel([left,right]);
    const b=panel([
        {...left,x:[0,1,2],y:[-5,1,6]},
        {...right,x:[0,1,2],y:[80,220,400]}
    ]);
    const shared=composeBoard({panels:[a,b],settings:settings({layout:'1x2',shareY:true})});
    assert.equal(shared.positions[0].plot.ymin,shared.positions[1].plot.ymin);
    assert.equal(shared.positions[0].plot.rmax,shared.positions[1].plot.rmax);
    assert.ok(shared.positions[0].plot.ymin<=-5);
    assert.ok(shared.positions[0].plot.rmax>=400);

    const onlyRight=panel([right],{yLabel:'',rLabel:'Temperature (K)'});
    const onlyRight2=panel([{...right,y:[150,250,350]}],{yLabel:'',rLabel:'Temperature (K)'});
    const r=composeBoard({panels:[onlyRight,onlyRight2],settings:settings({layout:'1x2',shareY:true})});
    assert.equal(r.positions[0].plot.ymin,undefined);
    assert.ok(Number.isFinite(r.positions[0].plot.rmin));

    assert.throws(()=>composeBoard({panels:[a,onlyRight],settings:settings({layout:'1x2',shareY:true})}),/ySides/);
    const wrongUnits=panel([{...left,unit:'Ha'},right]);
    assert.throws(()=>composeBoard({panels:[a,wrongUnits],settings:settings({layout:'1x2',shareY:true})}),/yUnit/);
    const wrongRightUnits=panel([left,{...right,unit:'eV'}]);
    assert.throws(()=>composeBoard({panels:[a,wrongRightUnits],settings:settings({layout:'1x2',shareY:true})}),/rUnit/);
    const inPs=panel([{...left,xUnit:'ps'},{...right,xUnit:'ps'}]);
    const inFs=panel([{...left,xUnit:'fs'},{...right,xUnit:'fs'}]);
    assert.throws(()=>composeBoard({panels:[inPs,inFs],settings:settings({layout:'1x2',shareX:true})}),/xUnit/);
    const wrongLabel=panel([left,right],{rLabel:'K'});
    assert.throws(()=>composeBoard({panels:[a,wrongLabel],settings:settings({layout:'1x2',shareY:true})}),/rLabel/);
    const wrongScale=panel([left,right]);wrongScale.config.rScale='log10';
    assert.throws(()=>composeBoard({panels:[a,wrongScale],settings:settings({layout:'1x2',shareY:true})}),/rScale/);
});

test('right-only point is accepted by the board source check and left-axis fallback stays compatible',async()=>{
    const {withinPlot}=await import('../web/structure/publication-plot.mjs');
    const p=panel([right],{yLabel:'',rLabel:'Temperature (K)'});
    const plot=composeBoard({panels:[p],settings:settings({layout:'1x1'})}).positions[0].plot;
    assert.equal(withinPlot(plot,p.model.curves[0],1,200),true);
    assert.equal(withinPlot(plot,p.model.curves[0],1,70),false);
    const legacy=panel([{...left,yAxis:undefined}]);
    const g=composeBoard({panels:[legacy],settings:settings({layout:'1x1'})}).positions[0].plot;
    assert.ok(nearestSample(legacy,g,g.px(1),g.py(0)));
    assert.equal(g.rmin,undefined);
});
