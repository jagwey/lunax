# FAQ

## What is Lunax?

Lunax is a personal multi-agent AI operating environment that runs your local coding and automation harnesses (Claude Code, Codex, Antigravity, Cursor, OpenCode, Grok Build, Kiro, Pi, Muse Code, fx, and ACP agents) behind one fast workspace across **Windows Desktop**, **Web**, and **Android**.

## Can I use Lunax with my existing subscriptions?

Yes. Lunax drives the local provider CLIs and accounts already authenticated on your machine. It does not resell tokens.

## How do I use Lunax remotely or from my phone?

Run Lunax on your desktop or host machine, enable network access or Tailscale in **Settings > Sharing & access**, and pair the Android companion app (`com.jagwey.lunax`) or a remote browser via QR code or pairing link. Your desktop stays the execution host while your phone acts as a live remote controller. See [Remote access](./remote-access.md).

## Does Lunax include camera / hand gesture control?

Yes. **Lunax Vision v2** runs as an isolated sidecar (`native/lunax-vision`) with 3D palm-plane normalization, OneEuro filtering, pre-pinch freeze, FaceGuard/GameGuard protection, and an instant hardware camera kill (`E-STOP`). See [Lunax Vision v2 Technical Architecture](../LUNAX_VISION_V2_PROPOSAL.md).

## Does my code or camera feed leave my machine?

No. Your code and prompts go directly from your machine to whichever AI provider you choose. Camera frames stay strictly in local memory and are never uploaded or written to disk.

## How do I clean up Git worktrees?

Open **Settings > Worktrees > Cleanup** to enable automatic cleanup or prune old thread worktrees on demand. See [Project settings](./project-settings.md#storage-cleanup).

## Is there voice input?

Yes. Lunax supports local dictation on desktop/web and on-device speech input on Android. See [Voice input](./voice-input.md).

## Why is a provider CLI not showing up?

Make sure the provider CLI is installed, on `PATH` on the host machine running Lunax, and authenticated (for example `claude auth login` or `codex login`). You can also set an explicit binary path in provider settings. See [Install](./install.md#providers).
