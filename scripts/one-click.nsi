; Envuelve el instalador normal: lo ejecuta sin preguntas (/P) y abre LifeOS al terminar (/R).
Unicode true
Name "LifeOS"
OutFile "dist-app\LifeOS-1-Clic.exe"
Icon "src-tauri\icons\icon.ico"
RequestExecutionLevel user
SilentInstall silent

Section
  InitPluginsDir
  SetOutPath $PLUGINSDIR
  File /oname=setup.exe "dist-app\LifeOS-Instalador.exe"
  ExecWait '"$PLUGINSDIR\setup.exe" /P /R' $0
  SetOutPath $TEMP
  SetErrorLevel $0
SectionEnd
