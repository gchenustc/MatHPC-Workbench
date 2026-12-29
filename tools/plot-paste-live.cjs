'use strict';

// Insert text through the focused control. No system clipboard permissions,
// clipboard replacement or disk file are needed.
module.exports=async function pasteLive({assert,exec,lang,wait,press,field,no,cdp,seen}){
    const draft='.rs-plot-paste',root='.rs-studio',header='.rs-plot-header';
    const tap=k=>press(k,root),set=(k,v)=>field(k,v,root);
    const names=()=>exec(()=>Array.from(document.querySelectorAll('.rs-studio [data-rs=series-name]'),n=>n.value));
    const locked=()=>exec(()=>['import','paste-overlay'].map(k=>document.querySelector('.rs-studio [data-rs="'+k+'"]').disabled));
    const key=async(key,windowsVirtualKeyCode,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,modifiers});
    };
    const enter=()=>key('Enter',13,2),escape=()=>key('Escape',27);
    const insert=text=>cdp.send('Input.insertText',{text});
    const value=()=>exec(()=>document.querySelector('.rs-plot-paste textarea').value);
    const checkRange=async(token,reason)=>{
        await wait('out-of-range value selected','document.activeElement.getAttribute("aria-invalid")==="true"');
        const [selection,message]=await exec(()=>{
            const area=document.activeElement;
            return [area.value.slice(area.selectionStart,area.selectionEnd),document.querySelector('[data-rs=paste-status]').textContent];
        });
        assert.equal(selection,token);
        assert.match(message,reason);
        assert.ok(!message.includes(token));
    };
    const focus=()=>wait('paste input focus','document.activeElement?.dataset.rs==="paste-text"&&!document.activeElement.readOnly');
    const ready=()=>wait('pasted table rendered','document.querySelector(".rs-studio img")?.naturalWidth&&!document.querySelector(".rs-studio [data-rs=save-figure]").disabled');
    for(const language of ['zh-CN','en']){
        await lang(language);
        await exec(()=>document.getElementById('localPasteTable').click());
        await focus();
        assert.equal(await value(),'');
        assert(await exec(()=>document.querySelector('[data-rs=paste-apply]').disabled));
        await press('paste-example',draft);
        assert.match(await value(),/^Time \(ps\)\tA\tB/);
        assert(await exec(()=>document.querySelector('[data-rs=paste-example]').disabled));
        const bad='# 1\nTime\tF\tY\n0\t2\t3\n\n1\toops\t7\n2\t5\t8';
        await insert(bad);await enter();
        await wait('invalid row selected','document.activeElement.getAttribute("aria-invalid")==="true"');
        assert.equal(await value(),bad);
        assert.deepEqual(await exec(()=>{
            const t=document.activeElement;
            return [t.value.slice(t.selectionStart,t.selectionEnd),document.querySelector('[data-rs=paste-status]').textContent];
        }),['oops',language==='en'?'Line 5, column 2. Enter a valid number.':'第 5 行第 2 列需要有效数值。']);
        await insert('"  -2.1D-500  "');await enter();
        await checkRange('-2.1D-500',language==='en'?/Line 5, column 2.*round to zero/:/第 5 行第 2 列.*变为零/);
        await insert('4');assert.ok((await value()).includes('1\t"  4  "\t7'));
        await enter();await no(draft);await ready();
        assert.deepEqual(await names(),['F','Y']);
        assert.deepEqual(await locked(),[true,true]);
        await set('units',true);assert.deepEqual(await locked(),[false,false]);
        const preview=()=>exec(()=>document.querySelector('.rs-studio img').src);
        const original=await preview();
        await exec(()=>{
            const file=document.querySelector('.rs-studio [data-rs=import-file]'),source=new DataTransfer();
            source.items.add(new File(['X,Y\r\n0,1\r\n1,1E-999'],'range.csv',{type:'text/csv'}));
            file.files=source.files;file.dispatchEvent(new Event('change',{bubbles:true}));
        });
        await wait('file range reported','/第 3 行第 2 列.*变为零|Line 3, column 2.*round to zero/.test(document.querySelector(".rs-studio [data-rs=status]").textContent)');
        assert.deepEqual(await names(),['F','Y']);
        assert.equal(await preview(),original);
        assert.deepEqual(await locked(),[false,false]);
        await tap('paste-overlay');await focus();
        await insert('x,y\n0,1\n-1e999,3');await enter();
        await checkRange('-1e999',language==='en'?/Line 3, column 1.*too large/:/第 3 行第 1 列.*超出/);
        assert.deepEqual(await names(),['F','Y']);
        assert.equal(await preview(),original);
        await escape();await no(draft);await ready();
        assert.deepEqual(await locked(),[false,false]);
        await tap('paste-overlay');await focus();
        const more='Run label,300,600\n0,1,5\n1,2,7';
        await insert(more);await enter();await seen(header);
        await escape();await no(header);await focus();
        assert.equal(await value(),more);
        assert.deepEqual(await names(),['F','Y']);
        await escape();await no(draft);await ready();
        assert.deepEqual(await locked(),[false,false]);
        assert.deepEqual(await names(),['F','Y']);
        await tap('paste-overlay');await focus();assert.equal(await value(),'');
        await insert(more);await press('paste-apply',draft);await seen(header);
        await press('header-use',header);await no(header);await no(draft);await ready();
        assert.deepEqual(await names(),['F','Y','300','600']);
        await tap('reset-plot');await ready();
        assert.deepEqual(await names(),['F','Y']);
        assert.deepEqual(await locked(),[true,true]);
        await tap('close');await no(root);
        await exec(()=>document.getElementById('localPasteTable').click());
        await focus();await insert('Series run,300,900\n0,1,2\n1,3,4');
        await enter();await seen(header);await press('header-cancel',header);await no(header);
        await focus();assert.match(await value(),/^Series run/);
        await enter();await seen(header);await press('header-use',header);
        await no(header);await no(draft);await ready();
        assert.deepEqual(await names(),['300','900']);
        await tap('close');await no(root);
        // The selection must be visible even when the caret was at the opposite corner.
        await exec(()=>document.getElementById('localPasteTable').click());
        await focus();
        const far=language==='zh-CN',badRow=far?8:198,badColumn=far?20:1;
        const grid=Array.from({length:201},(_,r)=>Array.from({length:21},(_,c)=>
            r===0?'C'+c:r===badRow&&c===badColumn?'1e-500':'12').join('\t')).join('\n');
        await insert(grid);
        await exec(far=>{
            const t=document.activeElement;
            t.scrollTop=far?t.scrollHeight:0;t.scrollLeft=far?0:t.scrollWidth;
            document.querySelector('[data-rs=paste-apply]').click();
        },far);
        await checkRange('1e-500',far?/变为零/:/round to zero/);
        assert(await exec((r,far)=>{
            const t=document.activeElement,s=getComputedStyle(t),h=parseFloat(s.lineHeight);
            const y=r*h+parseFloat(s.paddingTop);
            return y>=t.scrollTop-1&&y+h<=t.scrollTop+t.clientHeight+1&&
                (far?t.scrollLeft+t.clientWidth>=t.scrollWidth-24:t.scrollLeft===0);
        },badRow,far),'bad cell visible in wide, long paste');
        assert.equal(await value(),grid);
        await escape();await no(draft);
        await exec(()=>document.getElementById('localPasteTable').click());
        await focus();
        const short='X,Y,Z\n0,1,2\n1,3\n2,"5",6';
        await insert(short);await enter();
        const caret=async(position,pattern)=>{
            await wait('repair cursor ready','document.activeElement.getAttribute("aria-invalid")==="true"');
            const [from,to,message]=await exec(()=>{
                const t=document.activeElement;
                return [t.selectionStart,t.selectionEnd,document.querySelector('[data-rs=paste-status]').textContent];
            });
            assert.deepEqual([from,to],[position,position]);
            assert.match(message,pattern);
        };
        const end=short.lastIndexOf('\n');
        await caret(end,far?/第 3 行.*3 列.*2 列/:/Line 3.*3 columns.*Found 2/);
        await insert(',"4');await enter();
        await caret(end+3,far?/第 3 行第 3 列.*双引号/:/Line 3, column 3.*quote/);
        await insert('"');await enter();await no(draft);await ready();
        assert.deepEqual(await names(),['Y','Z']);
        await tap('close');await no(root);
        await exec(()=>document.getElementById('localPasteTable').click());
        await focus();await insert('X,Y\n0,1,2\n1,3');await enter();
        await caret(7,far?/第 2 行超过 2 列/:/Line 2 has more than 2 columns/);
        await escape();await no(draft);
        await exec(()=>document.getElementById('localPasteTable').click());
        await focus();await insert('# columns: time,"Energy"\n# units: ps K\ntime,Temperature\n0,300\n1,310');
        await enter();
        await checkRange('Energy',far?/第 1 行第 2 列.*第 3 行.*列名/:/Line 1, column 2.*line 3/);
        await insert('Temperature');await enter();await no(draft);await ready();
        assert.deepEqual(await names(),['Temperature (K)']);
        await tap('close');await no(root);
        await exec(()=>document.getElementById('localPasteTable').click());
        await focus();await insert('# units: ps K eV\n0\t300\n1\t310');await enter();
        await checkRange('ps K eV',far?/第 1 行的单位.*第 2 行的 2 列/:/Line 1 lists units.*2 columns on line 2/);
        await insert('ps K\n% units: ps eV');await enter();
        await checkRange('eV',far?/第 2 行第 2 列.*第 1 行.*单位/:/Line 2, column 2.*Unit differs from line 1/);
        await insert('K');await enter();await no(draft);await ready();
        assert.match((await names())[0],/\(K\)$/);
        await tap('close');await no(root);
    }
    await lang('zh-CN');
    console.log('PASS paste new table, row and range repair, file and paste overlay recovery, header choice, unit gate, nested Escape and reset, declared name and unit repair');
};
