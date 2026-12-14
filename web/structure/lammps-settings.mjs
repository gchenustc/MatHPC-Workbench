import {normalizeElementSymbol} from './md.mjs';
import {massElementCandidates} from './lammps-context.mjs';
import {researchUI} from './research-ui.mjs';

// LAMMPS units command: https://docs.lammps.org/units.html
// Bohr radius in Å, CODATA 2022: https://physics.nist.gov/cgi-bin/cuu/Value?bohrrada0
const BOHR_TO_ANGSTROM = 0.529177210544;
const LENGTH_SCALES = new Map([
  ['angstrom', 1], ['nm', 10], ['bohr', BOHR_TO_ANGSTROM],
  ['real', 1], ['metal', 1], ['nano', 10], ['electron', BOHR_TO_ANGSTROM],
  ['micro', 1e4], ['cgs', 1e8], ['si', 1e10],
]);
const AXES = ['X', 'Y', 'Z'];
const NO_AXES = [false, false, false];
const INHERIT_AXES = [null, null, null];
const axisNames = (pbcKnown) => AXES.filter((_, axis) => pbcKnown?.[axis] !== true).join('、');
const LENGTH_ALIASES = new Map(Object.entries({'å': 'angstrom', 'ångström': 'angstrom', 'ångströms': 'angstrom', angstroms: 'angstrom',
  nanometer: 'nm', nanometers: 'nm', nanometre: 'nm', nanometres: 'nm', bohrs: 'bohr'}));
const unitKey = (value) => {
  const key = typeof value === 'string' ? value.trim().toLowerCase().normalize('NFC') : '';
  return LENGTH_ALIASES.get(key) ?? key;
};
const atomTypeKey = (atom) => atom.type == null ? null : String(atom.type);

function normalizeSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new TypeError('LAMMPS 补充信息须为对象。');
  const lengthUnit = unitKey(settings.lengthUnit ?? 'file');
  const angstromPerUnit = settings.angstromPerUnit;
  if (lengthUnit === 'custom') {
    if (!Number.isFinite(angstromPerUnit) || angstromPerUnit <= 0) throw new Error('自定义长度比例必须为有限正数（Å／原始长度单位）。');
  } else if (lengthUnit !== 'file' && !LENGTH_SCALES.has(lengthUnit)) {
    throw new Error('请选择明确的长度单位；Lennard-Jones（lj）约化单位须提供自定义的物理长度比例。');
  }
  const pbc = settings.pbc ?? INHERIT_AXES;
  if (!Array.isArray(pbc) || pbc.length !== 3 || !AXES.every((_, i) => pbc[i] === null || typeof pbc[i] === 'boolean')) {
    throw new Error('三个 PBC 方向须分别选择沿用文件、周期或非周期。');
  }
  const typeMap = settings.typeMap ?? {};
  if (Object.getPrototypeOf(typeMap) !== Object.prototype && Object.getPrototypeOf(typeMap) !== null) {
    throw new Error('原子类型映射须为“类型 → 元素”的对象。');
  }
  const symbols = new Map();
  for (const [key, value] of Object.entries(typeMap)) {
    const element = normalizeElementSymbol(value);
    if (!key || /\s/.test(key)) throw new Error(`无效的 LAMMPS 原子类型：${JSON.stringify(key)}。`);
    if (!element) throw new Error(`类型 ${key} 的“${value}”不是有效的化学元素符号。`);
    symbols.set(key, element);
  }
  return {lengthUnit, angstromPerUnit, pbc, symbols};
}

function scaleOf(frame, settings) {
  if (settings.lengthUnit === 'custom') return settings.angstromPerUnit;
  if (settings.lengthUnit !== 'file') return LENGTH_SCALES.get(settings.lengthUnit);
  const key = unitKey(frame.sourceUnits);
  return key ? LENGTH_SCALES.get(key) : frame.units === 'angstrom' ? 1 : undefined;
}

function scaledVector(vector, scale) {
  return vector.map((value) => {
    const scaled = value * scale;
    if (!Number.isFinite(scaled) || (scaled === 0 && value !== 0)) throw new Error('长度换算超出可表示范围；请检查比例及原始坐标、晶胞和原点。');
    return scaled;
  });
}

const settingsWarning = /^(?:Coordinates remain in declared native units|LAMMPS length units are not specified|LAMMPS (?:dump|XYZ) has no boundary flags|LAMMPS data does not declare periodic boundary conditions|LAMMPS dump has no element column|Some LAMMPS data atom types do not have explicit element annotations|LAMMPS 元数据：)/;
export function isLammpsMetadataWarning(warning) {
  return settingsWarning.test(String(warning?.message ?? warning));
}

