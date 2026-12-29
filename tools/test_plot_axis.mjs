import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationSvg,publicationRange,plotSettings,plotStyle,pickPlotSetting} from '../web/structure/publication-plot.mjs';
import {plotArchive,readPlotArchive} from '../web/structure/plot-package.mjs';
import {plotPanel,blankBoard,composeBoard,nearestSample} from '../web/structure/figure-board.mjs';

const curve={x:[1,10,100],y:[.1,1,10],label:'D',color:'#286b98'};
const model={xLabel:'Time (ps)',yLabel:'MSD (Å²)',curves:[curve]};
const fixed={xmin:1,xmax:100,ymin:.1,ymax:10,legend:'none'};
const log={xScale:'log10',yScale:'log10'};
const render=(data,options)=>{
    let g;
    const svg=publicationSvg(data,options,v=>g=v);
    assert.doesNotMatch(svg,/\b(?:NaN|Infinity)\b|width="-/);
    return {...g,svg};
};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b);
const bytes=async(data,settings)=>new Uint8Array(await (await plotArchive(data,settings)).arrayBuffer());

test('path labels, grid subdivisions and panel margins follow coordinates without reordering observations',async()=>{
    const names=[{value:1,label:'Start'},{value:10,label:'K'},{value:100,label:'Terminal point'}];
    const data={...model,axisAnnotations:{xTicks:[names[1],names[2],names[0]]}};
    const ordered={...data,axisAnnotations:{xTicks:names}};
    const original=structuredClone(data);
    for(const xReverse of [false,true]){
        const style={...fixed,...log,xReverse,xMinor:8,minorGridX:true};
        const svg=publicationSvg(ordered,style);
        assert.ok(publicationSvg(data,style)===svg);
        const board=blankBoard();
        board.panels.push(plotPanel(data,style).panel);
        const layout=composeBoard(board).svg;
        board.panels[0]=plotPanel(ordered,style).panel;
        assert.ok(layout===composeBoard(board).svg);
        const saved=await readPlotArchive(await bytes(data,style));
        assert.deepEqual(saved.model.axisAnnotations.xTicks,names);
        assert.ok(publicationSvg(saved.model,saved.settings)===svg);
        assert.deepEqual([...saved.model.curves[0].x],curve.x);
    }
    assert.deepEqual(data,original);
});

test('automatic numeric X ticks replace only the visible names, including in shared-axis panels',()=>{
    const xTicks=[{value:1,label:'Γ'},{value:10,label:'Mid'},{value:100,label:'End'}];
    const data={...model,axisAnnotations:{xTicks,vlines:[{value:10,color:'#123abc'}]}};
    const original=structuredClone(data);
    for(const xScale of ['linear','log10'])for(const xReverse of [false,true]){
        const named={...fixed,xScale,xReverse,xTickMode:'source'};
        const numbers={...named,xTickMode:'numeric'};
        const expected={...data,axisAnnotations:{vlines:data.axisAnnotations.vlines}};
        assert.equal(publicationSvg(data,numbers),publicationSvg(expected,named));
        assert.match(publicationSvg(data,named),/>Γ</);
        assert.equal(plotSettings(numbers).xTickMode,'numeric');
        assert.equal(plotStyle(numbers,[curve],true).settings.xTickMode,undefined,'no path choice in reusable styles');
        const board=blankBoard();
        board.settings.shareX=true;
        board.panels=[plotPanel(data,named).panel,plotPanel(data,numbers).panel];
        const svg=composeBoard(board).svg;
        assert.equal(svg.match(/>Mid</g)?.length,1);
        assert.equal(board.panels[1].model.axisAnnotations.xTicks[0].label,'Γ');
        assert.equal(board.panels[1].config.xstep,'');
    }
    for(const xTickMode of ['Number',false,null,1])assert.throws(()=>plotSettings({xTickMode}),/axisStyle/);
    assert.deepEqual(data,original);
});

test('two nearby unsorted X labels cannot hide a collision behind a distant label',()=>{
    const data={...model,axisAnnotations:{xTicks:[
        {value:1,label:'Start'},{value:100,label:'End'},{value:1.01,label:'Next'}
    ]}};
    for(const xReverse of [false,true])for(const xScale of ['linear','log10']){
        const style={...fixed,xReverse,xScale};
        assert.throws(()=>publicationSvg(data,style),{message:'ticks',axis:'x',reason:'pathTicks'});
        assert.doesNotMatch(publicationSvg(data,{...style,xTickMode:'numeric'}),/>Next</);
        assert.doesNotMatch(publicationSvg(data,{...style,xstep:xScale==='log10'?1:20}),/>Next</);
        assert.match(publicationSvg(data,{...style,xmin:1.01}),/>Next</);
    }
});

