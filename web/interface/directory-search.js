// A separate read-only view of a bounded directory search. Its results must
// never become the listing used by bulk operations, sync or case summaries.
(()=>{
    'use strict';
    const STOP=['','scan','matches','time','changed','invalid'];
    function validResult(result,{path,query,hidden}) {
        if (!result || result.path!==path || !Array.isArray(result.entries) ||
            !Number.isInteger(result.scanned) || result.scanned<result.entries.length ||
            result.scanned>100000 || result.entries.length>200 ||
            !STOP.includes(result.reason) || result.truncated!==!!result.reason ||
            (result.reason==='matches' && result.entries.length!==200) ||
            (result.reason==='scan' && result.scanned!==100000)) return false;
        const seen=new Set(),needle=query.toLowerCase();
        return result.entries.every(item=>{
            const name=item?.name;
            if (typeof name!=='string' || !name || name==='.' || name==='..' || /[/\0]/.test(name) ||
                (!hidden && name.startsWith('.')) || !name.toLowerCase().includes(needle) || seen.has(name) ||
                typeof item.dir!=='boolean' || typeof item.link!=='boolean') return false;
            seen.add(name);
            return true;
        });
    }

    function empty(tr,{query,partial,hidden,only}) {
        if(only)return tr('没有已选项目。','No selected items.');
        if(partial)return query ?
            tr('下方列表只筛选已加载的部分，没有可见匹配项。','No visible matches in this list. The filter covers only the loaded subset.') :
            tr('已加载的部分中没有可见项目。','No visible items in the loaded subset.');
        if(!hidden)return query ?
            tr('没有可见的匹配项。可打开「显示隐藏文件」再试。','No visible matches. Try showing hidden files.') :
            tr('没有可显示的项目。可打开「显示隐藏文件」再试。','No visible items. Try showing hidden files.');
        return query ? tr('此目录没有匹配项。','No matches in this folder.') : tr('此目录为空。','This folder is empty.');
    }

    function create({tr,read,open,jump}){
        let active;
        function clear(){
            const previous=active;
            active=null;
            previous?.controller?.abort();
            if(previous?.host.isConnected)previous.host.replaceChildren();
        }
        function update(host,{server,path,query,hidden,only,partial,loaded,language}){
            const key=JSON.stringify([server,path,query,hidden,only,partial,loaded,language]);
            if(active?.host===host && active.key===key)return;
            clear();
            host.hidden=!partial;
            if(!partial)return;
            const scope=active={host,key};
            const current=()=>active===scope && host.isConnected;
            const make=(tag,text,cls)=>{
                const el=document.createElement(tag);
                if(cls)el.className=cls;
                if(text)el.textContent=text;
                if(tag==='button')el.type='button';
                return el;
            };
            const title=make('strong',tr('目录仅部分加载','Partial folder listing'));
            const summary=make('span',tr('只筛选和排序已加载的 '+loaded.toLocaleString('en-US')+' 项。','Filtering and sorting apply to the '+loaded.toLocaleString('en-US')+' loaded items only.'));
            const direct=make('button',tr('路径直达','Go to path'),'small plain');
            direct.onclick=()=>{if(current())jump();};
            const head=make('div',null,'directory-scope-line');
            head.append(title,summary,direct);
            host.replaceChildren(head);
            if(only)return;

            const search=make('button',tr('扩大名称搜索','Search more names'),'small');
            search.id='searchDirectory';
            const valid=!!query && query.length<=256 && !/[/\0]/.test(query);
            search.disabled=!valid;
            const note=make('span',valid ?
                tr('重新扫描本目录，最多检查 100,000 项、返回 200 个匹配。','Rescan this folder only. Check up to 100,000 entries and return up to 200 matches.') :
                tr('输入文件名片段（不含 /，最多 256 字符）再扩大搜索。','Enter part of a name (no /, up to 256 characters) to search beyond the listing.'),'muted');
            const policy=make('span',hidden?tr('包含隐藏项。','Includes hidden items.'):tr('不含隐藏项。','Excludes hidden items.'));
            const bar=make('div',null,'directory-scope-line');
            bar.append(search,note,policy);
            const status=make('div');
            status.setAttribute('role','status');
            status.id='directorySearchStatus';
            const results=make('div',null,'directory-search-results');
            results.id='directoryMatches';
            host.append(bar,status,results);

            function stop(text){
                scope.controller?.abort();
                scope.controller=null;
                search.textContent=tr('重新搜索','Search again');
                status.textContent=text;
                results.replaceChildren();
            }
            search.onclick=async()=>{
                if(!current() || !valid)return;
                if(scope.controller)return stop(tr('已停止等待，搜索未完成。','Stopped waiting. Search incomplete.'));
                const controller=scope.controller=new AbortController();
                const timer=setTimeout(()=>{
                    if(current() && scope.controller===controller)
                        stop(tr('等待超时，搜索未完成。请缩小范围或使用路径直达。','Timed out. Search incomplete. Narrow the query or go to a path.'));
                },20000);
                const live=()=>current() && scope.controller===controller;
                search.textContent=tr('停止等待','Stop waiting');
                results.replaceChildren();
                status.textContent=tr('正在读取本目录的名称…','Reading names in this folder…');
                try{
                    const request={server,path,query,hidden};
                    const result=await read(request,controller.signal);
                    if(!live())return;
                    if(!validResult(result,request))throw Error(tr('返回的目录范围或条目无效。','Unexpected folder scope or entries.'));
                    const {scanned,entries,reason}=result;
                    const n=scanned.toLocaleString('en-US');
                    const outcome=tr('检查 '+n+' 项，显示 '+entries.length+' 个匹配。','Checked '+n+(scanned===1?' entry. ':' entries. ')+'Showing '+entries.length+(entries.length===1?' match.':' matches.'));
                    const reasons={
                        scan:tr('达到扫描上限。','Scan limit reached.'),
                        matches:tr('达到匹配上限。','Match limit reached.'),
                        time:tr('达到时间上限。','Time limit reached.'),
                        changed:tr('目录扫描期间出现重复项。','Duplicate entry during scan.'),
                        invalid:tr('遇到无效名称。','Invalid name encountered.')
                    };
                    status.textContent=reason ?
                        tr('搜索未完成。','Search incomplete. ')+reasons[reason]+' '+outcome+' '+tr('请细化名称或使用路径直达。','Refine the name or go to a path.') :
                        tr('本次目录扫描结束。','Folder scan finished. ')+outcome;
                    const fragment=document.createDocumentFragment();
                    for(const item of entries){
                        const row=make('button',null,'plain');
                        row.append(make('small',item.link?tr('链接','Link'):item.dir?tr('目录','Folder'):tr('文件','File')),make('bdi',item.name));
                        row.onclick=()=>{if(current() && row.isConnected)open(server,path,item);};
                        fragment.append(row);
                    }
                    results.replaceChildren(fragment);
                }catch(error){
                    if(!live())return;
                    status.textContent=tr('搜索未完成，原列表仍可用。','Search incomplete. The original listing remains available. ')+
                        (error?.name==='AbortError'?tr('已取消。','Cancelled.'):error.message);
                }finally{
                    clearTimeout(timer);
                    if(live()){
                        scope.controller=null;
                        search.textContent=tr('重新搜索','Search again');
                    }
                }
            };
        }
        return {update,clear};
    }
    const api=Object.freeze({create,empty,validResult});
    if(typeof module!=='undefined')module.exports=api;
    if(typeof window!=='undefined')window.rdtDirectorySearch=api;
})();
