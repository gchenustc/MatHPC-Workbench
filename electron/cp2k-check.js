const {execFile} = require('node:child_process');
const {mkdtemp,writeFile,unlink,rmdir} = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {promisify} = require('node:util');
const exec = promisify(execFile);

const validDirectory = value => typeof value==='string' && /^\/[^\x00-\x1f]*$/.test(value);
const validExecutable = value => validDirectory(value) || typeof value==='string' && /^[A-Za-z0-9][\w.+-]*$/.test(value);
const wslCheck = [
    'ulimit -c 0',
    'export OMP_NUM_THREADS=1',
    'input=$(wslpath -a "$1") || exit 1',
    'cd -- "$2" || exit 1',
    'cp2k=$3; data=$4; shift 4',
    'if [ -n "$data" ]; then export CP2K_DATA_DIR="$data"; fi',
    '"$cp2k" --version 2>&1 | head -n 10',
    '"$cp2k" --check -i "$input" 2>&1',
    'printf "\\nRDT_CP2K_EXIT=%s\\n" "$?"',
    'i=0; while [ "$#" -gt 0 ]; do',
    '  kind=$1; file=$2; shift 2; status=missing',
    '  if [ -f "$file" ] && [ -r "$file" ]; then status=ok;',
    '  elif [ "$kind" = data ] && [ "$file" = "${file#/}" ]; then',
    '    if [ -z "$CP2K_DATA_DIR" ]; then status=unknown;',
    '    elif [ -f "$CP2K_DATA_DIR/$file" ] && [ -r "$CP2K_DATA_DIR/$file" ]; then status=ok; fi;',
    '  fi',
    '  printf "RDT_DEP_%s=%s\\n" "$i" "$status"; i=$((i+1));',
    'done'
].join('\n');

async function checkCp2kInWsl(payload) {
    const {text,directory,executable,dataDirectory,dependencies}=payload ?? {};
    if (typeof text!=='string' || !text || text.includes('\0') || Buffer.byteLength(text)>12*1024*1024 ||
        !validDirectory(directory) || !validExecutable(executable) || (dataDirectory && !validDirectory(dataDirectory)) ||
        !Array.isArray(dependencies) || dependencies.length>100 ||
        dependencies.some(row=>typeof row?.value!=='string' || !row.value || row.value.length>1024 || /[\x00-\x1f]/.test(row.value)))
        throw Error('请输入 Linux 工作目录、CP2K 程序和有效的输入文件。');
    const staging=await mkdtemp(path.join(os.tmpdir(),'rdt-cp2k-check-'));
    const input=path.join(staging,'input.inp');
    try {
        await writeFile(input,text,{flag:'wx'});
        const {stdout,stderr}=await exec(path.join(process.env.SystemRoot || 'C:\\Windows','System32','wsl.exe'),
            ['--exec','/bin/sh','-c',wslCheck,'rdt-cp2k',input,directory,executable,dataDirectory || '',
                ...dependencies.flatMap(row=>[row.data ? 'data' : 'file',row.value])],
            {timeout:45000,windowsHide:true,maxBuffer:2*1024*1024});
        return {text:stdout || stderr};
    } catch(error) {
        throw Error(String(error.stderr || error.stdout || error.message).replaceAll('\0','').trim() || 'WSL 检查失败。');
    } finally {
        await unlink(input).catch(()=>{});
        await rmdir(staging).catch(()=>{});
    }
}

module.exports={checkCp2kInWsl};