function hasUnknownSpecies(frame) {
  return frame.atoms.some((atom) => !normalizeElementSymbol(atom.element));
}

// Also usable when the workbench modifies a draft's species or PBC manually.
export function lammpsWarnings(frame) {
  const warnings = (frame.warnings ?? []).filter((warning) => !isLammpsMetadataWarning(warning));
  if (frame.units !== 'angstrom') {
    const scaleHelp = unitKey(frame.sourceUnits) === 'lj' ? 'lj 为约化单位，请提供每个原始长度单位对应的 Å 值。'
      : frame.sourceUnits ? `文件声明的长度单位（${frame.sourceUnits}）没有已知换算；请声明长度单位或比例。` : '文件未声明长度单位；请声明长度单位或比例。';
    warnings.push(`LAMMPS 元数据：${scaleHelp}`);
  }
  const missingAxes = axisNames(frame.pbcKnown);
  if (missingAxes) warnings.push(`LAMMPS 元数据：${missingAxes} 方向的周期边界未知，未假定为非周期。`);
  if (!frame.cell && frame.pbc?.some(Boolean)) warnings.push('LAMMPS 元数据：声明了周期边界，但原始结构未提供晶胞。');
  if (hasUnknownSpecies(frame)) warnings.push('LAMMPS 元数据：部分原子缺少有效元素符号；可按原子类型显式映射（不从质量或类型名猜测）。');
  return [...new Set(warnings)];
}

/** Derive one workbench frame from the unmodified parser frame. No trajectory reads, I/O, or mutations. */
export function applyLammpsSettings(originalFrame, settings = {}) {
  if (!Array.isArray(originalFrame?.atoms)) throw new TypeError('需要一个包含原子的 LAMMPS 原始帧。');
  if (Object.hasOwn(originalFrame, 'lammpsLengthScale')) throw new Error('请从原始帧应用 LAMMPS 补充信息，不要对已换算帧重复换算。');
  const chosen = normalizeSettings(settings);
  const context=settings.companion;
  const sourceUnits=originalFrame.sourceUnits ?? (originalFrame.units==='angstrom' ? undefined : context?.units);
  const toAngstrom = scaleOf({...originalFrame,sourceUnits}, chosen);
  const scale = toAngstrom ?? 1;
  const sourcePbcKnown = originalFrame.pbcKnown ?? NO_AXES;
  const pbcKnown = AXES.map((_, i) => chosen.pbc[i] !== null || sourcePbcKnown[i] === true);
  const pbc = AXES.map((_, i) => chosen.pbc[i] ?? Boolean(sourcePbcKnown[i] && originalFrame.pbc?.[i]));
  const frame = {
    ...originalFrame, ...(sourceUnits && {sourceUnits}), lammps: true, units: toAngstrom === undefined ? 'native' : 'angstrom',
    lammpsLengthScale: scale, lammpsExportUnits:chosen.lengthUnit==='file' ? sourceUnits : chosen.lengthUnit==='custom' ? 'angstrom' : chosen.lengthUnit,
    lammpsExportScale:chosen.lengthUnit==='custom' ? 1 : scale, pbc, pbcKnown,
    origin: scaledVector(originalFrame.origin ?? [0, 0, 0], scale),
    cell: originalFrame.cell?.map((row) => scaledVector(row, scale)) ?? null,
    atoms: originalFrame.atoms.map((atom) => ({
      ...atom, element: chosen.symbols.get(atomTypeKey(atom)) ?? normalizeElementSymbol(atom.element) ?? normalizeElementSymbol(Object.hasOwn(context?.typeMap ?? {},atomTypeKey(atom)) ? context.typeMap[atomTypeKey(atom)] : null) ?? atom.element,
      position: scaledVector(atom.position, scale), ...(atom.movable && {movable: [...atom.movable]}),
      ...(atom.unwrappedPosition && {unwrappedPosition:scaledVector(atom.unwrappedPosition,scale)}),
    })),
    ...(originalFrame.losses && {losses: [...originalFrame.losses]}),
  };
  frame.warnings = lammpsWarnings(frame);
  return frame;
}

