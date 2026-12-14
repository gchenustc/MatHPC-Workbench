; MatHPC Workbench, per-user Windows x64 installer. Generated includes are
; limited to the verified release tree and the pinned, unmodified Temurin JRE.
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 16
SetDatablockOptimize on
CRCCheck force
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "StrFunc.nsh"
!include "x64.nsh"
!include "payload.nsh"
${StrStr}
!define PRODUCT "MatHPC Workbench"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MatHPCWorkbench"
!define SID "c49f8413-8b23-4d79-91c5-d0e0cfc70da9"
!define STAMP "$INSTDIR\.mathpc-install.ini"
!define RT "$INSTDIR\resources\app\runtime"
!define EXE "$INSTDIR\MatHPC-Workbench.exe"
!define MENU "$SMPROGRAMS\${PRODUCT}"
!define DESKTOP_LINK "$DESKTOP\MatHPC Workbench (Installed).lnk"
Name "${PRODUCT} ${APP_VERSION}"
OutFile "MatHPC-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\${PRODUCT}"
ShowInstDetails nevershow
ShowUninstDetails nevershow
BrandingText "${PRODUCT}  ·  Windows x64"
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileDescription" "${PRODUCT} Setup"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "LegalCopyright" "MatHPC Workbench contributors"

!define MUI_ICON "${APP_ICON}"
!define MUI_UNICON "${APP_ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "$(AboutSetup)"
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckFolder
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(ChooseFolder)"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "${EXE}"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(DesktopLink)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION MakeDesktopLink
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "$(KeepData)"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"

LangString AboutSetup ${LANG_ENGLISH} "Install MatHPC Workbench for your Windows account. Setup includes its own Java 21 runtime and leaves your system Java unchanged.$\r$\n$\r$\nSave edits, finish transfers and fully quit the workbench from the tray before upgrading. Your existing portable copy and its connection data stay separate."
LangString AboutSetup ${LANG_SIMPCHINESE} "仅为当前 Windows 用户安装 MatHPC Workbench。安装版自带独立的 Java 21 运行时，系统 Java 和环境变量保持不变。$\r$\n$\r$\n升级前请保存编辑、等传输结束，再从托盘选择「完全退出」。便携版目录和连接数据单独保留。"
LangString ChooseFolder ${LANG_ENGLISH} "Use an empty local folder. An upgrade must use the current installation folder. Never select a portable copy. The Start menu shortcut is created for this Windows account."
LangString ChooseFolder ${LANG_SIMPCHINESE} "首次安装请选择空的本机目录。升级请沿用当前安装目录。不要选择便携版目录。安装后可在当前用户的开始菜单中启动。"
LangString BadPath ${LANG_ENGLISH} "Choose an empty, writable local folder with a short path and no semicolons or links. For upgrades, select the registered MatHPC Workbench folder. Portable copies are protected."
LangString BadPath ${LANG_SIMPCHINESE} "请选择路径较短、可写的本机空目录，避开分号或链接。升级请使用原安装目录。安装程序会保护已有的便携版。"
LangString Running ${LANG_ENGLISH} "Some program files are in use. Save your work, finish transfers and fully quit MatHPC Workbench from the tray, then retry."
LangString Running ${LANG_SIMPCHINESE} "程序文件正在使用。请保存工作、等待传输完成，从托盘选择「完全退出」后重试。"
LangString DesktopLink ${LANG_ENGLISH} "Create a desktop shortcut for the installed copy"
LangString DesktopLink ${LANG_SIMPCHINESE} "为安装版创建桌面快捷方式"
LangString KeepData ${LANG_ENGLISH} "Remove the installed program and its private Java runtime? Connections and runtime data under resources\app\runtime\data will be kept. No remote files will be changed."
LangString KeepData ${LANG_SIMPCHINESE} "移除安装的程序及其独立 Java 运行时？resources\app\runtime\data 中的连接和运行数据会保留。不会更改远程文件。"
LangString Need64 ${LANG_ENGLISH} "This package requires 64-bit Windows."
LangString Need64 ${LANG_SIMPCHINESE} "此安装包需要 64 位 Windows。"

