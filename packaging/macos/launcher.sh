#!/bin/bash
# ============================================================
# REI.app (the one inside Lunax-macOS.dmg) - what a double-click runs.
#
# First run (no Rei in ~/Rei yet): opens Terminal on bootstrap.sh, which checks the Mac,
# installs what is missing and starts Rei. Terminal on purpose: the first install takes
# minutes and may ask for the Mac password once, so the person must SEE what happens.
# Every run after that: bin/rei-start.sh, which only opens the window when Rei is already
# up and starts it first when it is not. It never restarts a running server.
#
# Unlike the in-repo "REI.app" (which must stay inside the repo folder), this bundle can
# live in /Applications: it finds Rei through REI_HOME, default ~/Rei.
# ============================================================
REI_HOME="${REI_HOME:-$HOME/Rei}"
RES="$(cd "$(dirname "$0")/../Resources" && pwd)"

if [ -d "${REI_HOME}/.git" ] && [ -x "${REI_HOME}/.venv/bin/python" ] && [ -x "${REI_HOME}/bin/rei-start.sh" ]; then
  exec "${REI_HOME}/bin/rei-start.sh"
fi

# macOS asks once whether "REI" may control Terminal. If the person clicks Don't Allow
# (or the prompt never shows), osascript fails and nothing would happen at all: fall back to
# putting the command on the clipboard, opening Terminal, and saying "paste it".
# Not `open -a Terminal bootstrap.sh`: a script copied off the downloaded .dmg carries the
# quarantine flag, and Gatekeeper blocks it when it is opened through LaunchServices.
if ! osascript - "${RES}/bootstrap.sh" "${REI_HOME}" <<'AS' >/dev/null 2>&1
on run argv
  tell application "Terminal"
    activate
    do script "REI_HOME=" & quoted form of (item 2 of argv) & " bash " & quoted form of (item 1 of argv)
  end tell
end run
AS
then
  # %q escapes spaces and quotes in a form both bash and zsh (the Terminal default) accept.
  printf 'REI_HOME=%q bash %q\n' "${REI_HOME}" "${RES}/bootstrap.sh" | pbcopy
  open -a Terminal
  osascript -e 'display alert "Lunax" message "Terminal is open. Paste (Cmd+V) and press Enter to install Lunax.\n\nTerminal da mo. Dan (Cmd+V) roi bam Enter de cai Lunax."' >/dev/null 2>&1 || true
fi
