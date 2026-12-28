// Both forms edit one underlying RUN_TYPE. Optional outputs stay in their own panels.
export const cp2kTaskSections=[
  [['常用计算','Common calculations'],[
    ['ENERGY','单点计算','Single point','固定当前结构','Keep the current geometry',
      'M3 4v16h18M5 6c5 0 2 10 8 10 4 0 4-5 8-5'],
    ['GEO_OPT','结构优化','Relaxation','设置优化范围','Choose what to relax',
      'M3 3h18v18H3zM6 6l4 4m0-3v3H7m11 8-4-4m0 3v-3h3'],
    ['MD','分子动力学','Molecular dynamics','设置系综和步长','Set ensemble and time step',
      'M3 16c5 0 4-11 9-11s4 13 9 13M7 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z']
  ]],
  [['专项计算','Specialized calculations'],[
    ['VIBRATIONAL_ANALYSIS','振动分析','Vibrations','频率与振动模态','Frequencies and normal modes',
      'M2 12h3l3-8 4 16 4-16 3 8h3'],
    ['BSSE','BSSE 校正','BSSE correction','两片段反平衡校正','Two-fragment counterpoise correction',
      'M10 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm12 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 3v4m0 10v4']
  ]]
];
export const cp2kTaskVariants={
  ENERGY:{checkbox:true,label:['计算原子受力','Calculate atomic forces'],
    tip:['勾选使用 ENERGY_FORCE，取消使用 ENERGY。','Use ENERGY_FORCE when checked, ENERGY otherwise.'],
    choices:[['ENERGY','单点计算','Single point'],['ENERGY_FORCE','单点计算 · 计算受力','Single point · with forces']]},
  GEO_OPT:{label:['优化范围','Relax'],choices:[
    ['GEO_OPT','仅原子位置','Positions only'],['CELL_OPT','原子与晶胞','Positions and cell']]}
};
