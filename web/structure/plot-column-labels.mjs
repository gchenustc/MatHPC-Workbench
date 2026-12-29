// Figure packages limit each series label to 180 UTF-16 code units. Keep the
// distinguishing suffix of long compute IDs without cutting a surrogate pair.
export function compactColumn(text,limit){
    if(limit<2)return limit===1?'…':'';
    if(text.length<=limit)return text;
    const left=Math.ceil((limit-1)/2);
    return text.slice(0,left).replace(/[\ud800-\udbff]$/,'')+'…'+
        text.slice(left+1-limit).replace(/^[\udc00-\udfff]/,'');
}

// Axis titles and legend text are editable, so compare declared units only.
// NFC retains case and distinguishes, for example, meV from MeV.
export function declaredUnit(value){
    const name=typeof value==='string'?value.trim().normalize('NFC'):'';
    return /^(?:unknown|none|n\/a|[-—?]|单位未确认|see velocity_unit)$/i.test(name)?'':name;
}

function unitSuffix(name,unit){
    if(!unit||/^(?:index|line|unknown)$/i.test(unit)||
        unit==='step'&&/^(?:#\d+ · )?(?:ionic_)?step$/i.test(name)||
        unit==='iteration'&&/^(?:#\d+ · )?(?:scf_)?iteration$/i.test(name)||
        name.endsWith('['+unit+']')||name.endsWith('('+unit+')'))return '';
    return ' ('+unit+')';
}

export function caption(name,unit){
    const suffix=unitSuffix(name,unit);
    return compactColumn(name,180-suffix.length)+suffix;
}

// Resolve the entire table once, before projecting any subset. Changing X,
// hiding a series or selecting just one duplicate must not renumber the rest.
export function distinguishColumns(table){
    const ids=new Set([...table.axes,...table.primary,...table.other]);
    const names=table.plotNames??table.names,tagged=new Set();
    const aliases=names.slice();
    const tag=i=>{
        tagged.add(i);
        const prefix='#'+(i+1)+' · ',name=names[i],room=180-prefix.length-unitSuffix(name,table.units[i]).length;
        aliases[i]=prefix+(name.length>room?compactColumn(name,Math.min(64,room)):name);
    };
    for(const i of ids)if(names[i].length+unitSuffix(names[i],table.units[i]).length>180)tag(i);
    // A source may literally contain an auto-generated alias such as "#2 · T".
    // Every additional pass qualifies at least one more column.
    while(tagged.size<ids.size){
        const seen=new Map(),collisions=new Set();
        for(const i of ids){
            const key=caption(aliases[i],table.units[i]).replace(/\s+/g,' ').trim();
            if(seen.has(key)){collisions.add(seen.get(key));collisions.add(i);}
            else seen.set(key,i);
        }
        if(!collisions.size)break;
        for(const i of collisions)if(!tagged.has(i))tag(i);
    }
    if(tagged.size){
        table.plotNames=aliases;
        table.qualifiedColumns=tagged;
    }
}
