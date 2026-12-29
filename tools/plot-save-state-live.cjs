'use strict';

module.exports=async function plotSaveState({exec,assert,lang,wait,no,field,press}){
    const root='.rs-studio',tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const ready=()=>wait('available exports','["save-figure","save-provenance"].every(k=>document.querySelector(".rs-studio [data-rs="+k+"]")?.disabled===false)');
    const start=async (key='save-figure')=>{
        await ready();await tap(key);
        await wait('save callback reached','!!window.pendingPlot');
        assert.ok(await exec(()=>['save-figure','save-provenance'].every(k=>document.querySelector('.rs-studio [data-rs='+k+']').disabled)));
    };
    const finish=async reply=>exec(async reply=>{
        const {resolve,reject}=window.pendingPlot;
        delete window.pendingPlot;
        if(reply==='reject')reject(Error('mock disk full'));
        else resolve(reply);
        await Promise.resolve();
        return document.querySelector('.rs-studio [data-rs=status]')?.textContent;
    },reply);
    for(const language of ['zh-CN','en']){
        await lang(language);
        const en=language==='en',changed=en?/Later edits/:/未包含后续修改/,cancel=en?/cancelled/:/取消/;
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            const panel=showNumericTable(document,'scan.csv',{text:'X,Y\n1,2\n2,3\n3,4'},payload=>
                new Promise((resolve,reject)=>{window.pendingPlot={resolve,reject,payload};}));
            window.plotSaveNote=panel.querySelector('[data-rs=status]');
        });
        await set('title','Before');await start();await set('title','After');
        assert.ok(await exec(()=>window.pendingPlot.payload.text.includes('Before')&&!window.pendingPlot.payload.text.includes('After')));
        assert.match(await finish({path:'scan.svg'}),changed);
        await start();assert.match(await finish(false),cancel);
        await start();assert.match(await finish({cancelled:true}),cancel);
        await start();assert.match(await finish('reject'),/mock disk full/);
        await start();assert.match(await finish({downloadRequested:true,path:'scan.svg'}),en?/Check your browser/:/浏览器/);
        await set('xmin',1.25);await start('save-provenance');await set('xmin',2);
        assert.equal(await exec(()=>JSON.parse(window.pendingPlot.payload.text).filters.x.range.min),1.25);
        assert.match(await finish(true),changed);
        await start('save-provenance');assert.match(await finish(false),cancel);
        await set('format','zip');await start();await set('title','Draft');
        assert.equal(await exec(async()=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            return (await readPlotArchive(await window.pendingPlot.payload.blob.arrayBuffer())).model.title;
        }),'After');
        await tap('plot-undo');
        const restored=await finish({path:'scan.mathpc.zip'});
        assert.match(restored,en?/undone/:/撤销/);
        assert.doesNotMatch(restored,changed);
        await set('format','svg');await start();
        await set('xmin',9);
        await wait('invalid new limits','!document.querySelector(".rs-studio [data-rs=problem]").hidden');
        assert.match(await finish(true),changed);
        assert.ok(await exec(()=>['save-figure','save-provenance'].every(k=>document.querySelector('.rs-studio [data-rs='+k+']').disabled)));
        await set('xmin','');await start();await tap('close');await no(root);
        await finish(en?'reject':true);
        assert.equal(await exec(()=>window.plotSaveNote.textContent),'');
        await exec(()=>{delete window.plotSaveNote;});
    }
    await lang('zh-CN');
    const quick=await exec(async()=>{
        const {openReaderCharts}=await import('/structure/reader-charts.mjs');
        const host=document.createElement('section');
        if(document.getElementById('sheetTitle'))throw Error('unexpected sheet');
        document.body.append(host);
        let handler=async()=>false;
        try{
            openReaderCharts({sheet:(html,close)=>{host.innerHTML='<h2 id="sheetTitle"></h2>'+html;host.release=close;},
                series:[[0,2,5],[1,3,8],[2,4,13]],headers:['X','Y','Z'],info:[],scope:'demo',name:'demo.dat',save:data=>handler(data)});
            const go=host.querySelector('#saveChart'),status=host.querySelector('#quickSaveStatus');
            await go.onclick();const cancelled=status.textContent;
            handler=async()=>{host.querySelector('#zoomIn').click();return true;};
            await go.onclick();const changed=status.textContent;
            handler=async()=>{host.release();return true;};
            await go.onclick();
            return {cancelled,changed,closed:status.textContent};
        }finally{host.release?.();host.remove();}
    });
    assert.match(quick.cancelled,/取消/);assert.match(quick.changed,/未包含后续修改/);assert.equal(quick.closed,'');
    const quickFigure=await exec(async()=>{
        const {mountFigureExport}=await import('/structure/analysis-figure.mjs');
        let handler=async()=>false;
        const box=mountFigureExport(document,()=>({kind:'test',renderSvg:()=>'<svg/>'}),data=>handler(data),{studio:false});
        document.body.append(box);
        try{
            const go=box.querySelector('button'),status=box.querySelector('p');
            box.querySelector('select').value='svg';
            await go.onclick();const cancelled=status.textContent;
            handler=async()=>{box.querySelector('input').value='900';return true;};
            await go.onclick();const changed=status.textContent;
            let calls=0;handler=async()=>{calls++;};
            const job=go.onclick();box.remove();await job;
            return {cancelled,changed,calls};
        }finally{box.remove();}
    });
    assert.match(quickFigure.cancelled,/取消/);assert.match(quickFigure.changed,/未包含后续修改/);assert.equal(quickFigure.calls,0);
    const probes=await exec(async()=>{
        const {figureGeometry,makeFigure}=await import('/structure/analysis-figure.mjs');
        const settings={width:980,height:505};
        const results=[];
        for(const xs of [[2**53],[-(2**52),-(2**52)],[-1e308,1e308]]){
            const model={title:'Analysis',curves:[{x:xs,y:xs.map(()=>17),color:'#f40c87',label:'Samples'}]};
            const g=figureGeometry(model,settings);
            const svg=await makeFigure(model,{...settings,format:'svg'});
            const pdf=await makeFigure(model,{...settings,format:'pdf'});
            const png=await makeFigure(model,{...settings,format:'png'});
            const image=await createImageBitmap(png.blob);
            try{
                const canvas=document.createElement('canvas');
                canvas.width=image.width;canvas.height=image.height;
                const c=canvas.getContext('2d');c.drawImage(image,0,0);
                const middle=[g.left+g.w/2,g.top+g.h/2].map(Math.round);
                const [red,green,blue,alpha]=c.getImageData(...middle,1,1).data;
                results.push([red>190&&green<80&&blue>75&&alpha>240,svg.text===pdf.text,!/NaN|Infinity/.test(svg.text),
                    image.width,image.height]);
            }finally{image.close();}
        }
        const narrow={title:'Time',curves:[{x:[1e10,1e10+1],y:[1e10,1e10+1]}]};
        const ticks=figureGeometry(narrow,settings);
        const svg=await makeFigure(narrow,{...settings,format:'svg'});
        const root=new DOMParser().parseFromString(svg.text,'image/svg+xml').documentElement;
        document.body.append(root);
        try{
            const boxes=[...root.querySelectorAll('text')].filter(node=>node.getAttribute('text-anchor')==='middle'&&node.textContent.trim())
                .map(node=>node.getBBox());
            if(boxes.length!==5||boxes.some(({x,width},i)=>x<0||x+width>settings.width||
                Math.abs(x+width/2-ticks.left-i*ticks.w/4)>1||i&&boxes[i-1].x+boxes[i-1].width>=x))
                throw Error('Unaligned or overlapping analysis tick labels');
        }finally{root.remove();}
        return results;
    });
    for(const probe of probes)assert.deepEqual(probe,[true,true,true,980,505]);
    console.log('PASS analysis single, coincident and extreme-span SVG, PDF source and PNG pixels');
    console.log('PASS plot export snapshots, cancellation, deferred failures, provenance, overview and inline figures');
};
