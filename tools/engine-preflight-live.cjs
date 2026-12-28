'use strict';
module.exports=async({lang,exec,wait,press,field,fit,settle,screenshot,click,assert})=>{
    const action=key=>'.input-start [data-start-input='+key+']';
    for(const locale of ['zh-CN','en']){
        await lang(locale);
        await exec(async()=>{
            const {openInputStart}=await import('./structure/input-start-view.mjs');
            window.rdtNative.checkCp2kWsl=async p=>({target:'wsl',version:'2026.2',check:{code:0,
                text:'SUCCESS, the input could be parsed correctly.'},
                dependencies:p.dependencies.map(d=>({name:d.value,state:'ok'})),
                libraries:p.libraryChecks.map(()=>[{state:'ok',entries:[{state:'ok'}]}])});
            window.rdtNative.checkEngineWsl=async p=>p.engine==='lammps'?{state:'ok',version:'30 Sep 2026',code:0}:
                p.potcar?{cancelled:true}:{state:'unsupported'};
            openInputStart();
            const q=document.querySelector('[data-rs=input-structure]'),d=new DataTransfer();
            d.items.add(new File(['Si\n1\n10 0 0\n0 10 0\n0 0 10\nSi\n2\nDirect\n0 0 0\n.25 .25 .25\n'],'POSCAR'));
            q.files=d.files;q.dispatchEvent(new Event('change',{bubbles:true}));
        });
        for(const engine of ['cp2k','lammps','vasp']){
            if(engine!=='cp2k')await click(action(engine));
            if(engine==='lammps')await click(action('masses'));
            await wait('valid preview','!document.querySelector("[data-start-input=check]").disabled');
            await click(action('check'));await press('check-run');
            const summary=()=>exec(()=>Array.from(document.querySelectorAll('[data-verdict]'),el=>el.dataset.verdict));
            assert.equal((await summary())[['cp2k','lammps','vasp'].indexOf(engine)],engine==='vasp'?'unsupported':'ok');
            if(engine==='vasp'){
                assert.deepEqual(await summary(),['ok','ok','unsupported']);
                await screenshot('30-check-'+locale,'.rs-engine-check',true);
                await fit('.rs-engine-check',[[1360,850,1],[390,740,1],[320,640,1]]);
                await field('check-lib','/tmp/POTCAR');
                assert.equal((await summary())[2],'old');
                await press('check-run');assert.equal((await summary())[2],'cancelled');
            }
            await press('close','.rs-engine-check');await settle();
        }
        await click(action('close'));await settle();
    }
};
