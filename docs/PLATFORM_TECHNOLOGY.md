# Platform technology decision · 2026-11-05

Package metadata was fetched from primary PyPI JSON endpoints without installing candidates. Exact versions, Python constraints, release upload dates, wheel names/sizes and license metadata are retained in [dependency-metadata.json](benchmarks/dependency-metadata.json). Run `python scripts/platform_dependency_audit.py` to refresh. These are research candidates, **not** a runtime upgrade manifest. Wheel size is not a measured idle RAM figure. No comparative runtime/resource benchmarks were performed on rejected frameworks.

## Agent frameworks

**LangGraph 1.2.20**: MIT, Python >=3.10, recent upload on the audit date. Its graph/checkpoint model is suitable, but introducing LangChain state/provider abstractions alongside the existing orchestrator would create two execution owners. Retain the local bounded metadata scheduler around existing executors. Windows suitability is inferred from Python packaging, not verified by an installed test. Integration cost medium/high; persistence must exclude credentials and side-effect replay. [Source](https://github.com/langchain-ai/langgraph).

**OpenHands SDK 1.60.1**: MIT (repository LICENSE), Python >=3.12. Actively released on audit date. An alternative for isolated coding agents, but a second sandbox/runtime and provider integration would substantially increase packaging and resource costs. Container/Linux-oriented workflows require additional Windows validation. Retain existing CLI worktrees and account adapters. [Source](https://github.com/OpenHands/software-agent-sdk).

**AutoGen AgentChat 0.7.5**: MIT, Python >=3.10; last package upload 2025-09-30. Upstream now describes the project as archived and recommends Microsoft Agent Framework; the README also retains older maintenance-mode wording. Do not add an archived orchestration dependency to a new desktop rebuild. [Primary status and migration notice](https://github.com/microsoft/autogen).

**CrewAI 1.15.35**: MIT-style permission grant in upstream LICENSE, Python >=3.10,<3.14, recent release. Python packaging is compatible with the selected 3.12 runtime; Windows behavior is untested here. Agent/provider/memory abstractions would duplicate existing services, and add dependency/model call overhead. Reject for this integration. [Source](https://github.com/crewAIInc/crewAI).

**OpenClaw 2026.11.1**: MIT; primary npm metadata requires Node >=24.16,<25 or >=26.1. It is a separate assistant product, not a Python component. Adopting its gateway/session model expands the attack surface, installation size and account exposure. No adoption or subprocess bridge. Version/platform data: [npm manifest](https://registry.npmjs.org/openclaw/latest), [repository](https://github.com/openclaw/openclaw). Windows support was not executed; inspect upstream setup rather than assuming native support from the OS-independent package field.

## Computer and browser

**pywinauto 0.6.9**: BSD-3-Clause, Windows-specific; package metadata does not declare a Python minimum. Last upload 2025-01-06, slower release cadence. It could simplify UIA/Win32 wrappers, but native comtypes UIA already exists with bounded node snapshots. Reuse that adapter to avoid another automation stack; validate generated COM wrappers during Windows packaging. No pywinauto runtime added. [Source](https://github.com/pywinauto/pywinauto).

**Playwright 1.64.1**: Apache-2.0, Python >=3.10, actively maintained; wheel metadata includes Windows builds. Locators and browser isolation fit the design. Browser installation/update size and introducing a parallel lifecycle outweigh replacement benefits now. Retain Selenium with a separate Brave profile, fresh observed selectors, bounded queues and explicit mutation permission. This is not a claim of Chromium network sandboxing: the HTTPS/DNS URL check is an application guard; page subresources and redirects are controlled by Chromium, and a post-navigation check cannot prevent an already-sent request. No personal profile/cookies are copied. [Source](https://github.com/microsoft/playwright-python).

**browser-use 0.13.14**: MIT, Python >=3.11,<4. Actively released. Browser-agent/provider dependencies, browser installation, optional hosted services and implicit navigation loops add cost and permission complexity. No hosted account or new LLM loop installed. Local locator adapter is sufficient. [Source](https://github.com/browser-use/browser-use).

**OpenAdapt 1.20.0**: MIT per current PyPI metadata, Python >=3.10, recent upload. Recorder/automation is a separate workflow with potentially sensitive screen/input capture and larger integration scope. No recorder installed. Windows correctness and resource use remain unmeasured. [Source](https://github.com/OpenAdaptAI/OpenAdapt).

## Desktop

**PySide6 / Qt Widgets**: retain pinned 6.6.1 for current packaging; current PyPI is 6.12.0 (Python >=3.10,<3.16). LGPL-3.0/GPL/commercial licensing requires retaining Qt license notices and users' library replacement rights as applicable; a closed source application does not remove third-party obligations. Native Windows wheels, existing widget ownership/signals and tested shutdown make this the lowest integration cost. Qt Quick/QML is part of Qt, not a second pip product; GPU scene graph/animation may help a larger redesign but conversion adds a second view model and resource lifecycle. Keep Widgets and stop face animation timers while hidden. [Qt licensing](https://doc.qt.io/qtforpython-6/licenses.html), [Qt documentation](https://doc.qt.io/qtforpython-6/).

**QFluentWidgets 1.11.3** (PySide6-Fluent-Widgets): GPLv3 package; commercial options require checking the vendor's terms. It does not suit the requested proprietary distribution without resolving licensing. No dependency installed. Existing styled Qt widgets support the required anthracite/cyan layout and resizable panes. [Primary source/license](https://github.com/zhiyiYo/PyQt-Fluent-Widgets).

## Vision, serial and limits

See [PLATFORM_VISION.md](PLATFORM_VISION.md) and [PLATFORM_ROBOT.md](PLATFORM_ROBOT.md) for MediaPipe/OpenCV/One Euro/GestureOS and pyserial/Arduino evaluation, pinned/current versions, measurements and hardware skips. Dependencies are imported only when the related capability starts. Optional serial installation is separate from the base desktop build. No models, cloud subscriptions or paid services were provisioned by this work.

Maintainer activity above means observed release metadata/README status, not a guarantee of future support. Resource/security/integration assessments are engineering judgments from the current source architecture; only metrics in the validation artifacts were measured.
