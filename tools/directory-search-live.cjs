'use strict';

// RDT_DIRECTORY_SEARCH_ONLY=1 node tools/test_structure_live.js <Edge>
// Synthetic listings only. Exercise the real remote page, filter and open actions.
module.exports=async({cdp,wait,assert,click,sid,screenshot})=>{
    const run=(fn,...args)=>cdp.eval('('+fn+')(...'+JSON.stringify(args)+')');
    const type=query=>run(q=>{
        const input=document.querySelector('#filter');
        input.value=q;
        input.dispatchEvent(new Event('input',{bubbles:true}));
    },query);
    const text=s=>run(sel=>document.querySelector(sel)?.textContent,s);
    const large=()=>wait('bounded listing','document.querySelector("#directoryScope")?.offsetWidth>0 && entries.length===20000');
    await wait('local homepage','!!document.querySelector("#downloadsHome")');
    await run(async id=>{
        const original=rpc;
        const rows=Array.from({length:20000},(_,i)=>({name:'calc-'+i,dir:false,link:false,size:8,modified:1000}));
        rows.push({name:'Target-[Cu]',dir:true,link:false,size:0,modified:2000});
        window.directoryQA={calls:[],rows};
        rpc=async(action,args,...extra)=>{
            const qa=window.directoryQA;
            if(action==='fileSystemCapacity')return {used:1024,total:2048};
            if(action==='list' && args.path.startsWith('/bounded')){
                const big=args.path==='/bounded';
                return {path:args.path,entries:big?rows.slice(0,20000):[],truncated:big};
            }
            if(action==='searchDirectory'){
                qa.calls.push(args);
                const found=rows.filter(row=>row.name.toLowerCase().includes(args.query.toLowerCase()));
                const result={path:args.path,entries:found.slice(0,200),scanned:rows.length,
                    truncated:found.length>200,reason:found.length>200?'matches':''};
                if(args.query==='partial')return {...result,truncated:true,reason:'scan',scanned:100000};
                if(args.query==='error')throw Error('synthetic read failure');
                if(args.query==='malformed')return {entries:[]};
                if(args.query==='slow')return new Promise(resolve=>{qa.resume=()=>resolve(result);});
                return result;
            }
            return original(action,args,...extra);
        };
        await loadDir(id,'/bounded',false,true);
    },sid);
    await large();
    assert.equal(await cdp.eval('document.querySelectorAll("#fileList .file").length'),100);
    await click('#multi');await click('#fileList input[type=checkbox]');
    await type('target-[cu]');
    assert.match(await text('#fileList .empty'),/已加载的部分/);
    assert.equal(await cdp.eval('directoryQA.calls.length'),0);
    await click('#searchDirectory');
    await wait('20,001st result','document.querySelector("#directoryMatches bdi")?.textContent==="Target-[Cu]"');
    assert.match(await text('#directorySearchStatus'),/20,001/);
    assert.equal(await cdp.eval('entries.length===20000 && selectedPaths.size===1 && directoryTruncated'),true);
    await screenshot('directory-search-zh','#directoryScope');
    await click('#directoryMatches button');
    await wait('opened result folder','path==="/bounded/Target-[Cu]" && document.querySelector("#directoryScope")?.hidden');
    assert.doesNotMatch(await text('#fileList .empty'),/已加载的部分/);
    await run(id=>loadDir(id,'/bounded',false,true),sid);
    await large();
    assert.equal(await cdp.eval('selectedPaths.size'),1);
    await type('calc');await click('#searchDirectory');
    assert.match(await text('#directorySearchStatus'),/未完成.*匹配上限/);
    assert.equal(await cdp.eval('document.querySelectorAll("#directoryMatches button").length'),200);
    await type('partial');await click('#searchDirectory');
    assert.match(await text('#directorySearchStatus'),/未完成.*100,000/);
    for(const query of ['error','malformed']){
        await type(query);await click('#searchDirectory');
        assert.match(await text('#directorySearchStatus'),/未完成.*原列表/);
        assert.equal(await cdp.eval('entries.length'),20000);
    }
    await type('slow');await click('#searchDirectory');
    await wait('pending request','!!directoryQA.resume');
    await type('target');await click('#searchDirectory');
    await cdp.eval('directoryQA.resume()');
    assert.equal(await text('#directoryMatches bdi'),'Target-[Cu]');
    await type('some/path');
    assert.equal(await cdp.eval('document.querySelector("#searchDirectory").disabled'),true);
    await cdp.eval('window.rdtLocale.setLanguage("en")');
    await type('target');await click('#searchDirectory');
    await wait('English result','document.querySelector("#directorySearchStatus").textContent.includes("Folder scan finished")');
    assert.match(await text('#fileList .empty'),/loaded subset/);
    await screenshot('directory-search-en','#directoryScope');
    await type('no-such-name');await click('#searchDirectory');
    assert.match(await text('#directorySearchStatus'),/finished.*0 matches/);
    assert.equal(await cdp.eval('entries.length===20000 && selectedPaths.size===1'),true);
    console.log('PASS: partial vs full, explicit 20,001st result, scoped navigation, both caps, read error, stale response, English and selection isolation.');
};
