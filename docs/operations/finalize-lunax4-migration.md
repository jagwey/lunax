# Lunax 4 Post-Swarm Finalization & `main` Migration Runbook

> **SAFETY WARNING:** Run these steps **only after** all active Lunax 4 builds, verification checks, and commits on `C:\Users\Osman\lunax-dev` (`feat/lunax-4`) are complete and no agent is using `Y.U.R.E.İ\.git`.
>
> `C:\Users\Osman\lunax-dev` is currently a linked Git worktree whose shared `.git` common directory lives inside `C:\Users\Osman\OneDrive\Desktop\Projects プロジェクト\Y.U.R.E.İ\.git`. Deleting or renaming `Y.U.R.E.İ` **before** Step 4 below will break Git metadata in `C:\Users\Osman\lunax-dev`.

---

## Step 1 — Commit & Verify `feat/lunax-4`

Run from `C:\Users\Osman\lunax-dev`:

```powershell
Set-Location 'C:\Users\Osman\lunax-dev'
git status --short
# Confirm .repos/ and services/vision-v2/__pycache__/ are untracked
git ls-files .repos services/vision-v2/__pycache__
# Commit the verified Lunax 4.3.0 Autonomous OS state
git add -A
git commit -m "release: Lunax 4.3.0 Autonomous OS (Vision OS control, mesh, voice loop, memory, routines & failover, OS MCP)"
git push -u origin feat/lunax-4
```

---

## Step 2 — Archive Legacy `main` and Promote `feat/lunax-4` to `main` on `jagwey/lunax`

This preserves the complete legacy 3.4.0 history safely on an archive branch/tag before promoting Lunax 4 to `main`.

```powershell
Set-Location 'C:\Users\Osman\lunax-dev'
# 1. Preserve legacy main on GitHub before replacing it
git fetch origin
git branch -f archive/lunax-3.4.0-legacy origin/main
git tag -f v3.4.0-legacy-archive origin/main
git push origin archive/lunax-3.4.0-legacy v3.4.0-legacy-archive

# 2. Promote feat/lunax-4 as the new main (via direct push or PR)
# Option A (recommended clean fast-replace after archiving):
git push --force-with-lease origin feat/lunax-4:main
git tag -f v4.3.0 feat/lunax-4
git push origin v4.3.0
```

_(Optional cleanup of stale legacy remote branches on `jagwey/lunax` once verified)_:

```powershell
# Only delete obsolete legacy branches after confirming archive/lunax-3.4.0-legacy & v3.3.0-archive exist
git push origin --delete `
  cursor/rei-readme-tr-157c `
  cursor/rei-readme-308-157c `
  rei-hybrid-1.2.4 `
  rei-ui-native-1.2.1 `
  rei-hybrid-1.2.3
```

---

## Step 3 — Prune Obsolete Legacy Worktrees (All 5 Verified Merged into `archive/lunax-3.3.0`)

Audited worktrees ready for safe removal once the swarm finishes:

| Worktree Path                                                                                               | Branch                             | Commit     | Status                                                                   |
| :---------------------------------------------------------------------------------------------------------- | :--------------------------------- | :--------- | :----------------------------------------------------------------------- |
| `C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-0626c811-78722433e9b66d18`                                       | `t3/lunax-workspace-backend`       | `40d1b406` | Clean, legacy Python Wave 1                                              |
| `C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-14235df1-9bec93825fd95674`                                       | `t3/lunax-desktop-android-rebrand` | `9fec055f` | Clean, legacy Python Wave 1                                              |
| `C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-8e9aa98e-48b5c659756762cb`                                       | `t3/lunax-security-hardening`      | `a4e15715` | Clean, legacy Python Wave 1                                              |
| `C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-aa8243f7-83410ee7331bec35`                                       | `t3/lunax-workspace-rebrand`       | `d456c128` | Clean, legacy Python Wave 1                                              |
| `C:\Users\Osman\OneDrive\Desktop\Projects プロジェクト\Y.U.R.E.İ\.claude\worktrees\agent-a2573b210c79bc886` | `worktree-agent-a2573b210c79bc886` | `2bd02932` | Untracked build caches only (`android/.gradle`, `build-pyi`, `dist-pyi`) |

```powershell
$mainRepo = 'C:\Users\Osman\OneDrive\Desktop\Projects プロジェクト\Y.U.R.E.İ'
$obsoleteWorktrees = @(
  'C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-0626c811-78722433e9b66d18',
  'C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-14235df1-9bec93825fd95674',
  'C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-8e9aa98e-48b5c659756762cb',
  'C:\Users\Osman\.t3\worktrees\Y.U.R.E.İ\t3-aa8243f7-83410ee7331bec35',
  "$mainRepo\.claude\worktrees\agent-a2573b210c79bc886"
)

