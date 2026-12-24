# Code signing

Release installers are not signed yet. The plan is free signing from [SignPath Foundation](https://signpath.org/terms).

The release workflow is ready. It signs a `v*` tag once the repository variable `SIGNPATH_ORGANIZATION_ID` exists.
Until then it builds as before.

## Before applying

SignPath Foundation asks for these:

- A public repository under an OSI licence.
- A released installer in the form that will be signed. `0.1-a2` counts once the repository is public.
- The "Code signing policy" below in the README.
- Multi-factor authentication on GitHub and SignPath.
- A "verifiable reputation". A project that was just made public may be refused.

The fallback, Azure Artifact Signing, takes individual developers only from the United States and Canada
([quickstart](https://learn.microsoft.com/azure/artifact-signing/quickstart)).

## Text for the README

Add this when applying.

> ## Code signing policy
>
> Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
> [SignPath Foundation](https://signpath.org).
>
> Committers, reviewers and approvers: [@douwekoot](https://github.com/douwekoot).
>
> ### Privacy
>
> Satiscope has no telemetry and no account. It connects to other computers only for these:
>
> - GitHub, to look for a new version every 6 hours. `updates.enabled: false` in the settings file turns it off.
> - The Satisfactory wiki, for the map and icons, when you choose that in the installer.
> - GitHub, to set up Satisfactory Mod Manager, when you choose to install the FRM mod.
> - GitHub, for Oodle from OodleUE, the first time building models are read from your game.
> - GitHub, for cloudflared and the plugin list, when you turn those on.
> - Your own tunnel, Discord webhook and dedicated server, when you set them up.
>
> Uninstall Satiscope from Windows Settings > Apps.

## Application

The form is at [signpath.org/apply](https://signpath.org/apply). Its fields could not be read in advance, so these are
the answers to copy from.

| Question        | Answer                                                                                     |
|-----------------|--------------------------------------------------------------------------------------------|
| Project name    | Satiscope                                                                                  |
| Repository      | https://github.com/douwekoot/Satiscope                                                     |
| Website         | https://satiscope.app                                                                      |
| Download page   | https://github.com/douwekoot/Satiscope/releases                                            |
| Licence         | MIT                                                                                        |
| Description     | A local companion app for the game Satisfactory. It shows your factory's state, problems and map on your own PC, read through the Ficsit Remote Monitoring mod. |
| What is signed  | The Windows installer, its uninstaller, `Satiscope.exe` and `BuildingExport.exe`           |
| How it is built | GitHub Actions on GitHub-hosted Windows runners (`.github/workflows/release.yml`)          |
| Third parties   | Electron and npm libraries under MIT-compatible licences (`THIRD-PARTY-NOTICES.txt`)       |
| AI use          | Much of the code was written with AI coding agents. The app itself contains no AI.         |

## After approval

1. In SignPath, create the project `Satiscope` with the signing policy `release-signing`, and link GitHub as the
   trusted build system.
2. Add the two artifact configurations below.
3. In the GitHub repository, add the secret `SIGNPATH_API_TOKEN` and the variable `SIGNPATH_ORGANIZATION_ID`.
4. Push a `v*` tag. Approve both signing requests in SignPath, each within 40 minutes.

`app-files`:

```xml
<artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
  <zip-file>
    <pe-file path="Satiscope.exe" product-name="Satiscope">
      <authenticode-sign/>
    </pe-file>
    <pe-file path="BuildingExport.exe" product-name="Satiscope">
      <authenticode-sign/>
    </pe-file>
    <pe-file path="*.e32">
      <authenticode-sign/>
    </pe-file>
  </zip-file>
</artifact-configuration>
```

`installer`:

```xml
<artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
  <zip-file>
    <pe-file path="Satiscope-Setup-*.exe" product-name="Satiscope">
      <authenticode-sign/>
    </pe-file>
  </zip-file>
</artifact-configuration>
```

The signed build has never run. The first tag is its test, and the draft release lets you check it before anyone
sees it.
