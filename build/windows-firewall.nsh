; Only the all-users installer can offer LAN hosting. No elevated app process.
!macro mdRemoveRule label exe
  nsExec::ExecToLog /TIMEOUT=15000 '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="app.mdcall.desktop.LAN.v1.${label}" dir=in program="$INSTDIR\${exe}" profile=private'
  Pop $R9
!macroend

!macro mdRemoveLAN
  !insertmacro mdRemoveRule "Discovery" "${APP_EXECUTABLE_FILENAME}"
  !insertmacro mdRemoveRule "Gateway" "${APP_EXECUTABLE_FILENAME}"
  !insertmacro mdRemoveRule "MediaTCP" "resources\bin\livekit-server.exe"
  !insertmacro mdRemoveRule "MediaUDP" "resources\bin\livekit-server.exe"
!macroend

!macro mdAllowLAN label exe protocol ports
  nsExec::ExecToLog /TIMEOUT=15000 '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="app.mdcall.desktop.LAN.v1.${label}" dir=in action=allow enable=yes profile=private remoteip=LocalSubnet program="$INSTDIR\${exe}" protocol=${protocol} localport=${ports} edge=no'
  Pop $R9
  StrCmp $R9 "0" +2
  Goto mdLANFailed
!macroend

; Capture the previous admin-installed preference before NSIS removes the old app.
!macro customInit
  Var /GLOBAL mdHadLAN
  StrCpy $mdHadLAN "0"
  ${If} ${isUpdated}
  ${AndIf} ${FileExists} "$PROGRAMFILES64\${APP_FILENAME}\resources\lan-host.v1"
    StrCpy $mdHadLAN "1"
  ${EndIf}
!macroend

!macro customInstall
  ${If} $installMode == "all"
  ${AndIf} ${UAC_IsAdmin}
  ${AndIf} $INSTDIR == "$PROGRAMFILES64\${APP_FILENAME}"
    IfFileExists "$INSTDIR\resources\bin\livekit-server.exe" 0 mdLANEnd
    ${If} ${Silent}
      StrCmp $mdHadLAN "1" mdApplyLAN mdLANEnd
    ${EndIf}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Разрешить приём встреч в частной сети?$\r$\n$\r$\nУстановщик настроит брандмауэр Windows для МД Связи и LiveKit. Входящие подключения будут разрешены только из локальной подсети в частных сетях. При удалении программы эти правила будут удалены.$\r$\n$\r$\nЕсли выбрать «Нет», вы сможете участвовать в звонках. Компьютер не будет автоматически становиться хостом по умолчанию." /SD IDNO IDNO mdLANEnd
    mdApplyLAN:
    Push $R9
    !insertmacro mdRemoveLAN
    !insertmacro mdAllowLAN "Discovery" "${APP_EXECUTABLE_FILENAME}" UDP "17939"
    !insertmacro mdAllowLAN "Gateway" "${APP_EXECUTABLE_FILENAME}" TCP "17940"
    !insertmacro mdAllowLAN "MediaTCP" "resources\bin\livekit-server.exe" TCP "17941"
    !insertmacro mdAllowLAN "MediaUDP" "resources\bin\livekit-server.exe" UDP "17942,49000-49999"
    ClearErrors
    FileOpen $R9 "$INSTDIR\resources\lan-host.v1" w
    IfErrors mdLANFailed
    FileClose $R9
    Goto mdLANDone
    mdLANFailed:
      !insertmacro mdRemoveLAN
      MessageBox MB_OK|MB_ICONEXCLAMATION "Не удалось настроить приём встреч. Приложение установлено в режиме участника. Если компьютер управляется организацией, обратитесь к администратору." /SD IDOK
    mdLANDone:
    Pop $R9
    mdLANEnd:
    ClearErrors
  ${EndIf}
!macroend

!macro customUnInstall
  ${If} $installMode == "all"
  ${AndIf} ${UAC_IsAdmin}
  ${AndIf} $INSTDIR == "$PROGRAMFILES64\${APP_FILENAME}"
    Push $R9
    !insertmacro mdRemoveLAN
    Pop $R9
    Delete "$INSTDIR\resources\lan-host.v1"
    ClearErrors
  ${EndIf}
!macroend
