// Shared by generation, recipe imports and strain workflow readback.
// Profiles are compatibility targets, not installed or tested executables.
export const vaspVersions=Object.freeze([
    '5.4.4','6.0.0','6.2.0','6.3.0','6.4.0','6.4.1','6.4.3','6.5.0','6.6.0','6.6.1'
]);
export const versionNumber=s=>s.split('.').reduce((n,part)=>n*1000+Number(part),0);
