'use strict';
module.exports=async({assert,cdp,exec,wait,field,press,fit,lang,no})=>{
    await lang('en');
    // Hand-checkable synthetic peaks. Colors follow source position, not species.
    await cdp.eval(`(async()=>{
        const {showFigureStudio}=await import('/structure/figure-studio.mjs');
        window.exportedBoards=[];
        const create=URL.createObjectURL;
        window.boardPreviews=new Map();
        URL.createObjectURL=blob=>{
            const url=create(blob);if(blob.type.includes('svg'))boardPreviews.set(url,blob);return url;
        };
        window.restoreBoardUrls=()=>{URL.createObjectURL=create;boardPreviews.clear();};
        window.openStudioFixture=(title,rows,scatter=false)=>showFigureStudio(document,{
            title,xLabel:'Path',yLabel:'Signal',
            curves:rows.map(([label,y],i)=>({label,y,x:[0,1,2],color:i?'#674011':'#116622',
                ...(scatter?{pointsOnly:true,radii:[1,0,5]}:{})})),
            ...(scatter?{axisAnnotations:{xTicks:['G','K','X'].map((label,value)=>({label,value})),
                vlines:[{value:1,color:'#443322'}],hlines:[{value:0,color:'#331122'}]}}:{})
        },async data=>{window.exportedBoards.push(new File([data.text],'layout.svg',{type:'image/svg+xml'}));return {};});
    })()`);
    const ready=()=>wait('board preview ready','document.querySelector("[data-rs=board-image]")?.naturalWidth && !document.querySelector("[data-rs=board-export]").disabled');
    const studio=async(...args)=>{
        await exec(args=>{openStudioFixture(...args);},args);
        await press('board','.rs-studio');await ready();
    };
    const closeStudio=async(save)=>{
        const key=save?'board-save':'board-erase';
        if(!save)await press(key,'.sc-board');
        await press(key,'.sc-board');
        await wait('draft written','document.querySelector("[data-rs=board-status]")?.textContent.includes("'+(save?'Draft saved':'erased')+'")');
        await press('close','.sc-board');await no('.sc-board');await press('close','.rs-studio');await no('.rs-studio');
    };
    const read=exported=>exec(async saved=>{
        // Reopen exported bytes as a standalone image and query the serialized SVG,
        // not the chart model or its legend indices.
        const image=document.querySelector('[data-rs=board-image]');
        const file=saved?exportedBoards.at(-1):boardPreviews.get(image.src);
        const url=URL.createObjectURL(file),picture=new Image();
        try{picture.src=url;await picture.decode();}finally{URL.revokeObjectURL(url);}
        const xml=new DOMParser().parseFromString(await file.text(),'image/svg+xml');
        return [...xml.documentElement.querySelectorAll('svg')].map(panel=>{
            const data=panel.querySelector('g[clip-path]');
            const keys=[...panel.querySelectorAll('text')].filter(t=>['Copper','Silicon'].includes(t.textContent));
            return {
                legend:keys.map(t=>t.textContent),
                peaks:keys.map(t=>{
                    const color=t.previousElementSibling.getAttribute('stroke');
                    const line=data.querySelector('path[fill="none"][stroke="'+color+'"]');
                    const ys=[...line.getAttribute('d').matchAll(/[ML][\d.]+ ([\d.]+)/g)].map(m=>Number(m[1]));
                    return [color,ys.indexOf(Math.min(...ys))];
                }),
                ticks:[...panel.querySelectorAll('text')].filter(t=>['G','K','X'].includes(t.textContent)).map(t=>t.textContent),
                radii:[...data.querySelectorAll('circle')].map(c=>Number(c.getAttribute('r'))),
                lines:[...data.querySelectorAll('path')].map(c=>c.getAttribute('stroke'))
            };
        });
    },exported);
    const checkExport=async()=>{
        const count=await cdp.eval('window.exportedBoards.length');
        const preview=await read(false);
        await press('board-export','.sc-board');
        await wait('SVG saved','window.exportedBoards.length==='+ (count+1));
        assert.deepEqual(await read(true),preview);
        return preview;
    };
    await studio('A',[['Copper',[0,2,0]],['Silicon',[0,0,3]]]);await closeStudio(true);
    await studio('B',[['Silicon',[4,0,0]],['Copper',[0,5,0]]]);await closeStudio(true);
    await studio('C',[['Copper',[0,6,0]]]);
    assert.equal(await exec(()=>!!document.querySelector('[data-rs=board-format] option[value=pdf]')),await exec(()=>!!window.rdtNative?.saveAnalysisPdf));
    for(const order of ['shared','panel','shared']){
        await field('board-legend-order',order,'.sc-board');await ready();
        const [a,b,c]=await checkExport();
        assert.deepEqual(a.legend,['Copper','Silicon']);assert.deepEqual(a.peaks,[['#116622',1],['#674011',2]]);
        assert.deepEqual(b.legend,order==='panel'?['Silicon','Copper']:['Copper','Silicon']);
        assert.deepEqual(b.peaks,order==='panel'?[['#116622',0],['#674011',1]]:[['#674011',1],['#116622',0]]);
        assert.deepEqual(c.legend,['Copper']);assert.deepEqual(c.peaks,[['#116622',1]]);assert.equal(c.lines.length,1);
    }
    await closeStudio(false);
    await studio('Scatter',[['Independent',[1,4,0]]],true);
    const [weighted]=await checkExport();
    assert.deepEqual(weighted.ticks,['G','K','X']);assert.deepEqual(weighted.radii,[1.333,6.667]);
    assert.deepEqual(weighted.lines,['#443322','#331122']);
    await closeStudio(false);
    await exec(()=>restoreBoardUrls());
    console.log('PASS Plot studio to layout, three-panel peak/swatch identity, SVG reopen and scatter annotation fidelity');

    await cdp.eval(`(async()=>{
        const {openBoard}=await import('/structure/board-view.mjs');
        const series=(label,color)=>({label,color,x:[0,1,2],y:[1,3,5]});
        window.boardAnswers=[];window.boardSaved=[];
        const open=(labels,title)=>openBoard(document,document.body,{
            data:{title,xLabel:'Time (ps)',yLabel:'Signal (a.u.)',curves:labels.map((n,i)=>series(n,i?'#674011':'#116622'))},
            config:{xmax:1.5}
        },async data=>{window.boardSaved.push(data);return {};});
        window.openBoardFixture=open;
        open(['A trace','B trace'],'First panel');
    })()`);
    await wait('preflight detects clipping','document.querySelector("[data-rs=board-preflight]")?.textContent.includes("2 samples")');
    await press('board-save','.sc-board');
    await wait('local draft saved','document.querySelector("[data-rs=board-status]")?.textContent.includes("Draft saved")');
    await press('close','.sc-board');
    await no('.sc-board');
    await exec(()=>openBoardFixture(['B trace','A trace'],'Second panel'));
    await wait('two panels','!!document.querySelector(".sc-board [data-rs=board-panel-1]")');
    await field('board-legend-order','shared','.sc-board');
    await fit('.sc-board',[[1360,850,1],[390,640,2]]);
    await exec(()=>{window.confirm=message=>{window.boardAnswers.push(message);return false;};});
    await press('board-export','.sc-board');
    assert.equal(await cdp.eval('window.boardSaved.length'),0);
    assert.match(await cdp.eval('window.boardAnswers[0]'),/outside the displayed limits/);
    await exec(()=>{window.confirm=()=>true;});
    await press('board-export','.sc-board');
    await wait('explicitly confirmed SVG export','window.boardSaved.length===1');
    const sections=await cdp.eval(`(()=>window.boardSaved[0].text.split(/<svg xmlns=/).slice(2)
        .map(p=>[...p.matchAll(/>([AB] trace)<\\/text>/g)].map(x=>x[1])))()`);
    assert.deepEqual(sections,[['A trace','B trace'],['A trace','B trace']]);
    console.log('PASS figure board shared ordering, local draft, narrow preview, visible clipping and explicit export');
};
