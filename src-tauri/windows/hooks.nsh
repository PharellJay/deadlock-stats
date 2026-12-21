; Installer hooks (bundle.windows.nsis.installerHooks in tauri.conf.json).

!define OLD_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Statlock"
!define RUNKEY "Software\Microsoft\Windows\CurrentVersion\Run"

; The app was called Statlock before the rename and installed into its own folder under that name.
; Without this, an update would leave the old copy, its shortcuts and its uninstall entry behind.
; The old uninstaller runs silently, so it keeps the settings and the match cache; it does remove
; the old autostart entry, which is written again under the new name when it was on.
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 HKCU "${OLD_UNINSTKEY}" "UninstallString"
  ReadRegStr $R1 HKCU "${OLD_UNINSTKEY}" "InstallLocation"
  ${If} $R0 != ""
  ${AndIf} $R1 != ""
    ReadRegStr $R2 HKCU "${RUNKEY}" "Statlock"
    ; Both values are stored in quotes; _?= needs the bare folder and makes ExecWait wait.
    StrCpy $R1 $R1 -1 1
    ExecWait '$R0 /S _?=$R1'
    Delete "$R1\uninstall.exe"
    RMDir "$R1"
    ${If} $R2 != ""
      WriteRegStr HKCU "${RUNKEY}" "Deadlock Stats" '"$INSTDIR\${MAINBINARYNAME}.exe" --autostart'
    ${EndIf}
  ${EndIf}
!macroend