; Never install through links and never follow them during removal.
!macro CheckLink target
    System::Call 'kernel32::GetFileAttributesW(w "${target}") i .r6'
    ${If} $6 != -1
        IntOp $6 $6 & 0x400
        ${If} $6 <> 0
            Goto badPath
        ${EndIf}
    ${EndIf}
!macroend

!macro CheckIdle target
    ${If} ${FileExists} "${target}"
        System::Call 'kernel32::CreateFileW(w "${target}", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p .r6'
        ${If} $6 == -1
            MessageBox MB_OK|MB_ICONSTOP "$(Running)" /SD IDOK
            SetErrorLevel 21
            Abort
        ${EndIf}
        System::Call 'kernel32::CloseHandle(p r6)'
    ${EndIf}
!macroend

!macro InspectFolder prefix
    StrCpy $7 "$INSTDIR"
    ${Do}
        !insertmacro CheckLink "$7"
        StrCpy $8 "$7"
    !if "${prefix}" == "un."
        ${un.GetParent} "$8" $7
    !else
        ${GetParent} "$8" $7
    !endif
    ${LoopUntil} $7 == ""
    !insertmacro CheckDestinations
    !insertmacro CheckIdle "${EXE}"
    !insertmacro CheckIdle "${RT}\jre\bin\java.exe"
    !insertmacro CheckIdle "${RT}\jre\bin\server\jvm.dll"
!macroend

!macro RejectFolder
    MessageBox MB_ICONSTOP|MB_OK "$(BadPath)" /SD IDOK
    SetErrorLevel 20
    Abort
!macroend

Function .onInit
    SetShellVarContext current
    ${IfNot} ${RunningX64}
        MessageBox MB_OK|MB_ICONSTOP "$(Need64)" /SD IDOK
        SetErrorLevel 22
        Abort
    ${EndIf}
    SetRegView 64
    ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
    ; Respect the silent /D target. An existing installation cannot be moved
    ; or overwritten via /D by this installer.
    ${If} $0 != ""
    ${AndIf} $INSTDIR == "$LOCALAPPDATA\Programs\${PRODUCT}"
        StrCpy $INSTDIR "$0"
    ${EndIf}
    IfSilent silent
    !insertmacro MUI_LANGDLL_DISPLAY
    silent:
FunctionEnd

Function CheckFolder
    StrLen $0 "$INSTDIR"
    ${If} $0 > ${MAX_FOLDER}
    ${OrIf} $0 < 4
        Goto badPath
    ${EndIf}
    StrCpy $0 "$INSTDIR" 2 1
    StrCmp "$0" ":\" +2
    Goto badPath
    ${StrStr} $0 "$INSTDIR" ";"
    StrCmp "$0" "" +2
    Goto badPath
    ; The NSIS long-name instruction needs an existing folder. Win32 also
    ; normalizes the path for first installs where directories do not yet exist.
    StrCpy $1 "$INSTDIR"
    System::Call 'kernel32::GetFullPathNameW(w r1, i ${NSIS_MAX_STRLEN}, w .r0, p 0) i .r2'
    ${If} $2 == 0
        Goto badPath
    ${EndIf}
    StrCmp "$0" "$INSTDIR" +2
    Goto badPath
    !insertmacro InspectFolder ""
    ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
    ${If} $0 != ""
        StrCmp "$0" "$INSTDIR" +2
        Goto badPath
        ReadINIStr $1 "${STAMP}" "Setup" "Owner"
        StrCmp "$1" "${SID}" good badPath
    ${EndIf}
    ; A previous uninstall may have deliberately left connection data here.
    ReadINIStr $0 "${STAMP}" "Setup" "Owner"
    ReadINIStr $1 "${STAMP}" "Setup" "State"
    ${If} $0 == "${SID}"
    ${AndIf} $1 == "DataOnly"
        IfFileExists "${EXE}" badPath good
    ${EndIf}
    FindFirst $0 $1 "$INSTDIR\*"
    ${DoWhile} $1 != ""
        ${If} $1 != "."
        ${AndIf} $1 != ".."
            FindClose $0
            Goto badPath
        ${EndIf}
        FindNext $0 $1
    ${Loop}
    FindClose $0
    good:
    ClearErrors
    SetErrorLevel 0
    Return
    badPath:
    !insertmacro RejectFolder
