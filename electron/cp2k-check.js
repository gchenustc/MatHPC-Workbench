const {execFile} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {promisify} = require('node:util');
const exec = promisify(execFile);

const validDirectory = value => typeof value==='string' && /^\/[^\x00-\x1f]*$/.test(value);
const validExecutable = value => validDirectory(value) || typeof value==='string' && /^[A-Za-z0-9][\w.+-]*$/.test(value);
const stageMessages = {
    input:'无法读取本机传给 WSL 的预检输入。',
    directory:'WSL 无法进入指定的 Linux 工作目录。',
    executable:'WSL 找不到可执行的 CP2K 程序。',
    staging:'WSL 无法写入 CP2K 预检的临时输入。'
};
const wslCheck = (probe,readChecks) => [
    'fail() { printf "RDT_WSL_STAGE=%s\\n" "$1"; exit 1; }',
    'ulimit -c 0',
    'export OMP_NUM_THREADS=1',
    'IFS= read -r directory && IFS= read -r cp2k && IFS= read -r data && IFS= read -r count && IFS= read -r checks || fail input',
    'cd -- "$directory" || fail directory',
    'command -v "$cp2k" >/dev/null 2>&1 || fail executable',
    'if [ -n "$data" ]; then export CP2K_DATA_DIR="$data"; fi',
    'i=0; while [ "$i" -lt "$count" ]; do',
    '  IFS= read -r kind && IFS= read -r file || fail input',
    '  status=missing',
    '  if [ -f "$file" ] && [ -r "$file" ]; then status=ok;',
    '  elif [ "$kind" = data ] && [ "$file" = "${file#/}" ] && [ ! -e "$file" ]; then',
    '    if [ -z "${CP2K_DATA_DIR+x}" ]; then status=unknown;',
    '    elif [ -n "$CP2K_DATA_DIR" ] && [ -f "$CP2K_DATA_DIR/$file" ] && [ -r "$CP2K_DATA_DIR/$file" ]; then status=ok; fi;',
    '  fi',
    '  printf "RDT_DEP_%s=%s\\n" "$i" "$status"; i=$((i+1));',
    'done',
    ...(probe ? [probe,readChecks] : []),
    'umask 077',
    'staging=$(mktemp -d "${TMPDIR:-/tmp}/rdt-cp2k-check-XXXXXXXX") || fail staging',
    'trap \'rm -f -- "$staging/input.inp"; rmdir -- "$staging"\' EXIT',
    'trap \'exit 130\' INT',
    'trap \'exit 143\' TERM',
    'cat > "$staging/input.inp" || fail staging',
    '"$cp2k" --version 2>&1 | head -n 10',
    '"$cp2k" --check -i "$staging/input.inp" 2>&1',
    'printf "\\nRDT_CP2K_EXIT=%s\\n" "$?"'
].join('\n');

const readLibraryChecks = [
    'j=0; while [ "$j" -lt "$checks" ]; do',
    '  IFS= read -r type && IFS= read -r symbol && IFS= read -r name && IFS= read -r paths || fail input',
    '  set --; k=0',
    '  while [ "$k" -lt "$paths" ]; do IFS= read -r file || fail input; set -- "$@" "$file"; k=$((k+1)); done',
    '  rdt_probe_library "$j" "$type" "$symbol" "$name" "$@"',
    '  j=$((j+1))',
    'done'
].join('\n');

function libraryInput(checks) {
    if (!Array.isArray(checks) || checks.length>96) throw Error('无效的 KIND 库检查请求');
    const rows=[];
    for (const item of checks) {
        if (!['basis','potential'].includes(item?.type) || !/^[A-Z][a-z]?$/.test(item.element) ||
            !/^[A-Za-z0-9][A-Za-z0-9_.+*(),\/-]{0,119}$/.test(item.name) ||
            !Array.isArray(item.files) || !item.files.length || item.files.length>12 ||
            item.files.some(value=>typeof value!=='string' || !value || value.length>1024 || /[\x00-\x1f\x7f]/.test(value)))
            throw Error('无效的 KIND 库检查请求');
        rows.push(item.type,item.element,item.name,item.files.length,...item.files);
    }
    if (rows.join('\n').length>24_000) throw Error('KIND 库检查超出单次范围，请分别预检子项目。');
    return rows;
}

function readLibraryProbe() {
    const asset=path.join('web','structure','cp2k-library-probe.sh');
    const packaged=path.join(__dirname,'..','runtime',asset);
    return fs.readFileSync(fs.existsSync(packaged) ? packaged : path.join(__dirname,'..',asset),'utf8').replace(/\r\n/g,'\n');
}

function processText(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) return '';
    // Localized launcher errors need not start with ASCII or have a BOM.
    // wsl.exe terminates them with a UTF-16LE line ending. Linux writes UTF-8.
    const utf16 = (buffer[0]===0xff && buffer[1]===0xfe)
        || (buffer.length>=6 && buffer[1]===0 && buffer[3]===0 && buffer[5]===0)
        || (buffer.length%2===0 && buffer.at(-1)===0 && [10,13].includes(buffer.at(-2)));
    return buffer.toString(utf16 ? 'utf16le' : 'utf8').replace(/^\ufeff/,'').replaceAll('\0','');
}

