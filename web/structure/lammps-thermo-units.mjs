// Length, time, energy, pressure, density mass/length basis.
export const thermoUnitSystems = {
    real:['Å','fs','kcal/mol','atm','g/cm'], metal:['Å','ps','eV','bar','g/cm'],
    si:['m','s','J','Pa','kg/m'], cgs:['cm','s','erg','Ba','g/cm'],
    electron:['Bohr','fs','Hartree','Pa','u/Bohr'],
    micro:['µm','µs','pg·µm²/µs²','pg/(µm·µs²)','pg/µm'],
    nano:['nm','ns','ag·nm²/ns²','ag/(nm·ns²)','ag/nm'],
    lj:['σ','τ','ε','reduced LJ pressure','reduced LJ density'],
};

// Match exactly the units written by thermoColumnUnit. Never infer the
// unit of a custom variable from its name or the selected unit style.
const groups=new Map([['K','temperature'],['ε/kB','temperature'],['step','time'],['°','cell']]);
for(const [length,time,energy,pressure,density] of Object.values(thermoUnitSystems)){
    groups.set(time,'time');
    groups.set(energy,'energy');
    groups.set(energy+'/atom','energy');
    groups.set(pressure,'pressure');
    groups.set(energy+'/'+length,'force');
    groups.set(length,'cell');
    for(const suffix of ['²','³','^dim']){
        groups.set(length+suffix,'cell');
        groups.set(density+suffix,'density');
    }
}
groups.set(thermoUnitSystems.lj[4],'density');

export function thermoUnitGroup(unit){
    return groups.get(unit);
}
