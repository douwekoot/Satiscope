; Satiscope installer additions (electron-builder NSIS, assisted installer; see "build.nsis" in package.json).
; - Always installs for the current user (no administrator rights; the setup step writes to their %APPDATA%).
; - Options page after the install-mode step: desktop app or browser, start with the game, shortcuts, the FRM mod
;   (with Satisfactory Mod Manager if needed), FRM's web server autostart, firewall rule, world map, world, ports.
;   The choices are remembered in HKCU\Software\Satiscope\Installer for the next install or update.
; - After the files are copied, scripts/setup.js runs through Satiscope.exe as Node and applies them
;   (settings file, mod, game setting, firewall, map image); its output shows in the installer's details.
; - Start with the game = a Startup shortcut to "Satiscope.exe --watch" (the autostart watcher), started at once too.
; Silent install (/S): no pages, so the defaults below (or the remembered choices) apply.

!define OPTS_KEY "Software\Satiscope\Installer"

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh

  Var optApp
  Var optAutostart
  Var optStartMenu
  Var optDesktop
  Var optFrm
  Var optFrmAutostart
  Var optFirewall
  Var optMap
  Var optWorld
  Var optFrmPort
  Var optPort

  Var hApp
  Var hAutostart
  Var hStartMenu
  Var hDesktop
  Var hFrm
  Var hFrmAutostart
  Var hFirewall
  Var hMap
  Var hWorld
  Var hFrmPort
  Var hPort
!endif

!macro loadOpt VAR NAME DEFAULT
  StrCpy ${VAR} "${DEFAULT}"
  ClearErrors
  ReadRegStr $0 HKCU "${OPTS_KEY}" "${NAME}"
  ${IfNot} ${Errors}
    StrCpy ${VAR} $0
  ${EndIf}
!macroend

!macro customInit
  !insertmacro loadOpt $optApp "App" "1"
  !insertmacro loadOpt $optAutostart "Autostart" "1"
  !insertmacro loadOpt $optStartMenu "StartMenu" "1"
  !insertmacro loadOpt $optDesktop "Desktop" "1"
  !insertmacro loadOpt $optFrm "Frm" "1"
  !insertmacro loadOpt $optFrmAutostart "FrmAutostart" "1"
  !insertmacro loadOpt $optFirewall "Firewall" "1"
  !insertmacro loadOpt $optMap "Map" "1"
  !insertmacro loadOpt $optWorld "World" ""
  !insertmacro loadOpt $optFrmPort "FrmPort" "8080"
  !insertmacro loadOpt $optPort "Port" "8091"
!macroend

!macro checkbox HANDLE VAR Y TEXT
  ${NSD_CreateCheckbox} 0 ${Y} 100% 11u "${TEXT}"
  Pop ${HANDLE}
  ${If} ${VAR} == "1"
    ${NSD_Check} ${HANDLE}
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom satiscopeOptionsShow satiscopeOptionsLeave

  Function satiscopeOptionsShow
    !insertmacro MUI_HEADER_TEXT "Options" "Choose how Satiscope runs. You can run this installer again to change them."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    !insertmacro checkbox $hApp $optApp 0u "Desktop app: show the map in its own window (untick to use your web browser)"
    !insertmacro checkbox $hAutostart $optAutostart 13u "Start automatically when you load a world in Satisfactory"
    ${NSD_CreateCheckbox} 0 26u 48% 11u "Start menu shortcut"
    Pop $hStartMenu
    ${If} $optStartMenu == "1"
      ${NSD_Check} $hStartMenu
    ${EndIf}
    ${NSD_CreateCheckbox} 50% 26u 50% 11u "Desktop shortcut"
    Pop $hDesktop
    ${If} $optDesktop == "1"
      ${NSD_Check} $hDesktop
    ${EndIf}

    !insertmacro checkbox $hFrm $optFrm 44u "Install the Ficsit Remote Monitoring mod if it's missing (via Satisfactory Mod Manager)"
    !insertmacro checkbox $hFrmAutostart $optFrmAutostart 57u "Turn on FRM's web server when a world loads (FRM autostart)"
    !insertmacro checkbox $hFirewall $optFirewall 70u "Block FRM's port from your network (asks for administrator permission)"
    !insertmacro checkbox $hMap $optMap 83u "Download the world map background from the Satisfactory wiki"

    ${NSD_CreateLabel} 0 103u 42% 10u "Only start for world (empty = any):"
    Pop $0
    ${NSD_CreateText} 43% 101u 57% 12u "$optWorld"
    Pop $hWorld
    ${NSD_CreateLabel} 0 121u 20% 10u "FRM port:"
    Pop $0
    ${NSD_CreateNumber} 20% 119u 15% 12u "$optFrmPort"
    Pop $hFrmPort
    ${NSD_CreateLabel} 43% 121u 20% 10u "Map port:"
    Pop $0
    ${NSD_CreateNumber} 63% 119u 15% 12u "$optPort"
    Pop $hPort

    nsDialogs::Show
  FunctionEnd

  Function satiscopeOptionsLeave
    ${NSD_GetState} $hApp $optApp
    ${NSD_GetState} $hAutostart $optAutostart
    ${NSD_GetState} $hStartMenu $optStartMenu
    ${NSD_GetState} $hDesktop $optDesktop
    ${NSD_GetState} $hFrm $optFrm
    ${NSD_GetState} $hFrmAutostart $optFrmAutostart
    ${NSD_GetState} $hFirewall $optFirewall
    ${NSD_GetState} $hMap $optMap
    ${NSD_GetText} $hWorld $optWorld
    ${NSD_GetText} $hFrmPort $optFrmPort
    ${NSD_GetText} $hPort $optPort
    ${If} $optFrmPort < 1
    ${OrIf} $optFrmPort > 65535
    ${OrIf} $optPort < 1
    ${OrIf} $optPort > 65535
      MessageBox MB_ICONEXCLAMATION "Ports are numbers from 1 to 65535."
      Abort
    ${EndIf}
    ${If} $optFrmPort == $optPort
      MessageBox MB_ICONEXCLAMATION "The map port has to differ from FRM's port."
      Abort
    ${EndIf}
  FunctionEnd