test('an interval much wider than the displayed range never snaps a nonzero limit to a distant zero',()=>{
    for(const [lo,hi,step] of [[1,2,1e14],[1e-15,2e-15,1],[-2e-15,-1e-15,1],[1e-314,2e-314,1]]){
        const data={curves:[{x:[lo,hi],y:[lo,hi],label:'A'},{x:[lo,hi],y:[lo,hi],yAxis:'right',label:'B'}]};
        for(const reverse of [false,true])for(const explicit of [false,true]){
            const {svg,left,top,w,h}=render(data,{legend:'none',xstep:step,ystep:step,rstep:step,
                xReverse:reverse,yReverse:reverse,rReverse:reverse,
                ...explicit&&{xmin:lo,xmax:hi,ymin:lo,ymax:hi,rmin:lo,rmax:hi}});
            const matches=[...svg.matchAll(/<text x="([^"]+)" y="([^"]+)" text-anchor="(\w+)"[^>]*>([^<]+)<\/text>/g)];
            assert.equal(matches.length,3);
            for(const [,x,y,anchor,tick] of matches){
                assert.notEqual(Number(tick),0);
                if(anchor==='middle'){
                    assert.equal(Number(tick),lo);
                    near(Number(x),reverse?left+w:left);
                }else assert.ok(+y>=top-1e-6&&+y<=top+h+8);
            }
        }
    }
});

test('a synthetic two-point Phonopy path with a single label retains the landmark and the numerical scale',async()=>{
    const {parsePhonopy,phononSpectrum}=await import('../web/structure/phonon-data.mjs');
    const {spectraFigure}=await import('../web/structure/spectra-figure.mjs');
    const input="nqpoint: 2\nnatom: 1\nnpath: 1\nsegment_nqpoint:\n- 2\nlabels:\n- [ 'Gamma', '' ]\nphonon:\n"+
        [0,1].map(n=>'- q-position: ['+n/2+',0,0]\n  distance: '+n+'\n  band:\n'+
            [1,2,3].map(j=>'  - frequency: '+(1+j+n)).join('\n')).join('\n');
    const data=spectraFigure(phononSpectrum(parsePhonopy(input)));
    assert.deepEqual(data.axisAnnotations.xTicks,[{value:0,label:'Γ'}]);
    const labels=s=>[...s.matchAll(/<text x="([^"]+)" y="[^"]+" text-anchor="middle" [^>]*>([^<]+)<\/text>/g)]
        .map(([,x,label])=>[+x,label]);
    for(const xReverse of [false,true]){
        const cfg={legend:'none',xReverse,xFormat:'fixed',xDigits:3};
        const {svg,px}=render(data,cfg),numbers=labels(svg);
        assert.deepEqual(numbers[0],[px(0),'Γ']);
        assert.deepEqual(numbers.at(-1),[px(1),'1.000']);
        assert.ok(numbers.length>=3);
        assert.ok(numbers.slice(1).every(([x,t],i)=>/^\d\.\d{3}$/.test(t)&&Math.abs(x-numbers[i][0])>40));
        assert.deepEqual(labels(publicationSvg(data,{...cfg,xstep:.25})).map(t=>t[1]),['0.000','0.250','0.500','0.750','1.000']);
        const saved=await readPlotArchive(await bytes(data,cfg));
        assert.ok(publicationSvg(saved.model,saved.settings)===svg);
    }
});

test('zoomed paths keep one visible label with no duplicate tick, including logarithmic and rounded scales',()=>{
    const data={...model,axisAnnotations:{xTicks:[{value:1,label:'Start'},{value:10,label:'K'},{value:100,label:'End'}]}};
    for(const xReverse of [false,true]){
        const cfg={...log,xmin:2,xmax:90,xReverse,legend:'none'};
        const {svg,px}=render(data,cfg);
        assert.match(svg,/>K<\/text>/);
        assert.doesNotMatch(svg,/>(?:Start|End)<\/text>/);
        assert.equal(svg.split('x="'+px(10)+'"').length-1,1);
        assert.match(svg,/text-anchor="middle" >[0-9.]+<\/text>/);
        const coarse=render(data,{...cfg,xmin:9.99,xmax:10.01,xFormat:'fixed',xDigits:0});
        assert.match(coarse.svg,/>K<\/text>/);
    }
});

