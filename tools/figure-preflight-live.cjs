'use strict';
module.exports=async({assert,cdp,exec,wait,field,press,fit,lang,no})=>{
    await lang('en');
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
