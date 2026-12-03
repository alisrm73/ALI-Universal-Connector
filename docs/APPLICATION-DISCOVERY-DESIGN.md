

## Step 4 implementation — Android PackageManager discovery source

`AndroidPackageDiscoverySource` is implemented in `src/sources/android-package-discovery-source.js`.

- It accepts an explicit `listInstalledApplications({ signal })` callback supplied by a native Android host adapter.
- The callback is the integration boundary for Android `PackageManager` queries and Android package-visibility rules. The Node.js core does not invoke shell commands or query Android APIs directly.
- It validates package identifiers, labels, optional version names, enabled/launchable flags, declared intent actions, duplicate package records, and a maximum of 500 records.
- It emits bounded metadata and evidence for package installation, launchability, and declared intent actions.
- It deliberately reports no MCP/HTTP capabilities based solely on installation or intent actions. Protocol capability must be verified separately.
- Disabled applications and packages without declared integration intents remain visible as candidates with explicit setup requirements.
- It does not launch applications, connect to endpoints, register connectors, or grant permissions.
- Cancellation is passed to the host callback and checked before processing results.

The focused tests are in `test/android-package-discovery-source.test.js`.

**Important device boundary:** this source is an adapter contract and metadata normalizer, not a native Android implementation. A real Android host must still implement the callback using `PackageManager` and declare the appropriate package visibility in its Android manifest. Until that host exists and is exercised on-device, automatic scanning of installed Android packages is not considered operational.
