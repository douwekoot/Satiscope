# Security

## Check your download

Get Satiscope only from [satiscope.app](https://satiscope.app) or this repository's
[releases](https://github.com/douwekoot/Satiscope/releases). Releases are built by GitHub Actions from the tagged source
(`.github/workflows/release.yml`), not on a personal PC.

Releases after 1.0.0 carry a build attestation. With the [GitHub CLI](https://cli.github.com) installed and signed in:

```powershell
gh attestation verify Satiscope-Setup.exe --repo douwekoot/Satiscope
```

It passes only for a file this repository's workflow built. For 1.0.0, compare this command's result with the `.sha256`
file on the release:

```powershell
Get-FileHash Satiscope-Setup.exe
```

The installer is not code-signed yet ([docs/code-signing-policy.md](docs/code-signing-policy.md)).

## Report a problem

Use **Report a vulnerability** on the repository's
[Security tab](https://github.com/douwekoot/Satiscope/security). Please don't open a public issue for it.
