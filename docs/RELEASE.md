# Release checklist

1. Review the dependency lockfile, native modules, redistribution terms and notices. Build from a clean commit. Match the Git tag to the package version and record test results for each target.
2. Test on Windows x64 and both Mac architectures, including macOS 12. Test host migration, multiple screen sources, attachment integrity and offline transcription. Investigate Defender detections before offering Windows binaries.
3. For Windows use a protected signing environment with a certificate store thumbprint in `MD_WIN_CERT_SHA1` or a certificate reference in `WIN_CSC_LINK` with `WIN_CSC_KEY_PASSWORD`. Run `node release.mjs --signed-windows`. Verify Authenticode signatures and publisher identity on the installer, app and LiveKit executable. Public builds have no access to signing credentials.
4. For Mac distribution, arrange Developer ID signing and notarization separately. Current development builds use ad hoc signatures.
5. Calculate SHA-256 digests after signing. Review the draft, describe unsupported platforms and publish only verified artifacts. Never attach local profiles, real meeting data or signing material.

## SignPath preparation

The project uses Apache-2.0. Before applying, review [SignPath Foundation requirements](https://signpath.org/terms), document dependency licenses and build provenance, and identify actual reviewers and release approvers. Keep the signing job separate from untrusted pull requests. No signing service has approved this project. Follow the [Code signing policy](../CODE_SIGNING.md). Add provider attribution only after enrollment. The certificate-based command above is for an independently acquired certificate. Foundation signing requires a separate integration and scope review.

## Windows LAN acceptance test

Use clean Windows x64 test machines with Defender and Windows Firewall enabled. Test a trusted private LAN separately from public and managed networks. Keep the 0.3.0 security warning under investigation until the Windows detection details are available.

1. Install for the current user. Expect no new firewall rules. Join an existing LAN room with internet discovery disabled. Verify chat, media and file transfer. The guest should have no LiveKit server process unless automatic standby was explicitly enabled.
2. On a clean machine install for all users in the default folder and decline LAN setup. Check that no new rules were created. Repeat accepting LAN setup. In Windows Defender Firewall with Advanced Security, verify exactly four inbound allow rules named with the prefix `app.mdcall.desktop.LAN.v1.`. Check the two executable paths, ports in the README, Private profile and LocalSubnet scope.
3. Start a meeting, join by private ID from a second computer, then transfer hosting to another configured host. Check the user settings survive a restart. Confirm media and chat work. Record any prompt with the affected executable name and network profile.
4. Verify no rule covers the Public or Domain profiles. Existing administrator blocks should be unchanged. Uninstall and verify the four installer rules are gone. Repeat the test after upgrading from the previous per-user version.
5. In a separate internet call verify NAT behavior. Local subnet rules alone do not guarantee connectivity across networks.

For UI simulation on a development desktop, build the client and run `npx --no-install electron tests/windows-options.cjs`. This checks the client defaults against simulated installation states. It does not modify the operating system firewall.
