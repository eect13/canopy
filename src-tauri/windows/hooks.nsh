!macro NSIS_HOOK_POSTINSTALL
  Delete "$DESKTOP\Canopy.lnk"
  CreateShortcut "$DESKTOP\Canopy.lnk" "$INSTDIR\canopy.exe" "" "$INSTDIR\canopy.ico" 0
  IfFileExists "$SMPROGRAMS\Canopy.lnk" 0 +3
    Delete "$SMPROGRAMS\Canopy.lnk"
    CreateShortcut "$SMPROGRAMS\Canopy.lnk" "$INSTDIR\canopy.exe" "" "$INSTDIR\canopy.ico" 0
  System::Call 'shell32.dll::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$DESKTOP\Canopy.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Canopy"
  nsExec::ExecToStack '"$SYSDIR\schtasks.exe" /Delete /TN "Canopy" /F'
  Pop $0
  Pop $1
  System::Call 'shell32.dll::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