test('log axes project physical values independently and reversal never changes the rows',()=>{
    const snapshot=structuredClone(model);
    for(const xReverse of [false,true])for(const yReverse of [false,true]){
        const settings={...fixed,...log,xReverse,yReverse};
        const g=render(model,settings);
        near(g.px(10),g.left+g.w/2);near(g.py(1),g.top+g.h/2);
        near(g.px(1),g.left+(xReverse?g.w:0));near(g.py(.1),g.top+(yReverse?0:g.h));
        near(g.px(100),g.left+(xReverse?0:g.w));near(g.py(10),g.top+(yReverse?g.h:0));
        assert.equal(pickPlotSetting({data:model,config:plotSettings(settings),geometry:g},
            {left:0,top:0,width:1440,height:900},g.px(10),g.py(1)),curve);
    }
    const a=render(model,{...fixed,xReverse:true,yScale:'log10'});
    near(a.px(10),a.left+a.w*90/99);near(a.py(1),a.top+a.h/2);
    assert.deepEqual(model,snapshot);
});

test('positive samples and all error extents are required, even beyond a manual crop',()=>{
    for(const axis of ['x','y']){
        const code=axis+'LogDomain';
        for(const bad of [0,-1]){
            const invalid={...curve,[axis]:[bad,1,10]};
            assert.throws(()=>publicationSvg({curves:[curve,invalid]},{...fixed,...log}),new RegExp(code));
            render({curves:[curve,{...invalid,visible:false}]},log);
            assert.throws(()=>plotSettings({...log,[axis+'min']:bad}),new RegExp(code));
        }
        const errors={stride:2,[axis]:{minus:[0,curve[axis][1],0],plus:[0,0,0]}};
        assert.throws(()=>publicationRange({curves:[{...curve,errors}]},log),new RegExp(code));
    }
    render({curves:[{x:[0,1,10],y:[NaN,3,4],label:'missing pair'}]},log);
});

test('a two-sided error, a clipped band and named ticks follow the transformed geometry',()=>{
    const errors={y:{kind:'fixed',minus:[0,.9,0],plus:[0,9,0]}};
    const data={...model,curves:[{...curve,errors}],guides:[{x:0},{x:10}],regions:[{lo:-5,hi:10}],
        axisAnnotations:{xTicks:[{value:1,label:'Γ'},{value:10,label:'K'},{value:100,label:'M'}],
            hlines:[{value:1},{value:0}],vlines:[{value:10}]}};
    const g=render(data,{...log,...fixed,xReverse:true,yReverse:true,xFormat:'fixed',xDigits:1});
    const band=g.svg.match(/<rect x="([^"]+)" y="[^"]+" width="([^"]+)"[^>]+fill-opacity="\.13"/);
    near(+band[1],g.px(10));near(+band[2],g.w/2);
    assert.ok(g.svg.includes('x="'+g.px(10)+'"')&&g.svg.includes('>K</text>'));
    assert.ok(g.svg.includes('M'+g.px(10)+' '+g.top+'v'+g.h));
    assert.ok(g.svg.includes('M'+g.left+' '+g.py(1)+'h'+g.w));
    const p=n=>+n.toFixed(2);
    assert.ok(g.svg.includes('M'+p(g.px(10))+' '+p(g.py(.1))+'V'+p(g.py(10))));
});

test('linear and logarithmic tick labels use the selected decimals without rounding a value to zero',()=>{
    const cfg={...fixed,...log,xFormat:'scientific',xDigits:2,yFormat:'fixed',yDigits:3};
    const {svg}=render(model,cfg);
    for(const label of ['1.00e+0','1.00e+1','1.00e+2','0.100','1.000','10.000'])assert.ok(svg.includes('>'+label+'</text>'),label);
    assert.match(render(model,{...fixed,xstep:33,xFormat:'fixed',xDigits:1}).svg,/>34\.0<\/text>/);
    assert.throws(()=>publicationSvg(model,{...cfg,yDigits:0}),/yPrecision/);
    assert.throws(()=>publicationSvg(model,{...fixed,xmin:1,xmax:1.2,xstep:.1,xFormat:'fixed',xDigits:0}),/xPrecision/);
    for(const bad of [{xReverse:1},{yScale:'power'},{xFormat:'custom'},{yDigits:1.5},{xDigits:-1},{yDigits:16}])
        assert.throws(()=>plotSettings(bad));
    assert.throws(()=>plotSettings({...log,xstep:.5}),/logStep/);
});

