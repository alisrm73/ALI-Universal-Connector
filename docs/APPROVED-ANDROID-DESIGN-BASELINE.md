# ALI CONNECTOR — APPROVED AND FROZEN ANDROID DESIGN BASELINE

- Approval date: 2026-12-07
- Owner decision: **Approved**
- Status: **FROZEN — canonical product/design reference**
- Branch: `main`
- App name and launcher label: **Ali Connector**
- Logo wordmark: **ALI CONNECTOR**
- Tagline: **Connect • Control • Secure**
- Language direction: Arabic-first, RTL, with the brand name in English.

## 1. Authority and change control

This document records the owner's explicit approval of the visual design shown in the approved conversation mockup. It is the single canonical reference for the Android app's brand and UI.

- Do not redesign, re-theme, rename, rearrange, add navigation destinations, or substitute another mockup.
- Do not revive earlier proposed palettes, screen arrangements, icon treatments, or branding text where they conflict with this baseline.
- Any change to this baseline requires the owner's explicit approval before implementation.
- Existing technical/security contracts, tests, and engine behavior remain valid supporting requirements; this design approval does not waive them.
- Historical documentation and Git history are preserved. Superseded visual proposals are not active specifications and must not be used to change the approved design. No project history is to be erased.

## 2. Approved brand identity

- Product name: **Ali Connector**
- Logo wordmark: **ALI CONNECTOR**
- Tagline: **Connect • Control • Secure**
- Keep the original intertwined metallic chrome/silver and deep-blue AC monogram recognizable, preserving its proportions, reflections, depth, and identity.
- Remove the old “AC Access Center” wording from the logo artwork and use “ALI CONNECTOR”.
- The app launcher label must be “Ali Connector”.
- The in-app logo, splash artwork, and launcher icon must share the same AC identity. The launcher artwork must remain legible at small Android icon sizes; the launcher label carries the full product name.

## 3. Approved visual system

The approved mockup's palette is the design source of truth:

| Token | Value | Use |
|---|---|---|
| Background | `#F7F9FC` | Main app background |
| Surface | `#FFFFFF` | Cards and navigation surfaces |
| Primary blue | `#2457D6` | Primary actions, selected navigation |
| Main text | `#172B4D` | Titles and important text |
| Secondary text | `#65748B` | Supporting labels |
| Teal | `#13A88A` | Integration/status accent |
| Yellow | `#F2B544` | Supporting accent |
| Red | `#D94343` | Error/destructive status |
| Borders | `#E5EAF2` | Subtle card and field boundaries |

Style rules:
- Bright, very light background; white rounded cards; subtle shadows and thin borders.
- Calm, clear spacing and readable typography; no crowded screens.
- Arabic RTL for app navigation, labels, and content.
- Blue is the primary interaction color. Teal, yellow, and red are status/support accents, not competing primary colors.
- Keep the chrome-blue AC logo as supplied; do not redraw it into a different symbol.

## 4. Approved screen composition

### Splash screen
- Pale background with the original chrome-blue AC emblem centered.
- “ALI CONNECTOR” directly below the emblem.
- Tagline “Connect • Control • Secure” below the brand name.
- Minimal loading indicator near the lower area.
- Decorative flowing blue, yellow, and red bands only as shown in the approved mockup.

### Home screen
- Compact top header: AC logo, “Ali Connector”, Arabic subtitle “إدارة الاتصالات”, and settings icon.
- Clear system status card.
- Welcome heading and one prominent blue action: “اكتشاف التطبيقات”.
- Three simple list cards: التطبيقات، التكاملات، الموافقات.
- A compact “آخر النشاطات” area.
- Four-item bottom navigation only: الرئيسية، التطبيقات، التكاملات، الإعدادات.

### Other destinations
- Applications: search and discovered applications list.
- Integrations: integration list and details.
- Settings: language, appearance, security, and app information.
- Approval details and activity history open contextually from the relevant screens; they are not extra bottom-navigation destinations.

## 5. Approved launcher icon and logo usage

- Use the approved AC monogram with the “ALI CONNECTOR” wordmark for brand/splash artwork.
- Use the AC monogram as the main adaptive launcher foreground so it remains clear at small sizes; use the approved light background and restrained brand accents.
- Android launcher display name: “Ali Connector”.
- Provide Android adaptive icon foreground/background and required density resources during the asset implementation phase.
- Do not put the tagline in the launcher icon or launcher label.

