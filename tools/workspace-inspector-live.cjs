// Inspector snapshots use only workspace-live's generated structure.
module.exports=async({cdp,wait,click,button,tab,task,pointer,key,size,settle,language,assert,screenshot})=>{
    const fs=require('node:fs/promises'),path=require('node:path');
    const q=JSON.stringify;
    const dir=process.env.RDT_DOC_SCREENSHOTS;
    async function capture(name){
        if(!dir || process.env.RDT_DOC_FILTER && !process.env.RDT_DOC_FILTER.split(',').includes(name))return;
        await settle();
        const clip=await cdp.eval('(()=>{const r=document.querySelector(".swb-inspector-shell").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()');
        if(!clip.width)return;
        const {data}=await cdp.send('Page.captureScreenshot',{format:'png',clip,fromSurface:true});
        await fs.mkdir(dir,{recursive:true});
        await fs.writeFile(path.join(dir,name+'.png'),Buffer.from(data,'base64'));
    }
    const group=name=>'.swb-section-choice[data-section="'+name+'"]';
    const tool=name=>'[data-work-tool="'+name+'"]';
    const active=()=>cdp.eval('document.querySelector(".swb-inspector-shell").dataset.current');
    const visible=selector=>cdp.eval('!!document.querySelector('+q(selector)+')?.offsetWidth');
    const reveal=async selector=>{await cdp.eval('document.querySelector('+q(selector)+').scrollIntoView({block:"nearest"})');await settle();};
    await tab('分析');await settle();
    assert.equal(await cdp.eval('document.querySelector('+q(group('motion'))+').disabled'),true);
    assert.equal(await visible(tool('msd')),false);
    assert.ok(await visible('.swb-analysis-note'));
    await pointer(group('structure'));await key('ArrowRight');
    assert.equal(await cdp.eval('document.activeElement.dataset.section'),'interaction');
    await cdp.eval('window.openStudio(12,{...window.studio.frame,pbc:[true,true,true]})');
    await wait('test trajectory','document.querySelector(".swb-frame-label")?.textContent.includes("32 个原子")');
    await button('＋');
    const names=['显示','原子表','编辑','分析','导出'];
    const screen=async(tabIndex,id)=>{
        await tab(names[tabIndex]);
        if(tabIndex===3){
            const name=id?await cdp.eval('document.querySelector('+q(tool(id))+').closest(".swb-analysis-category").dataset.section'):'structure';
            await pointer(group(name));
        }
        if(id){
            const node=tool(id);
            await reveal(node);
            await pointer(node);
            assert.equal(await active(),id);
        }
        await settle();
    };
    const home=async()=>{if(await cdp.eval('document.querySelector(".swb-inspector-shell").dataset.tab==="analysis" && !!document.querySelector(".swb-inspector-shell").dataset.current'))await click('.swb-analysis-back');};
    const languageTheme=async(dark,lang)=>{
        await cdp.eval('document.documentElement.dataset.theme='+q(dark?'dark':'light'));
        await language(lang);
    };
    for(const dark of [true,false]){
        await languageTheme(dark,'zh-CN');
        for(const [index,ids] of [[0,['material','atoms','bonds','markers','periodic','wire','cutoff','presets','measure']],[1,[null]],[2,['edit-atom','constraints','edit-cell','doping','slab']],[3,[null,'plane','coordination','symmetry','paths','msd','events','rdf','hbond','electronic','compare']],[4,['frame','image','batch']]]){
            for(const id of ids){
                const name=(dark?'dark-':'light-')+(id || (index===1?'table':'catalogue'));
                await screen(index,id);
                const overflow=await cdp.eval('(()=>{const pane=document.querySelector(".swb-inspector");return pane.scrollWidth-pane.clientWidth})()');
                assert.ok(overflow<=2,name+' has horizontal overflow '+overflow);
                await capture(name);
                if(index===3){
                    if(!id)await screenshot((dark?'night':'day')+'-analysis');
                    await home();
                    if(id){
                        assert.ok(await visible(tool(id)));
                        assert.equal(await cdp.eval('document.activeElement.dataset.workTool'),id);
                    }
                }
            }
        }
    }
    await languageTheme(false,'en');
    for (const [w,h,dpr] of [[1360,850,1],[960,700,1.25],[720,540,1.5],[390,640,2]]){
        await size(w,h,dpr);await settle();
        const compact=await visible('.swb-find-tools');
        if(compact)await pointer('.swb-find-tools');
        await pointer('.swb-inspector-shell [role=tab]:nth-of-type(4)');
        await pointer(group('structure'));await key('ArrowRight');
        assert.equal(await cdp.eval('document.activeElement.dataset.section'),'motion');
        assert.ok(await visible(tool('msd')));
        assert.ok(await cdp.eval(`Array.from(document.querySelectorAll('.swb-inspector-shell [role=tab]')).every(tab=>{
            const box=document.createRange();box.selectNodeContents(tab);
            return box.getClientRects().length===1 && tab.scrollWidth<=tab.clientWidth+1;
        })`),'Tab label clipping '+w);
        await capture('english-'+w);
        await cdp.eval('document.documentElement.dataset.theme='+q(w===720?'dark':'light'));
        await settle();
        await cdp.eval(`Promise.all(document.querySelector('[data-work-tool=msd]').getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))).then(()=>true)`);
        // Current analysis cards expose their purpose through the actual
        // context tooltip rather than a permanently mounted paragraph.
        await reveal(tool('msd'));
        await cdp.eval('document.querySelector("[data-work-tool=msd]").focus({preventScroll:true})');
        await wait('MSD purpose on keyboard focus','document.querySelector("[data-work-tool=msd]").getAttribute("aria-describedby")===document.querySelector(".swb-context-help:not([hidden])")?.id');
        await settle();
        await cdp.eval(`Promise.all(document.querySelector('[data-work-tool=msd]').getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))).then(()=>true)`);
        const contrast=await cdp.eval(`(()=>{
            const card=document.querySelector('[data-work-tool=msd]');
            // Focus colors include color(srgb ...), whose channels are
            // fractions, not the 0–255 numbers in rgb(...).
            const pixel=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});
            const l=c=>{
                pixel.clearRect(0,0,1,1);
                pixel.fillStyle=c;pixel.fillRect(0,0,1,1);
                const rgba=pixel.getImageData(0,0,1,1).data;
                if(rgba[3]!==255) throw new Error('Unexpected translucent contrast color: '+c);
                return rgba.slice(0,3).reduce((v,x,i)=>{
                    x/=255;
                    return v+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
                },0);
            };
            const tip=document.querySelector('.swb-context-help:not([hidden])');
            return [[card,card.querySelector('strong')],[tip,tip]].map(([background,foreground])=>{
                const bg=l(getComputedStyle(background).backgroundColor);
                const fg=l(getComputedStyle(foreground).color);
                return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);
            });
        })()`);
        assert.ok(contrast.every(value=>value>=4.5),JSON.stringify({w,contrast}));
        await reveal(tool('msd'));await pointer(tool('msd'));
        await capture('english-msd-'+w);
        assert.equal(await active(),'msd');
        assert.ok(await cdp.eval('document.querySelector(".swb-analysis-bar strong").textContent.includes("MSD")'));
        assert.ok(await cdp.eval('Array.from(document.querySelectorAll(".swb-inspector-shell,.swb-inspector,.swb-task-nav")).every(n=>n.scrollWidth<=n.clientWidth+1)'),'MSD overflow '+w);
        await pointer('.swb-analysis-back');
        assert.equal(await cdp.eval('document.activeElement.dataset.workTool'),'msd');
        await pointer(group('motion'));await key('End');
        assert.ok(await visible(tool('compare')));
        await key('Home');assert.ok(await visible(tool('plane')));
        await pointer('.swb-inspector-shell [role=tab]:nth-of-type(2)');
        assert.ok(await visible('[data-work-panel=selection] > summary'));
        if(compact)await pointer('.swb-back-to-view');
    }
    await size(1360,850);await settle();
    await key('k',2);
    await cdp.eval('document.activeElement.value="diffusion";document.activeElement.dispatchEvent(new Event("input"))');
    await key('Enter');
    assert.equal(await active(),'msd');
    await pointer('.swb-analysis-back');
    assert.ok(await visible(tool('msd')));
    assert.deepEqual(cdp.errors,[]);
    console.log('PASS analysis categories, focus return, task controls, contrast, English and Chinese');
};