async function inputLabInWsl(payload) {
    if (!['profile','preflight','compare','trial'].includes(payload.labTask)) throw Error('Unknown CP2K operation');
    const asset=path.join('web','structure','cp2k-lab-runner.mjs');
    const bundled=path.join(__dirname,'..','runtime',asset);
    const program=fs.readFileSync(fs.existsSync(bundled)?bundled:path.join(__dirname,'..',asset),'utf8')
        .replace(/\r\n/g,'\n').match(/^# WB_CP2K_START\n([\s\S]*?)^# WB_CP2K_END$/m)?.[1];
    if (!program) throw Error('CP2K helper unavailable');
    const body=JSON.stringify(payload);
    if (Buffer.byteLength(body)>6*1024*1024) throw Error('CP2K request exceeds 6 MiB');
    return fixedWslPython(program,body,payload.labTask==='trial'?215000:55000,'CP2K');
}

async function enginePreflightInWsl(payload) {
    if (!['vasp','lammps'].includes(payload?.engine)) throw Error('Invalid engine');
    const asset=path.join('web','structure','engine-preflight-runner.mjs');
    const bundled=path.join(__dirname,'..','runtime',asset);
    const program=fs.readFileSync(fs.existsSync(bundled)?bundled:path.join(__dirname,'..',asset),'utf8')
        .replace(/\r\n/g,'\n').match(/^# WB_ENGINE_START\n([\s\S]*?)^# WB_ENGINE_END$/m)?.[1];
    if (!program) throw Error('Missing engine helper');
    const body=JSON.stringify(payload);
    if (Buffer.byteLength(body)>6*1024*1024) return {state:'large'};
    return fixedWslPython(program,body,50000,'WSL');
}

async function fixedWslPython(program,body,timeout,engine) {
    const request=exec(path.join(process.env.SystemRoot || 'C:\\Windows','System32','wsl.exe'),
        ['--exec','/usr/bin/python3','-I','-c',program],
        {encoding:'buffer',timeout,windowsHide:true,maxBuffer:4*1024*1024});
    request.child.stdin?.on('error',()=>{});
    request.child.stdin?.end(body,'utf8');
    try {
        const {stdout}=await request;
        return JSON.parse(processText(stdout));
    } catch (e) {
        if (e.killed) throw Error(engine+' helper timed out');
        if (e.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw Error(engine+' result exceeds transfer limit');
        // Launcher errors may use stdout alone. Never expose an invalid JSON payload.
        const diagnostic=processText(e.stderr).trim() || (e.code ? processText(e.stdout).trim() : '');
        throw Error(diagnostic.slice(-500) || 'WSL or Python 3 unavailable');
    }
}
async function checkCp2kInWsl(payload) {
    if (payload?.labTask) return inputLabInWsl(payload);
    const {text,directory,executable,dataDirectory,dependencies,libraryChecks=[]}=payload ?? {};
    if (typeof text!=='string' || !text || text.includes('\0') || Buffer.byteLength(text)>12*1024*1024 ||
        !validDirectory(directory) || !validExecutable(executable) || (dataDirectory && !validDirectory(dataDirectory)) ||
        !Array.isArray(dependencies) || dependencies.length>100 ||
        dependencies.some(row=>typeof row?.value!=='string' || !row.value || row.value.length>1024 || /[\x00-\x1f]/.test(row.value)))
        throw Error('请输入 Linux 工作目录、CP2K 程序和有效的输入文件。');
    // Keep paths and input off the Windows command line. The fixed shell script reads
    // literal lines first, then copies the rest of stdin into its Linux scratch file.
    const checks=libraryInput(libraryChecks);
    const input=[directory,executable,dataDirectory || '',dependencies.length,libraryChecks.length,
        ...dependencies.flatMap(row=>[row.data ? 'data' : 'file',row.value]),...checks,text].join('\n');
    const request=exec(path.join(process.env.SystemRoot || 'C:\\Windows','System32','wsl.exe'),
        ['--exec','/bin/sh','-c',wslCheck(checks.length ? readLibraryProbe() : '',readLibraryChecks)],
        {encoding:'buffer',timeout:45000,windowsHide:true,maxBuffer:2*1024*1024});
    // An early Linux error can close stdin before a large input is written.
    // Keep the stage reported by the process rather than surfacing a pipe error.
    request.child.stdin?.on('error',()=>{});
    request.child.stdin?.end(input,'utf8');
    try {
        const {stdout}=await request;
        return {text:processText(stdout)};
    } catch(error) {
        const stage=/^RDT_WSL_STAGE=(input|directory|executable|staging)$/m.exec(processText(error.stdout))?.[1];
        if (stage) throw Error(stageMessages[stage]);
        if (error.code==='ENOENT') throw Error('Windows 找不到 WSL 启动程序。');
        if (error.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw Error('WSL 的 CP2K 预检输出超过上限。');
        if (error.killed) throw Error('WSL 的 CP2K 预检超时。');
        throw Error(processText(error.stderr).trim() || processText(error.stdout).trim() || error.message || 'WSL 检查失败。');
    }
}

module.exports={checkCp2kInWsl,enginePreflightInWsl,processText};