FunctionEnd

Function MakeDesktopLink
    IfFileExists "${DESKTOP_LINK}" done
    SetOutPath "$INSTDIR"
    ClearErrors
    CreateShortCut "${DESKTOP_LINK}" "${EXE}" "" "${RT}\web\interface\mathpc.ico"
    IfErrors done
    WriteINIStr "${STAMP}" "Links" "Desktop" "1"
    done:
FunctionEnd

Section "MatHPC Workbench"
    Call CheckFolder
    SetOverwrite on
    SetOutPath "$INSTDIR"
    ClearErrors
    WriteINIStr "${STAMP}" "Setup" "Owner" "${SID}"
    WriteINIStr "${STAMP}" "Setup" "State" "DataOnly"
    IfErrors failed
    !insertmacro InstallFiles
    CreateDirectory "${RT}\data"
    SetOutPath "$INSTDIR"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    WriteRegStr HKCU "${KEY}" "DisplayName" "${PRODUCT}"
    WriteRegStr HKCU "${KEY}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKCU "${KEY}" "DisplayIcon" "${RT}\web\interface\mathpc.ico"
    WriteRegStr HKCU "${KEY}" "Publisher" "MatHPC Workbench contributors"
    WriteRegStr HKCU "${KEY}" "URLInfoAbout" "https://github.com/gchenustc/MatHPC-Workbench"
    WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE_KIB}
    WriteRegDWORD HKCU "${KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
    WriteRegDWORD HKCU "${KEY}" "Language" $LANGUAGE
    WriteINIStr "${STAMP}" "Setup" "State" "Installed"
    WriteINIStr "${STAMP}" "Setup" "Version" "${APP_VERSION}"
    IfErrors failed
    CreateDirectory "${MENU}"
    IfFileExists "${MENU}\${PRODUCT}.lnk" done
    ClearErrors
    CreateShortCut "${MENU}\${PRODUCT}.lnk" "${EXE}" "" "${RT}\web\interface\mathpc.ico"
    IfErrors done
    WriteINIStr "${STAMP}" "Links" "StartMenu" "1"
    Goto done
    failed:
    SetErrorLevel 23
    Abort
    done:
SectionEnd

Function un.onInit
    SetShellVarContext current
    SetRegView 64
    ReadRegDWORD $0 HKCU "${KEY}" "Language"
    ${If} $0 != 0
        StrCpy $LANGUAGE "$0"
    ${EndIf}
FunctionEnd

Section "Uninstall"
    ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
    StrCmp "$0" "$INSTDIR" +2
    Goto badPath
    ReadINIStr $0 "${STAMP}" "Setup" "Owner"
    StrCmp "$0" "${SID}" +2
    Goto badPath
    ReadINIStr $0 "${STAMP}" "Setup" "Version"
    StrCmp "$0" "${APP_VERSION}" +2
    Goto badPath
    !insertmacro InspectFolder "un."
    SetOutPath "$TEMP"
    ReadINIStr $0 "${STAMP}" "Links" "StartMenu"
    ${If} $0 == "1"
        Delete "${MENU}\${PRODUCT}.lnk"
        RMDir "${MENU}"
    ${EndIf}
    ReadINIStr $0 "${STAMP}" "Links" "Desktop"
    ${If} $0 == "1"
        Delete "${DESKTOP_LINK}"
    ${EndIf}
    !insertmacro RemoveFiles
    DeleteRegKey HKCU "${KEY}"
    Delete "$INSTDIR\Uninstall.exe"
    IfFileExists "${RT}\data\*.*" keep
    Delete "${STAMP}"
    RMDir "$INSTDIR"
    Goto done
    keep:
    DeleteINISec "${STAMP}" "Links"
    WriteINIStr "${STAMP}" "Setup" "State" "DataOnly"
    Goto done
    badPath:
    !insertmacro RejectFolder
    done:
SectionEnd
