(() => {
    'use strict';
    const {clean,encode,mergeText,sideBySide,syntax,tokens,parameters}=window.rdtTextEdits;
    const tr=(zh,en)=>window.rdtLocale?.language==='en'?en:zh;
    const el=(tag,cls,content)=>{
        const e=document.createElement(tag);if(cls)e.className=cls;
        if(content!=null)e.textContent=content;
        return e;
    };
    const button=(id,label,action,glyph)=>{
        const e=el('button','',label);e.type='button';e.id=id;e.onclick=action;
        if(glyph)e.dataset.glyph=glyph;return e;
    };
    function picker(id,label,options){
        const s=el('select');s.id=id;s.title=label;s.setAttribute('aria-label',label);
        for(const [value,name] of options)s.add(new Option(name,value));
        return s;
    }
    const errorText=e=>e.message==='row-limit'?tr('逐行对照最多支持 60,000 行。请保留草稿，另行核对服务器内容。','Line comparison supports up to 60,000 rows. Retain your draft and verify the remote contents separately.'):
        window.rdtLocale?.text?.(e.message)??e.message;
    function pop(parent,title,cls){
        const panel=el('dialog','ed-popup '+cls),heading=el('div','ed-heading'),main=el('div','ed-body');
        panel.dataset.rdtVerbatim='';panel.setAttribute('aria-label',title);
        const close=button('edClose',tr('关闭','Close'),()=>panel.close(),'close');
        heading.append(el('h2','',title),close);panel.append(heading,main);parent.append(panel);
        panel.addEventListener('close',()=>panel.remove(),{once:true});
        return {panel,main};
    }
    function unlock(parent,serverId,signal){
        return new Promise(resolve=>{
            if(signal?.aborted)return resolve(null);
            const {panel,main}=pop(parent,tr('重新验证登录','Sign in again'),'ed-auth');
            const pw=el('input');pw.type='password';pw.autocomplete='off';pw.id='pwInput';
            pw.setAttribute('aria-label',tr('登录密码','Password'));
            const submit=button('pwOk',tr('登录','Sign in'),()=>panel.close('submit'),'key');
            main.append(el('p','path',sname(serverId)),pw,submit);
            const abort=()=>panel.close();
            signal?.addEventListener('abort',abort,{once:true});
            panel.addEventListener('close',()=>{
                signal?.removeEventListener('abort',abort);
                resolve(panel.returnValue==='submit'?pw.value:null);pw.value='';
            },{once:true});
            pw.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')submit.click();};
            panel.showModal();pw.focus();
        });
    }
    function compare(parent,labelA,labelB,left,right,onJump){
        let data;
        try{data=sideBySide(left,right);}catch(e){toast(errorText(e));return;}
        const {a,b,rows,starts}=data;
        const {panel,main}=pop(parent,tr('并排对照','Side by side'),'ed-compare');
        const bar=el('div','ed-bar'),summary=el('span','ed-summary'),index=el('span'),filter=el('input');
        filter.type='checkbox';filter.id='edChangesOnly';
        const label=el('label','ed-filter');label.append(filter,el('span','',tr('只看变化','Changes only')));
        const size=180,count=starts.length;
        let page=0,group=0,shown=rows;
        const step=d=>{
            group=(group+count+d)%count;
            const target=starts[group],id=shown.indexOf(rows[target]);
            page=Math.floor(id/size);display(id);
        };
        const prev=button('edPrev',tr('上一处','Previous change'),()=>step(-1),'up');
        const next=button('edNext',tr('下一处','Next change'),()=>step(1),'down');
        const back=button('edPagePrev','‹',()=>{page--;display();});
        const forward=button('edPageNext','›',()=>{page++;display();});
        back.title=tr('上一页','Previous page');forward.title=tr('下一页','Next page');
        const box=el('div','ed-grid'),head=el('div','ed-heads');
        for(const label of [labelA,labelB]){
            const name=el('code','',label);name.title=label;head.append(name);
        }
        function display(mark){
            const n=Math.ceil(shown.length/size)||1;
            page=Math.min(Math.max(0,page),n-1);
            back.disabled=page===0;forward.disabled=page===n-1;
            filter.disabled=next.disabled=prev.disabled=!count;
            index.textContent=(page+1)+' / '+n;
            summary.textContent=count?tr('变化 ','Changes ')+(group+1)+' / '+count:
                left===right?tr('内容相同','Identical'):tr('仅换行符不同','Only line endings differ');
            const frag=document.createDocumentFragment();
            for(let i=page*size;i<Math.min(shown.length,(page+1)*size);i++){
                const [l,r,diff]=shown[i];
                for(const [j,words,css] of [[l,a,'ed-left'],[r,b,'ed-right']]){
                    const cell=el('div','ed-line '+(diff?css:'')+(i===mark?' ed-current':''));
                    const line=el('code','ed-num',j==null?'':String(j+1));
                    if(onJump&&words===b&&j!=null){
                        line.title=tr('在编辑器定位此行','Jump to this line');line.tabIndex=0;
                        line.onclick=()=>{panel.close();onJump(j);};
                        line.onkeydown=e=>{if(e.key==='Enter')line.click();};
                    }
                    cell.append(line,el('code','',j==null?'':words[j]));frag.append(cell);
                }
            }
            box.replaceChildren(frag);box.scrollTop=0;
            const highlight=box.querySelector('.ed-current');
            if(highlight)box.scrollTop+=highlight.getBoundingClientRect().top-box.getBoundingClientRect().top-44;
        }
        filter.onchange=()=>{shown=filter.checked?rows.filter(r=>r[2]):rows;step(0);};
        bar.append(summary,label,prev,next,back,index,forward);
        main.append(bar,head,box);
        if(onJump)bar.append(window.rdtReading.hint(tr('跳转行号','Jump to line'),tr('单击右侧行号返回草稿位置。','Click a line number on the right to return to the draft.')));
        panel.showModal();display(starts[0]);
    }
    function resolve(parent,base,value,other,apply){
        let plan;
        try{plan=mergeText(clean(base),value,clean(other));}catch(e){toast(errorText(e));return;}
        const {panel,main}=pop(parent,tr('合并到工作副本','Merge into draft'),'ed-merge');
        const choices=[],items=el('div','ed-choose'),count=plan.conflicts.length;
        const info=el('p','ed-explain',tr('独立改动将同时保留。先在工作副本预览，确认后再点保存才会写入服务器。',
            'Independent changes are kept together. Review the merged draft, then use Save to write it to the server.'));
        const bar=el('div','ed-bar'),progress=el('span','ed-summary');
        let i=0;
        const before=button('edEarlier','‹',()=>{i--;draw();}),next=button('edLater','›',()=>{i++;draw();});
        const run=button('edApply',tr('更新草稿','Update draft'),()=>{
            const output=plan.resolve(choices);
            panel.close();apply(output);
        },'check');run.classList.add('primary');
        const review=button('edReview',tr('预览合并结果','Preview merge'),()=>compare(panel,tr('当前草稿','Draft'),tr('合并后','After merge'),value,plan.resolve(choices)),'compare');
        function draw(){
            const n=choices.filter(Boolean).length;
            progress.textContent=count?tr('已处理 ','Resolved ')+n+' / '+count:tr('没有重叠改动','No overlapping changes');
            run.disabled=review.disabled=n<count;
            before.hidden=next.hidden=!count;before.disabled=!i;next.disabled=i===count-1;
            items.replaceChildren();
            if(!count)return;
            const record=plan.conflicts[i];
            items.append(el('h3','',tr('冲突 ','Conflict ')+(i+1)+' · '+tr('基准行 ','base line ')+record.line));
            for(const [key,name] of [['original',tr('打开时','Original')],['draft',tr('工作副本','Draft')],['remote',tr('服务器','Server')]]){
                const group=el('section','ed-version'),header=el('div','ed-heading');
                header.append(el('strong','',name));
                if(key!=='original'){
                    const pick=button('edPick-'+key,choices[i]===key?tr('已选用','Selected'):tr('使用此处','Use this version'),()=>{
                        choices[i]=key;draw();
                    });
                    pick.setAttribute('aria-pressed',String(choices[i]===key));header.append(pick);
                }
                group.append(header,el('pre','',record[key].length?record[key].join('\n'):tr('这一段已删除','This block was deleted')));
                items.append(group);
            }
        }
        bar.append(progress,before,next,review,run);main.append(info,bar,items);draw();panel.showModal();
    }
    function mount(id,path,original){
        const get=id=>document.getElementById(id);
        const area=get('editArea'),gutter=get('lineNumbers'),ink=get('editSyntax'),find=get('editQuery');
        const heading=get('sheetTitle'),sheet=area.closest('.sheet'),save=get('editSave'),status=get('editNotice');
        const signalControl=new AbortController(),{signal}=signalControl,layer=ink.parentElement;
        let base=original,remote,data=[],params=[],starts=[],delay,tick,last=Date.now(),wasBusy=false;
        const serverText=tr('服务器','Server'),draftText=tr('工作副本','Draft');
        heading.dataset.glyph='edit';heading.textContent=tr('编辑远程文本','Edit remote text');
        get('editPath').textContent=path;
        area.value=base.text;
        const mode=picker('editMode',tr('语法高亮','Syntax highlighting'),[['vasp','VASP'],['cp2k','CP2K'],['lammps','LAMMPS'],['shell','Shell'],['text',tr('配置','Config')],['plain',tr('纯文本','Plain text')]]);
        mode.value=syntax(path,area.value);
        const jump=picker('editJump',tr('定位参数','Go to parameter'),[]);
        jump.dataset.rdtVerbatim='';
        const filter=el('input');filter.type='search';filter.id='editKey';filter.placeholder=tr('参数或行号','Parameter or line');
        filter.setAttribute('aria-label',filter.placeholder);
        const compareBase=button('editDiff',tr('查看修改','My changes'),()=>compare(sheet,tr('打开或保存时','Baseline'),draftText,base.text,area.value,go),'compare');
        const inspect=button('editCheck',tr('核对服务器','Check server'),()=>check(false),'refresh');
        const bar=get('editSources');bar.className='ed-bar';bar.append(mode,filter,jump,compareBase,inspect);
        const changeBar=el('div','ed-bar ed-conflict');
        const showOther=button('editCompareRemote',tr('对照远程','Compare remote'),()=>compare(sheet,serverText,draftText,remote.text,area.value,go),'compare');
        const reload=button('editReload',tr('采用服务器版本','Use server version'),()=>{
            if(area.value!==clean(base.text)&&!confirm(tr('用服务器版本替换当前草稿？','Replace this draft with the server version?')))return;
            apply(remote.text);
        });
        const merge=button('editMerge',tr('合并修改','Merge changes'),()=>{
            const version=remote;
            resolve(sheet,base.text,area.value,version.text,v=>{if(remote===version)apply(v);});
        });
        changeBar.append(el('strong','',tr('远程内容已更改','Remote content changed')),showOther,merge,reload);
        changeBar.hidden=true;bar.after(changeBar);
        const msg=(value,bad=false)=>{status.classList.toggle('ed-error',bad);status.textContent=value;};
        function lock(busy){
            wasBusy=busy;inspect.disabled=busy;save.disabled=busy||!!remote;
            reload.disabled=merge.disabled=showOther.disabled=busy;
        }
        function conflict(value){
            remote=value;changeBar.hidden=!value;lock(wasBusy);
        }
        function apply(text){
            base=remote;conflict(undefined);
            area.value=text;area.scrollTop=area.scrollLeft=0;
            update(true);msg(area.value===clean(base.text)?tr('工作副本与服务器一致。','Draft matches the server.'):
                tr('草稿已合并。请复核后保存，尚未写入服务器。','Draft merged. Review and save to write it to the server.'));
        }
        function go(i,length,offset){
            if(!Number.isInteger(i)||i<0||i>=data.length)return;
            const at=offset??starts[i];
            area.focus({preventScroll:true});area.setSelectionRange(at,at+(length??data[i].length));
            area.scrollTop=i*parseFloat(getComputedStyle(area).lineHeight)-area.clientHeight/2;
            const col=at-starts[i];
            area.scrollLeft=Math.max(0,9*col-100);
            paint();
        }
        function paint(){
            if(!area.isConnected)return;
            const line=parseFloat(getComputedStyle(area).lineHeight)||23,first=Math.max(0,Math.floor(area.scrollTop/line)-2);
            const end=Math.min(data.length,first+Math.ceil(area.clientHeight/line)+5),pad=first*line-area.scrollTop;
            const block=document.createDocumentFragment(),nums=[];
            for(let i=first;i<end;i++){
                nums.push(i+1);
                for(const [s,t] of tokens(data[i],mode.value))block.append(t?el('span','ed-'+t,s):document.createTextNode(s));
                block.append(document.createTextNode('\n'));
            }
            const g=el('span','',nums.join('\n'));
            g.style.transform='translateY('+pad+'px)';gutter.replaceChildren(g);
            ink.replaceChildren(block);
            ink.style.transform='translate('+(-area.scrollLeft)+'px,'+pad+'px)';
            layer.classList.toggle('ed-colored',mode.value!=='plain');
        }
        function list(){
            const term=filter.value.trim().toUpperCase(),options=[];
            jump.replaceChildren(new Option(tr('定位参数','Go to parameter'),''));
            for(const [i,p] of params.entries()){
                if(term&&!p.label.toUpperCase().includes(term)&&String(p.row)!==term)continue;
                const o=new Option(p.row+'   '+p.label,i);
                options.push(o);if(options.length===500)break;
            }
            jump.append(...options);
            jump.disabled=!options.length;
        }
        function refresh(){
            params=parameters(data,mode.value);
            list();
        }
        function update(immediate=false){
            const value=area.value;data=value.split('\n');
            starts=[];let pos=0;for(const line of data){starts.push(pos);pos+=line.length+1;}
            heading.classList.toggle('rdt-edited',value!==clean(base.text));
            gutter.style.width=(Math.max(2,String(data.length).length)*9+26)+'px';
            paint();clearTimeout(delay);
            if(immediate)refresh();else {jump.disabled=true;delay=setTimeout(refresh,225);}
        }
        const choose=p=>{if(p)go(p.row-1,p.length,p.offset);};
        jump.onchange=()=>{if(jump.value!=='')choose(params[+jump.value]);jump.value='';};
        mode.onchange=()=>update(true);
        filter.oninput=()=>{clearTimeout(delay);refresh();};
        filter.onkeydown=e=>{
            if(e.key!=='Enter'||e.isComposing)return;
            e.preventDefault();
            if(/^\d+$/.test(filter.value.trim())){
                const row=Number(filter.value);
                if(row<1||row>data.length)msg(tr('行号超出范围。','Line is out of range.'),true);else go(row-1);
            }else if(jump.options[1])choose(params[+jump.options[1].value]);
            else msg(tr('没有匹配的参数。','No matching parameter.'),true);
        };
        get('editFind').onclick=()=>{
            if(!find.value){find.focus();return;}
            let start=area.value.indexOf(find.value,area.selectionEnd);
            if(start<0)start=area.value.indexOf(find.value);
            if(start<0){msg(tr('未找到','Not found'),true);return;}
            go(area.value.slice(0,start).split('\n').length-1,find.value.length,start);
        };
        sheet.addEventListener('keydown',e=>{
            if(e.isComposing||e.defaultPrevented||e.target.closest('dialog')||e.altKey)return;
            if(e.ctrlKey&&['f','g','s','y'].includes(e.key.toLowerCase())){
                e.preventDefault();
                if(e.key.toLowerCase()==='s')save.click();
                else if(e.key.toLowerCase()==='y'){area.focus();document.execCommand('redo');}
                else {const target=e.key.toLowerCase()==='g'?filter:find;target.focus();target.select();}
            }else if((e.target===find&&e.key==='Enter')||e.key==='F3'){
                e.preventDefault();get('editFind').click();
            }
        },{signal});
        area.addEventListener('input',()=>update());
        area.addEventListener('scroll',paint);
        const resize=new ResizeObserver(paint);resize.observe(area);
        get('editUndo').onclick=()=>{area.focus();document.execCommand('undo');};
        get('closeSheet').onclick=()=>{
            if(save.dataset.saving){msg(tr('正在保存，请等待完成。','Save in progress. Wait for completion.'),true);return;}
            if(area.value===clean(base.text)||confirm(tr('编辑尚未保存。放弃更改并关闭？','Discard unsaved changes and close?')))closeSheet();
        };
        async function read(silent){
            const latest=await rpc('editorRead',{server:id,path,...(silent?{__authRetry:true}:{})},signal);
            signal.throwIfAborted();last=Date.now();
            if(latest.text!==base.text||latest.hash!=null&&base.hash!=null&&latest.hash!==base.hash){
                conflict(latest);msg(tr('合并或采用服务器版本后才能保存。工作副本仍在。','Merge or use the server version before saving. Your draft is retained.'),true);return false;
            }
            conflict(undefined);base=latest;return true;
        }
        async function check(silent){
            if(wasBusy||signal.aborted||sheet.querySelector('dialog[open]'))return;
            if(silent&&(document.hidden||Date.now()-last<5000))return;
            lock(true);
            try{
                if(await read(silent))msg(tr('已核对服务器，远程版本未变。','Server checked. No external change.'));
            }catch(e){if(!signal.aborted)msg(errorText(e),true);}
            finally{lock(false);}
        }
        save.onclick=async()=>{
            if(wasBusy||remote)return;
            const value=area.value;
            if(value===clean(base.text))return check(false);
            lock(true);save.dataset.saving='1';msg(tr('正在复核远程内容…','Checking the remote content…'));
            try{
                if(!await read(false))return;
                const text=encode(base.text,value);
                if(new TextEncoder().encode(text).length>524288)throw Error(tr('文件超过 512 KB 编辑上限','File exceeds the 512 KB editor limit'));
                const result=await rpc('editorSave',{server:id,path,text,hash:base.hash},signal);
                signal.throwIfAborted();
                base={text,hash:result.hash};update(true);
                const message=area.value===value?tr('已保存','Saved'):tr('已保存提交时的内容，后续输入仍待保存。','Submitted text saved. Later edits remain unsaved.');
                msg(message);toast(message);
            }catch(e){
                if(signal.aborted)return;
                const error=errorText(e);
                try{if(!await read(true))return;}catch{}
                if(!signal.aborted)msg(error,true);
            }finally{delete save.dataset.saving;lock(false);}
        };
        const auto=()=>check(true);
        tick=setInterval(auto,60000);
        window.addEventListener('focus',auto,{signal});
        document.addEventListener('visibilitychange',auto,{signal});
        update(true);msg(tr('UTF-8 · 最多 512 KB · Ctrl+G 定位参数或行号，Ctrl+S 保存到服务器。','UTF-8 · 512 KB max · Ctrl+G for parameters and lines · Ctrl+S saves to the server.'));
        return ()=>{signalControl.abort();resize.disconnect();clearInterval(tick);clearTimeout(delay);};
    }
    window.rdtEditor=Object.freeze({mount,compare,unlock});
})();
