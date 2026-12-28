'use strict';
// Isolated browser fixture: use the real workbench, plot, MSD calculator and
// export callbacks, with a small in-memory trajectory and no external I/O.
module.exports = async ({cdp,wait,nav,assert,click,button,set,saves}) => {
    await wait('homepage','!!document.querySelector("#downloadsHome")');
    await nav('概览');
    if (process.env.RDT_ANALYSIS_WINDOWS_ONLY==='1') return require('./analysis-windows-live.cjs')({cdp,wait,assert,click,button});
    await cdp.eval(`(async()=>{
        const {mountWorkbench}=await import('/structure/workbench.mjs');
        const {computeMsd}=await import('/structure/msd.mjs');
        const host=document.createElement('div');document.querySelector('#app').replaceChildren(host);
        window.openDynamics=(initialFocus)=>{
            window.closeDynamics?.();
            const events=initialFocus==='events';
            const source={format:'xyz',trajectory:true,count:events ? 6 : 51,async getFrame(i){
                const step=events ? i%3 : i;
                return {step,time:step,units:'angstrom',explicitIds:true,pbc:[false,false,false],
                    atoms:[{id:1,element:'Li',position:[0,0,0]},
                        {id:2,element:'O',position:[.8+Math.sqrt(6*step),0,0]}]};
            },computeMsd(settings){return computeMsd(source,settings);}};
            const save=(name,text)=>window.rdtNative.saveStructure(name,text);
            window.closeDynamics=mountWorkbench(host,{path:'review.xyz',sessionKey:'review-'+initialFocus,
                initialFocus:{kind:'catalog',featureId:initialFocus},source,onClose(){},onExportAnalysis:save,onChart:g=>{window.currentChart=g;},
                onExport:({text})=>save('event.xyz',text),onExportMsd:text=>save('msd.dat',text)});
        };
        window.openDynamics('events');
    })()`);
    const frame=(i,count=6)=>wait('structure #'+i,'document.querySelector(".swb-frame-label")?.textContent.includes("第 '+i+' / '+count+' 帧")');
    await frame(1);
    await set('原子 ID（按顺序）','1 2');
    await set('事件时间轴','cp2k');
    await set('最短持续量',0);
    await button('分析轨迹');
    await wait('two clock segments','document.querySelector("[data-rs=event-segment]")?.options.length===2');
    await set('轨迹段（图表与导出）',2);
    await frame(4);
    const point=await cdp.eval(`(()=>{
        const plot=document.querySelector('canvas[aria-label="轨迹局部几何与事件位置"]');
        plot.scrollIntoView({block:'center',behavior:'instant'});
        const r=plot.getBoundingClientRect();
        return {x:r.left+r.width*.58,y:r.top+r.height*.45};
    })()`);
    for(const type of ['mousePressed','mouseReleased'])
        await cdp.send('Input.dispatchMouseEvent',{...point,type,button:'left',clickCount:1});
    await frame(5);
    const label=await cdp.eval('document.querySelector("[data-rs=event-location]").textContent');
    assert.match(label,/当前段 2 .*原始帧 5 .*步号 1 .* 1 fs/);
    await button('导出事件和曲线 DAT');
    await wait('event DAT','window.fixture.saves.at(-1)?.name==="trajectory-events"');
    const dat=(await saves()).at(-1).text.trim().split('\n').slice(2);
    assert.deepEqual(dat.map(line=>[line.split('\t')[0],line.split('\t').at(-1)]),[['4','2'],['5','2'],['6','2']]);
    await button('导出事件前后结构');
    await wait('event XYZ','window.fixture.saves.at(-1)?.name==="event.xyz"');
    assert.deepEqual((await saves()).at(-1).text.split('\n').filter(l=>l.startsWith('Frame=')).map(l=>l.trim()),
        [0,1,2].map(i=>'Frame='+(i+4)+' Step='+i+' Segment=2 Time_fs='+i));
    await cdp.eval(`(()=>{const slider=document.querySelector('.swb-timeline input[type=range]');
        slider.value=2;slider.dispatchEvent(new Event('change'));})()`);
    await frame(2);
    assert.equal(await cdp.eval('document.querySelector("[data-rs=event-segment]").value'),'1');
    console.log('PASS: repeated times select the correct source frame, curve, event DAT and XYZ');

    await cdp.eval('window.openDynamics("msd")');
    await frame(1,51);
    await cdp.eval(`['整体','按元素'].forEach(label=>[...document.querySelectorAll('.swb-msd-options label')].find(n=>n.textContent.trim()===label).control.click())`);
    await button('计算 MSD');
    await wait('MSD result','document.querySelector(".swb-msd-status").textContent.includes("2 条曲线")');
    await button('查看曲线');
    await click('[data-rs=msd-fit-individual]');
    const report=await cdp.eval('document.querySelector(".swb-fit-result").textContent');
    assert.match(report,/未拟合/);
    assert.match(report,/D = 1 /);
    assert.match(report,/每点时间起点数/);
    await button('导出选中曲线 DAT');
    await wait('MSD DAT','window.fixture.saves.at(-1)?.name==="msd.dat"');
    const msd=(await saves()).at(-1).text;
    assert.match(msd,/not fitted: no-linear-window/);
    assert.match(msd,/; window=.+; origins=1 to 1/);
    assert.match(msd,/frames 1–51 .*Å², fs .*atom mean, ref 1/);
    assert.doesNotMatch(msd,/review\.xyz/);
    const before=await cdp.eval(`(()=>{
        const panel=document.querySelector('.swb-msd');
        const range=panel.querySelector('.swb-msd-frames').querySelectorAll('input')[1];
        range.value=11;range.dispatchEvent(new Event('input',{bubbles:true}));
        const view=panel.querySelector('dialog .rdt-figure-export');
        view.open=true;view.querySelector('select').value='svg';
        view.querySelector('button').click();
        return [panel.querySelector('.swb-analysis-receipt').textContent,panel.querySelector('.swb-result-context').textContent];
    })()`);
    assert.match(before[0],/review\.xyz.*1–51/);
    assert.match(before[1],/未按当前设置重算/);
    await wait('MSD SVG snapshot','window.currentChart?.format==="svg"');
    const svg=await cdp.eval('window.currentChart.text');
    assert.match(svg,/<desc>frames 1–51 .*Å², fs .*atom mean, ref 1/);
    assert.doesNotMatch(svg,/review\.xyz|frames 1–11/);
    await button('拟合扩散系数');
    await wait('manual fit review','document.querySelector(".swb-fit-result")?.textContent.includes("不宜直接解释")');
    console.log('PASS: per-curve MSD windows skip a stationary element, export diagnostics and flag manual fits');
    await cdp.eval('window.closeDynamics()');
    await require('./analysis-windows-live.cjs')({cdp,wait,assert,click,button});
    await require('./trajectory-cancel-live.cjs')({cdp,wait,assert,click,set});
    await require('./trajectory-continuity-live.cjs')({cdp,wait,assert,click,button});
    await require('./trajectory-worker-cancel-live.cjs')({cdp,assert});
    await require('./trajectory-rdf-live.cjs')({cdp,wait,assert,button});
    await require('./trajectory-gaps-live.cjs')({cdp,wait,assert,click,button,set});
    await require('./trajectory-identity-live.cjs')({cdp,wait,assert,click,button,set});
    await require('./trajectory-fixed-groups-live.cjs')({cdp,wait,assert,click,button,set});
};
