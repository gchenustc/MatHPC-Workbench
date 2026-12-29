'use strict';

// Runs after the numeric-table workflow. Exercise the real statistics worker,
// DAT writer and local file reader, with only synthetic values in the fixture.
module.exports=async function checkMdPlotTime({assert,click,open,wait,demo,fs,path,exec,lang,press,field,seen,no}){
    const study='.ne-study',plot='.rs-studio';
    const read=(key,prop='value')=>exec((k,p)=>document.querySelector('.rs-studio [data-rs="'+k+'"]')[p],key,prop);
    for(const language of ['en','zh-CN']){
        await lang(language);
        const name='block-means-'+language+'.dat';
        await exec(async()=>{
            const {showMdStudy}=await import('/structure/md-study.mjs');
            const x=Float64Array.from({length:10},(_,i)=>1e12+i/1024);
            const series={id:'T',label:'T',unit:'K',y:Float64Array.from(x,(_,i)=>300+i/2**41)};
            const panel=showMdStudy(document,{source:'Synthetic MD',channels:[series],initial:'T',
                axis:{basis:'file',unit:'fs',x},read:()=>series,describe:i=>String(i+1),
                save:(file,text)=>{window.fixture.mdRecord={file,text};},saveChart:()=>{}});
            window.fixture.mdRecord=null;
            const canvas=panel.querySelector('[data-rs=md-chart]'),ctx=canvas.getContext('2d');
            const draw=ctx.fillText.bind(ctx);
            canvas.tickLabels=[];canvas.valueLabels=[];
            ctx.fillText=(label,...args)=>{
                if(label==='T (K)'){canvas.tickLabels=[];canvas.valueLabels=[];}
                if(Number(label)>=1e12)canvas.tickLabels.push(Number(label));
                if(Number(label)>280&&Number(label)<320)canvas.valueLabels.push(Number(label));
                draw(label,...args);
            };
        });
        const ready=()=>wait('computed MD summary','!!document.querySelector(".ne-study [data-rs=md-summary] strong") && !document.querySelector(".ne-study [data-rs=md-dat]").disabled');
        await ready();await field('md-block',2,study);await press('md-run',study);await ready();
        await field('md-view','blocks',study);
        const labels=await exec(()=>document.querySelector('.ne-study canvas').tickLabels);
        assert.ok(labels.length>=2);
        assert.ok(labels.every((t,i)=>!i||t>labels[i-1]));
        assert.equal(labels[0],1e12+.5/1024);assert.equal(labels.at(-1),1e12+8.5/1024);
        const ys=await exec(()=>document.querySelector('.ne-study canvas').valueLabels);
        assert.ok(ys.length>=2&&ys.every((v,i)=>!i||v>ys[i-1]));
        assert.equal(ys[0],300+.5/2**41);assert.equal(ys.at(-1),300+8.5/2**41);
        await press('md-dat',study);
        await wait('block DAT','window.fixture.mdRecord?.file==="md-blocks"');
        const text=await exec(()=>window.fixture.mdRecord.text);
        assert.match(text,/# value_unit=K/);
        await press('close',study);await no(study);
        await fs.writeFile(path.join(demo,name),text);
        await click('#localFolder');await seen('.local-name[title="'+name+'"]');
        await exec(filename=>{
            const picker=document.querySelector('.local-name[title="'+filename+'"]').closest('.local-row').querySelector('select');
            picker.value='table';picker.dispatchEvent(new Event('change',{bubbles:true}));
        },name);
        await open(name);
        await wait('rendered block means','document.querySelector(".rs-studio img")?.naturalWidth && !document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
        const center=language==='en'?'Block center (fs)':'分块中心 (fs)';
        assert.equal(await read('xLabel'),center);
        assert.equal(await read('yLabel'),'block_mean (K)');
        const initial=await read('table-axis');
        await click(plot+' [data-rs=table-columns] summary');
        for(const [i,label] of [['2','first_x (fs)'],['3','last_x (fs)'],[initial,center]]){
            await field('table-axis',i,plot);
            assert.equal(await read('xLabel'),label);
            assert.equal(await read('series-name'),'block_mean (K)');
            assert.equal(await read('save-figure','disabled'),false);
        }
        await press('close',plot);await no(plot);
        assert.equal(await fs.readFile(path.join(demo,name),'utf8'),text);
        await exec(async()=>{
            const {showNumericTable}=await import('/structure/figure-studio.mjs');
            const text='# columns: t\tTemperature\tPressure\tSD\tdt\n# units: fs\tK\tGPa\tK\tfs\n0\t300\t2\t1\t0.1\n1\t310\t4\t2\t0.3\n';
            showNumericTable(document,'units.dat',{text},()=>{});
        });
        await press('open-errors',plot);
        const apply=async (axis,index)=>{
            await field('error-axis',axis,plot);await field('error-kind','symmetric',plot);
            await field('error-low',index,plot);await press('error-apply',plot);
        };
        await apply('y',1);
        assert.match(await read('status','innerText'),language==='en'?/Y units differ \(K ≠ GPa\)/:/Y 轴单位不一致（K ≠ GPa）/);
        assert.equal(await read('error-clear','disabled'),true);
        await apply('y',2);assert.equal(await read('error-clear','disabled'),false);
        const prev=await read('error-info','innerText');
        await apply('y',1);assert.equal(await read('error-info','innerText'),prev);
        await apply('x',2);assert.match(await read('status','innerText'),/X .*fs ≠ K/);
        await apply('x',3);assert.equal(await read('error-clear','disabled'),false);
        await click(plot+' .rs-replicates summary');
        await exec(()=>{
            const entries=document.querySelectorAll('.rs-studio [data-rs=replicate-col]');
            entries[0].click();entries[1].click();
        });
        await press('replicate-add',plot);
        assert.match(await read('status','innerText'),/K ≠ GPa/);
        assert.equal(await read('error-target','length'),4);
        await press('close',plot);await no(plot);
    }
    console.log('PASS MD worker to DAT to plot, readable high-offset ticks, center, both endpoints, units and bilingual labels');
    console.log('PASS declared X/Y units, conflicting bar edits leave valid bars intact, mixed-unit means blocked');
};
