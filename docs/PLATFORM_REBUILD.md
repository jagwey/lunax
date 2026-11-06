# REI platform rebuild checkpoint

Branch: `feat/rei-platform-rebuild`. Base: `920ba48`. No main merge or release is authorized by this specification.

## Audit and ownership

The default window is already `desktop/ui/workspace_window.py`, layered over the existing Jarvis lifecycle. Chat uses TextInterfaceThread / AICommand / the existing orchestrator and provider layer. CLI jobs use Hub / AgentJobs. This rebuild retains those executors, existing credentials, provider preferences, memory, voice and Android bridges.

- Root: workspace integration, computer/browser verification, MCP validation, acceptance and packaging audit.
- agent_engine: persistent bounded task graph, Hub/AgentJobs integration and tests.
- vision_engine: hands, calibration, camera worker, synthetic benchmark and tests.
- robot_engine: optional serial/simulation controller, Robot Studio, firmware and tests.

Opening the workspace must not initialize a provider, camera, serial connection or coding subprocess. Existing binaries predate this branch and are not evidence for its behavior.

## Current status

A audit: complete source routing and technology evaluation in PLATFORM_TECHNOLOGY.md.
B workspace: integrated chat/CLI/graph controls, computer panel, hands/robot, session voice controls and opt-in encrypted messages; Qt integration passes.
C task graph: bounded dependencies, six registered roles, per-node approval, delegation API, cancellation, scheduling pause, restart interruption and metadata persistence implemented. General/research share the existing AICommand; their answers are not semantic verification. Token limits use reported usage and cannot guarantee a provider invoice ceiling.
D computer/browser: direct panel integrated, fresh observed target/snapshot checks and result flags tested with fixtures. Real isolated Brave page observation and native UIA SetValue on a separate Qt window pass. Notepad acceptance remains unperformed.
E hand engine: One Euro, temporal gates, profiles, calibration and bounded latest-frame delivery implemented/tested. Physical camera accuracy is unmeasured; arbitrary trained gesture classifiers are not implemented.
F robot: Studio, six faces, graph adapter, simulation, optional lazy serial and reference firmware implemented. Physical operation and firmware compile remain unverified.
G routing/memory/MCP/voice/Android: explicit provider fallback opt-in, schema validation, permission rechecks, session mute and DPAPI messages implemented. Existing memory/voice/Android bridge retained; 10 companion bridge tests pass. No new Android graph UI/APK or redesigned memory retrieval subsystem is delivered here.
H verification/packaging: local source and packaged startup checks executed; see PLATFORM_VALIDATION.md. No cloud build, main merge, release or physical operation performed. Full specification acceptance is incomplete.

## Safety and validation

No secrets or account content are copied into this repository. New side effects require the existing session permission and concrete ASK confirmation where applicable. Physical operations deny by default. Tests use temporary directories, synthetic hand data and robot simulation; hardware/account/microphone/camera outcomes remain SKIP until actually exercised. Record exact executed test results in the final validation report.