!macroend

!macro customInstall
  WriteRegStr HKCU "${OPTS_KEY}" "App" $optApp
  WriteRegStr HKCU "${OPTS_KEY}" "Autostart" $optAutostart
  WriteRegStr HKCU "${OPTS_KEY}" "StartMenu" $optStartMenu
  WriteRegStr HKCU "${OPTS_KEY}" "Desktop" $optDesktop
  WriteRegStr HKCU "${OPTS_KEY}" "Frm" $optFrm
  WriteRegStr HKCU "${OPTS_KEY}" "FrmAutostart" $optFrmAutostart
  WriteRegStr HKCU "${OPTS_KEY}" "Firewall" $optFirewall
  WriteRegStr HKCU "${OPTS_KEY}" "Map" $optMap
  WriteRegStr HKCU "${OPTS_KEY}" "World" $optWorld
  WriteRegStr HKCU "${OPTS_KEY}" "FrmPort" $optFrmPort
  WriteRegStr HKCU "${OPTS_KEY}" "Port" $optPort

  ; electron-builder made both shortcuts; drop the ones that weren't wanted.
  ${If} $optDesktop != "1"
    Delete "$newDesktopLink"
  ${EndIf}
  ${If} $optStartMenu != "1"
    Delete "$newStartMenuLink"
    StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${EndIf}

  ; Setup step: Satiscope.exe runs scripts/setup.js as plain Node. The world name goes through the environment,
  ; so quotes in it can't break the command line.
  StrCpy $R0 "--app $optApp --frm-port $optFrmPort --port $optPort"
  ${If} $optFrm == "1"
    StrCpy $R0 "$R0 --frm"
  ${EndIf}
  ${If} $optFrmAutostart == "1"
    StrCpy $R0 "$R0 --frm-autostart"
  ${EndIf}
  ${If} $optFirewall == "1"
    StrCpy $R0 "$R0 --firewall"
  ${EndIf}
  ${If} $optMap == "1"
    StrCpy $R0 "$R0 --map"
  ${EndIf}
  DetailPrint "Setting up Satiscope…"
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")i'
  System::Call 'Kernel32::SetEnvironmentVariable(t "SATISCOPE_SETUP_WORLD", t "$optWorld")i'
  nsExec::ExecToLog '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\resources\app\scripts\setup.js" $R0'
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)i'
  System::Call 'Kernel32::SetEnvironmentVariable(t "SATISCOPE_SETUP_WORLD", p 0)i'

  ; Start with the game: the watcher at logon, and now.
  Delete "$SMSTARTUP\${PRODUCT_NAME}.lnk"
  ${If} $optAutostart == "1"
    CreateShortCut "$SMSTARTUP\${PRODUCT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--watch" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --watch'
  ${EndIf}
!macroend

!macro customUnInstall
  Delete "$SMSTARTUP\${PRODUCT_NAME}.lnk"
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "${OPTS_KEY}"
  ${endIf}
!macroend
