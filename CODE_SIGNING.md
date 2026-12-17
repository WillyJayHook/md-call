# Code signing policy

MD Call (МД Связь) is preparing to apply for free Windows signing. No SignPath Foundation certificate has been granted. The 0.3.0 Windows preview is unsigned. A Windows security warning during installation is under investigation.

## Update manifest verification

From 0.4.0, installed clients verify release metadata with a pinned Ed25519 project key and check the package size and SHA-256 before installation. This independent integrity check provides no OS publisher certificate. The private key stays off GitHub. See [update procedures](docs/UPDATES.md).

## Roles and review

The repository owner [WillyJayHook](https://github.com/WillyJayHook) is the sole maintainer, committer, reviewer for outside contributions and release approver. External changes require maintainer review. Team members must use multi-factor authentication on GitHub and SignPath. Every signing request requires an explicit manual decision by the release approver.

## Proposed signing process

1. Review the commit, build scripts, dependency changes and test results. Resolve unexplained security alerts before submitting a binary for signing.
2. Build from the reviewed commit using [GitHub Actions](.github/workflows/build.yml). Pull requests cannot request signatures. Identify the source commit, workflow run, target architecture and artifact digest for each approval.
3. Request signing only for eligible MD Call artifacts, initially the Windows x64 NSIS installer. Enforce the application product name and release version in signing metadata. Exclude standalone third-party binaries, including LiveKit, Electron and native dependencies, from Foundation signing requests. Any additional signing targets require eligibility review.
4. Verify the resulting Authenticode signature and publish a SHA-256 digest of the final installer. Link this policy from the release page. Report suspected misuse via [private reporting](SECURITY.md).

See the [privacy policy](PRIVACY.md), [release checklist](docs/RELEASE.md) and [Foundation requirements](https://signpath.org/terms).
