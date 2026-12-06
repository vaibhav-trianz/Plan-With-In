Design source — implementation context

Audit of c-agentify-backend as of this read. The company default is the Concierto kit, not a top-level app/design/theme.ts. The worker is CCode (ccode serve, .ccode/), not a binary named OpenCode. Claims are from files opened in this pass.

1. Attached design file

Accept. POST /{process_id}/documents (app/api/v1/routes/processes.py:397-441). Style names: .css/.scss/.sass/.less, or .json whose stem contains token|theme|design|style|brand|palette (resolve.py:46-48, 202-208). Empty style → ValidationError (processes.py:437-438). Style size cap MAX_STYLE_BYTES = 512*1024 (resolve.py:40, processes.py:439-441). Any document also capped at 10 MB and 10 per process (processes.py:52-53, 424-431). No CSS parse at upload.

Store. Key documents/{process_id}/{doc_id}/{filename} (processes.py:56-62, 442-443). Style files are stored and not chunked (processes.py:456-459). Later decide_design reads that key (load.py:40-64). Over-size files already stored are skipped, not truncated (load.py:55-63).

Link. Only kind == "ui" (master_graph.py:1376-1389). load_design_decision → resolve_design (load.py:75-100, resolve.py:360-403). Order: upload, else extend-repo kit, else spec brand rules, else Concierto (resolve.py:6-13, 375-433).

Parser. tinycss2.parse_stylesheet in parse_rules (manifest.py:33, 293-298). build_manifest (manifest.py:393-426): mode stylesheet if ≥4 component roles and ≥10 classes, else tokens (manifest.py:37-39, 406-411). Roles by class-name vocabulary (manifest.py:47-112).







Format



Accepted



Parsed into a manifest



Test





.css



yes



yes, build_manifest (resolve.py:440-446)



tests/test_design_manifest.py, fixtures atelier-design-language.css, aperture-design-system.css





.scss / .sass / .less



yes



no (resolve.py:441)



filename only (test_design_resolve.py:154-156). Index uses a character scanner (resolve.py:229-235, 263-265)





token .json



yes if stem matches



no (resolve.py:441)



filename only

Non-.css uploads still become user_upload, but with no DesignManifest / token_theme, so the worker is told to translate the file into src/theme.ts (resolve.py:392-403, render.py:111-139). A .css with components and framework react or nextjs is stylesheet mode (resolve.py:42-43, 379-388). A tokens-only .css that names a primary or page background gets generated src/theme.tokens.ts (tokens_theme.py:1-10, 284-299; THEME_TOKENS_PATH at tokens_theme.py:22). Otherwise the LLM translation path is used. build_token_theme leaves unnamed roles as MUI defaults (tokens_theme.py:8-10).

Manifest shape (manifest.py:255-270). Atelier assertions, not a full dump (test_design_manifest.py:50-59): mode=stylesheet, prefix=at-, scope_class=at, theme.kind=attribute, theme.attribute=data-theme, values=(dark, light), default=dark, variables include --bg-canvas, --fg-strong, fonts_import ends with the Google fonts URL. clone_payload adds stylesheet_path, components, dependencies (resolve.py:131-141).

How it reaches the worker. Not the root AGENTS.md. Per-service services/<key>/AGENTS.md via build_worker_agents_section (builders.py:1573-1575, 1614) and write_agents_md (worktree.py:543-576). Files copied by materialize_design (worktree.py:424-493), called before the extend checkout (session_manager.py:1490-1493). Stylesheet/token mode writes the CSS under src/styles/, generated code, .design/manifest.json, .design/expect.json, and returns without the Concierto kit (worktree.py:456-494). Extend uploads set tokens_only and clone_payload() is None (resolve.py:146-147, 399): the file is not in the checkout (test_design_resolve.py:91-98).

Verbatim stylesheet injection (render_stylesheet.py:222-233):

