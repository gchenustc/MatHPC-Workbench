# MatHPC Workbench 第 2–6 项离线验收

在仓库根目录用 PowerShell 运行，要求 Node.js 22+。不需要账号、密钥或超算连接。测试不会打包、安装或替换现有程序。

## 检查范围

```powershell
# 只跑 Node 单测，适用于开发时快速检查。
node tools/test_upgrade_acceptance.js

# 加上界面回归。浏览器路径可改成已安装的 Chromium。
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node tools/test_upgrade_acceptance.js --browser "$edge"

# 发布前：再核对已独立构建的目录。将示例换成实际目录，勿指向当前在用的安装目录。
node tools/test_upgrade_acceptance.js --browser "$edge" --package '.\build-desktop-preview'
```

未传入对应参数时会标出 **NOT RUN**。不能把只有单测的成功当成界面或发布包通过。
任一必需套件缺失、用例跳过、界面流程没有自己的完成标志或包核对失败，命令均应以非零状态退出。

浏览器验收依次检查升级组合、已有 LAMMPS 导入与键来源、多算例与作业进度、批量计算、算例时间线。每次使用独立临时配置、回环地址和模拟文件。包核对调用 `tools/test_package.js`，检查可执行文件、启动路径、版本、资源与源码一致性以及私有数据目录等；不等于安装验证、真机 SSH 验证或实际提交作业。

## 组合流程断言

| 功能 | 模拟输入 | 必须观察到的结果 |
|---|---|---|
| 2 作业诊断 | Slurm 排队、运行中首次读取 OUTCAR | 排队不扫描目录；运行状态与日志观察分开，显示原路径和末步，不凭单个样本断言正在推进 |
| 3 续算预演 | 日志记录到第 4 步，缺少检查点 | 末步保留；核实步、重算区间保持未知，不能确认或生成脚本 |
| 4 算例可比性 | 两个缺少关键计算条件的相似输出 | 可查看、可导出 DAT，但组合绘图被阻止，并说明原因 |
| 5 轨迹拼接 | 两份相同单位的轨迹，步号 0、10 和 10、20，重复帧相同 | 预览前禁止下载；预览后新文件只含 0、10、20 三帧 |
| 6 科研交接 | 先读取时间线，再打开默认交接预览并保存 | 参数和数据表默认不勾选；压缩包包含报告、清单和摘要，不含样本路径或原始表 |

组合流程还会比较操作前后的临时源文件快照、核查模拟请求的只读范围，以及检查浏览器异常和残留工作线程。若只需重现这条流程，在单独的 PowerShell 窗口中运行：

```powershell
$env:RDT_PHASE3_ONLY = '1'
$env:RDT_UPGRADES_ONLY = '1'
node tools/test_structure_live.js 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
```
