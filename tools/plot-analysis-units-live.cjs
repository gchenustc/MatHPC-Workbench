'use strict';
// Read the package created through each actual analysis button. Only the
// destination is simulated. A graph label is intentionally edited below.
const checkPlotUnits=require('./check-plot-units.cjs');
module.exports=async function analysisPlotUnits(ctx){
    const {assert,exec,open,back,click,press,wait,seen,no,settle,lang}=ctx;
    const root='.rs-studio';
    async function select(scope,option,value=option){
        await exec((s,o,v)=>{
            const n=[...document.querySelectorAll(s+' select')].find(n=>Array.from(n.options).some(k=>k.value===o));
            if(!n||n.disabled)throw Error('Missing choice '+s+' '+o);
            n.value=v;
            if(n.value!==v)throw Error('Unavailable '+v);
            n.dispatchEvent(new Event('change',{bubbles:true}));
        },scope,option,value);
        await settle();
    }
    async function plot(button,xUnit,unit,x,y){
        await click(button+' .rs-studio-open:enabled');
        const lines=await checkPlotUnits(ctx,xUnit,unit,{samples:true,rename:true});
        assert.deepEqual(lines[0][2],x);
        assert.equal(lines[0][3].length,y.length);
        for(const [i,value] of y.entries())assert.ok(Number.isFinite(lines[0][3][i])&&Math.abs(lines[0][3][i]-value)<1e-12,JSON.stringify(lines));
        await press('close',root);await no(root);
    }
    for(const language of ['zh-CN','en']){
        await lang(language);
        await open('run-01.out');
        await seen('.cp2k-output .rs-studio-open:enabled');
        await select('.cp2k-output','energy');await select('.cp2k-output','ps');
        await plot('.cp2k-output','ps','Ha',[.0005,.001],[-3,-2.9]);
        await select('.cp2k-output','fs');
        await plot('.cp2k-output','fs','Ha',[.5,1],[-3,-2.9]);
        await select('.cp2k-output','fs','step');
        await plot('.cp2k-output','step','Ha',[1,2],[-3,-2.9]);
        await back();
        await open('OUTCAR');
        const vasp='.vout-export-tools';
        await seen(vasp+' .rs-studio-open:enabled');
        await wait('OUTCAR scan complete','document.querySelector(".vout progress")?.hidden===true');
        await click('.vout-tabs button:first-child');await select('.vout','ps');
        await plot(vasp,'ps','eV',[0,.0025,.0075],[-41,-42,-44]);
        await click('.vout-tabs button:nth-child(3)');
        await select('.vout','pressure');await select('.vout','kbar');await select('.vout','fs');
        await plot(vasp,'fs','kbar',[0,2.5,7.5],[6,6,6]);
        await select('.vout','GPa');await select('.vout','fs','step');
        await plot(vasp,'step','GPa',[1,2,4],[.6,.6,.6]);
        await back();
        await open('log.lammps');
        const lammps='.lammps-analysis';
        await seen(lammps+' .rs-studio-open:enabled');
        await exec(()=>{
            for(const [name,value] of [['x-axis','time'],['y-axis','4']]){
                const n=document.querySelector('.lammps-analysis [data-la="'+name+'"]');
                n.value=value;n.dispatchEvent(new Event('change',{bubbles:true}));
            }
        });
        await plot(lammps,'ps','bar',[0,.12345679,.22,.35],[2.1,1.8,2.4,2.2]);
        await back();
        console.log('PASS '+language+' CP2K, VASP and LAMMPS output to editable ZIP, seven unit and sample comparisons after retitling');
    }
};