## Design system - the user's uploaded stylesheet (use it, do not translate it)
Source: {summary}.
**The uploaded file IS the design system.** It is already in the service, unchanged,
at `{pkg.stylesheet_path}`, and the platform generated typed React components from it
in `src/design/` (machine-readable: `.design/manifest.json`). Do not rebuild it as a
Material UI theme, do not write `src/theme.ts` from it, and do not edit, copy, move or
re-implement either folder: the build checks their hashes.
This section overrides the kit and theme rules in your stack and ui-design skills

Kickoff, only in stylesheet mode (builders.py:1686-1703): "The user's stylesheet ships unchanged in src/styles/ with typed components generated from it in src/design/. First read that stylesheet in full: it is the specification." Wiring is initDesign() (src/main.tsx) or SCOPE_CLASS on <body> (app/layout.tsx) (builders.py:1687-1691). UI service is created by the CCode worker from that prompt. There is no UI scaffold in-repo (search: scaffold in app/ is Python/layout, not a Next template).

2. Company default (app/design/)

Runtime design files (not the Python pipeline):







File



Role





concierto/DESIGN.md



Rules. Reference only (DESIGN.md:8-14)





concierto/colors_and_type.css



Token sheet. "Do not import this file" (colors_and_type.css:10-14)





kit/theme.ts



conciertoThemeOptions for MUI. Copied to src/design/concierto/theme.ts (concierto_kit.py:14-17, 48-55)





kit/index.ts



Barrel (kit/index.ts:3-11)





kit/AppShell.tsx



Shell. Theme palette/spacing (AppShell.tsx:54)





kit/PageHeader.tsx



Title. accent.main, divider (PageHeader.tsx:42-49)





kit/SectionLabel.tsx



Overline from theme (SectionLabel.tsx:4-11)





kit/StatusChip.tsx



MUI Chip color= (StatusChip.tsx:1-10)





kit/StateViews.tsx



Loading/Empty/Error. Theme spacing; skeleton heights 32/20 (StateViews.tsx:13-15)





kit/KpiRow.tsx / KpiTile.tsx



KPI row. Theme colours; value fontSize: '2.25rem' (KpiTile.tsx:44)





kit/VerdictCallout.tsx



Decision card. Theme colours; letterSpacing: '0.14em' (VerdictCallout.tsx:35)





concierto_kit.py



