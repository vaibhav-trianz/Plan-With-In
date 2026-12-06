---
name: Design source parity
overview: Attached style files and the Concierto kit must reach the UI worker as complete, readable source. A brownfield repo that already has a UI keeps that UI. A new UI, including one created inside a brownfield repo, follows the same attachment-or-Concierto rule as greenfield.
todos:
  - id: split-brownfield
    content: Split extend into existing-UI (keep repo styles) vs new UI (attachment or Concierto kit)
    status: pending
  - id: ship-non-css
    content: Compile Sass/Less to CSS and ship every readable attachment on the same read-the-file path as CSS
    status: pending
  - id: css-miss
    content: Keep vocabulary-miss CSS and unmapped JSON as the design file, not an MUI translation or Concierto
    status: pending
  - id: concierto-read
    content: Tell the worker to read the full Concierto kit, align skills, widen the Next import check, and block design_mismatch
    status: pending
  - id: no-silent-fallback
    content: Fail a requested attachment that cannot be read instead of selecting Concierto
    status: pending
  - id: tests
    content: Replace tests that lock extend-drops-file and prompt-only Concierto
    status: pending
isProject: false
---

# Design source parity

## What is already true

A new React or Next service with a `.css` file that has at least four recognized component roles and ten classes is stylesheet mode. The file is copied to `src/styles/`, components are generated under `src/design/`, the planner is given the whole file up to 120,000 characters, and the worker is told to open that file before writing UI. The smoke gate can refuse `finish` on `stylesheet_mismatch`.

A new service with no style file gets the Concierto kit on disk: `src/design/concierto/` (hash-locked), a `src/theme.ts` seed, and `.design/concierto/DESIGN.md` as reference. The newest Vite sample follows that kit.

## What is still wrong

**Non-CSS attachments are not used like CSS.** [resolve.py](c-agentify-backend/app/design/resolve.py) builds a manifest only for `.css`. `.scss`, `.sass`, `.less`, and token `.json` are accepted at upload and then become a clipped token index plus an instruction to translate the file into Material UI. A `.css` file that misses the role vocabulary takes that same path. Nothing in that path says "this file is the design system; read it all; do not invent a theme."

**An extend service drops every attachment.** `origin == "extend"` skips the manifest and sets `tokens_only`, so `clone_payload()` is `None`. The file never enters the checkout. [test_design_manifest.py](c-agentify-backend/tests/test_design_manifest.py) currently locks that in.

**Brownfield is one flag, not two cases.** `origin=extend` covers both "this repo already has a UI" and "this repo has no UI, create one." Existing UI is detected by `_repo_style` (a known kit, or a stylesheet under the module). When that returns nothing, the code still does not copy the Concierto kit. The worker gets a short token list (`#00367E`, Poppins) and is told to build `src/theme.ts` from it. That is the path that previously dropped component overrides, spacing, radius, and font packages.

**Concierto is on disk for greenfield, but the agent is not told to read it the way it reads an upload.** The design section is a short palette summary plus a component list. [stack.nextjs.md](c-agentify-backend/app/skills/content/stack.nextjs.md) hard rule 5 still says a new theme only needs primary `#00367E` and Poppins. [role.ui-design.md](c-agentify-backend/app/skills/content/role.ui-design.md) still tells the worker to author its own `StatusChip`. `REQUIRED_COMPONENTS` is only `AppShell` and `PageHeader`. `design_mismatch` does not refuse `finish`. The Next kit import check still rejects `../src/design/concierto` from `app/layout.tsx`.

**A failed read becomes Concierto.** [load.py](c-agentify-backend/app/design/load.py) treats a missing store or an unreadable object as "no styles." A stored file over 512 KB is skipped the same way. Upload already refuses that size; the skip must not select Concierto when an attachment was requested and could not be read.

Assumption used below: if the brownfield module already has a UI kit or its own stylesheets, that UI wins even when a file was also attached. Say if the attachment should restyle an existing UI instead.

```mermaid
flowchart TD
  start[UI service] --> hasUi{Module already has a UI kit or stylesheets}
  hasUi -->|yes| keep[Keep that UI. Do not copy Concierto or the attachment]
  hasUi -->|no| attached{Style file attached and readable}
  attached -->|yes| ship[Ship the file. Read it in full. CSS pipeline after compile]
  attached -->|no| kit[Ship the Concierto kit and tell the agent to read those files]
```

## Implementation steps

1. **Split brownfield into two decisions** in [resolve.py](c-agentify-backend/app/design/resolve.py). If `origin=extend` and `_repo_style` finds a kit or stylesheets, return `user_repo` and copy nothing. Do this before the upload branch, so an attachment cannot replace an existing UI. If `origin=extend` and `_repo_style` finds nothing, treat the service as a new UI: same attachment path or same Concierto payload as greenfield. Remove `tokens_only` from that Concierto result so `clone_payload` copies the kit.

2. **Make every readable attachment the design file.** For `.scss`, `.sass`, and `.less`, compile to CSS in the control plane with compilers baked next to the existing `node` binary (`sass` for Sass, `less` for Less). Run the existing manifest on the compiled CSS. Ship both the original and the compiled file. The planner and the worker read the compiled CSS the same way they read an uploaded `.css` (inline up to 120,000 characters for the planner; "open this path and read it all" for the worker). If compilation fails, still copy the original into `src/styles/`, put the whole file in the planner brief, and forbid Material UI and Concierto. Do not fall through to the translate-into-`theme.ts` prompt.

3. **Keep a `.css` file that misses the role list on that same read-the-file path.** Generate `src/design/` components only when the manifest mode is `stylesheet`. A miss is not a reason to build a Material UI theme. Token `.json` is not a component stylesheet: copy the whole JSON into the service, inline it for the planner, and keep the generated `src/theme.tokens.ts` path only when the JSON is actually tokens. A JSON file that cannot be mapped is still the file the agent must read, not Concierto.

4. **Make Concierto visible the same way.** In [render.py](c-agentify-backend/app/design/render.py), replace the short token list as the specification with a "read these files first" block: `src/design/concierto/theme.ts`, each shipped component, and `.design/concierto/DESIGN.md`. The files stay locked. The worker composes `conciertoThemeOptions` and uses `AppShell`, `PageHeader`, `StatusChip`, `LoadingState`, `EmptyState`, and `ErrorState`. Add those state components to `REQUIRED_COMPONENTS`. Widen the kit import check in [check.py](c-agentify-backend/app/design/check.py) to the same `../src/design/concierto` form the stylesheet check already accepts. Change [stack.nextjs.md](c-agentify-backend/app/skills/content/stack.nextjs.md) hard rule 5 and the StatusChip line in [role.ui-design.md](c-agentify-backend/app/skills/content/role.ui-design.md) so they match that block. Treat `design_mismatch` as blocking in [defects.py](c-agentify-backend/app/orchestration/build_agent/defects.py) the same way as `stylesheet_mismatch`.

5. **Stop silent Concierto.** If style documents were requested and the store read fails, or a stored file is over the limit, fail the design decision with a logged error the worker can see. Do not call `resolve_design` with an empty list in that case.

6. **Update the tests that encode the old behavior.** Replace "extend never ships the stylesheet" and "extend Concierto copies nothing" with: existing UI copies nothing; new UI inside an extend repo ships the attachment or the kit; a compiled Sass file takes stylesheet mode; an unreadable attachment does not become Concierto.
