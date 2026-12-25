# Code signing

Release installers are not signed yet. The plan is free signing from [SignPath Foundation](https://signpath.org/terms).

The release workflow is ready. It signs a `v*` tag once the repository variable `SIGNPATH_ORGANIZATION_ID` exists.
Until then it builds as before.

## Conditions

[SignPath Foundation's terms](https://signpath.org/terms.html), checked on 2026-12-25.

| Condition | State |
|---|---|
| Public repository, OSI licence | Met. MIT. |
| Released in the form that will be signed | Met. 1.0.0. |
| "Code signing policy" on the home page and download page | [`code-signing-policy.md`](code-signing-policy.md), linked from the README, website footer and release notes. |
| Multi-factor authentication on GitHub and SignPath | On for GitHub. Turn it on for SignPath when the account is made. |
| Verifiable reputation | **Weak.** The repository became public on 2026-12-25, with no stars and no download history. |
| Nothing sent without being asked, or disclosed | Disclosed in the policy. The update check and the Oodle download happen by themselves. |
| No proprietary parts | Nothing proprietary ships. Oodle is downloaded on the user's PC (see [`licences.md`](licences.md)). |

Keep the policy's connection table in step with the code. Every release notes file links the policy.

## If SignPath refuses

Checked on 2026-12-24.

| Option | Cost | Catch |
|---|---|---|
| [Certum Open Source, cloud](https://shop.certum.eu/open-source-code-signing-on-simplysign.html) | €49 | Shows "Open Source Developer" and your legal name. Valid 460 days at most. Signing needs a phone app, so the workflow would need changing. |
| [Microsoft Store, MSIX](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) | Free | Store installs only. Needs a new package format. The website's `.exe` stays unsigned. |
| Other OV or EV certificates | $150 a year or more | No better with SmartScreen than Certum. |

Azure Artifact Signing takes individual developers only from the United States and Canada.
A newly signed program can still show a SmartScreen warning until it has built reputation
([Microsoft](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)).

## Application

The form is at [signpath.org/apply](https://signpath.org/apply). Fields read on 2026-12-25.

| Field | Answer |
|---|---|
| Project Name | Satiscope |
| Repository URL | https://github.com/douwekoot/Satiscope |
| Homepage URL | https://satiscope.app |
| Download URL | https://github.com/douwekoot/Satiscope/releases/latest |
| Privacy Policy URL | https://docs.satiscope.app/code-signing#privacy |
| Wikipedia URL | empty |
| Tagline | A companion app for Satisfactory that shows your factory's state, problems and map. |
| Category | Gaming |
| Description | Satiscope is a companion app for the game Satisfactory on Windows. It reads your factory through the Ficsit Remote Monitoring mod and shows its state, what is wrong with it and a map, on your own PC. It is a free hobby project under the MIT licence. |
| Reputation | New project: public and first released as 1.0.0 on 25 December 2026, so there are no stars or download figures to show yet. Website with a demo: https://satiscope.app. Documentation: https://docs.satiscope.app. Video: https://youtu.be/ySl-VCi8t2w. Releases and history: https://github.com/douwekoot/Satiscope |
| Maintainer Type | Independent community project (no formal organization) |
| Build System | GitHub Actions |
| First Name, Last Name, Email | Your own. Never stored here. |
| Company Name | empty |
| Primary Discovery Channel | Your own answer |

Tick the code of conduct and the data processing boxes. The newsletter box is optional.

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
