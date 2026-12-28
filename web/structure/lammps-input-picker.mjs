// The single-stage editor shares its tasks with the quick editor.
export const lammpsTaskSections=[
    [['',''],[
        ['run0','单点计算','Single point','run 0，不推进时间','run 0 without advancing time','M4 4v16h16M7 15l4-5 4 2 5-7M12 10a1 1 0 1 1-2 0a1 1 0 1 1 2 0'],
        ['minimize','能量最小化','Minimization','弛豫当前结构','Relax the current geometry','M3 5c4 0 5 14 10 14s4-9 8-9M13 5v9m-3-3 3 3 3-3'],
        ['nvt','分子动力学','Molecular dynamics','设置积分方式和温压条件','Set integrator and bath targets','M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M12 9v8m6-12h3m-3 4h2']
    ]]
];
export const lammpsTaskVariants={
    nvt:{label:['积分方式','Integrator'],choices:[
        ['nvt','NVT · 控温','NVT · Thermostat'],['npt','NPT · 控温控压','NPT · Temperature and pressure'],
        ['nve','NVE · 积分','NVE · Integration']]}
};