test('log major intervals are powers of ten, eight minor ticks mark actual multiples of the decade',()=>{
    const a=render(model,{...log,...fixed,xMinor:8,minorGridX:true,xstep:1,xReverse:true});
    const path=[...a.svg.matchAll(/<path d="M([^ ]+) [^"]+v[^"]+" stroke="#e4e9f0"/g)].map(m=>+m[1]);
    assert.equal(path.length,16);
    for(const v of [2,3,9,20,70,90])assert.ok(path.some(p=>Math.abs(a.px(v)-p)<1e-7));
    const b=render(model,{...log,...fixed,xstep:2,xFormat:'fixed',xDigits:1});
    assert.ok(b.svg.includes('>1.0</text>')&&b.svg.includes('>100.0</text>')&&!b.svg.includes('>10.0</text>'));
});

test('log padding and narrow extents stay finite for positive constants and extreme scales',()=>{
    for(const y of [[.001,.001],[Number.MIN_VALUE,Number.MIN_VALUE],[Number.MAX_VALUE,Number.MAX_VALUE],
        [1e-260,1e260],[1e12,1e12+1/8192],[.041,.043]]){
        const g=render({curves:[{label:'A',x:[1,2],y}]},log);
        assert.ok(g.ymin>0&&g.ymin<=y[0]&&g.ymax>=y[1]&&Number.isFinite(g.ymax));
        if(y[0]!==y[1])assert.ok(g.py(y[0])-g.py(y[1])>g.h*.75);
    }
});

test('rounded-away padding still leaves space for symbols at each automatic end',()=>{
    const y=[1e12,1e12+1/8192];
    for(const cfg of [{},log])for(const reversed of [true,false]){
        const data={curves:[{x:y,y,label:'points',markers:true,pointSize:14,pointStrokeWidth:2}]};
        const g=render(data,{...cfg,yReverse:reversed,xReverse:reversed});
        for(const v of y){
            assert.ok(g.py(v)>=g.top+7.99&&g.py(v)<=g.top+g.h-7.99);
            assert.ok(g.px(v)>=g.left+7.99&&g.px(v)<=g.left+g.w-7.99);
        }
    }
});

test('templates and v4 chart files keep axis presentation and original untransformed rows',async()=>{
    const cfg={...fixed,...log,xReverse:true,xFormat:'scientific',xDigits:3,yFormat:'fixed',yDigits:2};
    const style=plotStyle(cfg,[curve]);
    assert.equal(style.settings.xReverse,true);assert.equal(style.settings.xmin,undefined);
    assert.equal(style.settings.yDigits,2);assert.equal(style.settings.yScale,'log10');
    const packet=await bytes(model,cfg);
    assert.ok(Buffer.from(packet).includes('Figure package v4'));
    const restored=await readPlotArchive(packet);
    assert.deepEqual([...restored.model.curves[0].x],curve.x);
    assert.deepEqual([...restored.model.curves[0].y],curve.y);
    assert.deepEqual(restored.settings,plotSettings(cfg));
    assert.deepEqual(await bytes(restored.model,restored.settings),packet);
    for(const [ver,data,settings] of [[1,model,{}],[1,model,{xDigits:8}],[2,{...model,curves:[{...curve,pointsOnly:true}]},{}],[3,model,{frameStyle:'dotted'}]]){
        const old=await bytes(data,settings);
        assert.ok(Buffer.from(old).includes('Figure package v'+ver));
        assert.equal((await readPlotArchive(old)).settings.xScale,'linear');
    }
});

test('shared panel axes require the same scale and direction, independent axes do not',()=>{
    const board=blankBoard();
    const make=options=>plotPanel(model,options).panel;
    for(const a of ['x','y']){
        const key='share'+a.toUpperCase();
        for(const conflict of [{[a+'Scale']:'linear'},{[a+'Reverse']:true}]){
            board.panels=[make(log),make({...log,...conflict})];
            board.settings[key]=true;
            assert.throws(()=>composeBoard(board),new RegExp(a+'Scale'));
            board.settings[key]=false;
            composeBoard(board);
        }
        board.panels=[make({...log,xReverse:true}),make({...log,xReverse:true})];
        board.settings[key]=true;
        const {positions}=composeBoard(board);
        const {plot}=positions[1];
        assert.deepEqual(nearestSample(board.panels[1],plot,plot.px(10),plot.py(1)),{curve:0,index:1});
        near(plot.px(10),positions[0].plot.px(10));
        board.settings[key]=false;
    }
});
