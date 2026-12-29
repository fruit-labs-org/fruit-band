; The Windows setup of Fruit Band: for this user only, so no administrator is asked.
Unicode true
!include MUI2.nsh
!include LogicLib.nsh
Name "Fruit Band"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Fruit Band"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "Fruit Band"
VIAddVersionKey FileDescription "Fruit Band setup"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey LegalCopyright "Fruit Labs, MIT licence"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\Fruit Band"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Fruit Band.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE English
!macro CLOSED
    again:
    ClearErrors
    ${If} ${FileExists} "$INSTDIR\Fruit Band.exe"
        FileOpen $0 "$INSTDIR\Fruit Band.exe" a
        ${If} ${Errors}
            MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "Please close Fruit Band first." /SD IDCANCEL IDRETRY again
            Abort
        ${EndIf}
        FileClose $0
    ${EndIf}
!macroend
Section
    !insertmacro CLOSED
    SetOutPath "$INSTDIR"
    File "${FROM}/windows/Fruit Band.exe"
    File "${FROM}/windows/engine.dll"
    File "${FROM}/windows/SDL3.dll"
    RMDir /r "$INSTDIR\data"
    File /r "${FROM}/data"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    CreateShortcut "$SMPROGRAMS\Fruit Band.lnk" "$INSTDIR\Fruit Band.exe"
    CreateShortcut "$DESKTOP\Fruit Band.lnk" "$INSTDIR\Fruit Band.exe"
    WriteRegStr HKCU "${UN}" DisplayName "Fruit Band"
    WriteRegStr HKCU "${UN}" DisplayVersion "${VERSION}"
    WriteRegStr HKCU "${UN}" Publisher "Fruit Labs"
    WriteRegStr HKCU "${UN}" DisplayIcon "$INSTDIR\Fruit Band.exe"
    WriteRegStr HKCU "${UN}" UninstallString '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${UN}" QuietUninstallString '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${UN}" EstimatedSize 330000
    WriteRegDWORD HKCU "${UN}" NoModify 1
    WriteRegDWORD HKCU "${UN}" NoRepair 1
SectionEnd
; Songs and settings stay.
Section Uninstall
    !insertmacro CLOSED
    Delete "$INSTDIR\Fruit Band.exe"
    Delete "$INSTDIR\engine.dll"
    Delete "$INSTDIR\SDL3.dll"
    RMDir /r "$INSTDIR\data"
    Delete "$INSTDIR\Uninstall.exe"
    RMDir "$INSTDIR"
    Delete "$SMPROGRAMS\Fruit Band.lnk"
    Delete "$DESKTOP\Fruit Band.lnk"
    DeleteRegKey HKCU "${UN}"
SectionEnd
