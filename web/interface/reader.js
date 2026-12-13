// Text in files is rendered as text nodes and never passed to the UI dictionary.
(() => {
    'use strict';
    const byId=id=>document.getElementById(id);
    function open(title,icon,html,done) {
        sheet(html,done);
        byId('sheetTitle').textContent=title;
        byId('sheetTitle').dataset.glyph=icon;
    }
    function diffLines(left,right){
        const a=left.split(/\r\n|[\r\n]/),b=right.split(/\r\n|[\r\n]/);
        if(a.length>500 || b.length>500 || a.length*b.length>200000)return null;
        const width=b.length+1,table=new Uint16Array((a.length+1)*width);
        for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--){
            table[i*width+j]=a[i]===b[j] ? 1+table[(i+1)*width+j+1] : Math.max(table[(i+1)*width+j],table[i*width+j+1]);
        }
        let i=0,j=0;
        const rows=[];
        while(i<a.length || j<b.length){
            if(i<a.length && j<b.length && a[i]===b[j]){
                rows.push({mark:' ',old:i+1,now:j+1,text:a[i]});i++;j++;
            } else if(j===b.length || (i<a.length && table[(i+1)*width+j]>=table[i*width+j+1])){
                rows.push({mark:'-',old:i+1,text:a[i++]});
            } else rows.push({mark:'+',now:j+1,text:b[j++]});
        }
        return rows;
    }
    function compare(a,b,left,right){
        const lines=diffLines(left,right);
        if(!lines)return window.rdtEditor.compare(document.body,a.path,b.path,left,right);
        open('文本对比','compare',
            '<div id="diffPaths"><code></code><code></code></div>'+
            '<div class="rdt-diff-actions"><span id="diffCount"></span>'+
            '<button id="diffOnly" data-glyph="filter" aria-pressed="false">只看变化</button>'+
            '<button id="diffPrev" data-glyph="up">上一处</button><span id="diffStep" role="status"></span>'+
            '<button id="diffNext" data-glyph="down">下一处</button><button id="diffSide" data-glyph="compare">并排对照</button></div>'+
            '<pre id="diffResult" tabindex="0" aria-label="文本对比"></pre>'+
            '<p class="muted rdt-diff-hint">左、右行号分别对应原文件和对比文件。− 表示删除，+ 表示新增。</p>');
        byId('diffPaths').firstChild.textContent=a.path;
        byId('diffPaths').lastChild.textContent=b.path;
        byId('diffSide').onclick=()=>window.rdtEditor.compare(byId('diffResult').closest('.sheet'),a.path,b.path,left,right);
        const target=byId('diffResult'),groups=[];
        let removed=0,added=0,current=-1,changed=false;
        for(const {mark,old,now,text} of lines){
            const line=document.createElement('span');
            line.textContent=mark+' '+text+'\n';
            line.dataset.lines=String(old??'').padStart(3)+'  '+String(now??'').padStart(3);
            if(mark==='+'){line.className='rdt-insert';added++;}
            if(mark==='-'){line.className='rdt-remove';removed++;}
            if(mark!==' ' && !changed)groups.push(line);
            changed=mark!==' ';
            target.append(line);
        }
        const only=byId('diffOnly'),prev=byId('diffPrev'),next=byId('diffNext'),step=byId('diffStep');
        byId('diffCount').textContent=groups.length ? '+ '+added+'   − '+removed : '两份文本内容相同';
        only.disabled=prev.disabled=next.disabled=!groups.length;
        function jump(index){
            if(!groups.length)return;
            groups[current]?.classList.remove('is-current');
            current=(index+groups.length)%groups.length;
            const line=groups[current];
            line.classList.add('is-current');
            target.scrollTop+=line.getBoundingClientRect().top-target.getBoundingClientRect().top-30;
            step.textContent=(current+1)+' / '+groups.length;
        }
        only.onclick=()=>{
            const filtered=target.classList.toggle('is-filtered');
            only.setAttribute('aria-pressed',String(filtered));
            jump(Math.max(0,current));
        };
        prev.onclick=()=>jump(current-1);
        next.onclick=()=>jump(current+1);
        jump(0);
    }
    function warnings(text,show){
        const lines=text.split('\n'),hits=[];
        let start=0;
        for(const [index,line] of lines.entries()){
            const match=line.match(/\b(error|warning|zbrent|fatal)\b/i);
            if(match)hits.push({index,start,token:match[0].toUpperCase()});
            start+=line.length+1;
        }
        open('异常定位','alert',
            '<p class="muted">仅检查当前已加载片段。点击条目回到原文，关键词本身不能判定计算失败。</p>'+
            '<div class="rdt-warning-tools"><select aria-label="异常类型" id="warnType"><option value="">全部关键词</option></select>'+
            '<span id="warnCount" role="status"></span></div><div id="warnList"></div>');
        const type=byId('warnType'),list=byId('warnList');
        for(const token of new Set(hits.map(hit=>hit.token)))type.append(new Option(token,token));
        let limit;
        function draw(){
            const matches=hits.filter(hit=>!type.value || hit.token===type.value);
            byId('warnCount').textContent=Math.min(matches.length,limit)+' / '+matches.length;
            list.replaceChildren();
            if(!matches.length){list.textContent='当前片段未找到匹配项。';return;}
            for(const hit of matches.slice(0,limit)){
                const {index,token}=hit;
                const b=document.createElement('button');
                b.type='button';b.dataset.kind=token;
                const tag=document.createElement('strong');tag.textContent=token;
                const number=document.createElement('span');number.textContent='片段第 '+(index+1)+' 行';
                const context=document.createElement('code');
                context.textContent=lines.slice(Math.max(0,index-1),index+2).join('\n');
                b.append(tag,number,context);
                b.onclick=()=>{closeSheet();show(hit.start,lines[index]);};
                list.append(b);
            }
            if(matches.length>limit){
                const more=document.createElement('button');more.type='button';
                more.textContent='显示更多';more.dataset.glyph='down';
                more.onclick=()=>{
                    const next=limit;limit+=200;draw();list.children[next]?.focus();
                };
                list.append(more);
            }
        }
        type.onchange=()=>{limit=200;draw();};type.onchange();
    }
    window.rdtReader=Object.freeze({compare,diffLines,warnings});
})();
