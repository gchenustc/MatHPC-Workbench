# 三引擎输入 ZIP：Windows Electron 验收

只在隔离的三引擎校验工作树里执行。使用 Windows、Node 22+、现有 Electron 运行时和本机 JDK 11+（设置 JAVA_HOME）。不连接服务器，不启动安装版，不操作已有配置、POTCAR 或研究目录。

## 准备全新临时包

以下 PowerShell 在仓库根目录执行。ELRUN 使用现有 Electron 运行时，不需要下载或安装。先把 TEMP 指向本轮独立临时根。脚本只用两个新目录；不要把 RDT_PACKAGE_OUT 指向原来的输出或安装目录，也不要为测试复制用户数据。

~~~powershell
$stamp = ([guid]::NewGuid().ToString('N')).Substring(0, 6)
$version = (Get-Content .\VERSION -Raw).Trim().Replace('.', '')
$build = Join-Path (Get-Location) "build-desktop-qa-$version-$stamp"
$qaRoot = Join-Path $env:TEMP "mathpc-qa-$stamp"
$qaBuild = Join-Path $qaRoot "build-desktop-qa-$version"
if ((Test-Path $build) -or (Test-Path $qaRoot)) { throw "Choose a fresh QA directory" }
$previousOut = $env:RDT_PACKAGE_OUT
$previousData = $env:RDT_DATA
try {
    $env:RDT_DATA = $null
    $env:RDT_PACKAGE_OUT = $build
    node .\tools\build_desktop.js
    if ($LASTEXITCODE -ne 0) { throw "QA build failed" }
} finally {
    $env:RDT_PACKAGE_OUT = $previousOut
    $env:RDT_DATA = $previousData
}
New-Item -ItemType Directory $qaRoot -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $build -Destination $qaBuild -Recurse -ErrorAction Stop
node .\tools\test_desktop_input_zip.cjs --package $qaBuild --manual
~~~

如果临时构建已有经独立核对的本地或发布提交标记，在最后一条命令后附上 --local-commit SHA 或 --release-commit SHA；不要从被测包自行取值。验收脚本会再复制到第二个临时目录，拒绝带用户数据、重定向路径和与源码不一致的包。

## 模式 A：真实 Windows 保存对话框（--manual）

只在操作者可见并能使用 Windows 对话框时选此模式。它是验收真实系统对话框的唯一路径。

1. 只看标题含 **Isolated input ZIP QA** 的验收窗口。脚本注入固定四位点 Si/O 合成结构，再走工作台「导出 → 计算输入」的真实按钮，不需要打开或编辑其他文件。
2. 依控制台的 1/6 到 6/6 提示操作。顺序是 **LAMMPS、VASP、CP2K**；每项第一次选「取消」，第二次保留默认目录和文件名并「保存」。每次最多等待约 42 秒。不要浏览或选择其他路径；如果选错，脚本拒绝写入并结束。
3. 成功标准是最终三个 **PASS** 和最后的隔离后端退出说明。一个引擎的取消不能写任何文件，只允许其成功保存到刚打印的 output 临时目录。测试检查 ZIP 文件名、中央目录、CRC、安全平面路径、各引擎独立结构文件、VASP 仅 POTCAR.spec（Si/O 清单）、VASP 文件分组映射，以及原工作台位点顺序和未保存状态。临时输出和报告保留供复验。
4. 若失败，保留脚本记录的临时目录和阶段；不要对原安装版重跑或强制关闭未知进程。

### 中文路径与同名文件（--manual-extended）

在相同的隔离包上使用 --manual-extended 可执行每引擎四步：取消、保存到默认的中文目录、选同名文件后在 Windows 确认框选「否」再取消保存、选同名文件后在 Windows 确认框选「是」。最后一步只是 Windows 选择结果；工作台的计算输入 ZIP 仍拒绝覆盖，并验证原 ZIP 字节没有变化。保留每步的原生日志，不要选择其他目录或文件名。

若没有可操作的隔离 Windows 桌面，可用 --unattended-extended 验证 12 次真实 IPC 和原文件保护，但不能记录为 Windows 系统确认框通过。

## 模式 B：无人值守 Electron 回归（--unattended）

若验收环境看不到系统对话框，将准备步骤最后一条命令的 --manual 改为 --unattended。仍走真实工作台、Electron IPC 和写盘流程，测试只代替系统对话框返回已取消或指定的隔离输出路径。仍核对对话框标题、ZIP 筛选器、默认路径、取消无写入、三份 ZIP 的文件名及内容、未保存状态和后端退出。每份 ZIP 另输出 SHA-256。

分别记录两种模式的结果。无人值守通过不能标作真实系统对话框通过；只有 --manual 完成六次，或 --manual-extended 完成十二次真实系统操作，才可按所跑模式记录相应项目通过。未完成时记录未验收和停在哪一步。

任何平台可先运行 node tools/test_desktop_input_zip.cjs --self-test 和 node tools/desktop-qa-isolation.cjs --self-test。它们不启动 Electron，不能替代上述任何一条 Windows Electron 验收路径。