/** Check final geometry (including any draft edits) before a format-specific writer runs. */
export function lammpsConversionIssue(frame, format) {
  if (!frame?.atoms?.length) return '结构至少需要一个原子。';
  if (format==='lammps-data') return frame.cell ? null : 'LAMMPS data 导出需要晶胞或模拟盒。';
  if (frame.units !== 'angstrom') return '请先在 LAMMPS 补充信息中声明长度单位或换算比例。';
  if (hasUnknownSpecies(frame)) return '请先为所有未识别的原子显式指定有效元素。';
  // Plain XYZ represents Cartesian geometry only; the caller reports the loss of cell/origin/PBC.
  if (format === 'xyz') return null;
  const missingAxes = axisNames(frame.pbcKnown);
  if (missingAxes) return `请先声明 ${missingAxes} 方向的周期边界条件。`;
  if (format === 'poscar' || format === 'cif') {
    if (!frame.cell || !AXES.every((_, i) => frame.pbc?.[i] === true)) return '此格式需要晶胞且三个方向均为周期边界。';
  } else if (frame.pbc?.some(Boolean) && !frame.cell) return '导出周期结构需要晶胞。';
  return null;
}

const LENGTH_OPTIONS = [
  ['file', '沿用文件声明（不推测）'], ['angstrom', 'Å（埃）'], ['nm', 'nm（纳米）'], ['bohr', 'Bohr（玻尔）'],
  ['real', 'LAMMPS real（Å）'], ['metal', 'LAMMPS metal（Å）'], ['nano', 'LAMMPS nano（nm）'],
  ['electron', 'LAMMPS electron（Bohr）'], ['micro', 'LAMMPS micro（μm）'], ['cgs', 'LAMMPS cgs（cm）'],
  ['si', 'LAMMPS si（m）'], ['custom', '自定义长度比例（含 lj）'],
];

function readTypeMapping(text) {
  const entries = new Map();
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    // Split at the final = so keys containing = can still be addressed verbatim.
    const delimiter = line.lastIndexOf('=');
    const type = delimiter < 0 ? '' : line.slice(0, delimiter).trim();
    const symbol = delimiter < 0 ? '' : line.slice(delimiter + 1).trim();
    if (!type || !symbol) throw new Error(`映射第 ${i + 1} 行应写为“类型=元素”（例如 1=Si）。`);
    if (entries.has(type)) throw new Error(`原子类型 ${type} 不可重复映射。`);
    entries.set(type, normalizeElementSymbol(symbol) ?? symbol);
  }
  return Object.fromEntries(entries);
}

