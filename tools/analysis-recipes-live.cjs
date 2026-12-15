module.exports=async({cdp,wait,key,assert,size,settle,language})=>{
    await language('en');await size(390,640,2);await settle();
    await key('k',2);
    await wait('workbench search','document.activeElement.matches(".swb-feature-guide input[type=search]")');
    await cdp.eval('document.activeElement.value="XRD";document.activeElement.dispatchEvent(new Event("input"))');
    await key('Enter');
    await wait('XRD drawer','document.querySelector(".swb-powder-xrd")?.open');
    const snapshot=await cdp.eval(`(()=>{
        const box=document.querySelector('.swb-powder-xrd .rdt-analysis-presets');
        const field=document.querySelector('[name=xrdWavelength]'), shell=document.querySelector('.swb-inspector-shell'),input=box.querySelector('input:not([type="file"])');
        box.open=true;input.value='Cu lab';field.value='1.5406';input.focus();
        return [box.querySelector('summary').textContent,field.value,shell.dataset.current];
    })()`);
    assert.deepEqual(snapshot,['Analysis presets','1.5406','powder-xrd']);
    const narrow=await cdp.eval(`(()=>{
        const bar=document.querySelector('.swb-powder-xrd .swb-analysis-commands');
        const scroll=document.querySelector('.swb-inspector');
        scroll.scrollTop=90;
        const rect=bar.getBoundingClientRect(),within=scroll.getBoundingClientRect();
        return [getComputedStyle(bar).position,rect.top>=within.top-1,rect.bottom<=within.bottom+1];
    })()`);
    assert.deepEqual(narrow,['sticky',true,true]);
    const pressed=await cdp.eval(`(()=>{
        const box=document.querySelector('.swb-powder-xrd .rdt-analysis-presets');
        const button=text=>[...box.querySelectorAll('button')].find(b=>b.textContent===text);
        button('Save preset').click();
        const prev=URL.createObjectURL;
        const oldClick=HTMLAnchorElement.prototype.click;
        URL.createObjectURL=blob=>{window.recipeBlob=blob;return prev(blob);};
        HTMLAnchorElement.prototype.click=function(){window.recipeFilename=this.download;};
        try {button('Export analysis recipes').click();}
        finally {URL.createObjectURL=prev;HTMLAnchorElement.prototype.click=oldClick;}
        return window.recipeFilename;
    })()`);
    assert.equal(pressed,'mathpc-xrd-recipes.json');
    const imported=await cdp.eval(`(async()=>{
        const content=JSON.parse(await window.recipeBlob.text());
        const box=document.querySelector('.swb-powder-xrd .rdt-analysis-presets');
        const status=box.querySelector('[role=status]');
        const first=content.recipes[0];
        const renamed={name:'Mo lab',state:{...first.state,fields:{...first.state.fields,wavelength:'.71073'}}};
        const wrong={name:'Different unit',state:{...first.state,lengthUnit:'nm'}};
        content.recipes.push(renamed,wrong);
        const dt=new DataTransfer();
        dt.items.add(new File([JSON.stringify(content)],'recipes.json',{type:'application/json'}));
        const file=box.querySelector('input[type=file]');file.files=dt.files;await file.onchange();
        return [status.textContent,[...box.querySelector('select').options].map(x=>x.value)];
    })()`);
    assert.match(imported[0],/no analysis was run/i);
    assert.deepEqual(imported[1],['Mo lab','Different unit','Cu lab']);
    const result=await cdp.eval(`(()=>{
        const box=document.querySelector('.swb-powder-xrd .rdt-analysis-presets');
        const field=document.querySelector('[name=xrdWavelength]'), sel=box.querySelector('select');
        const apply=[...box.querySelectorAll('button')].find(b=>b.textContent==='Apply preset');
        sel.value='Mo lab';apply.click();const before=field.value;
        sel.value='Different unit';apply.click();
        box.querySelector('input:not([type="file"])').focus();
        return [before,field.value,box.querySelector('[role=status]').textContent];
    })()`);
    assert.deepEqual(result.slice(0,2),['.71073','.71073']);
    assert.match(result[2],/Nothing was loaded/);
    await language('zh-CN');
    const after=await cdp.eval(`(()=>{
        const box=document.querySelector('.swb-powder-xrd .rdt-analysis-presets');
        return [box.open,document.activeElement===box.querySelector('input:not([type="file"])'),
            document.querySelector('.swb-inspector-shell').dataset.current,box.querySelector('summary').textContent];
    })()`);
    assert.deepEqual(after,[true,true,'powder-xrd','分析模板']);
    await language('en');
    await cdp.eval('window.openStudio(12)');
    await wait('new twelve-frame source ready','document.querySelector(".swb-frame-label")?.textContent.includes("32")');
    for(const [term,kind,selector,fieldIndex,recipeFields,wanted] of [
        ['RDF','rdf','.swb-rdf',5,{start:'2',end:'9',stride:'2',pairs:'Si-O',range:'3.2',bins:'120',cutoff:'2.4'},'2.4'],
        ['MSD','msd','.swb-msd',2,{start:'2',end:'9',dt:'0.15'},'0.15']
    ]){
        await key('k',2);
        await wait(term+' tool search','document.activeElement.matches(".swb-feature-guide input[type=search]")');
        await cdp.eval('document.activeElement.value='+JSON.stringify(term)+';document.activeElement.dispatchEvent(new Event("input"))');
        await key('Enter');
        await wait(term+' drawer','document.querySelector('+JSON.stringify(selector)+')?.open');
        const call=JSON.stringify({selector,kind,fieldIndex,recipeFields});
        const data=await cdp.eval(`(async({selector,kind,fieldIndex,recipeFields})=>{
            const panel=document.querySelector(selector),field=panel.querySelectorAll('form input[type=number]')[fieldIndex];
            const box=panel.querySelector('.rdt-analysis-presets'); box.open=true;
            const text={format:'mathpc.analysis-recipe',version:1,kind,recipes:[{name:'Reusable',state:{lengthUnit:'angstrom',fields:recipeFields}}]};
            const dt=new DataTransfer(), start=field.value;
            dt.items.add(new File([JSON.stringify(text)],'batch.json',{type:'application/json'}));
            const file=box.querySelector('input[type=file]');file.files=dt.files;await file.onchange();
            const imported=field.value;
            [...box.querySelectorAll('button')].find(b=>b.textContent==='Apply preset').click();
            return [start,imported,field.value,box.querySelector('[role=status]').textContent];
        })(${call})`);
        assert.equal(data[0],data[1],term+' import does not apply automatically');
        assert.equal(data[2],wanted,term+' explicit apply');
        assert.match(data[3],/Preset applied/);
        await key('Escape');
    }
    console.log('PASS portable XRD, RDF and MSD recipes on the real drawers: no source, explicit unchanged unit mismatch, duplicate-safe import, sticky narrow actions and locale focus');
};
