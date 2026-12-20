'use strict';
// Shared controls for headless lab journeys. Buttons are matched by their visible labels.
module.exports=async ({cdp,wait,nav,assert})=>{
  const call=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
  await wait('fixture homepage','!!document.querySelector("#downloadsHome")');
  await nav('概览');
  const size=(width,height)=>cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const key=async (key,code=key)=>{
    const windowsVirtualKeyCode=key==='Escape'?27:13;
    for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode});
  };
  const idle=()=>wait('ready lab','!!document.querySelector(".cp2k-lab[open]:not([aria-busy]) .cl-page > *")');
  const click=async (label,scope='.cl-page')=>{
    const result=await call((label,scope)=>{
      const choices=[...document.querySelectorAll('.cp2k-lab '+scope+' button')].filter(n=>!n.hidden);
      const b=choices.find(n=>n.textContent===label);
      if(!b||b.disabled)return [label,b?.disabled,choices.map(x=>x.textContent)];
      b.click();return true;
    },label,scope);
    assert.equal(result,true,JSON.stringify(result));
  };
  const select=async (key,target)=>call((key,target)=>{
    const sel=document.querySelector('.cl-page [data-param="'+key+'"]');
    sel.value=target;
    if(sel.value!==target)throw Error(key+' invalid '+target);
    sel.dispatchEvent(new Event('input',{bubbles:true}));
    if(sel.isConnected)sel.dispatchEvent(new Event('change',{bubbles:true}));
  },key,target);
  const upload=async (key,entries)=>{
    await call((key,entries)=>{
      const input=document.querySelector('.cl-page [data-upload="'+key+'"]'),data=new DataTransfer();
      entries.forEach(([name,text])=>data.items.add(new File([text],name,{type:'text/plain'})));
      input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },key,entries);
    await idle();
  };
  const toggle=async key=>{
    await call(key=>document.querySelector('.cl-page [data-param="'+key+'"]').click(),key);
    await idle();
  };
  const choose=async id=>{
    await call(id=>{
      const root=document.querySelector('.cp2k-lab');
      if(root.querySelector('.cl-picker').getClientRects().length){
        const sel=root.querySelector('.cl-picker');sel.value=id;sel.dispatchEvent(new Event('change',{bubbles:true}));
      }else root.querySelector('[data-tool="'+id+'"]').click();
    },id);
    await idle();
    assert.equal(await cdp.eval('document.querySelector(".cp2k-lab").dataset.page'),String(id));
  };
  const lab=async ()=>{
    await cdp.eval('document.querySelector(".cp2k-open-lab").click()');await idle();
  };
  const close=async()=>{
    await cdp.eval('document.querySelector("dialog.cp2k-builder")?.close();true');
    await wait('host closed','!document.querySelector("dialog.cp2k-builder")');
  };
  const pageText=()=>cdp.eval('document.querySelector(".cl-page").innerText');
  const source=()=>cdp.eval('document.querySelector(".cl-text").value');
  const edit=async text=>call(text=>{
    const area=document.querySelector('.cl-text');area.value=text;
    area.dispatchEvent(new Event('input',{bubbles:true}));
  },text);
  return {call,size,key,idle,click,select,upload,toggle,choose,lab,close,pageText,source,edit};
};