/** A single editor instance owns only DOM scratch values and never persists settings on disk. */
export function mountLammpsSettings(container, {onChange, settings, companion, help} = {}) {
  const doc = container.ownerDocument;
  const el = (tag, text, className) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const field = (label, control) => {
    const wrapper = el('label', '', 'swb-field');
    wrapper.append(el('span', label), control);
    return wrapper;
  };
  const select = (options) => {
    const node = el('select');
    for (const [key, label] of options) {
      const option = el('option', label);
      option.value = key;
      node.append(option);
    }
    return node;
  };
  const root = el('section', '', 'swb-panel swb-lammps-settings');
  root.setAttribute('aria-label', 'LAMMPS 补充信息');
  const form = el('form', '', 'swb-form');
  const fields = el('fieldset');
  const length = select(LENGTH_OPTIONS);
  const custom = Object.assign(el('input'), {type:'number', step:'any'});
  const customField = field('一个原始长度单位等于多少 Å', custom);
  const boundary = el('div', '', 'swb-checks');
  const pbc = AXES.map((axis) => {
    const input = select([['file', '沿用文件'], ['yes', '周期'], ['no', '非周期']]);
    boundary.append(field(`${axis} 方向 PBC`, input));
    return input;
  });
  const mapping = Object.assign(el('textarea'), {rows:4, placeholder:'1=Si\n2=O', spellcheck:false, autocomplete:'off'});
  const fileInfo = el('p', '', 'swb-hint');
  const typeInfo = el('p', '', 'swb-hint');
  const status = el('p', '', 'swb-hint');
  status.setAttribute('role', 'status'); status.hidden = true;
  const apply = Object.assign(el('button', '应用补充信息', 'swb-primary'), {type:'submit'});
  const reset = Object.assign(el('button', '恢复文件设置'), {type:'button'});
  const buttons = el('div', '', 'swb-toolbar');
  buttons.append(apply, reset);
  fields.append(fileInfo, field('原始坐标的长度单位', length), customField, boundary, typeInfo,
    field('类型 → 元素（每行一条；覆盖同类型的文件元素）', mapping), buttons, status);
  form.append(fields);
  const title = el('h3', 'LAMMPS 补充信息');
  // The tool card hides the nested h3, so use its visible summary when embedded.
  const heading = container.closest('.swb-tool-card')?.querySelector(':scope > summary') || title;
  const {tr} = researchUI(doc);
  help?.add(heading, () => tr('在文件缺少元数据时，手动确认单位、周期方向以及原子类型对应的元素。仅作用于此工作台；从原始帧换算，不修改源文件。',
    'Supply missing units, periodic axes and atom type mappings. Conversions use the original frames in this workbench only, without changing the source file.'));
  root.append(title, form);
  container.append(root);
  let frame = null;
  const updateCustom = () => { customField.hidden = custom.disabled = length.value !== 'custom'; };
  const message = (text, error = false) => {
    status.textContent = text; status.hidden = !text; status.classList.toggle('swb-error', error);
  };
  function commit(settings) {
    if (!frame) return false;
    try {
      normalizeSettings(settings);
      // Consumers can reject atomically (e.g. a draft edit cannot be rescaled); no UI reset on failure.
      onChange?.(settings);
      message('已应用到当前工作台。');
      return true;
    } catch (error) { message(String(error?.message ?? error), true); return false; }
  }
  const submit = (event) => {
    event.preventDefault();
    try {
      commit({lengthUnit:length.value, ...(length.value === 'custom' && {angstromPerUnit:custom.valueAsNumber}),
        pbc:pbc.map((input) => input.value === 'file' ? null : input.value === 'yes'), typeMap:readTypeMapping(mapping.value)});
    } catch (error) { message(String(error?.message ?? error), true); }
  };
  const restore = () => {
    if (!commit({lengthUnit:'file', pbc:[...INHERIT_AXES], typeMap:{}})) return;
    length.value = 'file'; custom.value = ''; mapping.value = '';
    pbc.forEach((input) => { input.value = 'file'; });
    updateCustom(); update(frame,true);
  };
  const lengthChanged=()=>{updateCustom();update(frame,true);};
  length.addEventListener('change', lengthChanged);
  form.addEventListener('submit', submit);
  reset.addEventListener('click', restore);
  function setSettings(settings) {
    if (!settings) return;
    if ([...length.options].some(option => option.value === settings.lengthUnit)) length.value = settings.lengthUnit;
    custom.value = Number.isFinite(settings.angstromPerUnit) ? String(settings.angstromPerUnit) : '';
    mapping.value = Object.entries(settings.typeMap || {}).map(([type,element]) => type+'='+element).join('\n');
    pbc.forEach((input,i) => { input.value = settings.pbc?.[i] == null ? 'file' : settings.pbc[i] ? 'yes' : 'no'; });
    updateCustom(); update(frame,true);
  }
  setSettings(settings);
  if (!settings) updateCustom();
  function update(rawFrame,force=false) {
    if (!force && frame === rawFrame && rawFrame) return;
    frame = rawFrame;
    fields.disabled = !frame;
    if (!frame) { fileInfo.textContent = ''; typeInfo.textContent = ''; return; }
    const boundaryInfo = AXES.map((axis, i) => `${axis} ${frame.pbcKnown?.[i] ? (frame.pbc?.[i] ? '周期' : '非周期') : '未知'}`).join(' · ');
    fileInfo.textContent = `文件声明：${frame.sourceUnits ?? (frame.units === 'angstrom' ? 'Å' : '未注明单位')}；PBC：${boundaryInfo}`;
    const types = new Map(), candidateRows = new Map();
    let truncated = false;
    for (const atom of frame.atoms) {
      const key = atomTypeKey(atom);
      if (key === null) continue;
      if (!types.has(key) && types.size === 24) { truncated = true; continue; }
      const element = normalizeElementSymbol(atom.element);
      const knownUnits=length.value==='file' ? frame.sourceUnits ?? companion?.units : length.value;
      if (!element && !candidateRows.has(key)) {
        const candidates = massElementCandidates(atom.mass ?? (Object.hasOwn(companion?.masses ?? {}, key) ? companion.masses[key] : undefined),knownUnits);
        if(candidates.length)candidateRows.set(key,candidates.join('/'));
      }
      if (!types.has(key)) types.set(key, element);
      else if (types.get(key) !== element) types.set(key, null);
    }
    if (companion?.names?.length) fileInfo.textContent += ' | 关联文件：'+companion.names.join(', ')+(companion.conflict ? ' 有冲突，请手动核对。' : companion.units && !frame.sourceUnits ? ' ('+companion.units+')' : '');
    const summary = [...types].map(([type, element]) => `${type}${element ? `（${element}）` : ''}`).join('、');
    const candidates=[...candidateRows].map(([key,value])=>key+'='+value).join(', ');
    typeInfo.textContent = (types.size ? `当前帧类型：${summary}${truncated ? '等' : ''}。` : '当前帧没有可用于映射的原子类型。')+(candidates ? ' | 质量候选（不自动套用）：'+candidates : '');
  }
  update(null);
  return {update,setSettings,dispose() {
    frame = null;
    length.removeEventListener('change', lengthChanged);
    form.removeEventListener('submit', submit);
    reset.removeEventListener('click', restore);
    root.remove();
  }};
}
