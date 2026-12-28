# Extra steps for the Windows installer. electron-builder includes this file by its name.

# An update must replace the installed copy. The installer normally asks "everyone or only me?" each time,
# and a different answer from last time left the old version behind as a second app. So once the app is
# installed, keep the earlier answer. With both kinds installed, "everyone" also removes the other one.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${if} $hasPerMachineInstallation == "1"
      StrCpy $isForceMachineInstall "1"
      ${ifNot} ${UAC_IsAdmin}
        ${if} $LANGUAGE == 1042
          MessageBox MB_OK|MB_ICONINFORMATION "이 컴퓨터에는 모든 사용자용으로 앱이 설치되어 있습니다. 업데이트하려면 다음 화면에서 관리자 권한을 허용해 주세요."
        ${else}
          MessageBox MB_OK|MB_ICONINFORMATION "The app is installed for everyone on this computer. To update it, choose Yes when Windows asks for administrator permission next."
        ${endIf}
      ${endIf}
    ${elseIf} $hasPerUserInstallation == "1"
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  !endif
!macroend
