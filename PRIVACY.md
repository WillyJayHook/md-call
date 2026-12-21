# Privacy policy for MD Call (МД Связь)

This policy describes the desktop client and its default meeting services. It applies to the 0.6.6 preview. You can use local recording transcription without joining a call.

## Optional organization and recurring rooms

The desktop client stores the personal room ID, organization ID and organization name preference (your display name) in a local file encrypted using Electron safeStorage. Short invitations encode the private meeting ID locally. No URL shortening provider receives them. A recurring room reuses its key until you replace the link.

Closing the window keeps the app running, including enabled organization presence, calls and volunteer relay activity. Lobby preview capture stops. Confirming background operation during a meeting keeps active media, screen sharing and recording running. Use **Выйти из приложения** in the tray or menu bar to quit.

Creating or joining an organization enables automatic presence while the app runs with internet discovery on, including after relaunch. HyperDHT peers can observe network addresses, timing and a shared lookup topic. They may retain encrypted signed records containing a display name and timestamp. The client treats records older than 85 seconds as expired. Anyone with the organization ID can decrypt names and publish a self-selected name. Leaving stops publication and removes local membership. It cannot erase copies retained by other parties. Reactions are temporary encrypted meeting messages.

## Calls within an organization

With organization presence active, the app advertises its ability to receive calls. A call uses an encrypted HyperDHT connection to the selected device. Peers may see each other’s network address. The receiving app shows the caller’s chosen name and may restore a minimized window. Participants can decline, cancel, or let a call expire. Only after acceptance does the caller create and send a fresh meeting credential over that connection. Joining uses the microphone and camera settings from the preview. The app does not upload call history. Connection diagnostics include call stages and their timestamps.

## Connection diagnostics

The app keeps up to 500 connection events in memory per window until you clear them or quit. You can preview and save a JSON report. It includes UTC timestamps, app and OS versions, CPU architecture, connectivity settings, route types, stages, outcomes and some timings. It excludes names, network addresses, raw errors, invitations, meeting identifiers, keys and call content. The app does not upload the report. Times and device details may identify a session when combined with other data. Share reports only with people you trust. Clearing the log leaves exported files on disk.

## Local data

- The app remembers your display name and optional photo in local browser storage. Edit the profile to change the name or remove the photo. The local calendar stores meeting titles, dates and private IDs using Electron safeStorage. Delete individual events in the calendar.
- The meeting ID, short link and full link each grant access to the meeting. Clipboard history and OS clipboard sync may retain invitations or copied transcripts.
- The chat holds messages and attachments in memory during the meeting. Files you save remain on disk. Other participants may save or forward what they receive.
- Live transcription is off by default. When you start it, a participant attribute signals this to the meeting, including the host. Clients from 0.6.4 show the indicator. Inform participants before starting. The client processes active local microphone and decrypted meeting audio in memory, estimates speaker names from microphone activity and displays the text only on your computer. It does not create an audio or video file unless you separately record the call. Minimizing or hiding the meeting keeps transcription running. Stopping or leaving ends capture, with queued speech processed locally. The transcript remains available in the app until replaced or you quit. Copies and exported text may contain names.
- Whisper Tiny comes with the app. In the standard build, clicking **Скачать Small** downloads the optional model from Hugging Face. Hugging Face and its delivery services receive your network address, request headers and model file paths. Audio and transcripts stay on your computer. The verified model files remain in the speech folder of your app profile for offline use.
- Recording saves a WebM file locally. Whisper Small and Tiny process audio locally. The app remembers the model preference on the device. While recording, the app estimates active microphones and keeps their display names and time intervals in memory for the latest recording until replacement or restart. This timeline is not written into the WebM. Speaker labels may appear in copied or exported text. Imported recordings have no associated timeline. The transcription feature does not upload the recording. Exported text and recordings stay in the folder you choose until you remove them. Seek permission before recording.
- Use Windows Settings → Apps → Installed apps to uninstall the client, or quit and move the macOS app to Trash. Uninstalling may leave profile data and saved files behind. Remove those separately if needed.

## Software updates

By default, the packaged client checks GitHub Releases on startup and downloads a matching newer installer from GitHub and its content delivery network. GitHub receives the network address, request headers and requested file paths, which can indicate the release, platform and CPU architecture. The updater does not transmit meeting IDs, profile data, recordings or transcripts. The verified installer is cached in the application data directory. Disable startup checks in settings for subsequent launches. Manual checks use the same services. LAN discovery settings do not control software updates. See the [GitHub privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Information exchanged during meetings

Meeting participants receive your display name, shared profile image, media you enable, messages, files and call status. A participant may host the meeting or prepare to take over. End-to-end encryption protects media from the forwarding server. Participants, including a host who joins the call, can access shared content. Hosts and network operators may see connection addresses, timing and traffic volumes. Signaling services can see room identifiers and participant metadata.

LAN discovery uses multicast. Internet discovery is on by default. When you create or join a meeting with this option enabled, [HyperDHT](https://github.com/holepunchto/hyperdht) peers can see network addresses and derived discovery identifiers. These nodes are independently operated. MD Call does not control their logs or retention. The default [Cloudflare STUN service](https://www.cloudflare.com/privacypolicy/) receives network address information to help establish connectivity. Turn off **Поиск через интернет** in connection settings before joining or creating a local meeting to avoid the app's public discovery services.

In internet mode, participants who enable hosting can also forward encrypted traffic for other participants in the same meeting. A forwarding participant can observe connection metadata and uses additional bandwidth. Hosting permission can be turned off in connection settings before joining. The desktop process keeps a random guest credential in memory to resume a connection to the same pinned host. It is not included in the invitation.

In version 0.5.0, internet mode enables **Сеть клиентов** by default. Hosts look up volunteers and maintain control connections to up to two clients outside the meeting. Volunteers can observe peer IP addresses, derived identifiers, connection times, sizes and traffic patterns. They can disrupt forwarding. The app does not give them your invitation, room name, display name, chat contents or media keys. The underlying DHT is public. Turn off **Сеть клиентов** before joining to disable this route.

**Помогать другим встречам** is a separate, optional setting, off at startup. When enabled the client announces its availability and forwards encrypted traffic between other clients while the app runs, including while idle. This makes its network address visible and uses bandwidth and power. The status bar shows the active channel count and aggregate forwarded bytes. Stop forwarding using **Остановить** or close the app. No TURN credentials are collected.

A separately configured backup service can receive the room identifier, name and network information. Check its operator's privacy policy before using it. No backup endpoint is bundled in the default installer.

For questions, use the [project issue tracker](https://github.com/WillyJayHook/md-call/issues) without personal information. Report security issues through [private reporting](SECURITY.md). GitHub handles site activity under its [privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
