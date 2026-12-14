import {researchUI,setNote} from './research-ui.mjs';
import {comparePairs,pairKind,canCopy,pickDirection,filterPairs,stepFor,bindHashes} from './sync-pairs.mjs';
import {comparisonKey,unfinished,startSync,recordApply,reselectSync} from './sync-receipts.mjs';

const join=(a,b)=>a?a+'/'+b:b;
const up=s=>s.includes('/')?s.slice(0,s.lastIndexOf('/')):'';
export function showDirectorySync(doc,{servers,server,path,rpc,size,changed}){
    const {win,tr,text,ref,btn,el,row,field,input,select,dialog}=researchUI(doc);
    const {panel,main,actions,signal}=dialog('sc-sync',tr('双栏文件与同步','Compare and sync'),
        tr('选择目录后按相对路径对齐。箭头表示复制方向，原文件保留。','Rows align by relative path. Arrows copy files and leave the original in place.'));
    const names={left:tr('仅左侧','Left only'),right:tr('仅右侧','Right only'),leftNewer:tr('左侧较新','Left newer'),rightNewer:tr('右侧较新','Right newer'),
        same:tr('内容相同','Identical'),conflict:tr('内容冲突','Conflict'),unverified:tr('待校验','Unverified'),folder:tr('目录','Folder'),unsafe:tr('已拦截','Blocked')};
    const operationName={scan:tr('扫描','Scanning'),hash:tr('校验','Hashing'),copy:tr('复制','Copying'),verify:tr('复核','Verifying')};
    const help=el('details','ds-help');
    help.append(el('summary','',tr('比较规则与安全说明','Comparison rules and safeguards')),
        el('p','rs-sub',tr('时间精确到秒，时钟差异会影响排序。时间和大小相同仍需 SHA-256 确认。两端文件时间相同但内容不同视为冲突。链接、类型冲突和 Windows 重名不参与同步。',
            'Times use one-second resolution and can reflect clock differences. Matching times and sizes still need SHA-256 verification. Different content at the same time is a conflict. Links, incompatible types and Windows name collisions are excluded.')),
        el('p','rs-sub',tr('按需启用子目录扫描。只复制勾选的行，复制目录行仅创建目录本身。预览会复核内容，已有目标须额外确认。停止操作保留已完成项，未完成文件不会发布。',
            'Include subfolders on demand. Only marked rows are copied. A folder row creates that folder alone. Preview verifies content and replacements require approval. Stopping retains completed items and discards the unfinished file.')));
    const heads=el('div','ds-heads'),report=ref(el('p','rs-note'),'sync-status'),meter=el('progress'),progress=el('span','rs-sub');
    report.setAttribute('role','status');meter.hidden=true;
    const table=ref(el('div','ds-list'),'sync-rows'),footer=el('div','ds-footer');
    const query=input('search','sync-search',{placeholder:tr('筛选相对路径','Filter relative paths')});query.setAttribute('aria-label',query.placeholder);
    const filter=select('sync-filter',[['all',tr('全部','All')],['diff',tr('隐藏相同项','Hide identical')],['new',tr('单侧新增','New')],
        ['changed',tr('时间不同','Different times')],['problem',tr('冲突与拦截','Conflicts and blocks')],['verify',tr('待校验','Unverified')],['checked',tr('已选','Selected')]]);
    const linked=input('checkbox','sync-linked',{checked:true}),deep=input('checkbox','sync-tree'),hidden=input('checkbox','sync-dot',{checked:false});
    const msg=(s,bad=false)=>setNote(report,s,bad);
    const dispatch=(id,data={})=>rpc('sync'+id,data);
    let pairs=[],visible=[],byPath=new Map(),page=0,busy=false,request,revision=0,modified=false,review,stopped=false;
    const picked=new Map(),perPage=100;
    const stop=btn(tr('停止','Stop'),'sync-stop',()=>{
        stopped=true;stop.disabled=true;
        if(request)void dispatch('Cancel',{operation:request}).catch(()=>{});
    },'plain');
    const refresh=btn(tr('刷新双栏','Refresh both'),'sync-refresh',()=>run(()=>load()),'plain');
    const hash=btn(tr('校验 SHA-256','Verify SHA-256'),'sync-hash',()=>run(verify),'plain');
    const preview=btn(tr('同步预览','Review sync'),'sync-preview',()=>run(plan));
    const close=actions.querySelector('[data-rs=close]');
    stop.hidden=true;actions.prepend(refresh,hash,preview,stop);
    const rule=select('sync-rule',[['add',tr('仅补缺失项','Add missing only')],['newer',tr('较新覆盖较旧','Newer to older')],
        ['right',tr('左 → 右','Left → right')],['left',tr('左 ← 右','Left ← right')]]);
    const applyRule=btn(tr('选择筛选结果','Select matches'),'sync-select',()=>{
        const want=visible.map(p=>[p,pickDirection(p,rule.value)]).filter(([,way])=>way);
        if(want.length>2000)return msg(tr('本批超过 2000 项，请缩小筛选范围。','Limit the filtered set to 2,000 actions.'),true);
        picked.clear();for(const [p,d] of want)picked.set(p.path,d);
        draw();msg(tr('已按规则选择。请在预览中复核方向。','Selection updated. Check directions in the review.'));
    },'plain');
    const clear=btn(tr('清空选择','Clear'),'sync-clear',()=>{picked.clear();draw();msg('');},'plain');
    const inputs=row(query,filter,field(tr('联动浏览','Link browsing'),linked),field(tr('包含子目录','Recursive'),deep),
        field(tr('点文件','Dotfiles'),hidden),rule,applyRule,clear);
    inputs.classList.add('ds-tools');
    for(const s of [filter,rule])s.setAttribute('aria-label',s===filter?tr('差异类型','Difference filter'):tr('选择规则','Selection rule'));
    const summary=el('span','ds-totals'),counts=el('span','rs-sub');
    const prev=btn('‹','sync-prev',()=>{page--;draw(true);},'plain'),next=btn('›','sync-next',()=>{page++;draw(true);},'plain');
    prev.title=tr('上一页','Previous page');next.title=tr('下一页','Next page');
    footer.append(summary,progress,meter,prev,counts,next);
    const tip=tr('在左侧选择本机文件夹或第二个远程目录。','Select a local folder or a second remote directory on the left.');
    const sides={};
    for(const k of ['left','right']){
        const here=k==='left',title=here?tr('左侧','Left'):tr('右侧','Right');
        const serverSelect=select('sync-'+k+'-server',[...(here?[[':local',tr('本机目录','Local folder')]]:[]),
            ...servers.map(s=>[s.id,s.name||s.id])],here?':local':server);
        const folder=input('text','sync-'+k+'-path',{placeholder:'/path',value:here?'':path});
        const enter=btn('', 'sync-'+k+'-open',()=>run(()=>connect(k)), 'plain');
        const back=btn(tr('上级','Up'),'sync-'+k+'-up',()=>run(()=>browse(k,'')),'plain');
        const top=btn(tr('根目录','Root'),'sync-'+k+'-root',()=>run(()=>browse(k,null)),'plain');
        const name=ref(el('code','ds-where'),'sync-'+k+'-where');
        const header=el('section','ds-head rs-card');
        folder.setAttribute('aria-label',title+tr('根目录',' root'));serverSelect.setAttribute('aria-label',title);
        header.append(row(el('strong','',title),serverSelect,back,top),row(folder,enter),name);
        sides[k]={serverSelect,folder,enter,back,top,name,header,sub:'',items:[]};
        heads.append(header);
        function style(){
            folder.readOnly=serverSelect.value===':local';
            folder.placeholder=folder.readOnly?tr('请选择目录','Choose a folder'):'/path';
            enter.textContent=folder.readOnly?tr('选择本机目录','Choose folder'):tr('打开','Open');
        }
        serverSelect.onchange=()=>{
            if(busy)return;
            const a=sides[k],old=a.room;a.room=undefined;a.items=[];a.sub='';
            if(old)void dispatch('Close',{root:old.id}).catch(()=>{});
            folder.value=serverSelect.value===':local'?'':serverSelect.value===server?path:servers.find(v=>v.id===serverSelect.value)?.start||'/';
            style();build();msg(tr('点击打开或选择目录。','Open or choose a folder.'));
        };
        folder.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)enter.click();};
        folder.oninput=()=>{
            const side=sides[k],room=side.room;
            if(room&&folder.value!==room.root){
                side.room=undefined;side.items=[];side.sub='';
                void dispatch('Close',{root:room.id}).catch(()=>{});build();msg(tr('路径已修改，请重新打开目录。','Path edited. Open the folder again.'));
            }
        };
        style();
    }
    const {left,right}=sides;
    const both=()=>left.room&&right.room;
    const scope=()=>({left:left.room.id,right:right.room.id,leftDir:left.sub,rightDir:right.sub});
    const shown=p=>hidden.checked||!p.path.split('/').some(part=>part.startsWith('.'));
    let storage,retryOrigin;
    try{storage=win.localStorage;}catch{}
    const reports=win.rdtFiles.receipts(storage,'sync',6);
    const key=()=>comparisonKey(left,right,deep.checked);
    const latest=()=>both()&&reports.all().find(r=>r.scope===key());
    const history=btn(tr('上次同步清单','Last sync report'),'sync-report',showReport,'plain');
    const note=el('div','ds-note');note.append(report,history,help);
    main.append(heads,inputs,note,table,footer);
    const alive=()=>!signal.aborted&&!stopped;
    function check(){if(!alive())throw new DOMException('Cancelled','AbortError');}
    function updateActions(){
        const ready=!!both()&&!busy;
        history.hidden=!latest();history.disabled=!ready;
        hash.disabled=!ready||!visible.some(p=>p.left?.kind==='file'&&p.right?.kind==='file'&&!p.unsafe);
        preview.disabled=!ready||!picked.size;refresh.disabled=busy;
        applyRule.disabled=!ready;clear.disabled=!picked.size;
        for(const side of Object.values(sides)){
            side.back.disabled=side.top.disabled=!side.sub;
            const base=side.room?.root||'',sep=side.room?.local&&base.includes('\\')?'\\':'/';
            const path=base+(side.sub?(base.endsWith(sep)?'':sep)+side.sub.replaceAll('/',sep):'');
            side.name.textContent=path||'—';side.name.title=path;
        }
    }
    async function run(fn){
        if(busy)return;
        busy=true;stopped=false;stop.disabled=false;stop.hidden=false;
        for(const s of [table,inputs,heads,prev,next])s.inert=true;
        close.disabled=true;updateActions();msg('');
        meter.hidden=false;meter.removeAttribute('value');
        try{await fn();}
        catch(e){if(panel.open)msg(e.name==='AbortError'||stopped?tr('操作已停止。','Stopped.'):text(e.message),true);}
        finally{
            busy=false;request=undefined;meter.hidden=stop.hidden=true;progress.textContent='';
            for(const s of [table,inputs,heads,prev,next])s.inert=false;
            close.disabled=false;updateActions();
        }
    }
    async function job(action,args){
        check();
        const id=request=win.crypto.randomUUID();
        let waiting=false;
        const timer=win.setInterval(async()=>{
            if(waiting||id!==request||!alive())return;
            waiting=true;
            try{
                const r=await dispatch('Progress',{operation:id});
                if(request!==id||!r.phase)return;
                progress.textContent=(operationName[r.phase]||'')+' '+r.done+(r.total?' / '+r.total:'')+' · '+r.path;
                if(r.total)meter.value=Math.min(1,(r.done+(r.size?r.bytes/r.size:0))/r.total);
            }catch{}finally{waiting=false;}
        },420);
        try{
            const result=await dispatch(action,{...args,operation:id});
            if(action!=='Apply'&&action!=='Preview')check();
            return result;
        }finally{win.clearInterval(timer);request=undefined;}
    }
    async function listing(room,sub,recursive=deep.checked){
        if(!room)return [];
        const out=await job('List',{root:room.id,sub,recursive});return out.entries;
    }
    async function connect(key){
        const a=sides[key],local=a.serverSelect.value===':local';
        const room=await (local?dispatch('Pick'):dispatch('Open',{server:a.serverSelect.value,path:a.folder.value||'.'}));
        if(room.cancelled){if(room.unsupported)msg(tr('选择本机文件夹需要桌面版。','Local folders require the desktop app.'),true);return;}
        let success=false;
        try{
            const items=await listing(room,'');check();
            const prior=a.room;
            Object.assign(a,{room,sub:'',items});a.folder.value=room.root;success=true;
            if(prior)await dispatch('Close',{root:prior.id}).catch(()=>{});
            build();msg(both()?tr('先选复制方向，再预览确认。','Choose directions, then review.'):tip);
        }finally{if(!success)await dispatch('Close',{root:room.id}).catch(()=>{});}
    }
    async function load(){
        const a=await listing(left.room,left.sub),b=await listing(right.room,right.sub);
        check();left.items=a;right.items=b;build();
    }
    async function browse(side,child){
        const move=[side];
        if(linked.checked&&both())move.push(side==='left'?'right':'left');
        const next={};
        for(const key of move){
            const a=sides[key];
            const sub=child===null?'':child?join(a.sub,child):up(a.sub);
            try{next[key]={sub,items:await listing(a.room,sub)};}
            catch(e){
                if(key!==side&&e.name!=='AbortError')throw Error(tr('另一侧无法进入同名目录。关闭联动浏览可单独进入。','Other side cannot open that folder. Turn off linked browsing to open one side.')+' · '+text(e.message));
                throw e;
            }
        }
        check();for(const key of move)Object.assign(sides[key],next[key]);build();
    }
    function build(){
        revision++;picked.clear();retryOrigin=undefined;page=0;
        pairs=comparePairs(left.items,right.items,left.room?.local);
        byPath=new Map(pairs.map(r=>[r.path,r]));
        draw(true);
    }
    function signature(p,key){
        const f=p[key];if(!f)return '';
        const date=f.modified>0?new Date(f.modified).toLocaleString(undefined,{hour12:false}):'—';
        return [f.kind==='file'?size(f.size):f.kind==='folder'?tr('目录','Folder'):f.kind,date].join(' · ');
    }
    function cell(p,key){
        const file=p[key],c=el('div','ds-cell');
        if(!file){c.classList.add('ds-empty');return c;}
        const name=el(file.kind==='folder'&&!p.unsafe?'button':'strong','ds-file',p.path);
        name.dataset.glyph=file.kind==='folder'?'folder':'file';
        if(name.tagName==='BUTTON'){
            name.type='button';name.onclick=()=>run(()=>browse(key,p.path));name.classList.add('plain');
        }
        const detail=signature(p,key),hash=p[key+'Hash'];
        name.title=p.path;
        const detailNode=el('small','',detail+(hash?' · '+hash.slice(0,9)+'…':''));
        detailNode.title=detail+(hash?'\nSHA-256 '+hash:'');
        c.append(name,detailNode);return c;
    }
    async function compare(p){
        const read=async side=>(await job('Text',{root:side.room.id,path:join(side.sub,p.path)})).text;
        const a=await read(left),b=await read(right);
        win.rdtEditor.compare(panel,tr('左侧','Left')+' · '+p.path,tr('右侧','Right')+' · '+p.path,a,b);
    }
    function entry(p){
        const k=pairKind(p),line=el('div','ds-entry');line.dataset.kind=k;line.dataset.item=p.path;
        const controls=el('div','ds-controls');
        const textPair=both()&&p.left?.kind==='file'&&p.right?.kind==='file'&&!p.unsafe&&Math.max(p.left.size,p.right.size)<=524288;
        const label=el(textPair?'button':'span','ds-kind',both()?names[k]:'—');
        if(textPair){
            label.title=tr('并排查看两侧文本','Compare both texts');label.type='button';label.classList.add('plain');
            label.onclick=()=>run(()=>compare(p));
        }else if(p.unsafe)label.title=tr('链接、文件类型不符或名称不可安全同步。','Link, incompatible type or unsupported filename.');
        for(const way of ['left','right']){
            const b=btn(way==='right'?'→':'←','sync-to-'+way,()=>{
                if(picked.get(p.path)===way)picked.delete(p.path);
                else picked.set(p.path,way);
                if(filter.value==='checked')draw();else{mark();totals();}
            },'plain');
            b.title=(way==='right'?tr('左侧复制到右侧','Copy left to right'):tr('右侧复制到左侧','Copy right to left'))+' · '+p.path;
            b.setAttribute('aria-label',b.title);
            b.disabled=!both()||!canCopy(p,way);
            controls.append(b);if(way==='left')controls.append(label);
        }
        function mark(){
            line.classList.toggle('ds-marked',picked.has(p.path));
            for(const d of ['left','right'])controls.querySelector('[data-rs=sync-to-'+d+']').setAttribute('aria-pressed',String(picked.get(p.path)===d));
        }
        line.append(cell(p,'left'),controls,cell(p,'right'));mark();return line;
    }
    function totals(){
        const n=Math.ceil(visible.length/perPage)||1;
        counts.textContent=(page+1)+' / '+n;
        let bytes=0;
        for(const [name,way] of picked){const p=byPath.get(name);bytes+=p[way==='right'?'left':'right'].size;}
        summary.textContent=visible.length+' / '+pairs.length+tr(' 项 · 已选 ',' items · selected ')+picked.size+' · '+size(bytes);
        next.disabled=page>=n-1;prev.disabled=page===0;
        updateActions();
    }
    function draw(reset=false){
        visible=filterPairs(pairs.filter(shown),filter.value,query.value,picked);
        page=Math.min(Math.max(0,page),Math.max(0,Math.ceil(visible.length/perPage)-1));
        const rows=visible.slice(page*perPage,page*perPage+perPage);
        table.replaceChildren(...rows.map(entry));
        if(!rows.length)table.append(el('p','ds-blank',tr('此范围内没有条目。','No items in this view.')));
        if(reset)table.scrollTop=0;
        totals();
    }
    query.oninput=filter.onchange=()=>{page=0;draw(true);};
    deep.onchange=()=>run(async()=>{
        try{await load();}catch(e){deep.checked=!deep.checked;throw e;}
    });
    hidden.onchange=()=>{for(const name of picked.keys())if(!shown(byPath.get(name)))picked.delete(name);page=0;draw(true);};
    async function verify(){
        const want=visible.filter(p=>!p.unsafe&&p.left?.kind==='file'&&p.right?.kind==='file');
        progress.textContent=tr('正在校验两端文件…','Verifying both sides…');
        try{
            for(let i=0;i<want.length;i+=500){
                const result=await job('Digest',{...scope(),steps:want.slice(i,i+500).map(p=>({path:p.path,left:p.left,right:p.right}))});
                bindHashes(byPath,result.items,picked);
            }
        }finally{draw();}
        msg(tr('已按 SHA-256 核对 ','Verified by SHA-256 · ')+want.length+tr(' 对文件。内容相同的已取消选择。',' pairs. Identical files were deselected.'));
    }
    function showReport(){
        const receipt=latest();
        if(!receipt||busy)return;
        const labels={completed:tr('已复制','Copied'),failed:tr('失败','Failed'),cancelled:tr('已停止','Stopped'),
            unstarted:tr('未执行','Not started'),unknown:tr('待核实','Unconfirmed')};
        const summary=Object.entries(labels).map(([key,label])=>{
            const count=receipt.rows.filter(r=>r.status===key).length;
            return count?label+' '+count:'';
        }).filter(Boolean).join(' · ');
        const dialogBox=dialog('ds-review',history.textContent,new Date(receipt.time).toLocaleString()+' · '+summary,panel);
        const list=ref(el('div','ds-plan'),'sync-results'),intro=el('div');
        if(!reports.durable)intro.append(el('p','rs-note',tr('无法保存到本机。此清单仅保留到关闭窗口。','Storage unavailable. This report is temporary.')));
        if(receipt.issue)intro.append(el('p','rs-note rs-problem',text(receipt.issue)));
        if(receipt.rows.some(r=>r.status==='unknown'))intro.append(el('p','rs-note',
            tr('待核实项不会重试，请手动核对两侧文件。','Unconfirmed items are excluded. Check both sides manually.')));
        for(const r of receipt.rows){
            const line=el('article','ds-delta');line.dataset.status=r.status;
            const detail=r.unverified?tr('复制后尚未通过复核','Copy not verified'):text(r.error||'');
            line.append(el('strong','',labels[r.status]+(r.way==='right'?' →':' ←')),el('code','',r.path),el('small','',detail));
            list.append(line);
        }
        const retry=btn(tr('重选未完成项','Reselect unfinished'),'sync-reselect',()=>{
            dialogBox.panel.close();
            void run(async()=>{
                await load();check();
                const selection=reselectSync(receipt,key(),byPath,shown);
                for(const [path,way] of selection)picked.set(path,way);
                retryOrigin=receipt;
                query.value='';filter.value=picked.size?'checked':'all';draw(true);
                const skipped=receipt.rows.filter(unfinished).length-picked.size;
                msg(tr('已重新扫描并选择 ','Rescanned and selected ')+picked.size+
                    tr(' 项。请重新预览并确认覆盖。',' items. Review again and approve replacements.')+
                    (skipped?tr(' 因变化、隐藏或不可复制而排除：',' Changed, hidden or blocked: ')+skipped:''),!!skipped);
            });
        });
        retry.disabled=!receipt.rows.some(unfinished);
        const clearReport=btn(tr('移除清单','Remove report'),'sync-remove-report',()=>{
            if(!win.confirm(tr('仅移除同步清单，不删除文件。继续？','Remove this report without deleting files?')))return;
            reports.remove(receipt);retryOrigin=undefined;dialogBox.panel.close();updateActions();
        },'plain');
        intro.prepend(el('div','ds-roots'));
        for(const side of [left,right])intro.firstChild.append(el('code','',side.name.textContent));
        dialogBox.main.append(intro,list);dialogBox.actions.prepend(retry,clearReport);dialogBox.panel.showModal();
    }
    async function plan(){
        const steps=[...picked].map(([name,way])=>stepFor(byPath.get(name),way));
        const r=await job('Preview',{...scope(),steps});
        let available=r.plan,origin=revision;
        const forget=()=>{if(available)void dispatch('Discard',{plan:available}).catch(()=>{});available=undefined;};
        if(!alive()){forget();return;}
        bindHashes(byPath,r.items,picked);draw();
        const work=r.items.filter(v=>v.action!=='same');
        if(!available||!work.length)return msg(tr('内容已相同，无需复制。','All selected contents already match.'));
        const overwrite=work.filter(v=>v.action==='replace').length;
        review=dialog('ds-review',tr('同步预览','Review synchronization'),tr('此计划 10 分钟内有效。不会删除任何一侧的多余文件。','Valid for ten minutes. Extra files on either side are retained.'),panel);
        const list=el('div','ds-plan'),pageLabel=el('span','rs-sub');
        let at=0;
        const pagePrev=btn('‹','sync-back',()=>{at-=100;render();},'plain'),pageNext=btn('›','sync-more',()=>{at+=100;render();},'plain');
        function render(){
            list.replaceChildren();
            pageLabel.textContent=(at+1)+'–'+Math.min(work.length,at+100)+' / '+work.length;
            pagePrev.disabled=!at;pageNext.disabled=at+100>=work.length;
            for(const item of work.slice(at,at+100)){
                const p=byPath.get(item.path),one=el('article','ds-delta');one.dataset.action=item.action;
                const tag=({replace:tr('覆盖','Replace'),add:tr('新增','Add'),folder:tr('建目录','New folder')})[item.action];
                const line=el('code','',item.path);
                one.append(el('strong','',tag+' '+(item.way==='right'?'→':'←')),line);
                if(item.action!=='folder'){
                    const a=item.way==='right'?'left':'right',b=a==='left'?'right':'left';
                    one.append(el('small','',signature(p,a)+' · '+item.sourceHash.slice(0,16)+(item.targetHash?'\n'+tr('原目标 ','Existing ')+signature(p,b)+' · '+item.targetHash.slice(0,16):'')));
                }
                list.append(one);
            }
        }
        const permit=input('checkbox','sync-allow');
        const launch=btn(tr('执行同步','Start sync'),'sync-apply',()=>{
            if(!available||origin!==revision||busy||overwrite&&!permit.checked)return;
            const token=available;available=undefined;review.panel.close();
            void run(async()=>{
                const previous=latest(),receipt=startSync(key(),work,byPath,retryOrigin);
                reports.save(receipt);retryOrigin=undefined;
                if(previous&&previous.id!==receipt.id)reports.remove(previous);
                let result;
                try{result=await job('Apply',{plan:token});}
                catch(error){
                    // The backend returns per-item results after the first copy.
                    // A rejected plan (e.g. expired) never entered that loop.
                    if(error.rejected){
                        const attempted=new Set(work.map(r=>r.path));
                        for(const r of receipt.rows)if(attempted.has(r.path))r.status='unstarted';
                    }
                    receipt.issue=win.rdtFiles.note(error);reports.save(receipt);throw error;
                }
                recordApply(receipt,work,result);
                const published=new Set(result.completed.map(r=>r.path));
                for(const r of receipt.rows)if(published.has(r.path))r.unverified=true;
                receipt.issue=tr('复制结果尚未复核。','Copy result not yet verified.');
                reports.save(receipt);
                const count=result.completed.length;
                modified=modified||count>0;
                const detail=' · '+count+' / '+work.length+(result.stoppedAt?' · '+result.stoppedAt+' · '+text(result.reason):'');
                const line=(result.cancelled?tr('已停止','Stopped'):result.reason?tr('操作中断','Interrupted'):tr('同步完成','Sync complete'))+detail;
                const expected=new Map(work.filter(r=>r.action!=='folder').map(r=>[r.path,r.sourceHash]));
                stopped=false;stop.disabled=false;
                try{
                    await load();
                    const copied=result.completed.filter(r=>r.action!=='folder').map(r=>byPath.get(r.path))
                        .filter(p=>p?.left?.kind==='file'&&p.right?.kind==='file'&&!p.unsafe);
                    // A fresh listing proves names and sizes only. Recheck the published content.
                    if(copied.length){
                        const verified=await job('Digest',{...scope(),steps:copied.map(({path,left,right})=>({path,left,right}))});
                        bindHashes(byPath,verified.items,picked);draw();
                        if(verified.items.length!==copied.length||verified.items.some(item=>item.action!=='same'||item.sourceHash!==expected.get(item.path)))
                            throw Error(tr('同步后内容再次变化，请重新核对。','Contents changed again after sync. Compare again.'));
                    }
                    if(copied.length!==result.completed.filter(r=>r.action!=='folder').length)throw Error(tr('部分已复制文件已不可见。','Some copied files are no longer visible.'));
                }catch(e){
                    picked.clear();draw();
                    const issue=stopped?tr('已停止复核','Verification stopped'):tr('未通过复核','Verification incomplete');
                    receipt.issue=issue+detail+(stopped?'':' · '+text(e.message));reports.save(receipt);
                    msg(receipt.issue,true);return;
                }
                for(const r of receipt.rows)if(published.has(r.path))delete r.unverified;
                receipt.issue='';reports.save(receipt);
                msg(line,!!result.reason);
            });
        });
        if(overwrite){launch.disabled=true;permit.onchange=()=>launch.disabled=!permit.checked;
            review.actions.prepend(field(tr('允许覆盖 ','Replace ')+overwrite+tr(' 项',' items'),permit),launch);
        }else review.actions.prepend(launch);
        const title=el('div','ds-roots');
        for(const a of [left,right])title.append(el('code','',a.serverSelect.selectedOptions[0].textContent+' · '+a.name.textContent));
        review.main.append(title,row(el('strong','',tr('新增 ','New ')+(work.length-overwrite)+tr(' · 覆盖 ',' · Replace ')+overwrite+
            ' · '+size(work.reduce((n,v)=>n+v.size,0))),pagePrev,pageLabel,pageNext),list);
        review.signal.addEventListener('abort',forget);review.panel.showModal();render();
    }
    panel.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    signal.addEventListener('abort',()=>{
        stopped=true;review?.panel.close();
        if(request)void dispatch('Cancel',{operation:request}).catch(()=>{});
        for(const a of [left,right])if(a.room)void dispatch('Close',{root:a.room.id}).catch(()=>{});
        if(modified)changed?.();
    });
    panel.showModal();void run(()=>connect('right'));
    return panel;
}
