# Release checklist

1. Review the dependency lockfile, native modules, redistribution terms and notices. Build from a clean commit. Match the Git tag to the package version and record test results for each target.
2. Test on Windows x64 and both Mac architectures, including macOS 12. Test host migration, multiple screen sources, attachment integrity and offline transcription. Investigate Defender detections before offering Windows binaries.
3. For Windows use a protected signing environment with a certificate store thumbprint in `MD_WIN_CERT_SHA1` or a certificate reference in `WIN_CSC_LINK` with `WIN_CSC_KEY_PASSWORD`. Run `node release.mjs --signed-windows`. Verify Authenticode signatures and publisher identity on the installer, app and LiveKit executable. Public builds have no access to signing credentials.
4. For Mac distribution, arrange Developer ID signing and notarization separately. Current development builds use ad hoc signatures.
5. Calculate SHA-256 digests after signing. Review the draft, describe unsupported platforms and publish only verified artifacts. Never attach local profiles, real meeting data or signing material.

## SignPath preparation

The project uses Apache-2.0. Before applying, review [SignPath Foundation requirements](https://signpath.org/terms), document dependency licenses and build provenance, and identify actual reviewers and release approvers. Keep the signing job separate from untrusted pull requests. No signing service has approved this project. Follow the [Code signing policy](../CODE_SIGNING.md). Add provider attribution only after enrollment. The certificate-based command above is for an independently acquired certificate. Foundation signing requires a separate integration and scope review.
