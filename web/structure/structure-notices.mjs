// Keep parser messages intact for metadata filters, exports and session files.
// Translate only at the display boundary. Unknown details remain plain text.
const fixed=new Map([
  ['XYZ has no explicit atom IDs; generated row IDs do not establish identity across frames.','XYZ 未提供原子 ID。跨帧分析前请确认原子顺序一致，行号无法验证原子身份。'],
  ['LAMMPS dump has no atom IDs; generated row IDs do not establish identity across frames.','LAMMPS 轨迹缺少 id 列。行号无法验证跨帧原子身份，建议输出包含 id 的轨迹。'],
  ['ExtXYZ pbc is absent; a supplied Lattice defaults to periodic on all axes.','ExtXYZ 只有 Lattice，未声明 pbc。当前按三轴周期处理，请核对周期边界。'],
  ['ExtXYZ Properties is absent; atom rows are read as species x y z.','ExtXYZ 缺少 Properties，按元素、x、y、z 读取原子行。'],
  ['LAMMPS atom_style is not specified; five-column Atoms rows use the atomic layout.','LAMMPS 未声明 atom_style。五列 Atoms 记录按 atomic 格式读取。'],
  ['Missing general triclinic vectors/origin use LAMMPS 3D defaults.','三斜晶胞的部分矢量或原点缺失，已按 LAMMPS 三维默认值补齐。'],
  ['Missing LAMMPS data box limits use the documented [-0.5, 0.5] defaults.','LAMMPS data 缺少部分盒边界，相应方向使用默认区间 [−0.5, 0.5]。'],
  ['VASP species are unresolved: no element header (VASP 4).','VASP 4 文件缺少元素行，请按原始类型顺序核对元素。'],
  ['VASP species are unresolved: an element header token is not a supported element symbol.','VASP 元素行含无法识别的符号，请核对元素和类型顺序。'],
  ['CONTCAR lattice velocities and vectors were not imported.','未读取 CONTCAR 中晶格速度段的速度和矢量，续算请保留原文件。'],
  ['VASP ion velocities were not imported; export contains geometry only.','未导入 VASP 离子速度，导出的几何结构不含原速度。'],
  ['CONTCAR predictor-corrector restart data were not imported.','未读取 CONTCAR 的预测校正续算数据，续算请保留原文件。'],
  ['XDATCAR has no cell/species header; using the user-confirmed shared POSCAR/CONTCAR reference.','XDATCAR 缺少晶胞和元素表头，已使用你确认的 POSCAR 或 CONTCAR 作为各帧参考。'],
  ['Additional distinct MD frame warnings omitted from the trajectory summary.','轨迹摘要未列出所有警告，请在具体帧中核对。']
]);
export function structureNotice(raw){
  if(fixed.has(raw))return {title:fixed.get(raw)};
  if(raw.startsWith('Ignored incomplete final XDATCAR frame at EOF: '))return {title:'XDATCAR 末帧不完整，已跳过。展开查看原因。',detail:raw};
  if(raw.endsWith(' Only complete frames are available.'))return {title:'轨迹未读完，仅显示完整帧。展开查看原因。',detail:raw};
  if(raw.endsWith(' Only the validated prefix is available.'))return {title:'轨迹读取中断，仅保留此前通过检查的帧。展开查看原因。',detail:raw};
  if(raw.startsWith('Coordinates remain in declared native units ('))return {title:'坐标使用文件声明的原单位，尚未确认与 Å 的换算关系，已停用依赖 Å 的导出。',detail:raw};
  return {title:raw};
}
