const collisionKey=s=>s.toLowerCase();
const forbidden=p=>p.split('/').some(s=>!s||s==='.'||s==='..'||s.length>255||/[\\\x00-\x1f\x7f]/.test(s));
export function unsupportedLocal(p){
    return forbidden(p)||p.split('/').some(s=>/[\\:*?"<>|]|[. ]$/.test(s)||/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(s));
}
export function comparePairs(left,right,windows){
    const entries=new Map(),alias=new Map(),conflicts=new Set();
    for(const [side,items] of [['left',left],['right',right]])for(const item of items||[]){
        const name=item.path;
        if(typeof name!=='string')throw Error('Invalid directory row');
        let pair=entries.get(name);if(!pair){pair={path:name};entries.set(name,pair);}
        if(pair[side]||forbidden(name)||windows&&unsupportedLocal(name))pair.unsafe=true;
        pair[side]=item;
        if(windows){
            let part='';
            for(const c of name.split('/')){
                part=part?part+'/'+c:c;
                const key=collisionKey(part);
                if(alias.has(key)&&alias.get(key)!==part)conflicts.add(key);else alias.set(key,part);
            }
        }
    }
    const rows=[...entries.values()];
    for(const pair of rows){
        for(const item of [pair.left,pair.right]){
            if(item&&(!['folder','file'].includes(item.kind)||!Number.isSafeInteger(item.size)||item.size<0))pair.unsafe=true;
        }
        if(pair.left&&pair.right&&pair.left.kind!==pair.right.kind)pair.unsafe=true;
        if(pair.unsafe)conflicts.add(windows?collisionKey(pair.path):pair.path);
    }
    for(const pair of rows){
        let part='';
        for(const c of pair.path.split('/')){
            part=part?part+'/'+c:c;
            if(conflicts.has(windows?collisionKey(part):part)){pair.unsafe=true;break;}
        }
    }
    const collator=new Intl.Collator(undefined,{numeric:true});
    return rows.sort((a,b)=>Number((b.left||b.right)?.kind==='folder')-Number((a.left||a.right)?.kind==='folder')||collator.compare(a.path,b.path));
}
export function pairKind(p){
    if(p.unsafe)return 'unsafe';
    const {left:a,right:b}=p;
    if(!a)return 'right';
    if(!b)return 'left';
    if(a.kind==='folder')return 'folder';
    if(p.leftHash&&p.rightHash&&p.leftHash===p.rightHash)return 'same';
    if(a.modified>0&&b.modified>0&&Math.floor(a.modified/1000)!==Math.floor(b.modified/1000))
        return a.modified>b.modified?'leftNewer':'rightNewer';
    return a.size===b.size&&!p.leftHash?'unverified':'conflict';
}
export function canCopy(p,way){
    return ['right','left'].includes(way)&&!!p[way==='right'?'left':'right']&&!['same','folder','unsafe'].includes(pairKind(p));
}
export function pickDirection(p,rule){
    const k=pairKind(p);
    if(rule==='add')return k==='left'?'right':k==='right'?'left':'';
    if(rule==='newer')return k==='leftNewer'?'right':k==='rightNewer'?'left':'';
    if(rule==='left'||rule==='right')return canCopy(p,rule)?rule:'';
    return '';
}
export function stepFor(p,way){
    const {path,left,right,leftHash,rightHash}=p;
    if(!canCopy(p,way))throw Error('Invalid sync direction');
    return {path,left,right,leftHash,rightHash,way};
}
export function bindHashes(pairs,items,chosen){
    for(const result of items){
        const p=pairs.get(result.path);if(!p)continue;
        if(!p.left||!p.right||p.left.kind!=='file'||p.right.kind!=='file')continue;
        if(![result.sourceHash,result.targetHash].every(v=>/^[a-f0-9]{64}$/.test(v)))continue;
        p.leftHash=result.way==='right'?result.sourceHash:result.targetHash;
        p.rightHash=result.way==='right'?result.targetHash:result.sourceHash;
        if(pairKind(p)==='same')chosen.delete(p.path);
    }
}
export function filterPairs(pairs,status,term,chosen){
    const tokens=term.trim().toLowerCase().split(/\s+/);
    return pairs.filter(p=>{
        const k=pairKind(p);
        if(status==='diff'&&['same','folder'].includes(k)||status==='checked'&&!chosen.has(p.path)||
            status==='problem'&&!['conflict','unsafe'].includes(k)||status==='new'&&!['left','right'].includes(k)||
            status==='changed'&&!['leftNewer','rightNewer'].includes(k)||status==='verify'&&k!=='unverified')return false;
        return tokens.every(s=>p.path.toLowerCase().includes(s));
    });
}
