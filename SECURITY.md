# Security and privacy

Report suspected vulnerabilities privately through [GitHub security advisories](https://github.com/WillyJayHook/md-call/security/advisories/new). Include a minimal reproduction, version and operating system. Never include a real invitation, recording, personal data or production credentials.

## Trust boundaries

- A meeting ID or full invitation is a bearer secret. Create a new meeting if it leaks. Removing an attendee does not rotate the key. The comparison code checks the shared secret, not participant identity.
- Clients encrypt media before publishing. The signaling service sees participant and network metadata and can disrupt the meeting. Participants can record, copy data or impersonate a display name. Only install software from a trusted source.
- Internet discovery contacts public HyperDHT nodes and STUN servers. A participant's IP address can be visible to others. A host accepts incoming network connections. Direct connectivity and host recovery are best effort.
- OS credential storage protects the local calendar. Profile data, downloaded attachments, exported transcripts and recordings require local device protection. Chat history is session-only. Open attachments only from trusted sources.
- The sample token API and Docker Compose configuration are for development. Require authentication, room authorization, rate limits and TLS before exposing any endpoint. Never distribute backend signing keys with the client.

The project has not undergone an independent security audit. For a Windows security alert, record the exact warning and affected file. Keep quarantined files isolated. Do not disable antivirus or firewall protections.
