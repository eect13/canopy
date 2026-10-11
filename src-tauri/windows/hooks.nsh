!define NSIS_HOOK_POSTINSTALL "NSIS_HOOK_POSTINSTALL_"
!macro NSIS_HOOK_POSTINSTALL_
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Canopy"
  StrCmp $0 "" 0 canopy_autostart_done
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Canopy" '"$INSTDIR\Canopy.exe"'
  canopy_autostart_done:
!macroend

!define NSIS_HOOK_POSTUNINSTALL "NSIS_HOOK_POSTUNINSTALL_"
!macro NSIS_HOOK_POSTUNINSTALL_
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Canopy"
!macroend
