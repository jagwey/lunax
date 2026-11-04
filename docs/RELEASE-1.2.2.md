# REI 1.2.2

## Highlights

- Modern Aurora visual theme shared by the main HUD and Settings dialog.
- Improved typography, spacing, focus states, tabs, inputs, and cards.
- Redesigned animated REI reactor with pulse, sweep, orbit, and active-state accents.
- Kazuha-inspired wind traversal effects for mascot movement, while preserving original project artwork.
- Compact command console layout for 960px-wide windows.
- Voice/TTS and Windows UI smoke validation completed with mocked devices and credentials.

## Safety

Computer access remains explicit and session-scoped. Windows UAC and destructive-action confirmations are not bypassed, and REI does not silently grant unrestricted administrator control.

## Validation

The Windows and Ubuntu core suites, Windows desktop UI smoke suite, settings/TTS smoke checks, and compile checks passed in CI.