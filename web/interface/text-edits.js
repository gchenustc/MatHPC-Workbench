// Line comparisons are bounded even for generated input files. Split large runs on
// unique, ordered anchors. Unaligned regions are treated as a single replacement.
(() => {
    'use strict';
    const clean=s=>s.replace(/\r\n?/g,'\n');
    const lines=s=>clean(s).split('\n');
    const maxRows=60000;
    function changes(a,b){
        if(Math.max(a.length,b.length)>maxRows)throw Error('row-limit');
        const spans=[];
        let budget=1600000;
        function push(lo,hi,start,end){
            if(lo===hi&&start===end)return;
            const prev=spans.at(-1);
            if(prev&&prev.hi===lo&&prev.end===start){prev.hi=hi;prev.end=end;}
            else spans.push({lo,hi,start,end});
        }
        function anchors(lo,hi,start,end){
            const seen=(data,from,to)=>{
                const m=new Map();
                for(let k=from;k<to;k++)m.set(data[k],m.has(data[k])?-1:k);
                return m;
            };
            const m=seen(a,lo,hi),n=seen(b,start,end),tails=[];
            for(let i=lo;i<hi;i++){
                const j=n.get(a[i]);if(!(j>=0)||m.get(a[i])!==i)continue;
                let l=0,r=tails.length;
                while(l<r){const t=l+r>>1;if(tails[t].j<j)l=t+1;else r=t;}
                tails[l]={i,j,prev:tails[l-1]};
            }
            const out=[];
            for(let w=tails.at(-1);w;w=w.prev)out.push(w);
            return out.reverse();
        }
        function align(lo,hi,start,end,level){
            while(lo<hi&&start<end&&a[lo]===b[start]){lo++;start++;}
            while(lo<hi&&start<end&&a[hi-1]===b[end-1]){hi--;end--;}
            if(lo===hi||start===end)return push(lo,hi,start,end);
            const w=end-start+1,area=(hi-lo+1)*w;
            if(area>Math.min(budget,300000)){
                const split=level<5?anchors(lo,hi,start,end):[];
                if(!split.length)return push(lo,hi,start,end);
                for(const {i,j} of split){
                    align(lo,i,start,j,level+1);lo=i+1;start=j+1;
                }
                return align(lo,hi,start,end,level+1);
            }
            budget-=area;
            const score=new Uint16Array(area);
            for(let i=hi-1;i>=lo;i--)for(let j=end-1;j>=start;j--){
                const k=(i-lo)*w+j-start;
                score[k]=a[i]===b[j]?score[k+w+1]+1:Math.max(score[k+w],score[k+1]);
            }
            let i=lo,j=start;
            while(i<hi||j<end){
                const k=(i-lo)*w+j-start;
                if(i<hi&&j<end&&a[i]===b[j]){i++;j++;}
                else if(j>=end||(i<hi&&score[k+w]>=score[k+1])){push(i,i+1,j,j);i++;}
                else{push(i,i,j,j+1);j++;}
            }
        }
        align(0,a.length,0,b.length,0);
        return spans;
    }
    function sideBySide(left,right){
        const a=lines(left),b=lines(right),parts=changes(a,b),rows=[],starts=[];
        let i=0,j=0;
        for(const p of parts){
            while(i<p.lo)rows.push([i++,j++]);
            starts.push(rows.length);
            while(i<p.hi||j<p.end)rows.push([i<p.hi?i++:null,j<p.end?j++:null,true]);
        }
        while(i<a.length)rows.push([i++,j++]);
        return {a,b,rows,starts};
    }
    const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
    function mergeText(base,draft,remote){
        const a=lines(base),b=lines(draft),c=lines(remote);
        const edits=[...changes(a,b).map(p=>({...p,side:'draft'})),...changes(a,c).map(p=>({...p,side:'remote'}))]
            .sort((p,q)=>p.lo-q.lo||p.hi-q.hi);
        const blocks=[];
        for(const p of edits){
            const last=blocks.at(-1);
            // An insertion at a replacement boundary is independent. Two insertions
            // into the same gap require an explicit choice unless they are identical.
            if(last&&(p.lo<last.hi||p.lo===last.lo)){
                last.hi=Math.max(last.hi,p.hi);last[p.side].push(p);
            }else blocks.push({lo:p.lo,hi:p.hi,draft:p.side==='draft'?[p]:[],remote:p.side==='remote'?[p]:[]});
        }
        function apply(block,name,v){
            const out=[];let i=block.lo;
            for(const {lo,hi,start,end} of block[name]){
                for(;i<lo;i++)out.push(a[i]);
                for(let n=start;n<end;n++)out.push(v[n]);
                i=hi;
            }
            for(;i<block.hi;i++)out.push(a[i]);
            return out;
        }
        const conflicts=[];
        for(const p of blocks){
            const local=apply(p,'draft',b),other=apply(p,'remote',c);
            if(!p.draft.length)p.value=other;
            else if(!p.remote.length||equal(local,other))p.value=local;
            else{
                p.id=conflicts.length;
                conflicts.push({line:p.lo+1,draft:local,remote:other,original:a.slice(p.lo,p.hi)});
            }
        }
        return {conflicts,resolve(choices=[]){
            const out=[];let i=0;
            for(const p of blocks){
                for(;i<p.lo;i++)out.push(a[i]);
                const value=p.value??(['draft','remote'].includes(choices[p.id])&&conflicts[p.id][choices[p.id]]);
                if(!value)throw Error('unresolved');
                for(const s of value)out.push(s);
                i=p.hi;
            }
            for(;i<a.length;i++)out.push(a[i]);
            return out.join('\n');
        }};
    }
    function encode(original,value){
        const normalized=clean(value);
        if(normalized===clean(original))return original;
        const ends=original.match(/\r\n|[\r\n]/g)||[],primary=ends[0]||'\n';
        if(!ends.some(e=>e!==primary))return normalized.replace(/\n/g,primary);
        // Preserve endings on unchanged rows, including lines following an insertion.
        const before=lines(original),after=lines(normalized),mapping=new Map();
        let left=0,right=0;
        for(const p of changes(before,after)){
            while(left<p.lo)mapping.set(right++,ends[left++]);
            for(let k=0;k<Math.min(p.hi-p.lo,p.end-p.start);k++)mapping.set(p.start+k,ends[p.lo+k]);
            left=p.hi;right=p.end;
        }
        while(left<before.length)mapping.set(right++,ends[left++]);
        return after.map((s,i)=>i+1===after.length?s:s+(mapping.get(i)||primary)).join('');
    }
    function syntax(path,text){
        const name=path.split('/').at(-1).toLowerCase();
        if(/^(incar|kpoints|poscar|contcar)(\.|$)|\.vasp$/.test(name))return 'vasp';
        if(/\.(inp|inc|cp2k)$/.test(name)||/^\s*&(?:GLOBAL|FORCE_EVAL|SUBSYS|MD)\b/im.test(text))return 'cp2k';
        if(/^in[._]|[.](lmp|lammps|lmpin|in)$/.test(name)||/^\s*(?:pair_style|atom_style|read_data)\b/m.test(text))return 'lammps';
        if(/^(?:#!)|^#(?:SBATCH|PBS)\b/m.test(text)||/\.(sh|slurm|pbs|bash|sbatch)$/.test(name))return 'shell';
        return 'text';
    }
    // No line from a file enters innerHTML. Token ranges are offsets into the exact source.
    function tokens(s,mode){
        if(s.length>16000||mode==='plain')return [[s,'']];
        const list=[],scan=/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#(?:SBATCH|PBS)\b|#.*|!.*|[&@$]?[a-zA-Z_][a-zA-Z_0-9./-]*|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][-+]?\d+)?|[=;]|./gu;
        let head=true;
        for(const m of s.matchAll(scan)){
            const v=m[0],c=v[0];
            let type='';
            if(/^#(?:SBATCH|PBS)$/.test(v)||c==='&'||c==='@'||c==='$')type='section';
            else if(c==='#'||c==='!'&&['cp2k','vasp'].includes(mode))type='comment';
            else if(c==="'"||c==='"')type='string';
            else if(/^[\d.+-]/.test(v)&&/\d/.test(v))type='value';
            else if(/^(true|false|on|off|yes|no)$/i.test(v))type='value';
            else if(head&&/^[a-zA-Z_]/.test(v))type='key';
            if(v.trim())head=v===';';
            if(type===''&&list.at(-1)?.[1]==='')list.at(-1)[0]+=v;else list.push([v,type]);
        }
        return list;
    }
    function parameters(data,mode){
        const out=[],stack=[];
        let pos=0;
        for(const [i,line] of data.entries()){
            if(out.length>=10000)break;
            const s=line.trimStart();
            if(mode==='cp2k'&&/^&END\b/i.test(s))stack.pop();
            else if(s&&!/^(?:#(?!SBATCH|PBS)|!)/.test(s)){
                let start=0,quote='';
                function match(tail){
                    const m=/^\s*([&@]?[a-zA-Z_][\w./-]*|#(?:SBATCH|PBS)\s+\S+)/.exec(tail);
                    if(!m)return;
                    const name=m[1],offset=pos+start+m[0].length-name.length;
                    const label=mode==='cp2k'?[...stack.slice(-3),name].join(' / '):name;
                    out.push({label,offset,length:name.length,row:i+1});
                    if(mode==='cp2k'&&name.startsWith('&'))stack.push(name.slice(1));
                }
                for(let k=0;k<line.length;k++){
                    const ch=line[k];
                    if(quote){if(ch==='\\')k++;else if(ch===quote)quote='';continue;}
                    if(ch==='"'||ch==="'")quote=ch;
                    else if((ch==='#'&&!/^#(?:SBATCH|PBS)\b/.test(line.slice(k)))||
                        ch==='!'&&['vasp','cp2k'].includes(mode))break;
                    else if(ch===';'){match(line.slice(start,k));start=k+1;}
                }
                match(line.slice(start));
            }
            pos+=line.length+1;
        }
        return out;
    }
    const api=Object.freeze({clean,changes,sideBySide,mergeText,encode,syntax,tokens,parameters});
    if(typeof window!=='undefined')window.rdtTextEdits=api;
    if(typeof module!=='undefined')module.exports=api;
})();