foreach ($wt in $obsoleteWorktrees) {
  if (Test-Path $wt) {
    git -C $mainRepo worktree remove --force $wt
  }
}
git -C $mainRepo worktree prune
git -C $mainRepo worktree list
```

---

## Step 4 — Detach `C:\Users\Osman\lunax-dev` from `Y.U.R.E.İ` and Retire the Legacy Folder Safely

Because `C:\Users\Osman\lunax-dev` is a linked worktree pointing at `Y.U.R.E.İ\.git`, convert to a standalone Git clone **after** `main` is pushed to `origin` in Step 2:

```powershell
# 1. Verify origin/main matches HEAD of C:\Users\Osman\lunax-dev (zero unpushed commits!)
Set-Location 'C:\Users\Osman\lunax-dev'
git fetch origin
$localHead  = (git rev-parse HEAD).Trim()
$remoteMain = (git rev-parse origin/main).Trim()
if ($localHead -ne $remoteMain) { throw "HEAD ($localHead) != origin/main ($remoteMain). Push first!" }

# 2. Clone a clean standalone repository at C:\Users\Osman\lunax-clean
git clone https://github.com/jagwey/lunax.git 'C:\Users\Osman\lunax-clean'
Set-Location 'C:\Users\Osman\lunax-clean'
git checkout main

# 3. Copy gitignored local artifacts if desired (e.g. .env, release-out/)
if (Test-Path 'C:\Users\Osman\lunax-dev\.env') { Copy-Item 'C:\Users\Osman\lunax-dev\.env' 'C:\Users\Osman\lunax-clean\.env' }
if (Test-Path 'C:\Users\Osman\lunax-dev\release-out') { Copy-Item -Recurse 'C:\Users\Osman\lunax-dev\release-out' 'C:\Users\Osman\lunax-clean\release-out' }

# 4. Install dependencies in standalone clone and verify
pnpm exec vp install

# 5. Now safely remove the old linked worktree and rename/archive the legacy Y.U.R.E.İ folder
$mainRepo = 'C:\Users\Osman\OneDrive\Desktop\Projects プロジェクト\Y.U.R.E.İ'
git -C $mainRepo worktree remove --force 'C:\Users\Osman\lunax-dev'
Rename-Item 'C:\Users\Osman\lunax-clean' 'C:\Users\Osman\lunax-dev'

# 6. Safely archive (or delete after double-checking) the legacy Y.U.R.E.İ folder:
# First check there are no personal files left inside Y.U.R.E.İ (only tracked legacy repo + caches)
# Option A (safe move to backup first):
Move-Item $mainRepo 'C:\Users\Osman\Lunax-data-backup\legacy-YUREI-repo-archive'
# Option B (permanent delete once confirmed unneeded):
# Remove-Item -Recurse -Force $mainRepo
```

---

## Step 5 — Optional Post-Cleanup User Decisions (Require Explicit Confirmation)

1. **Relocate Vision v2 Python `.venv` out of `C:\Users\Osman\Lunax\.venv`:**
   - Currently `C:\Users\Osman\Lunax\.venv` was **intentionally preserved** because it is the only Python 3.12 virtual environment with `mediapipe` (`1.2.3`) + `cv2` (`5.1.0`) installed.
   - Since 4.3.0, Vision v2 prefers its own runtime at `~/.lunax/vision-venv` (`C:\Users\Osman\.lunax\vision-venv`), ahead of the older `~/.lunax/.venv` and `~/Lunax/.venv` fallbacks. Provision it with the bundled script:
     ```powershell
     Set-Location 'C:\Users\Osman\lunax-dev'
     python services/vision-v2/setup_venv.py --check-only
     python services/vision-v2/setup_venv.py --download-models
     ```
   - The script installs `opencv-python-headless`, `mediapipe`, and `numpy`, places `hand_landmarker.task` and `face_landmarker.task` in `~/.lunax/models/`, and prints a JSON readiness report. Once it reports ready, Vision v2 no longer needs `C:\Users\Osman\Lunax\.venv`.
   - User personal data (`brains/`, `vault/`, `.env`) is preserved in both `C:\Users\Osman\Lunax` and `C:\Users\Osman\Lunax-data-backup`.

2. **Live Installed Apps Intentionally Left Untouched (Confirm Before Removing):**
   - `C:\Users\Osman\AppData\Local\Programs\t3code` (862.66 MB) & `Desktop\T3 Code (Beta).lnk` & Start Menu `T3 Code (Beta).lnk`: **Actively running** (`T3 Code (Beta).exe` on `127.0.0.1:3773` with active `cloudflared.exe` tunnel). Do not uninstall unless Osman closes it and explicitly confirms removal.
   - `C:\Users\Osman\OneDrive\Desktop\OpenJarvis.lnk` (`C:\Users\Osman\AppData\Local\OpenJarvis`) and `C:\Users\Osman\OneDrive\Desktop\Y.U.R.E.İ.txt`: Left untouched pending user decision.
