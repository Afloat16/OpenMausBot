# Meeting card localization screenshots

These images come from the production `WidgetMessage` component, production `liveCard`/`notesCard` payloads and the repository's native Vite configuration and theme CSS, rendered with fictional fixture data.

- Locale: Brazilian Portuguese (`pt-br`), Simple mode.
- Before: unchanged upstream `8eb147a79282c8282f10f4a7f33fc50c7ecae7dc` resolver.
- After: exact source `44a29e90bdb270b35769fd1ddbc15a6f50040931`.
- [Screenshot verification run](https://github.com/Afloat16/OpenMausBot/actions/runs/46302510982) captured both cards at 390×844, 768×1024 and 1440×900 in Midnight and Daylight, before and after.
- All 24 captures assert the expected text, unchanged fixture content, viewport fit and no horizontal overflow. The live card's Leave action is keyboard-focusable with visible focus in every size/skin.
- The fixture made no application backend requests. No live meeting or account was used. This is an isolated component check, not a full desktop workflow.
- Only the eight narrow before/after images are copied here for permanent PR references; the run's artifact contains all 24 and the two structured evidence files.

| Card and skin | Before | After |
| --- | --- | --- |
| Live · Midnight | ![Before](before-live-390-midnight.png) | ![After](after-live-390-midnight.png) |
| Live · Daylight | ![Before](before-live-390-daylight.png) | ![After](after-live-390-daylight.png) |
| Notes · Midnight | ![Before](before-notes-390-midnight.png) | ![After](after-notes-390-midnight.png) |
| Notes · Daylight | ![Before](before-notes-390-daylight.png) | ![After](after-notes-390-daylight.png) |
