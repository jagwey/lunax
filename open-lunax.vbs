' ============================================
'  Lunax - open like a desktop app (Desktop & Start menu shortcut target)
'
'  If Lunax is already running, raises/opens the window without restarting
'  the backend server. Launches Lunax.exe or lunax_desktop.py (PySide6) first,
'  falling back to start-lunax.vbs /open + browser app window.
'  ASCII only: wscript reads this file with the ANSI codepage.
' ============================================
Option Explicit
Dim fso, sh, root, port, url, pyExe, pywExe
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)

port = sh.ExpandEnvironmentStrings("%LUNAX_PORT%")
If port = "%LUNAX_PORT%" Or port = "" Then port = sh.ExpandEnvironmentStrings("%REI_PORT%")
If port = "%REI_PORT%" Or port = "" Then port = "7777"
url = "http://127.0.0.1:" & port

If fso.FileExists(root & "\Lunax.exe") Then
  sh.Run """" & root & "\Lunax.exe""", 1, False
  WScript.Quit 0
End If

pyExe = FindVenvFile("python.exe")
pywExe = FindVenvFile("pythonw.exe")
If fso.FileExists(root & "\lunax_desktop.py") And pyExe <> "" Then
  If sh.Run("""" & pyExe & """ -c ""import PySide6""", 0, True) = 0 Then
    If pywExe <> "" Then
      sh.Run """" & pywExe & """ """ & root & "\lunax_desktop.py""", 0, False
    Else
      sh.Run """" & pyExe & """ """ & root & "\lunax_desktop.py""", 1, False
    End If
    WScript.Quit 0
  End If
End If

If ServerUp() Then
  OpenWindow
Else
  sh.Run "wscript.exe //nologo """ & root & "\start-lunax.vbs"" /open", 0, False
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

Function ServerUp()
  Dim http
  ServerUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 2000, 2000, 2000, 2000
  http.Open "GET", url & "/health", False
  http.Send
  If Err.Number = 0 Then
    If http.Status = 200 Then ServerUp = True
  End If
  Err.Clear
  On Error GoTo 0
End Function

Sub OpenWindow()
  Dim cands, c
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
