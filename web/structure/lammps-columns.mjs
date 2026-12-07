export const DUMP_COORDINATES = {
    unwrapped:['xu','yu','zu'],
    scaledUnwrapped:['xsu','ysu','zsu'],
    wrapped:['x','y','z'],
    scaled:['xs','ys','zs']
};
const roles=['id','type','element'];

export const dumpColumnKey=columns=>[...columns].sort().join(' ');

export function lammpsAtomGroup(atom, basis) {
    const value=basis==='type' ? atom.type ?? atom.typeLabel : atom.moleculeId;
    return value==null || basis==='molecule' && String(value)==='0' ? undefined : String(value);
}

/** Resolve only explicitly assigned names, or the format's documented names. */
export function resolveDumpColumns(columns, mappings=[]) {
    const set=new Set(columns);
    const mapping=mappings.find(item=>item.header===dumpColumnKey(columns));
    if (!mapping) {
        const mode=Object.keys(DUMP_COORDINATES).find(key=>DUMP_COORDINATES[key].every(name=>set.has(name)));
        return mode && {mode,position:DUMP_COORDINATES[mode], ...Object.fromEntries(roles.map(role=>[role,role]))};
    }
    const {mode,position}=mapping;
    if (!Object.hasOwn(DUMP_COORDINATES,mode) || !Array.isArray(position) || position.length!==3 ||
        position.some(name=>!set.has(name))) throw new Error('Select three columns and a coordinate representation.');
    const fields=Object.fromEntries(roles.map(role=>[role,mapping[role] ?? (set.has(role) ? role : '')]));
    if (mapping.images && (!Array.isArray(mapping.images) || mapping.images.length!==3 ||
        mapping.images.some(name=>!set.has(name)))) throw new Error('Select a full triplet of image columns.');
    const names=[...position,...Object.values(fields).filter(Boolean),...(mapping.images || [])];
    if (names.some(name=>!set.has(name)) || names.length!==new Set(names).size)
        throw new Error('Assign each selected column one role.');
    return {mode,position,...fields,images:mapping.images,manual:true};
}
