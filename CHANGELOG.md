# Changelog

[繁體中文](CHANGELOG_zh_TW.md)

All notable changes to Genesis Chronicle are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com); version numbers follow [Semantic Versioning](https://semver.org).

The project started on 2025-07-26 as an Electron app. Three days later the Tauri migration began, and by 2025-07-31 Electron was gone entirely. Everything from `v0.4.x` down at the bottom of this file belongs to that first, short-lived incarnation.

Two notes on how versions here map to git tags: 1.0.0 and 1.0.1 were released without tags, so they have no release link. 1.0.5 and 1.0.8 each accumulated several intermediate tags (`-beta`, `-unified`, `-powershell-fix`, `-debug`) during a rough patch with the installers and CI; those are folded into one entry each.

## [Unreleased]

### Added
- A trash view in the gallery. Deleted images can be listed, restored, or removed for good after a confirmation. Until now, "move to trash" was a one-way trip
- Restoring a backup asks first and keeps a copy of your current data, so picking the wrong file is recoverable
- A copy of the database is kept before every schema upgrade
- A larger view of any gallery image, with arrow keys to move between them
- "Include earlier chapters" for AI writing, with a slider for how much to send
- AI history shows the full text and can copy it
- Claude and Gemini models are listed by asking the service, so new ones appear without an app update
- JSON backups made by older versions can be added back to your library. They always come in as new books and never replace one you have; if an import fails partway, the half-finished book is removed
- New illustrations are saved as drafts and go into the book only after you press "採用" (adopt). Closing the window no longer loses them
- Illustrations can be exported as JPG, PNG or lossless WebP to a folder you choose. Files with the same name get a number
- Help is searchable, and AI settings lists what each of the five services can do and where to get a key
- Chapters can be reordered by dragging, and both dragging and sorting can be undone. Numbers follow the position, so there are no gaps or repeats
- When your library file is damaged or will not open, the app says why and lets you restore a backup from there. The original file is set aside, never deleted

### Changed
- Renaming an illustration changes only its display name. The file on disk and the original prompt stay as they were
- The gallery no longer stops at the latest 100 images
- Removed the "virtual e-book filenames" switch; renaming never touches the original file now, so the switch did nothing
- Removed about 46,000 lines nothing could reach: illustration version management, character consistency, the backend batch queue, and 13 npm packages. 43 commands the interface never called are gone too

- The seven "smart context" options became one switch and one slider. What the old ones computed was never sent to the AI
- The manuscript, chapter list and AI panel scroll separately, and the manuscript now uses the full height
- The manuscript saves half a second after you stop typing, and every two seconds while you keep going. It used to rewrite the whole chapter on every keystroke
- Removed the editor's auto-save switch and interval, and the "save manager" window. Work was saved with the switch off anyway, and the window was always empty
- Faster start: AI services connect 0.45 s after launch instead of 2.0 s, and the bundled interface shrank from 11.5 MB to 2.5 MB
- Statistics shows only what can be counted: books, chapters, completion, total words, longest chapter, recent edits. Writing time and daily trends had no records behind them and are gone
- Settings lost the items that did nothing: privacy, animation, notification, language and automatic-update switches, and settings export and import. The app checks for updates only when you ask
- The illustration center was rebuilt. Colour, style and service are on the left; the right side goes through four steps, from who appears to drawing. Models come from the service instead of a fixed, outdated list
- "Plot analysis" is now "Plot clues" and "Character analysis" is now "Character lines". They list sentences found in your manuscript and where they are. Some of the old scores, ratios and advice were fixed values, others were arbitrary
- Windows and buttons all use the warm palette, with dark text on gold buttons so it can be read
- Opening a book or an analysis window no longer raises a notification; those covered the buttons in the top right corner
- The database page lists how many books you have, the space they take and where the file is, with two buttons: tidy up, and back up or restore. Automatic repair, the WAL switch and incremental cleanup did nothing useful and are gone
- E-book layout lost "drag to sort", "start processing" and a suitability score that was made up. Image info shows size, orientation and file size, and warns when a picture has too few pixels to print well

### Fixed
- Opening a second book still showed the previous book's chapter in the editor
- Typing while a save was in flight could roll the text back, and renaming a chapter or changing its status could overwrite new text with an old copy
- Closing the window or pressing Cmd+Q now saves the last words first. If they cannot be saved, the app asks instead of closing
- A failed save says why, keeps the text and keeps retrying
- Opening a chapter without touching it still wrote to the database and announced "saved"
- The overview listed only six books, leaving the rest out of reach. All of them are listed now, and can be opened from the keyboard
- Some error messages were deliberately hidden
- AI writing received fragments of the save format with punctuation stripped, no paragraphs, and no idea where to continue. It now gets the story around the cursor, plus characters, relationships and chapter notes
- Multi-paragraph results were squeezed into one, and replaced any selected text
- Cancel did not stop anything, "regenerate" reported success without changing the text, and results could land in a different chapter
- A reply that was only the model thinking, or a refusal, was treated as story or as a bare failure. The reason is shown now
- Newer Claude models and OpenAI reasoning models failed on every request
- Building a template from a novel always used one fixed local model, and said "done" even when every step had failed
- PDF paper size, font size, cover and page-break options did nothing; failures gave no reason, and an existing file with the same name could be overwritten
- Illustrations that matched no chapter vanished from exports; they go at the end of the book now
- Plot and character analysis read a whole Chinese paragraph as one sentence and could not find names or speakers
- Some buttons had blank icons
- Working AI services were marked unavailable when Ollama was not running
- Upgrading from very old versions deleted every chapter
- A schema upgrade that failed midway left the database half-migrated
- Restore overwrote the live database file directly, even when the chosen backup was corrupt
- A failed backup could destroy the previous backup it was replacing
- Gemini images could not be deleted although the app said they were, and deleting several at once only removed the last one
- "Batch rename" did nothing when clicked
- PDF export included illustrations from other projects
- More than ten features (illustration restore, temporary images and others) failed on click because the two sides disagreed on argument names
- Data was read from the wrong place when the Windows user name contained `dev`, or when the app was opened straight from Downloads
- Most notifications never appeared: exports, backups, deletions and failed saves all reported to a list nothing displayed
- Failure messages now say why. The real reason was dropped on the way to the screen and replaced with "please try again later"
- When a chapter list could not be read, the app showed an empty project instead of an error
- Opening the illustration center kept one CPU core busy, looking up the API key about a thousand times a second
- The gallery's search box was squeezed to a few pixels and image names were nearly invisible
- Sorting the gallery by service or model had no effect
- "Create variant", "Switch character" and "Manage versions" did nothing useful when clicked, so they are gone
- When the gallery or your characters cannot be read, the illustration window says why instead of looking empty, and the gallery has a retry
- Resetting settings, deleting templates and similar actions now wait for your answer. They used to run while the question was still on screen
- Chapters can be renamed again, right in the list
- Saving in AI settings never stored the default service
- The AI writing panel was pushed off screen in narrower windows
- Dialog backdrops had turned solid black
- EPUB and PDF export preselect the project you are working on
- **On a Mac, "Create full backup", settings export and project export reported success without writing a file. Backups made that way do not exist; use the "另存備份或還原" button under Settings → Backup instead**
- An empty or very large backup interval made the app back up without pause. It is limited to 1–168 hours now
- The sound switch and the editor's font, theme and line height went back to defaults after a restart
- The "show status bar" switch did nothing, because the bar had never appeared. Line count and cursor line were always 1
- Reading mode accepted typing and then discarded it. It is read-only now
- Reading and focus mode were partly hidden behind the sidebar, their full-screen button did nothing on a Mac, and their word count included punctuation
- The sidebar covered the left side of some settings windows
- The chapter menu button sat outside its card, and the open menu was hidden by the next chapter
- The sidebar's progress bar was fixed at 60% for every book, so it is gone
- "Report error" waited one second and said "sent" without sending anything. You can now copy the details and post them on GitHub yourself, and restarting the screen saves your manuscript first
- When statistics could not be read, the page showed zeros. It gives the reason and a retry now
- **Adding a character saved only the name and background. Age, gender, appearance, personality and archetype were dropped. Please check characters you added on the character page and fill in what is missing**
- **Editing a character deleted the relationships other characters had with them. Characters you edited before may have lost some, so please check**
- Deleting a character first lists the relationships that go with it, and says why if it fails
- **The magic system, reincarnation rules and similar fields filled in for a new book were never saved. They now go at the end of the book's description, where AI writing reads them too. Earlier ones cannot be recovered; you can type them into the description under "編輯專案" (edit project)**
- Imported, copied and disabled templates were forgotten after a restart
- Creating, editing or deleting a book could fail without a reason, and characters or a first chapter that were not created went unmentioned
- After adding or changing an AI service, writing and the sidebar kept using the old one, and going back to the overview switched to the default again
- When the list of AI services could not be read, the overview, the writing panel, AI settings, translation and template import all said none was set up. They give the reason now, and the overview and AI settings have a retry
- In the generation history, "unselect" did nothing, records seemed to vanish after paging past the end or switching chapters, and a failed read was shown as no records
- Searching for models in AI settings left the list behind when you went on to edit another service
- When books could not be read, the overview said there were none, and the editor went back to the overview after three seconds. Both give the reason and a retry now
- Restore stops and explains when another copy of the app is open. Quitting halfway waits for it to finish
- After a restore, a manuscript still open on screen was written back over the restored text
- Automatic backups failed without a word, and a full disk was reported as "not an error"
- Sorting chapters could not be undone and could stop halfway, and sorting by title put chapter 10 before chapter 2
- "Edit" on the chapter page always opened the first chapter
- The same chapter had different word counts on different screens, and the status bar was one edit behind
- Dragging a picture onto a chapter in e-book layout did nothing
- A picture just placed in e-book layout disappeared if you changed tabs right away. Image names were cut off at about 66 Chinese characters; 200 are allowed now
- Some headings and numbers could not be seen on the dark background
- Google and OpenRouter illustrations used retired models and failed every time
- Broken files and error pages returned by an image service were saved as pictures
- An image service that is switched off now says so, instead of asking for the key again
- "Create a new book" did nothing when you had no books yet
- PDF export could raise a "keychain cannot be found to store Chrome" window. Export has no need for the keychain and leaves it alone now
- Any program on Ollama's port was taken for a running Ollama
- When an AI service answered quickly, the dashboard went back to showing it as disconnected
- The AI status now says when it is still connecting. If the connection fails, the dashboard gives the reason and a retry button
- Fixing a key or picking another default service in AI settings reconnects right away, with no restart

### Security
- API keys now live only in the system keychain (macOS Keychain, Windows Credential Manager). They used to sit in the database, encoded but not encrypted. The first launch of this version moves them over
- Backups no longer contain keys, including deleted ones still lingering in the database file. **Older backup files still do. If you ever shared one or kept it somewhere others can read, replace those keys and delete the file**
- Keys are never sent to the interface and never appear in logs or error messages
- If the keychain does not actually delete a key, the app says so and keeps the service in the list so you can try again
- An API key goes only to the address it was saved for, and a new address asks for it again. A restored backup that points a service at another host does not get the key either; you are asked to check the address first
- Connections that carry a key must be encrypted, unless the service runs on your own computer or local network
- Every connection has a time limit and a size limit, and redirects cannot carry a key to another site
- Errors about unreadable replies no longer quote the reply, which could contain a key
- Images load only from the app's own image folder, and external links can only open web pages
- Packages with known vulnerabilities are updated, with a weekly automatic check from now on

### Known limitations
- After each update, macOS asks for permission the first time a key is read, because the app is not signed. Choose "Always Allow"

## [2.0.1] - 2025-11-05

### Added
- Prominent API configuration card in Settings → General, so new users stop hunting for where to paste their keys
- Blank project template — no genre, no preset world-building, no required novel length. Some people just want an empty page
- Log cleanup command that keeps the last two days and discards the rest

### Changed
- Project type icons now match the ones on the product site (Heart, Bolt, solid variants) instead of drifting from them
- Novel length became optional when creating a project

## [2.0.0] - 2025-10-17

The visual language moved from cosmic sci-fi to something warmer and more human. Every top-level page and all 20+ modals were reworked.

### Changed
- **BREAKING:** Design tokens were rebuilt on Tailwind CSS v4. Custom styles written against the old v3 token names need to be updated
- New palette across the entire app: warm gold (`#d4a574`), earth orange (`#c17d5a`), wood brown (`#8b7355`)
- All blue and purple borders left over from the cosmic theme were converted to warm gold
- Sidebar, Settings, Editor, and every modal were reworked page by page across seven passes

### Removed
- The entire `cosmic` color scheme, including the leftover variables no component referenced anymore

## [1.3.10] - 2025-10-14

### Fixed
- Database initialization crash in production builds

## [1.3.9] - 2025-10-14

### Changed
- Several UX refinements and system-level adjustments based on real usage

## [1.3.8] - 2025-10-13

### Added
- Full API configuration guide for first-time users — which provider to pick, where to get a key, what each one costs

### Removed
- Temporary batch-processing shell scripts that had been committed by accident

## [1.3.7] - 2025-10-11

The technical debt cleanup finished here. It took 54 batches to strip every stray `console.*` call out of the codebase and route logging through a single service.

### Added
- Logger service and ESLint rules that prevent raw `console.*` calls from coming back
- Console usage analysis tooling that produced the audit report driving the cleanup

### Changed
- Every `console.*` call across the codebase now goes through the logger service — roughly 1,000 call sites across 45+ files

### Fixed
- Compilation and startup bugs introduced by the automated cleanup scripts, including broken `import` statements and duplicate `from` keywords

## [1.3.5] - 2025-10-11

### Added
- MIT LICENSE file (the project had been license-less until this point)

### Changed
- Settings defaults tuned so a fresh install behaves sensibly without configuration

## [1.3.4] - 2025-10-10

Windows images had been broken since mid-September. Nearly a month of failed fixes ended when we finally dumped a detailed Windows log and read the actual path.

### Fixed
- Duplicate file extensions on Windows image paths. The database stored `uuid.jpg`, and `get_temp_image_path()` / `get_final_image_path()` appended `.jpg` unconditionally, producing `uuid.jpg.jpg`. Both functions now check for an existing extension first. macOS and Linux behavior is unchanged — the input there never carried an extension

## [1.3.3] - 2025-10-10

### Added
- Log management system
- Version-pinning comments in `Cargo.toml` warning against loose Tauri version ranges

### Fixed
- `npm install` failure caused by an invalid `COMMENT` field
- Tauri `plugin-log` version mismatch between the Rust and NPM sides; all Tauri plugin versions are now pinned exactly
- Release workflow now handles the case where the GitHub release already exists

## [1.3.2] - 2025-10-10

### Added
- Manual trigger option for the GitHub Actions build

### Fixed
- Image display on Windows by using the full path consistently

## [1.3.1] - 2025-10-09

### Changed
- Version bump only

## [1.3.0] - 2025-10-09

### Fixed
- Image loading for both Pollinations and Gemini — the two services return different path shapes and only one was handled

## [1.2.10] - 2025-10-09

### Fixed
- Gemini image previews failing because the image path field was named inconsistently across layers

## [1.2.9] - 2025-10-09

### Changed
- Project files reorganized: the root directory was cleared out and a structured `docs/` tree was introduced

### Fixed
- Windows image display

## [1.2.8] - 2025-10-08

### Added
- API keys are now stored in the OS-native keyring — macOS Keychain, Windows Credential Manager, Linux Secret Service. Roughly 260 lines across Rust, TypeScript, and the command layer

### Security
- API keys no longer live in plain `localStorage`. Migration is automatic on first use, with dual-write to keyring and localStorage so a keyring failure degrades gracefully instead of locking you out

### Fixed
- CI builds failing on keyring by enabling the platform-specific features
- Tauri NPM package versions downgraded to match the pinned Rust `tauri` version. This mismatch caused nine consecutive CI failures before the cause was found

## [1.2.7] - 2025-09-17

### Fixed
- Windows image display compatibility

## [1.2.6] - 2025-09-17

### Fixed
- Image display in the Windows environment

## [1.2.5] - 2025-09-16

### Changed
- Cross-platform compatibility work and improvements to the visual creation flow

## [1.2.3] - 2025-09-15

### Fixed
- OpenRouter failing to detect Gemini models
- Image display in production builds

### Removed
- The `debug` folder and all its test components

## [1.2.1] - 2025-09-13

### Changed
- Documentation restructured across the board

## [1.2.0] - 2025-09-13

### Added
- Gemini image generation API integration
- PathManager — a single unified path management system, replacing scattered path logic

### Changed
- Temporary image handling now uses deferred deletion instead of immediate cleanup, which was racing with in-flight reads
- TypeScript errors: 21 → 0. ESLint warnings: 10 → 0

## [1.1.9] - 2025-09-12

Two weeks of work on one problem. The image generation system had been unreliable in a way that resisted every surface-level fix.

### Changed
- Path system rebuilt so `temp/` and `final/` directories are genuinely separate. Six redundant image generation commands collapsed into the new architecture
- Database and filesystem state now stay in sync, which they previously did not
- NotificationSystem integrated throughout — operations that used to complete silently now report progress and results

### Fixed
- TypeScript errors: 63 → 0

## [1.1.8] - 2025-09-01

### Added
- `gemini_image_api.rs`, `provider_trait.rs`, and `features.ts`
- Unified PathManager architecture (first implementation, refined further in v1.1.9)

### Fixed
- 63 TypeScript errors across 57 files. The bulk were duplicate function declarations in `useVersionComparison.ts` (32 alone), error-type handling in the version hooks, and unsafe nested type mapping in the batch submission flow
- Error handling standardized on `error instanceof Error ? error.message : String(error)`

## [1.1.7] - 2025-08-31

### Changed
- GitHub Actions timeout extended to 45 minutes and the Rust cache configuration improved — builds were being killed mid-compile

## [1.1.6] - 2025-08-30

Crossed 100,000 lines of core code.

### Added
- Image favorites system (database upgraded to v19)

### Changed
- Image path architecture unified across development and production environments
- Version numbers now managed together across `package.json`, `Cargo.toml`, and `tauri.conf.json`

### Fixed
- CSP-related image display failures via SafeImage component fixes

## [1.1.5] - 2025-08-29

### Fixed
- Image paths on Windows

## [1.1.4] - 2025-08-29

### Added
- AI illustration preview system — batch-generated images are now shown in a gallery for selection instead of being applied blind
- StyleResolver module supporting realistic, anime, concept art, and manga styles, with unit tests

## [1.1.3] - 2025-08-26

### Fixed
- GitHub Actions build failure caused by a Rust module conflict

## [1.1.2] - 2025-08-26

### Fixed
- AI illustration gallery failing to load

## [1.1.0] - 2025-08-24

### Changed
- AI continuation rebuilt from a single 200-line function into seven service modules: ValidationService, ContextPreparationService, ParameterOptimizer, GenerationExecutor, ProgressManager, and the `useAIGeneration` hook tying them together
- Context handling optimized for documents over 100k characters
- Model-specific parameter tuning for the o1 series, Gemini Flash, GPT-4, and Claude

### Added
- Visual Creation Center, consolidating the previously scattered illustration features into one interface
- Pollinations.AI integration for free illustration generation
- Test infrastructure

## [1.0.9] - 2025-08-20

### Added
- Focus writing mode — non-editor elements fade out to reduce distraction

### Fixed
- Windows MSI build by adding `msi` to the bundle targets

## [1.0.8] - 2025-08-19

### Added
- AI parameter documentation in the settings UI
- Significantly expanded model support

### Changed
- macOS distribution now recommends DMG over PKG
- ESLint warnings: 74 → 0

### Fixed
- OpenRouter API integration
- Chapter notes failing to save

## [1.0.5] - 2025-08-16

### Added
- Character analysis UI with Recharts visualizations
- AI illustration system with character integration
- Unified version management across config files
- Dual-track macOS installation

### Fixed
- PKG installer permissions so the app is visible to all users
- Infinite React re-render in the batch illustration system

## [1.0.4] - 2025-08-11

### Fixed
- PKG installer extraction failure

## [1.0.3] - 2025-08-11

### Added
- PKG installer support for macOS

### Fixed
- Multiple GitHub Actions failures — YAML syntax, indentation, conditional expressions, and deprecated action warnings. The workflow was eventually rewritten from scratch against Tauri's official CI guidance

## [1.0.2] - 2025-08-10

### Added
- EPUB 3.0 generation and the plot analysis engine
- PDF generation with Chinese font support and a typography engine
- Character analysis system
- Intel Mac build support
- GitHub Actions CI/CD

### Changed
- Context Engineering refactor separating the system prompt from user context
- AI provider architecture unified across all providers

### Fixed
- Development and production databases now use separate paths — they had been sharing one file
- AI continuation producing duplicate content
- Thinking-tag leakage in AI continuation output
- Redux read-only errors on Date objects across every slice

## [1.0.1] - 2025-08-09

### Added
- Gold scrollbar on the statistics page
- Smarter AI provider auto-selection

## [1.0.0] - 2025-07-31

### Changed
- **BREAKING:** Electron removed entirely. The app is now pure Tauri — every Electron-era IPC handler, build script, and packaging path is gone

### Fixed
- Error boundary component reference (hotfix, same day)

## [0.4.14-electron-final] - 2025-07-31

The last tag carrying the Electron lineage, though by this point the Tauri build was already the one being developed against.

### Added
- AI continuation visual feedback
- Character management and AI settings on the Tauri side
- SQLite connection for the Tauri build

### Changed
- Internationalization system rebuilt

### Fixed
- CSP configuration and database schema problems blocking the Tauri build

### Removed
- All remaining Electron API dependencies from the Tauri version

## [0.4.12-electron-stable] - 2025-07-29

The final stable Electron build. The Tauri migration started the same day.

### Added
- Data management, tutorial system, help system, light novel templates, and writing statistics
- Auto-update system
- One-click installer and user documentation

### Fixed
- Ollama connectivity, after six attempts across v0.3.3 – v0.4.6. The root causes turned out to be duplicate IPC handler registration and Electron main-process network request handling
- App loading blocked on startup
- Editor rebuilt with proper database persistence

[2.0.1]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v2.0.1
[2.0.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v2.0.0
[1.3.10]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.10
[1.3.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.9
[1.3.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.8
[1.3.7]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.7
[1.3.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.5
[1.3.4]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.4
[1.3.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.3
[1.3.2]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.2
[1.3.1]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.1
[1.3.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.3.0
[1.2.10]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.10
[1.2.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.9
[1.2.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.8
[1.2.7]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.7
[1.2.6]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.6
[1.2.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.5
[1.2.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.3
[1.2.1]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.1
[1.2.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.2.0
[1.1.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.9
[1.1.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.8
[1.1.7]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.7
[1.1.6]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.6
[1.1.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.5
[1.1.4]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.4
[1.1.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.3
[1.1.2]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.2
[1.1.0]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.1.0
[1.0.9]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.9
[1.0.8]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.8
[1.0.5]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.5-complete
[1.0.4]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.4
[1.0.3]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.3
[1.0.2]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v1.0.2
[0.4.14-electron-final]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v0.4.14-electron-final
[0.4.12-electron-stable]: https://github.com/tznthou/Otherworldly-Creation/releases/tag/v0.4.12-electron-stable
