'use strict';

// Opening parent and child without a second user activation puts them in
// one Chromium close group. Exercise real Escape with a dirty chart.
module.exports=async function nestedPlotClose({assert,lang,exec,wait,no,cdp,press}){
    const root='.rs-studio';
    const escape=async()=>{
        for(const type of ['keyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    };
    for(const language of ['zh-CN','en']){
        await lang(language);
        for(const kind of ['interval','board']){
            await exec(async kind=>{
                const {showFigureStudio}=await import('/structure/figure-studio.mjs');
                const {showPlotInterval}=await import('/structure/plot-interval-view.mjs');
                const {researchUI}=await import('/structure/research-ui.mjs');
                const {openBoard}=await import('/structure/board-view.mjs');
                const save=()=>true;
                const data={title:'Draft',xLabel:'Time',yLabel:'Value',curves:[{label:'Y',x:[0,1,2],y:[1,2,3],color:'#117733'}]};
                const parent=showFigureStudio(document,data,save);
                const title=parent.querySelector('[data-rs=title]');
                title.closest('details').open=true;
                title.focus();title.value='Modified';
                if(document.activeElement!==title)throw Error('Title did not receive focus');
                title.dispatchEvent(new Event('input',{bubbles:true}));
                if(kind==='interval')showPlotInterval(researchUI(document),parent,data,0,2,save);
                else openBoard(document,parent,{data,config:{}},save);
            },kind);
            const child=kind==='board'?'.sc-board':'.rs-interval';
            await wait('nested chart ready',kind==='board'?'document.querySelector("[data-rs=board-image]")?.naturalWidth':'document.querySelector(".rs-interval img")?.naturalWidth');
            assert.equal(await exec(()=>document.activeElement.closest('dialog')?.matches('.sc-board,.rs-interval')),true);
            await escape();await no(child);
            assert.deepEqual(await exec(()=>{
                const parent=document.querySelector('.rs-studio[open]');
                if(!parent)return [];
                const title=parent.querySelector('[data-rs=title]');
                const repeated=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true,repeat:true});
                title.dispatchEvent(repeated);
                return [parent.open,title.value,document.activeElement===title,repeated.defaultPrevented,!parent.querySelector('[data-rs=plot-undo]').disabled];
            }),[true,'Modified',true,true,true],kind+' keeps its parent, focus and undo state');
            await press('plot-undo',root);
            assert.equal(await exec(()=>document.querySelector('.rs-studio [data-rs=title]').value),'Draft');
            await escape();await no(root);
        }
    }
    console.log('PASS nested plot Escape, held key, focus, retained edits and undo in both languages');
};
