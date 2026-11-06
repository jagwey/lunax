# Platform validation — 2026-11-06

Branch: `feat/rei-platform-rebuild`, base `920ba48`. This is a development
implementation, not a stable release or full hardware/account acceptance.

## Executed checks

- Python 3.13 root suite: **164 tests OK, 3 skipped**. Includes graph limits,
  restart interruption, fresh approval, simulator, SQLite transcripts and two
  simultaneous real Python child processes with separate job output/identity.
- Dedicated Python 3.12 build environment: desktop security/MCP/provider/retry/
  execution/startup group **104 tests OK**. Provider responses are fixtures; no
  real provider bill or account authorization was exercised.
- Voice/secret store group: **42 tests OK, 1 skipped**; session mute blocks pending
  and late wake activation. Microphone recovery test was isolated from the user's
  saved wake-word preference. No real microphone recording.
- Qt workspace integration: **8 tests OK**, including the existing registered
  command route, streaming, real child cancellation and a real task graph with a
  fixture executor. Graph-wide/model approval is rejected; concrete node approval
  and cancellation work while the Qt event loop runs.
- Hands and latest-frame relay: **34 tests OK** (overlaps root suite). Synthetic
  10,000-frame state-machine benchmark mean 0.263 ms, P95 0.465 ms, P99 0.604 ms;
  traced peak 451,384 bytes. Not inference or camera end-to-end latency.
- Robot QWidget smoke: **PASS**, six faces, servo45 simulation, ESTOP, 18 GUI
  heartbeat ticks, asynchronous shutdown reported 0.0 seconds. No port opened.
- Existing Android companion HTTP bridge: **10 tests OK** on temporary loopback
  servers, including pairing/auth/job/events behavior; no phone connected.
- Actual Windows DPAPI synthetic transcript: **PASS**, encrypt/decrypt equality,
  no plaintext sentinel in SQLite, selected transcript deletion and file cleanup.
- Native Windows UIA: **PASS** on a separate real Qt window, eight observed
  controls, ValuePattern SetValue and matching widget text. No user document was
  opened or changed; this does not establish Notepad compatibility.
- Isolated real Brave: **PASS** for opening `https://example.com/`, observed title
  `Example Domain`, public article text and a fresh control snapshot. The initial
  assertion incorrectly expected the page heading inside the selected article;
  inspection of title/URL/article confirmed the adapter result. The browser was
  closed afterwards; no personal browser profile or account was used.
- Local PyInstaller compilation: **PASS**. Initial Unicode-path hand self-test
  **FAIL** although graph/model files exist; same package in the ASCII path below
  **PASS** for model load/blank image, mascot atlas and eight-second GUI startup/
  shutdown (7 heartbeats, clean exit, error_count 0). No camera opened.
- Final code-commit package: **PASS** again for model/mascot/startup. Separate
  12-second startup/idle/shutdown sampling: **216.03 MiB peak process RSS**, mean
  **7.38% of one CPU core** after the first five seconds; 72 samples at 0.2 seconds,
  11 GUI heartbeats, clean exit and zero errors. This short mixed lifecycle sample
  is not steady-state idle or camera/model performance. Raw artifact:
  [package-startup.json](benchmarks/package-startup.json); reproduce with
  `python scripts/platform_package_probe.py EXE_PATH --output REPORT_PATH`.

Some suites overlap; these counts must not be added into a unique test total.
Expected error logs from deliberate failure fixtures are not hidden failures.

## Requested scenarios

1. Real model-generated REI technical report: **SKIP**, provider/account not used.
2. Real Claude Code project analysis: **SKIP**, live coding account not used.
   CLI transport, isolated edit worktree and diff reporting passed local fixtures.
3. Brave page navigation/outcome: **PASS**, real isolated public page observed;
   snapshot expiry, URL binding and permission revocation also passed fixtures.
4. Real Notepad text entry: **SKIP**; native UIA SetValue passed on a separate Qt
   fixture window, but the requested Notepad application was not exercised.
5. Camera cursor/pinch: **SKIP**, no physical camera/input acceptance performed.
6. Robot head45 simulation: **PASS**; physical movement **SKIP**.
7. Active task cancel: **PASS**, real child process and graph fixture tests.
8. Reject unapproved risky actions: **PASS**, policy/adapter/approval tests.
9. Restart with unfinished task: **PASS**, durable interrupted metadata with no
   automatic prompt replay.
10. Two independent coding tasks: **PASS** for two real local fixture processes
    with separate outputs; two live coding-provider sessions **SKIP**.

## Local Windows package

Run `C:\Users\Osman\Documents\Codex\rei-platform-final\REI\REI.exe` and retain
the adjacent `_internal` directory. Close any existing REI first. This is a local
portable build; the installed application, APK and public alpha.2 release were
not updated. Source launch: dedicated build-environment Python with
`PYTHONPATH=desktop;.` running `desktop/Main.py`.

Known packaging limitation: legacy MediaPipe cannot open its binary graph in the
current Unicode project path. Use the ASCII preview directory for camera/model
loading. Do not claim arbitrary Unicode-path camera support. No installer/update
roundtrip, signing, real hardware FPS/accuracy, sustained idle CPU/RAM/VRAM target, physical
serial/firmware or multi-monitor/DPI acceptance was established by these checks.

## Scope limits

No arbitrary learned custom gestures, full workspace English translation, new
Android graph screen/APK, board-specific compiled firmware, general web network
sandbox or hard billing cap. General/research responses and process exit codes
are never promoted to verified task success. Existing CLI/provider credentials
and user data are retained; no paid provider fallback was enabled. Schema support
rejects remote references, schema IDs and regular-expression keywords pending
local review. Third-party licenses remain part of the portable distribution.

Main was not merged and no release was published. Changed files and the code
commit can be inspected with `git show --stat` on the feature branch.

The final rebuild hit a OneDrive directory lock during COLLECT (`WinError 5`);
the retry uses a fresh ASCII output directory outside OneDrive. The source/code
commit is `324a9db`; later documentation/probe commits do not change bundled code.
The retry and final probe passed. EXE SHA-256:
`4CC371698556E9C128EE88509A872A58DBAA6265635FA78394AA81B20146E014`.
