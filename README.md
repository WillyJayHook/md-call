# МД Связь · MD Call

[Русский](README.ru.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Apache 2.0](LICENSE) · [Code signing policy](CODE_SIGNING.md) · [Privacy policy](PRIVACY.md)

Video meetings for macOS and Windows. One participant hosts a LiveKit server. When that participant leaves, another computer can take over. Recordings, transcripts and the meeting calendar stay on the computer that created them.

![MD Call lobby with camera and microphone controls](docs/images/ui-lobby.png)

**Experimental release.** The interface is in Russian. Rooms are capped at 50 participants. A full 50-person call has yet to be tested. Host upload bandwidth, CPU and network reachability affect capacity.

## Start a meeting

1. Build the client below. Set your display name and optionally choose a photo. Check the microphone and camera before joining.
2. Select **Создать встречу** to start now or **Календарь** to schedule a meeting. Open a scheduled meeting manually at the agreed time.
3. Share the short link, private ID or complete invitation over a trusted channel. Guests paste it into **Ссылка или ID встречи**. Anyone with the ID or link has the meeting secret.
4. Use the shield button to compare verification codes over a separate trusted channel.

Use **Постоянная ссылка** to copy or start a recurring room on the same computer. Replace the link before the next meeting if membership changes. Version 0.6.0 decodes short invitations locally. The shield menu offers the full link for older clients. Choose **Реакции** for temporary emoji reactions.

Use **Организация** to generate or enter a shared group ID. Clients sharing it can see each other's display names while internet discovery is enabled. Keep the ID private. Names are self-selected and group membership does not grant meeting access.

With both clients on 0.6.1 or later, select **Позвонить** next to a member in **Организация**. The recipient can accept or decline. Both apps must be running and able to establish a direct HyperDHT connection. After acceptance the caller hosts a fresh meeting. Check the preview controls for the initial microphone and camera state.

From 0.6.2, closing the window keeps the app available in the Windows notification area or macOS menu bar. Incoming calls reopen the window. Closing the lobby stops preview capture. During meetings, confirming the prompt keeps active media and recording running. Use **Выйти из приложения** in the icon menu to quit.

![Encrypted meeting chat with a downloadable attachment in a test room](docs/images/chat.png)

| Feature | Behavior |
| --- | --- |
| Host transfer | Clients can prepare a standby host. Media may pause during reconnection. Screen sources are reused while capture permission remains active. |
| Screen sharing | Several participants can share at once. One participant can share multiple sources. |
| Chat | Current participants receive encrypted messages and attachments. Files are limited to 10 MiB each and 64 MiB total per client per call. Download before leaving. |
| Recording | Record locally to WebM with participant consent. A host transfer keeps the same recording open while the recorder stays connected to the app. |
| Live transcription | During a meeting, open the document icon at bottom left and click **Начать**. Captions are local and delayed. Click them for the transcript and TXT export. Version 0.6.4 and later shows who enabled transcription. |
| Transcription | Open **Расшифровка** after recording. Tiny works offline by default. For higher accuracy, select Small and click **Скачать Small** once (252 MB). For the latest in-app recording, approximate speaker labels use microphone activity. Imported files have no speaker labels. Edit and export TXT. |

## Run from source

Use Node.js 24 with npm, Go 1.27 and Git. On macOS install Xcode command line tools. Run the following in a fresh checkout.

```sh
npm ci
npm run build:host
npm start
```

The build downloads the pinned LiveKit Go module and verifies [Whisper Tiny](build/speech/SHA256.txt) using SHA-256. The client downloads [Small](build/speech/small-SHA256.txt) from Hugging Face only on request, verifies each file and caches it for offline use. Set `MD_BUNDLE_SMALL=1` when building to include both models for fully offline installation. Native host builds require the corresponding operating system and architecture.

## Test and package

```sh
npm test
npm run smoke:features
npm run smoke:internet
```

The smoke tests require a graphical desktop and the local host binary. Use an isolated test account. The internet test simulates NAT and host failure on one machine.

| Target | Build command |
| --- | --- |
| Windows x64, development | `npm run release -- windows-amd64` |
| Windows x64, signed | `node release.mjs --signed-windows` |
| macOS 15+ | `npm run release -- darwin-arm64` or `npm run release -- darwin-amd64` |
| macOS 12–14 | `npm run release:monterey` on macOS with Python 3, Node headers and Xcode |

Local installers are generated under `release/`. See the [release checklist](docs/RELEASE.md) for signing and verification. Development builds are unsigned on Windows and ad hoc signed on macOS. Windows security warnings for the 0.3.0 installer are under investigation. Keep OS protections enabled.

## Updates from GitHub Releases

Install 0.4.0 or later manually once. On startup the packaged app checks the latest stable GitHub release, verifies a project-signed Ed25519 manifest and downloads the matching installer. Restart from the lobby when ready. Disable startup checks or check manually in settings. The check is independent of the internet discovery switch.

The maintainer can run `npm run updates:prepare` to sign all five final artifacts or `npm run updates:draft` to prepare a draft in GitHub Releases. Only stable releases marked Latest reach clients. See the [release checklist](docs/RELEASE.md) and [update guide in Russian](docs/UPDATES.md).

## Windows installation

The all-users installer offers to configure LAN hosting in the default Program Files directory. This requires administrator approval. Rules are limited to the two installed executables, the Private profile and local subnet. They cover discovery (UDP 17939), signaling (TCP 17940) and media (TCP 17941, UDP 17942 and 49000–49999). Uninstall removes those rules. Existing Windows blocks and organizational policy still apply. Internet connections and public networks may still trigger prompts.

Per-user setup makes no firewall changes. Without the LAN setup marker, automatic standby hosting starts disabled on Windows. The connection settings remember an explicit choice. Starting a meeting yourself can still launch LiveKit.

## Network and privacy

LiveKit forwards end-to-end encrypted media. A participant who hosts a meeting can hear it like any other participant. Internet discovery uses public HyperDHT bootstrap nodes and STUN. These services can see network metadata. Disable internet discovery for LAN-only operation. Eligible participants can forward encrypted traffic to the current host when a direct route fails. Version 0.5.1 can reuse the verified HyperDHT connection for admission and retry discovery once if the route fails. The application also supports an optional encrypted route through a volunteer client outside the meeting. Internet mode enables discovery of these clients by default. Forwarding other meetings is opt-in for each launch. A two-person meeting with no direct path needs a third, mutually reachable client. The network requires UDP connectivity to HyperDHT and cannot guarantee service on restrictive VPNs. No TURN account is required. An optional backup server requires separate deployment and configuration.

Read the [security model](SECURITY.md) before sharing invitations or deploying a server. The [Russian manual](README.ru.md) covers routing, host election and troubleshooting.

## License

Original project code is licensed under [Apache License 2.0](LICENSE). Dependencies and model files retain their own licenses. See [third-party notices](build/notices), the npm lockfile and the LiveKit license copied by the host build.
