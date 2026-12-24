# MDView Tabbed

A downstream fork of [c3er/MDView](https://github.com/c3er/mdview), based on upstream **v4.0.2**. The maintained fork is [nascentt/mdview-tabbed](https://github.com/nascentt/mdview-tabbed). It keeps MDView's viewer features and adds a tab strip, independent per-tab navigation, a prompt to reload already-open files, saved open tabs, de-duplicated Recent Files, and multiple in-process windows.

![MDView Tabbed with two open document tabs in light mode](doc/assets/screenshots/light.png)

![MDView Tabbed with two open document tabs in dark mode](doc/assets/screenshots/dark.png)

A standalone application that renders and displays Markdown files. It does nothing else! No direct editing nor any fancy note taking features. It is not distributed as a browser extension nor does it fire up a web server - so no web browser is needed to see the rendered Markdown file.

See [the flavor documentation](doc/flavor.md) for Markdown features additional to [GitHub Flavored Markdown](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/quickstart-for-writing-on-github).

## Tabbed browsing

- **File → Open in New Tab** (`Ctrl+O`) opens one or more selected documents in tabs; the **+** button and `Ctrl+T` do the same.
- **File → Open in Current Tab** (`Ctrl+Shift+O`) replaces the active tab with the first selected file and opens additional selections in tabs.
- `Ctrl+W` closes the active tab; `Ctrl+Tab` and `Ctrl+Shift+Tab` switch tabs.
- Middle-click a local document link to open it in a tab. If that file is already open, choose **Reload** or **Cancel** rather than opening a duplicate.
- Each tab keeps its own Back/Forward navigation and scroll position while the app is running.
- **File → New Window** (`Ctrl+Shift+N`) opens another window in the same app instance; each window has its own independent tabs, active tab, and navigation history. Closing the last tab closes only that window.
- Open file paths and the active tab are restored after relaunch when MDView is started without an explicit file. If no saved files remain, the bundled README opens. Explicitly launched files take precedence. With multiple windows, every window's tab set is restored.
- Opening a Markdown file from Explorer while MDView is already running adds it as a tab in the focused window rather than starting a second process.
- Shortcuts or scripts can pass `--new-window [file.md]` to open a new window, or `--new-tab [file.md]` to open a tab in the focused window. When MDView is already running, a no-path `--new-window` opens the bundled README and a no-path `--new-tab` opens the file picker; on a cold launch, normal startup/session restoration applies. Quote paths containing spaces. Example target: `"C:\Program Files\MDView Tabbed\mdview-tabbed.exe" --new-window "C:\Docs\start-here.md"`.
- Recent Files entries are de-duplicated by resolved file path.

## Installation and usage

Fork releases will be published on [nascentt/mdview-tabbed](https://github.com/nascentt/mdview-tabbed/releases) when ready; upstream binaries at [c3er/MDView](https://github.com/c3er/mdview/releases/latest) do not include these additions. Until a fork release is published, build this fork from source by installing its npm dependencies and running `npm run dist` (see [Contributing](CONTRIBUTING.md#code-contribution)).

Package formats:

- **Windows:** NSIS setup EXE, MSI installer, ZIP archive
- **Linux:** AppImage package
- **macOS:** DMG package

### Windows

The winget and Scoop commands below install upstream MDView, not this tabbed fork. Fork release packages will be linked here after publication.

The Windows setup file supports following parameters:

- `/S` runs the setup silently, i.e. in the background, without UI and without asking any questions.
- `/D=C:\path\to\install` sets the installation directory. This parameter has to be the last one. The path must not contain quotes, even if the path contains whitespaces.

#### winget

The application can be installed via [winget](https://learn.microsoft.com/en-us/windows/package-manager/winget/):

```
winget install c3er.mdview
```

#### Scoop

The application can be installed via [Scoop](https://scoop.sh/):

```
scoop install https://github.com/c3er/mdview/releases/latest/download/mdview.json
```

## Known issues

### Windows installation and download security

Issues occurred with browser download security features and Windows SmartScreen. I checked both, the Windows Setup-EXE and the ZIP file in [VirusTotal](https://www.virustotal.com) and no engine detected anything at upload time.

I don't know yet, how to prevent these blockings without paying an annual fee.

### Startup speed

The application may have a delay at startup. This delay may be caused by Windows Defender. See [my comment in Electron issue #29868](https://github.com/electron/electron/issues/29868#issuecomment-869049066) and [this StackOverflow question](https://stackoverflow.com/questions/67982430/windows-defender-slowing-down-electron-startup). Other virus scanner may also cause a delay.

As a workaround to remove this delay, you can add the path to the `mdview.exe` to the exclusion list of your virus scanner. The default installation path of the setup file are:

- `C:\Program Files\mdview` for system wide installation
- `%appdata%\..\Local\Programs\mdview` for installation in the user account (non elevated)

### Build error ERR_ELECTRON_BUILDER_CANNOT_EXECUTE (development)

You may encounter some issue when trying to build the Electron distribution (binaries) i.e. the build may (partially) fail.

A possible fix is described here [not able to build installer/uninstaller (ERR_ELECTRON_BUILDER_CANNOT_EXECUTE)](./doc/development-build-installer-issue.md)

## Developing

See the [CONTRIBUTING](CONTRIBUTING.md) file.

## Copyright and License

This tool is made by Christian Dreier. If you find a copy somewhere, you find the original at [GitHub](https://github.com/c3er/mdview).

You can use and copy this tool under the conditions of the MIT license.

## Further notes

There is [a fork of this project](https://github.com/khatastroffik/mdview) by [Loïs Bégué](https://github.com/khatastroffik).
