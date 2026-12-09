const dft='FORCE_EVAL/DFT/';
const opt=['MOTION/GEO_OPT','MOTION/CELL_OPT'];
const md='MOTION/MD';

// Trial values are examples for testing. The value editor keeps the user's input.
const entries=[
  ['cutoff',dft+'MGRID','CUTOFF','最细实空间网格的截断能（Ry）。试算可比较 300、400、500 Ry，必要时继续增大。优化和变胞任务同时比较力和应力。'],
  ['relativeCutoff',dft+'MGRID','REL_CUTOFF','控制高斯函数分配到粗细网格。可先用 60 Ry 测 CUTOFF，再固定 CUTOFF 比较 40、60、80 Ry。'],
  ['epsScf',dft+'SCF','EPS_SCF','电子自洽阈值。可从 1e-6 开始，对照 1e-7；频率等对微小力变化敏感的任务可试 1e-8。核对能量和力是否稳定。'],
  ['maxScf',dft+'SCF','MAX_SCF','单次电子自洽的迭代上限。可从 50–100 次试起。若残差持续振荡，应检查求解器、密度混合和电子占据。'],
  ['kpoints',dft+'KPOINTS','SCHEME','布里渊区的采样网格。体相可比较 2×2×2、3×3×3、4×4×4；薄膜真空方向用 1。网格密度随晶胞尺寸和目标性质调整。'],
  ['maxForce',opt,'MAX_FORCE','最大力分量阈值（Ha/bohr）。可用 4.5e-4 做初始优化，并用 1e-4 检查关心的结构或性质。需同时满足其他收敛判据。'],
  ['rmsForce',opt,'RMS_FORCE','均方根力阈值（Ha/bohr）。可从 3e-4 开始，并随最大力判据一起收紧。'],
  ['maxDr',opt,'MAX_DR','相邻优化步的最大位移阈值（bohr）。可从 3e-3 开始，与力判据共同判断收敛。'],
  ['rmsDr',opt,'RMS_DR','相邻优化步的均方根位移阈值（bohr）。可从 1.5e-3 开始。'],
  ['timestep',md,'TIMESTEP','每个积分步的时长（fs）。AIMD 可先试 0.25–0.5 fs，含氢或高温时先用较小值。比较短程 NVE 的能量漂移，并核对 SCF 收敛。'],
  ['steps',md,'STEPS','积分步数。总时长为 STEPS × TIMESTEP。例如 2,000 步 × 0.5 fs = 1 ps。取样长度由要分析的过程决定。'],
  ['temperature',md,'TEMPERATURE','离子初始速度对应的温度，NVT/NPT 下也是目标温度。300 K 适合室温算例示例，按实际工况填写。'],
  ['thermostatTime',md+'/THERMOSTAT/CSVR','TIMECON','CSVR 热浴耦合时间（fs）。可对照 50、100、200 fs，检查控温速度及温度涨落。更小的值会增强耦合。'],
  ['barostatTime',md+'/BAROSTAT','TIMECON','NPT 压浴耦合时间（fs）。可用 1,000 fs 试跑，再检查体积和压力的涨落及采样是否充足。'],
  ['pressure',[md+'/BAROSTAT','MOTION/CELL_OPT'],'PRESSURE','目标外压（bar）。近常压算例可用 1 bar；高压或应力测试按设计条件填写。'],
  ['electronicTemperature',dft+'SCF/SMEAR','ELECTRONIC_TEMPERATURE','费米展宽的电子温度（K）。可先比较 300、600、1,000 K 下的占据和目标能量差，并检查最高纳入轨道的占据。'],
  ['u','FORCE_EVAL/SUBSYS/KIND/DFT_PLUS_U','U_MINUS_J','该 KIND 的有效 Hubbard U−J（eV）。按同一方法的文献、线性响应或标定结果选择，数值与泛函和投影定义有关。'],
];

export const cp2kParameterGuide=Object.fromEntries(entries.map(([key,,,description])=>[key,description]));
const bySection=new Map(entries.flatMap(([,paths,name,description])=>[].concat(paths).map(path=>[path+'|'+name,description])));

export function cp2kProjectParameterGuide(path,name) {
  if (path==='MOTION/CELL_OPT' && name==='EXTERNAL_PRESSURE') return cp2kParameterGuide.pressure;
  return bySection.get(path+'|'+name);
}
