// Each mode keeps its original INCAR, KPOINTS and prerequisite checks.
export const vaspTaskSections=[
    [['',''],[
        ['static','静态计算','Static calculation','选择自洽、态密度或能带','Choose SCF, DOS or bands','M5 9a8 8 0 0 1 14-2l1 3m0-6v6h-6M19 15a8 8 0 0 1-14 2l-1-3m0 6v-6h6'],
        ['relax','结构优化','Relaxation','设置优化范围','Choose what to relax','M7 7h10v10H7zM2 7V2h5M2 2l5 5m10 10 5 5m-5 0h5v-5'],
        ['nvt','分子动力学','Molecular dynamics','选择系综和运动参数','Choose ensemble and dynamics settings','M8 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M11 9v8m6-12h4m-4 4h3'],
        ['phonon','振动分析','Vibrations','有限差分计算 Γ 点声子','Finite-displacement Γ phonons','M3 12h3c2 0 2-8 4-8s2 16 5 16 3-8 5-8h3']
    ]]
];
export const vaspTaskVariants={
    static:{label:['计算方式','Method'],choices:[
        ['static','静态自洽','Static SCF'],['dos','态密度','Density of states'],['bands','非自洽能带','Non-SCF bands']]},
    relax:{label:['优化范围','Relax'],choices:[
        ['relax','仅原子位置','Positions only'],['cell','变胞优化','Variable cell']]},
    nvt:{label:['动力学方式','Dynamics'],choices:[
        ['nvt','控温','Temperature control'],['nve','NVE · 无温浴','NVE · No thermostat']]}
};
