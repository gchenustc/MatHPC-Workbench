const {execFile} = require('node:child_process');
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
const wslCheck = [
    'fail() { printf "RDT_WSL_STAGE=%s\\n" "$1"; exit 1; }',
    'ulimit -c 0',
    'export OMP_NUM_THREADS=1',
    'IFS= read -r directory && IFS= read -r cp2k && IFS= read -r data && IFS= read -r count || fail input',
    'cd -- "$directory" || fail directory',
    'command -v "$cp2k" >/dev/null 2>&1 || fail executable',
    'if [ -n "$data" ]; then export CP2K_DATA_DIR="$data"; fi',
    'i=0; while [ "$i" -lt "$count" ]; do',
    '  IFS= read -r kind && IFS= read -r file || fail input',
    '  status=missing',
    '  if [ -f "$file" ] && [ -r "$file" ]; then status=ok;',
    '  elif [ "$kind" = data ] && [ "$file" = "${file#/}" ]; then',
    '    if [ -z "$CP2K_DATA_DIR" ]; then status=unknown;',
    '    elif [ -f "$CP2K_DATA_DIR/$file" ] && [ -r "$CP2K_DATA_DIR/$file" ]; then status=ok; fi;',
    '  fi',
    '  printf "RDT_DEP_%s=%s\\n" "$i" "$status"; i=$((i+1));',
    'done',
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

function processText(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) return '';
    // WSL launcher errors can be UTF-16LE, while Linux tools write UTF-8.
    const utf16 = (buffer[0]===0xff && buffer[1]===0xfe)
        || (buffer.length>=6 && buffer[1]===0 && buffer[3]===0 && buffer[5]===0);
    return buffer.toString(utf16 ? 'utf16le' : 'utf8').replace(/^\ufeff/,'').replaceAll('\0','');
}

async function checkCp2kInWsl(payload) {
    const {text,directory,executable,dataDirectory,dependencies}=payload ?? {};
    if (typeof text!=='string' || !text || text.includes('\0') || Buffer.byteLength(text)>12*1024*1024 ||
        !validDirectory(directory) || !validExecutable(executable) || (dataDirectory && !validDirectory(dataDirectory)) ||
        !Array.isArray(dependencies) || dependencies.length>100 ||
        dependencies.some(row=>typeof row?.value!=='string' || !row.value || row.value.length>1024 || /[\x00-\x1f]/.test(row.value)))
        throw Error('请输入 Linux 工作目录、CP2K 程序和有效的输入文件。');
    // Keep paths and input off the Windows command line. The fixed shell script reads
    // literal lines first, then copies the rest of stdin into its Linux scratch file.
    const input=[directory,executable,dataDirectory || '',dependencies.length,
        ...dependencies.flatMap(row=>[row.data ? 'data' : 'file',row.value]),text].join('\n');
    const request=exec(path.join(process.env.SystemRoot || 'C:\\Windows','System32','wsl.exe'),
        ['--exec','/bin/sh','-c',wslCheck],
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

module.exports={checkCp2kInWsl};
