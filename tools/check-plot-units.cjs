'use strict';

// Exercise the active studio, its export, and the reader without touching the
// user's filesystem. Restore any other archive fixture used by the host panel.
module.exports=async function checkPlotUnits({assert,field,exec,press,wait,seen},xUnit,unit,{samples=false,rename=false,references=false,capture}={}){
    const root='.rs-studio';
    await seen(root+' [data-rs=format]');
    if(rename){
        await field('xLabel','Custom X',root);
        await field('yLabel','Custom Y',root);
    }
    await field('format','zip',root);
    await exec(()=>{
        const native=window.rdtNative,previous=native.saveCp2kArchive;
        window.plotUnitCapture={previous};
        native.saveCp2kArchive=async(name,bytes,kind)=>{
            if(kind!=='figure')throw Error('Unexpected archive kind '+kind);
            window.plotUnitCapture.bytes=bytes;
            return {path:name};
        };
    });
    try{
        await press('save-figure',root);
        await wait('figure archive with '+xUnit+' / '+unit,'!!window.plotUnitCapture.bytes');
        const lines=await exec(async ({samples,references})=>{
            const {readPlotArchive}=await import('/structure/plot-package.mjs');
            const {model}=await readPlotArchive(new Uint8Array(window.plotUnitCapture.bytes));
            return model.curves.map(c=>[c.xUnit||'',c.unit||'',...(samples?[[...c.x],[...c.y]]:[]),
                ...(references?[c.energyReference||null]:[])]);
        },{samples,references});
        assert.ok(lines.length>0);
        for(const line of lines)assert.deepEqual(line.slice(0,2),[xUnit,unit]);
        if(capture)await capture(Buffer.from(await exec(()=>Array.from(new Uint8Array(window.plotUnitCapture.bytes)))));
        return lines;
    }finally{
        await exec(()=>{
            const {previous}=window.plotUnitCapture;
            if(previous===undefined)delete window.rdtNative.saveCp2kArchive;
            else window.rdtNative.saveCp2kArchive=previous;
            delete window.plotUnitCapture;
        });
    }
};

module.exports.fromAnalysis=async function fromAnalysis(ctx,xUnit,unit,{button='sp-studio',...options}={}){
    await ctx.press(button);await ctx.seen('.rs-studio');
    const values=await module.exports(ctx,xUnit,unit,options);
    await ctx.press('close','.rs-studio');await ctx.no('.rs-studio');
    return values;
};
