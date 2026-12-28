'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');

// Capture the actual download. Nothing is rebuilt from the visible form.
async function capture(driver){
  const {wait}=driver;
  const {call,push}=require('./potential-live-driver.cjs')(driver);
  await call(()=>{
    delete window.qaReportHtml;
    const create=URL.createObjectURL;
    let download;
    URL.createObjectURL=function(blob){
      const url=create.call(URL,blob);
      if(blob.type.startsWith('text/html'))download={url,blob};
      return url;
    };
    document.addEventListener('click',function onDownload(event){
      const link=event.target.closest('a[download$=".html"]');
      if(!link)return;
      document.removeEventListener('click',onDownload,true);
      event.preventDefault();
      URL.createObjectURL=create;
      if(link.href!==download?.url)throw Error('Report blob did not reach the download link');
      download.blob.text().then(text=>{window.qaReportHtml=text;});
    },true);
  });
  await push('report');
  await wait('offline HTML download','!!window.qaReportHtml');
  return call(()=>{const text=window.qaReportHtml;delete window.qaReportHtml;return text;});
}

// Final operation of the isolated study test: discard the live application,
// then open only the captured document in a blank, offline target.
async function verify(driver,html,{constraints=false,method='',english=false}={}){
  const prefix=method==='umbrella'?'38-umbrella':method?'37-'+method:constraints?'35':'34',base=method?prefix:constraints?'35-constraints':'34-run';
  const lang=english?'en':'zh';
  function verifyContents(text){
    text=text.replace(/\s+/g,' ');
    if(method==='vacf'){
      assert.match(text,/3–17.*7 fs.*7\.5 fs.*62\.5 THz.*1000 THz/);
      assert.doesNotMatch(text,/断点状态|Langevin|private-checkpoint/);
    }else if(method==='bias'){
      assert.match(text,/WT-MetaD.*0\.07 Å.*20 → 28.*参与统计的样本 8.*本段新增沉积 0/);
      assert.doesNotMatch(text,/能垒尺度|压力|体积试探/);
    }else if(method==='umbrella'){
      assert.match(text,/2\.41 → 2\.32 Å.*17 → 22 Å³\/atom.*0\.2 eV\/\(Å³\/atom\)².*NPT/);
      assert.match(text,/2 × 3 = 6.*Samples per window 5.*Total samples 30/);
      assert.doesNotMatch(text,/Missing tables|Inconsistent record|Deposit interval|Bias history/);
    }else if(method==='opes'){
      assert.match(text,/OPES Explore.*0\.25 eV.*Samples used 12.*Deposits in history 1/);
      assert.doesNotMatch(text,/Initial hill height|Volume trial|GPa/);
    }else if(constraints){
      assert.match(text,/原子 2 → 1.*1\.91 → 1\.9 Å.*3 点/);
      assert.match(text,/原子 1.*结构 XYZ.*保持当前/);
      assert.match(text,/1\.905 Å.*2 eV\/Å²/);
    }else{
      assert.match(text,/24 → 40/);assert.match(text,/0\.5 fs/);
      assert.match(text,/NVE/);assert.doesNotMatch(text,/300 K|热浴|控压时间/);
    }
  }
  const {cdp,assert,wait,screenshot}=driver;
  const {call,size}=require('./potential-live-driver.cjs')(driver);
  assert.doesNotMatch(html,/<(?:script|link|img|iframe|embed|object)\b|private-checkpoint/i);
  await cdp.send('Page.navigate',{url:'about:blank'});
  await wait('empty document','location.href==="about:blank"&&document.readyState==="complete"');
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  const {frameTree}=await cdp.send('Page.getFrameTree');
  await cdp.send('Page.setDocumentContent',{frameId:frameTree.frame.id,html});
  const selector='.run-settings';
  await wait('recorded conditions','!!document.querySelector(".run-settings summary")');
  const check=()=>call(s=>{
    const box=document.querySelector(s);
    return {width:document.documentElement.scrollWidth-innerWidth,open:box.open,text:box.innerText,
      printed:box.querySelector('dd').checkVisibility()&&box.clientHeight>box.querySelector('summary').clientHeight+64};
  },selector);
  const collapsed=await check();
  assert.equal(collapsed.open,false);
  assert.equal(collapsed.printed,false);
  await cdp.send('Emulation.setEmulatedMedia',{media:'print'});
  try{
    const print=await check();
    assert.ok(print.printed&&!print.open,'stored conditions should print even when collapsed');
    verifyContents(print.text);
    const {data}=await cdp.send('Page.printToPDF',{printBackground:true});
    const pdf=Buffer.from(data,'base64');
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    if(process.env.RDT_REPORT_QA_DIR){
      const out=process.env.RDT_REPORT_QA_DIR;
      await fs.mkdir(out,{recursive:true});
      await fs.writeFile(path.join(out,base+'-'+lang+'.pdf'),pdf);
      await fs.writeFile(path.join(out,base+'-'+lang+'.html'),html,'utf8');
    }
  }finally{
    await cdp.send('Emulation.setEmulatedMedia',{media:''});
  }
  await call(s=>document.querySelector(s+' summary').click(),selector);
  for(const [w,h,file] of [[1100,860,prefix+'-report-'+lang],[390,695,prefix+'-report-narrow']]){
    await size(w,h);
    await call(s=>document.querySelector(s).scrollIntoView({block:'center'}),constraints?'.run-rules':selector);
    const result=await check();
    assert.ok(result.open&&result.printed);
    verifyContents(result.text);
    assert.ok(result.width<=1,'offline report page overflow '+result.width);
    await screenshot(file);
  }
  if(constraints){
    // A layout-only stress fixture. Keep the actual downloaded report and PDF untouched.
    await size(1100,860);
    await call(()=>{
      const list=document.querySelector('.run-rules dl'),sample=list.lastElementChild;
      for(let i=list.childElementCount+1;i<=64;i++){
        const row=sample.cloneNode(true);
        row.querySelector('dt').textContent='#'+i+' 距离';
        list.append(row);
      }
      document.querySelector('.run-settings').open=false;
    });
    await cdp.send('Emulation.setEmulatedMedia',{media:'print'});
    try{
      assert.equal(await call(()=>[...document.querySelectorAll('.run-rules dt')].filter(n=>n.checkVisibility()).length),64);
      const {data}=await cdp.send('Page.printToPDF',{printBackground:true});
      if(process.env.RDT_REPORT_PAGINATION_TEST)
        await fs.writeFile(process.env.RDT_REPORT_PAGINATION_TEST,Buffer.from(data,'base64'));
    }finally{
      await cdp.send('Emulation.setEmulatedMedia',{media:''});
    }
  }
  await cdp.send('Network.disable');
  console.log('PASS standalone run settings, offline narrow screen and closed-section PDF');
}

module.exports={capture,verify};
