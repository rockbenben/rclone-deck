; Adapt desktop-app-standard's nsis-busy.nsh to allow a short, bounded wait
; only for the updater's own executable to finish exiting. Never truncate files.
!include "LogicLib.nsh"
!macro RequireIdleFile RelativePath Retries
  ${If} ${FileExists} "$INSTDIR\${RelativePath}"
    Push $0
    Push $1
    StrCpy $1 ${Retries}
    ${Do}
      System::Call 'kernel32::CreateFileW(w "$INSTDIR\${RelativePath}", i 0x40010000, i 0, p 0, i 3, i 0, p 0) p.r0'
      ${If} $0 != -1
        System::Call 'kernel32::CloseHandle(p r0)'
        ${ExitDo}
      ${EndIf}
      ${If} $1 = 0
        Pop $1
        Pop $0
        DetailPrint "Cannot replace or remove $INSTDIR\${RelativePath}"
        IfSilent +2
        MessageBox MB_OK|MB_ICONEXCLAMATION "Close all Rclone Deck instances and any programs using $INSTDIR\${RelativePath}, then retry."
        SetErrorLevel 1
        Abort
      ${EndIf}
      IntOp $1 $1 - 1
      Sleep 250
    ${Loop}
    Pop $1
    Pop $0
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  ; The Tauri updater launches NSIS immediately before exiting its own process.
  ; Give that process up to five seconds; another still-running instance must
  ; never fall through to the generated installer's forced-close attempt.
  ${If} $UpdateMode = 1
    !insertmacro RequireIdleFile "${MAINBINARYNAME}.exe" 20
  ${Else}
    !insertmacro RequireIdleFile "${MAINBINARYNAME}.exe" 0
  ${EndIf}
  !insertmacro RequireIdleFile "rclone-deck-taskbar.ico" 0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro RequireIdleFile "${MAINBINARYNAME}.exe" 0
  !insertmacro RequireIdleFile "rclone-deck-taskbar.ico" 0
!macroend

; Use a fresh Explorer identity without changing the bundle/install identity.
!macro UseDeckShellId
  !define DECK_INSTALL_BUNDLE_ID "${BUNDLEID}"
  !undef BUNDLEID
  !define BUNDLEID "${DECK_INSTALL_BUNDLE_ID}.Desktop"
!macroend

!macro RestoreDeckBundleId
  !undef BUNDLEID
  !define BUNDLEID "${DECK_INSTALL_BUNDLE_ID}"
  !undef DECK_INSTALL_BUNDLE_ID
!macroend

!macro SetDeckShortcutIcon path
  ${If} ${FileExists} "${path}"
    !insertmacro IsShortcutTarget "${path}" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      CreateShortcut "${path}" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\rclone-deck-taskbar.ico" 0
      !insertmacro UseDeckShellId
      !insertmacro SetLnkAppUserModelId "${path}"
      !insertmacro RestoreDeckBundleId
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode != 1
    !insertmacro UseDeckShellId
    !insertmacro DeleteAppUserModelId
    !insertmacro RestoreDeckBundleId
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $0
  !if "${STARTMENUFOLDER}" != ""
    !insertmacro SetDeckShortcutIcon "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
  !else
    !insertmacro SetDeckShortcutIcon "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  !endif
  !insertmacro SetDeckShortcutIcon "$DESKTOP\${PRODUCTNAME}.lnk"
  Pop $0
!macroend