Copies kit/*.{ts,tsx}, seeds src/theme.ts, pins MUI 5.16.7 and @fontsource/poppins + jetbrains-mono (concierto_kit.py:23-43)





resolve.py load.py manifest.py tokens_theme.py codegen.py render.py render_stylesheet.py check.py



Select, parse, copy, prompt, check

theme.ts is light only (palette.mode: 'light', kit/theme.ts:90). No dark block. colors_and_type.css is :root only (colors_and_type.css:19); no [data-theme]. Fonts: @fontsource/poppins 400/500/600 and jetbrains-mono 400 (kit/theme.ts:5-8). Spacing 4, radius 6 (kit/theme.ts:74-75).

theme.ts values (JS consts, then palette): navy #00367E, navyHover #002b66, focus/secondary #0087C6, accent #F36C24, link #1057CA, ink #14202B, header #12344D, secondary text #5C6B77, hairline #D8E0E8, row #ECEFF3, zebra #FBFCFD, page #F9FBFD, sunken #EEF3FA, white #FFFFFF, disabled #8B98A4. Status text/tint: error #B42318/#FDF0EE, warning #C97710/#FFF3E5, success #0B6B47/#EAF7F1, info #135FCF/#EAF2FF (kit/theme.ts:15-39, 89-102). Type scale is in typography (kit/theme.ts:104-135), including overline 0.6875rem / 0.12em and kpi 3rem. Component overrides (button, chip, table, paper, link, alert, focus) are in the same file (kit/theme.ts:137-293), not in the prompt summary.

colors_and_type.css :root (lines 19-164), extra vs the theme: --c-brand-amber #FCB43F, --c-brand-green #36A287, --c-brand-purple #4812A2 (deck only, DESIGN.md:37-38), --c-ink-700 #222222, --c-ink-600 #333333, --c-ink-400 #8B98A4, --c-ink-200 #E5E9EF, --c-black #090909, --c-surf-blue-2 #E5F0FF, --c-surf-orange #FEF0E8, --c-surf-amber-2 #FEF2EC, --c-surf-green-2 #E6F6F2, --c-status-teal #0F766E. Semantic aliases --fg-*, --bg-*, --border-*. Type: --font-sans/display Poppins, --font-mono JetBrains Mono, --fw-regular 400 through --fw-black 800, --fs-overline 0.6875rem through --fs-display 3rem, --lh-*, --ls-*. Shape: --radius-xs 2px through --radius-pill 999px, --space-1 4px through --space-16 64px, --shadow-none/hairline/card/pop. Google fonts @import at colors_and_type.css:17 is not what the app loads.

DESIGN.md rules (≤15): enterprise light UI; navy/blue/orange; orange never a large fill or primary button; status is text-on-tint; Poppins + JetBrains Mono only, loaded by the theme file; flat cards, 6px, no shadow; chips 999px; table header #EEF3FA; focus 2px #0087C6; links #1057CA, orange hover; no gradients/glass; no emoji; ALL CAPS labels; required AppShell and PageHeader; status via StatusChip; state views LoadingState/EmptyState/ErrorState; deck colours and .cz-* classes are not product UI (DESIGN.md:16-104).

How the default reaches the worker (new service). resolve_design with no styles → source=concierto, uses_bundle=True, expected_literals=() (resolve.py:425-432). clone_payload mode concierto: generated=kit_files(), seed src/theme.ts = createTheme(conciertoThemeOptions, {}), dependencies, required_components AppShell and PageHeader (resolve.py:180-192, concierto_kit.py:33-43). materialize_design copies concierto/ to .design/concierto/ (reference), kit files to src/design/concierto/ (hash-locked), seeds src/theme.ts only if missing (worktree.py:446-519). AGENTS.md gets _CONCIERTO_TOKENS plus _CONCIERTO_KIT (render.py:16-35, 66-78). Kickoff adds the kit sentence when ships_kit (builders.py:1705-1711, resolve.py:468-470).

Extend with no upload and no detected kit: tokens_only=True, clone_payload() is None (resolve.py:146-147, 429-432; test test_design_resolve.py:146-150). Prompt is the short token list plus "Build src/theme.ts from these tokens" (render.py:75-76, 203-218). Kit files are not copied. expected_literals are only #00367E and Poppins (resolve.py:51-53, 432).

3. Why the default is only partly followed

Side by side:







Step



Attached component .css



Nothing attached, new service



Nothing attached, extend, no kit





Decision



user_upload, stylesheet (resolve.py:379-388)



concierto, bundle (resolve.py:425-432)



concierto, tokens_only, no files (resolve.py:146-147)





Files in the tree



CSS + generated components, hash-locked



Full kit + theme seed



None





Prompt



"do not translate"; overrides MUI skills (render_stylesheet.py:230-233)



"compose conciertoThemeOptions"; also a short token list (render.py:16-35)



"build src/theme.ts from these tokens" (render.py:215-218)





Gate kind



stylesheet_mismatch, can refuse finish (defects.py:28-30, 135-137)



design_mismatch, does not refuse finish (test test_design_enforcement.py:222-225)



often no expect.json at all (check.py:49-50)

Hypotheses:





Default tokens are never turned into the attachment manifest. True, and intentional. Concierto does not call build_manifest. The equivalent artifact is kit/theme.ts, copied only when clone_payload is the concierto mode.



Only some tokens are passed. True of the prompt. _CONCIERTO_TOKENS (render.py:16-23) has palette, four status pairs, Poppins, 6px, 999px. It does not list --fs-*, --space-*, --radius-*, or the button/table/chip overrides. Those exist only inside kit/theme.ts. A worker that rewrites src/theme.ts from the bullets drops them. concierto_kit.py:3-6 states that this already happened when the instruction was "copy theme.concierto.ts".



Kit components are not copied, so the worker builds its own. False for a new service (test_design_resolve.py:128-143; tourplanning output below). True for extend-without-a-kit (test_design_resolve.py:146-150).



Prompt generic, cut, or overridden. The design block is inserted whole (builders.py:1573-1626); no clip on it. It is overridden by other instructions: stack.nextjs.md:86-87 (inlined hard rule) says a new theme "carries its palette and fonts (for Concierto: primary #00367E, Poppins)". stack.react.md:135-137 says compose conciertoThemeOptions and use the shipped components. stack.nextjs.md:51-52 and stack.react.md:84-89 also say build an AppBar/Drawer shell and use MUI Chip. role.ui-design.md:159 says author src/components/StatusChip.tsx. Kickoff says read that skill in full (builders.py:1681-1684). role.ui-design.md:27-30 and :137-143 say the opposite (use the shipped kit). The Next hard rule is the one labeled "the build harness checks" (stack.nextjs.md:72-87) and it only names two tokens.



Fonts / Tailwind not wired. No Tailwind on this path (skills forbid it, stack.react.md:75). Fonts load only if src/design/concierto/theme.ts is imported (kit/theme.ts:5-8). colors_and_type.css is never imported (DESIGN.md:9-10). The older output named Poppins and did not depend on @fontsource/* (section 4).



A flag skips the default. No feature flag. tokens_only on origin=extend skips the file copy (resolve.py:146-147). design_gate_blocking (default True, config.py:1128) applies only to stylesheet_mismatch (defects.py:135-137).

Ranked causes





The worker is told two different things. The design section says compose the locked kit. The Next.js hard rule, and the "build the theme from these tokens" line used for extend, tell it to restate a short list. Restating keeps navy and Poppins and drops component overrides, spacing, radius, status chips, and font packages. The code comment records that failure mode (concierto_kit.py:3-6). The older itinerary UI is that output (section 4).



design_mismatch does not refuse finish and is not in PHASE2_GATING_BLOCKER_KINDS (state.py:97-120, filter state.py:225). Smoke still marks the worker blocked (smoke_gate.py:336-357; test test_design_enforcement.py:185-201). A person or a later non-gating path can ship the partial UI. Stylesheet uploads cannot: that kind refuses finish.



Extend with nothing attached never receives the kit files, so (1) is the only path.



colors_and_type.css is not runtime CSS. If the kit theme module is not imported, none of its tokens apply. src/index.css in the new sample is only #root height (section 4).

The newest greenfield React sample does compose the kit (section 4). The partial result is what the conflicting prompt produces, not a missing copy step on origin=new.

4. Generated UI on disk

No Next.js sample and no stylesheet-mode sample under c-agentify-backend/workspace/workers. No globals.css in these trees.

Greenfield, current kit path. workspace/workers/tourplanning-920f69ef/itinerary-ui/services/itinerary-ui/. Vite 5.4.7, React 18.3.1, MUI 5.16.7, Emotion, @fontsource/poppins and jetbrains-mono (package.json:13-36). No Tailwind, no shadcn. src/theme.ts is the seed (createTheme(conciertoThemeOptions, {})). src/main.tsx:31-32 wraps ThemeProvider + CssBaseline. src/index.css is 9 lines (height: 100%, margin: 0). .design/expect.json mode concierto, required AppShell and PageHeader. Screens import AppShell, PageHeader, StatusChip, state views from ../design/concierto. Counts (rg, src/, excluding theme.ts and design/concierto/theme.ts): hex/rgb/hsl 0, font-family 0. Company components and tokens are present because the kit file is present and imported.

Older greenfield, paraphrase path. workspace/workers/planneragent-2d0d2334/itinerary-ui/services/itinerary-ui/. Vite, React 18, MUI ^5.16.4. No @fontsource/*. Theme is frontend/src/theme.ts (100 lines): palette and a few overrides (button radius only, chip radius, no status tints, no focus ring, no zebra, no shadows array, no kpi variant). AGENTS.md (:156-166) still says start from theme.concierto.ts and "Build src/theme.ts from these tokens". That sentence is not in current render.py (search theme.concierto: NOT FOUND). expect.json is only {"expected_literals": ["#00367E", "Poppins"]} — no mode, so the concierto kit check does not run (check.py:69). The theme sits under frontend/src/, which _source_files does not scan (check.py:31-32, 111-126 roots are src and app only). Hex outside theme.ts: 4, all in frontend/src/components/ItineraryMap.tsx:127-145 (#EEF3FA, #0087C6, #00367E, #FFFFFF). font-family outside the theme: 0 (and the font package is absent, so Poppins is named and not loaded).

Brownfield checkout, not a generated Concierto app. workspace/workers/triage-004-aa4764b6/helpdesk-ui/.../frontend/: Vite, React 19, Mantine 9, no theme.ts, no .design. Hex/rgb outside a theme file: 12. This is an existing repo, not the company kit.

5. Scaffold

NOT FOUND: a Next/React template the UI service is copied from. The worker authors package.json, Vite or Next config, and src/ or app/ from the stack skill (stack.react.md:72-91, stack.nextjs.md:38-54). The platform only pre-writes design files (worktree.py:424-524) and, for non-extend services, API schema stubs (master_graph.py:1418-1428).

6. Brownfield

Detection is not "has a UI service" as a boolean on the repo. An extend UI service is origin=extend with a bound repo (planner/store.py:417). Design then calls _repo_style (resolve.py:405-412, 499-512): a kit from kit_for_module (ui_kit.py:135-156, npm table ui_kit.py:14-22: MUI, Angular Material, PrimeNG, Ant, Chakra, Bootstrap, Tailwind) or a .css/.scss/.sass/.less file under the module. Either yields user_repo, tokens_only, no copied files (resolve.py:405-412). Discovery also folds extra new UI services into one, preferring an attached frontend (fixers.py:726-752).

Upload plus existing UI: upload still wins the source (user_upload) but origin=extend forces tokens_only (resolve.py:388-399). The file is not copied. Prompt: do not add a library, do not fill gaps with Concierto, record a gap if the index was cut (render.py:114-119; test test_design_resolve.py:91-98). There is no "ignore the attachment and keep the repo UI" branch, and no user-facing notice. Invalid/empty/oversize fails the upload API with ValidationError (processes.py:437-441). Unparseable CSS is still stored. A search for a toast/banner about an ignored design file in c-agentify-backend and c-agentify-converse (style file exceeds, style file is empty): only that API error. No product UI for "attachment ignored".

7. Tests

Command (from c-agentify-backend), exit 0 in this pass (93 cases, the -q summary line was not in the captured log):

python -m pytest tests/test_design_resolve.py tests/test_design_manifest.py tests/test_design_gate.py tests/test_design_enforcement.py tests/test_ui_design_skill.py -q --tb=line

Covered: manifest, token theme, AGENTS.md section, kickoff, materialize_design, conformance, stylesheet vs design_mismatch blocking. Not covered: a real CCode UI build, .scss/.less/token-.json parsing (there is nothing to test), a user-visible ignore warning.

8. Status

Working. Upload allow-list and size checks. .css → manifest → either generated components (stylesheet, blocking gate) or theme.tokens.ts (token .css with a primary/background). New-service Concierto kit copy, theme seed, and hash check (test_design_resolve.py:397-409). One shared UI for gates (fixers.py:726-730). Newest React sample follows the kit (section 4).

Half-done. .scss/.sass/.less/token .json accepted, not parsed (resolve.py:441). Extend default is a prompt, not the kit. design_mismatch is reported and blocks the smoke report, then does not refuse finish and is not a Gate 4 kind. Next hard rule still describes a two-token Concierto theme. colors_and_type.css is unused at runtime. Check scans src/ and app/ .ts/.tsx only, hex only (check.py:31, 111-126, 319-325).

TODO / FIXME / XXX / not implemented in app/design/: NOT FOUND.

Unused or ahead of the requirement. Stylesheet mode generates a typed component kit and a class catalog (large; codegen.py, manifest.py role vocabulary). Spec ui_rules can mix owner colours into a Concierto createTheme second argument (render.py:67-74) — two brand sources. .cz-* rules in colors_and_type.css are deck markup and not shipped as components. shadcn/Tailwind: not on the default path. MUI is the kit (ui_kit.py:26-29).







Requirement



Status



Evidence





One shared UI per build



Met for human gates



fixers.py:726-752. Other kind=ui services can still exist if not deduped





Brownfield reuses existing UI; ignore attachment and tell the user



Partly



Reuse when no upload (user_repo). Upload is still applied as an index, not ignored. No user notice





Valid attachment used



Partly



.css yes. Other allowed extensions are an index for the model





Else company default



Partly



New service: kit copied. Extend: prompt only. Model may restate a subset





Invalid file → default + warning



Not met



Empty/oversize rejected at upload. Bad CSS is not detected. No warning channel





Fully automatic



Met



No confirm step in resolve_design





Brand from the file, neutrals from the default, never mix brands



Not met



Token mode leaves gaps as MUI defaults and forbids Concierto fill (render.py:191-197). Spec path mixes both (render.py:67-74)





shadcn themed by tokens



Not met



MUI. No shadcn package





Manager review + automated theme/colour check



Partly



Check exists (check.py). It does not hold finish or Gate 4 for the default. It misses frontend/ and non-hex colours

9. Smallest changes (today)





app/skills/content/stack.nextjs.md hard rule 5 (:86-87): replace the #00367E / Poppins sentence with the Concierto bullet from stack.react.md:135-137 (compose conciertoThemeOptions, use shipped AppShell / PageHeader / StatusChip / state views). This is the inlined text that tells a Next worker to restate two tokens.



app/skills/content/role.ui-design.md:159: do not tell the worker to create src/components/StatusChip.tsx when the design section is Concierto. Point at ./design/concierto.



app/orchestration/build_agent/defects.py:135-137: treat design_mismatch as blocking the same way as stylesheet_mismatch, so a restated or unused kit cannot finish.



app/domain/state.py PHASE2_GATING_BLOCKER_KINDS (:97): add design_mismatch, so Gate 4 cannot approve that failure. Smoke already records it (smoke_gate.py:346-357).



app/design/check.py stray-colour scan (:319-325) and _source_files (:111-126): include .css, rgba(/hsla(, and a frontend/ root, so the check matches the colour rule and sees trees like the older itinerary UI.



app/design/resolve.py:146-147 plus render.py:75-76: for source=concierto and origin=extend when _repo_style returned nothing, return the same concierto clone_payload as a new service (kit files, not "build theme.ts from these tokens"). Do this only when no repo kit and no stylesheets were found; user_repo must stay as it is (resolve.py:405-412).



Do not import colors_and_type.css and do not build a second manifest for Concierto. The locked kit/theme.ts is already the theme. (1)–(4) and (6) are what make it actually used.

Open questions





The failing build the bug refers to was not identified. The newest React sample follows the kit; the partial sample is an older worker whose prompt text is no longer in render.py.



No stylesheet-mode or Next.js worker output was in workspace/workers.



Whether anything after smoke clears a non-gating design_mismatch before Gate 4 was not traced past state.py:225.



No web client in this workspace shows an "attachment ignored" message. Searched backend and converse only.



pytest -q did not print the "N passed" line in the captured log; exit code was 0 and the progress bar reached 100% (72 + 21 cases).

