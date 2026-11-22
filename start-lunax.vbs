' ============================================
'  Lunax - background server launcher (hidden console)
'  Stops any previous instance via stop-lunax.bat, finds the Python venv
'  (.venv, %USERPROFILE%\Lunax\.venv, or legacy %USERPROFILE%\Rei\.venv),
'  and starts server\main.py with output redirected to server\lunax.log.
'  Pass /open to open the Lunax desktop window after starting.
'  ASCII only: wscript reads this file with the ANSI codepage.
' ============================================
Option Explicit
Dim fso, sh, root, pyExe, pywExe
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)

pyExe = FindVenvFile("python.exe")
pywExe = FindVenvFile("pythonw.exe")

If fso.FileExists(root & "\stop-lunax.bat") Then
  sh.Run "cmd /c cd /d """ & root & """ && call """ & root & "\stop-lunax.bat"" > server\stop-last.log 2>&1", 0, True
ElseIf fso.FileExists(root & "\stop-rei.bat") Then
  sh.Run "cmd /c cd /d """ & root & """ && call """ & root & "\stop-rei.bat"" > server\stop-last.log 2>&1", 0, True
End If

If pyExe = "" Then pyExe = "python.exe"
sh.Run "cmd /c cd /d """ & root & """ && """ & pyExe & """ server\main.py > server\lunax.log 2>&1", 0, False

If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/open" Then OpenLunaxUI
End If

Function FindVenvFile(exeName)
  Dim userProfile, localApp, cands, c
  userProfile = sh.ExpandEnvironmentStrings("%USERPROFILE%")
  localApp = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%")
  cands = Array( _
    root & "\.venv\Scripts\" & exeName, _
    userProfile & "\Lunax\.venv\Scripts\" & exeName, _
    userProfile & "\Rei\.venv\Scripts\" & exeName, _
    localApp & "\Programs\Lunax\.venv\Scripts\" & exeName, _
    localApp & "\Programs\REI\.venv\Scripts\" & exeName _
  )
  For Each c In cands
    If fso.FileExists(c) Then
      FindVenvFile = c
      Exit Function
    End If
  Next
  FindVenvFile = ""
End Function

Sub OpenLunaxUI()
  Dim port, url, i, http, ok, cands, c
  If fso.FileExists(root & "\Lunax.exe") Then
    sh.Run """" & root & "\Lunax.exe""", 1, False
    Exit Sub
  End If
  If fso.FileExists(root & "\lunax_desktop.py") And pywExe <> "" Then
    If sh.Run("""" & pyExe & """ -c ""import PySide6""", 0, True) = 0 Then
      sh.Run """" & pywExe & """ """ & root & "\lunax_desktop.py""", 0, False
      Exit Sub
    End If
  End If
  port = sh.ExpandEnvironmentStrings("%LUNAX_PORT%")
  If port = "%LUNAX_PORT%" Or port = "" Then port = sh.ExpandEnvironmentStrings("%REI_PORT%")
  If port = "%REI_PORT%" Or port = "" Then port = "7777"
  url = "http://127.0.0.1:" & port
  ok = False
  For i = 1 To 60
    WScript.Sleep 1000
    On Error Resume Next
    Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
    http.setTimeouts 2000, 2000, 2000, 2000
    http.Open "GET", url & "/health", False
    http.Send
    If Err.Number = 0 Then
      If http.Status = 200 Then ok = True
    End If
    Err.Clear
    On Error GoTo 0
    If ok Then Exit For
  Next
  cands = Array( _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe", _
    sh.ExpandEnvironmentStrings("%LocalAppData%") & "\Google\Chrome\Application\chrome.exe" _
  )
  For Each c In cands
    If fso.FileExists(c) Then
      sh.Run """" & c & """ --app=" & url, 1, False
      Exit Sub
    End If
  Next
  sh.Run url, 1, False
End Sub