## 6. Functional and security boundaries retained

The visual approval does not change the existing product/security rules:
- Discovery is informational and never grants trust or permission by itself.
- Default-deny permission model remains in force.
- Read operations require an explicit grant.
- Write/admin operations require an explicit grant and per-invocation user approval.
- Approval is bound to verified package identity, signing certificate, interface, and operation scope.
- Revocation must block subsequent calls.
- Secrets remain in Android Keystore-backed storage and must not appear in source, assets, logs, or ordinary backups.
- No broad package visibility, automatic trust, or automatic connection.
- No paid services, paid APIs, subscriptions, or new dependencies without separate explicit approval.

## 7. Implementation order and freeze gates

1. Preserve the existing repository baseline and technical contracts.
2. Finalize and add the approved logo and launcher artwork as actual repository assets.
3. Build the standalone Android application shell using this exact visual baseline.
4. Connect the existing Android host libraries and runtime bridge.
5. Wire discovery, integrations, approvals, and secure credential storage.
6. Verify RTL, lifecycle, accessibility, security, regression tests, emulator install, and physical-device behavior.

A mockup is not a built application. Do not claim APK readiness, installation, or device testing until the corresponding evidence exists. No publishing or release distribution is authorized by this design approval.

## 8. Reference artifacts and current state

- Existing source logo in repository: `assets/brand/ali-universal-connector-icon-reference.webp` (old wordmark still present in the repository as of this approval).
- Owner-reviewed edited logo preview: generated from the supplied source image and shows “ALI CONNECTOR”; the image has been created in this conversation but has **not yet been committed to the repository**.
- Owner-approved full UI mockup: generated in this conversation and used as the visual authority for this document; the image has **not yet been committed to the repository**.
- The GitHub connector available in this work session supports UTF-8 repository file writes and Git blob/tree operations, but does not provide a direct local binary-file upload action. Therefore the PNG artwork cannot honestly be marked as committed in this step.
- No Android application source, launcher resources, or APK has been built or changed by this documentation commit.

## 9. Approval record

On 2026-12-07, the owner explicitly approved the displayed Ali Connector app design, logo, icon direction, splash screen, colors, and screen composition, and instructed that this become the fixed build baseline. This document records that decision. Future design changes require fresh owner approval.


## 10. Permanent design lock — reaffirmed by owner

The owner reaffirmed on 2026-12-07 that the approved design is final and must not be reopened repeatedly. This is a standing project decision, not a proposal awaiting another design review.

- Treat Sections 2–5 of this document as the final source of truth for brand, colors, splash, launcher-icon direction, and screen composition.
- Do not ask the owner to choose the name, palette, logo wording, splash layout, home-screen composition, or navigation again.
- Continue implementation directly against this baseline. Raise a design question only if an actual technical blocker makes a specified element impossible, and explain the blocker with evidence before requesting a decision.
- Never silently substitute a different design. No design change without the owner's explicit request.
- This lock does not mean the assets or APK are already implemented; it freezes the approved specification, not unperformed build work.


## 11. Figma implementation record — 2026-12-07

The approved baseline was transferred into an editable Figma design file on the owner's connected account `alisrm73@gmail.com`.

- Figma file name: `Ali Connector — Approved Android UI`.
- Figma file key: `f4eyGugP45VfkZ21oRSKDC`.
- File URL: `https://www.figma.com/design/f4eyGugP45VfkZ21oRSKDC/Ali-Connector-Approved-Android-UI`.
- Created editable screen frames: Splash, Home, Applications, Integrations, and Settings; each screen frame is 390 × 844.
- Added editable color variables for the approved palette and reusable UI components (brand header, primary discover action, feature rows, navigation, and supporting cards).
- The Arabic-first RTL layout and the four approved navigation destinations were used.
- This Figma file is a design artifact, not Android source code and not an APK. It does not replace this canonical baseline or authorize a visual redesign.
- Visual inspection found that the current brand image instance includes extra small wording beneath the AC mark and some icon tiles need refinement. The splash and five screen frames exist, but the Figma work is **not yet declared final or fully polished**.
- The Figma MCP Starter-plan tool-call limit was reached during review. No plan upgrade or paid AI generation was used. Further edits are pending available free tool capacity.
- The frozen brand, palette, composition, and security rules in Sections 2–6 remain authoritative. Do not reopen them or ask the owner to approve them again.
