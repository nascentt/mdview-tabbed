"use strict"

const fs = require("fs")
const path = require("path")

const electron = require("electron")
const remote = require("@electron/remote/main")

const about = require("./lib/aboutMain")
const cli = require("./lib/cliMain")
const common = require("./lib/common")
const contentBlocking = require("./lib/contentBlockingMain")
const encodingLib = require("./lib/encodingMain")
const error = require("./lib/errorMain")
const fileHistory = require("./lib/fileHistoryMain")
const ipc = require("./lib/ipcMain")
const log = require("./lib/log")
const menu = require("./lib/menuMain")
const navigation = require("./lib/navigationMain")
const rawText = require("./lib/rawTextMain")
const search = require("./lib/searchMain")
const settings = require("./lib/settingsMain")
const storage = require("./lib/storageMain")
const toc = require("./lib/tocMain")
const tabs = require("./lib/tabsMain")
const zoom = require("./lib/zoomMain")

const MIN_WINDOW_WIDTH = 200 // Pixels
const MIN_WINDOW_HEIGHT = 50 // Pixels
const UPDATE_INTERVAL = 1000 // ms
const UPDATE_FILE_TIME_NAV_ID = "update-file-time"

let _cliArgs
let _finderFilePath

let _mainWindow
let _mainMenu
let _isSessionEnding = false
let _openFilePickerOnStartup = false

const _windowStates = new Map()
let _nextWindowContextNumber = 2

function windowState(contextId) {
    if (!_windowStates.has(contextId)) {
        _windowStates.set(contextId, {
            isReloading: false,
            scrollPosition: 0,
            lastModificationTime: null,
            isInitialized: false,
            initialFilePath: null,
            internalTarget: null,
            shouldRestoreOpenTabs: false,
            isFirstWindow: false,
        })
    }
    return _windowStates.get(contextId)
}

function currentWindowState() {
    return windowState(ipc.currentContextId())
}

function focusedWindow() {
    return ipc.getWindow?.() ?? electron.BrowserWindow.getFocusedWindow() ?? _mainWindow
}

const _menus = new Map()

function currentMenu() {
    return _menus.get(ipc.currentContextId()) ?? _mainMenu
}

let _applicationSettings

function loadDocumentSettings() {
    return storage.loadDocumentSettings(determineCurrentFilePath())
}

function determineCurrentFilePath() {
    return navigation.hasCurrentLocation()
        ? navigation.currentFilePath()
        : (_finderFilePath ?? _cliArgs.filePath)
}

function loadWindowPosition() {
    const applicationSettings = storage.loadApplicationSettings()
    return applicationSettings.windowPositionPerDocument
        ? loadDocumentSettings().windowPosition
        : applicationSettings.windowPosition
}

function storeWindowPosition(windowPosition) {
    const applicationSettings = storage.loadApplicationSettings()
    if (applicationSettings.windowPositionPerDocument) {
        loadDocumentSettings().windowPosition = windowPosition
    } else {
        applicationSettings.windowPosition = windowPosition
    }
}

function reload(isFileModification, encoding) {
    ipc.send(
        ipc.messages.prepareReload,
        isFileModification,
        encoding ?? encodingLib.load(navigation.currentFilePath()),
    )
}

function restoreScrollPosition() {
    ipc.send(ipc.messages.restorePosition, currentWindowState().scrollPosition)
}

function closeAllWindows() {
    for (const window of electron.BrowserWindow.getAllWindows()) {
        window.close()
    }
}

function createMainMenu() {
    const aboutEntry = {
        label: "&About",
        id: about.ABOUT_DIALOG_MENU_ID,
        click() {
            about.open()
        },
    }
    const settingsEntry = {
        label: "&Settings...",
        accelerator: "CmdOrCtrl+,",
        id: settings.SETTINGS_MENU_ID,
        click() {
            settings.open()
        },
    }
    return electron.Menu.buildFromTemplate([
        ...(common.isMacOS()
            ? [
                  {
                      label: electron.app.name,
                      submenu: [
                          aboutEntry,
                          { type: "separator" },
                          settingsEntry,
                          { role: "services" },
                          { type: "separator" },
                          { role: "hide" },
                          { role: "hideOthers" },
                          { role: "unhide" },
                          { type: "separator" },
                          { type: "separator" },
                          { role: "quit" },
                      ],
                  },
              ]
            : []),
        {
            label: "&File",
            submenu: [
                {
                    label: "&New Window",
                    id: "new-window",
                    accelerator: "CmdOrCtrl+Shift+N",
                    click() {
                        createWindowWithContext({})
                    },
                },
                { type: "separator" },
                {
                    label: "Open in &New Tab...",
                    accelerator: "CmdOrCtrl+O",
                    click() {
                        tabs.openFilesDialog(false)
                    },
                },
                {
                    label: "Open in Current &Tab...",
                    accelerator: "CmdOrCtrl+Shift+O",
                    click() {
                        tabs.openFilesDialog(true)
                    },
                },
                {
                    label: "&Print",
                    accelerator: "CmdOrCtrl+P",
                    click() {
                        // Workaround for Electron issue, see
                        // https://github.com/electron/electron/issues/36897
                        ipc.send(ipc.messages.print)
                    },
                },
                { type: "separator" },
                {
                    label: "Recent Files",
                    id: fileHistory.RECENT_FILES_MENU_ID,
                    submenu: [],
                },
                {
                    label: "Clear Recent Files List",
                    id: fileHistory.REMOVE_RECENT_FILES_MENU_ID,
                    enabled: false,
                    click() {
                        fileHistory.clear()
                    },
                },
                ...(!common.isMacOS()
                    ? [
                          { type: "separator" },
                          {
                              label: "&Quit",
                              click() {
                                  electron.app.quit()
                              },
                          },
                      ]
                    : []),
            ],
        },
        {
            label: "&Edit",
            submenu: [
                { role: "copy" },
                { type: "separator" },
                {
                    label: "&Find...",
                    accelerator: "CmdOrCtrl+F",
                    id: search.FIND_MENU_ID,
                    click() {
                        search.start()
                    },
                },
                {
                    label: "Find &next",
                    accelerator: "F3",
                    id: search.FIND_NEXT_MENU_ID,
                    enabled: false,
                    click() {
                        search.next()
                    },
                },
                {
                    label: "Find &previous",
                    accelerator: "Shift+F3",
                    id: search.FIND_PREVIOUS_MENU_ID,
                    enabled: false,
                    click() {
                        search.previous()
                    },
                },
                { type: "separator" },
                {
                    label: "&Settings...",
                    accelerator: "CmdOrCtrl+,",
                    id: settings.SETTINGS_MENU_ID,
                    click() {
                        settings.open()
                    },
                },
            ],
        },
        {
            label: "&View",
            submenu: [
                {
                    label: "&Back",
                    accelerator: "Alt+Left",
                    id: navigation.BACK_MENU_ID,
                    click() {
                        navigation.back()
                    },
                },
                {
                    label: "&Forward",
                    accelerator: "Alt+Right",
                    id: navigation.FORWARD_MENU_ID,
                    click() {
                        navigation.forward()
                    },
                },
                { type: "separator" },
                {
                    label: "&Refresh",
                    accelerator: "F5",
                    id: "refresh",
                    click() {
                        reload(false)
                    },
                },
                {
                    label: "&Content Blocking",
                    submenu: [
                        {
                            label: "Unblock All External Content &Temporaryly",
                            id: contentBlocking.UNBLOCK_CONTENT_TEMPORARY_MENU_ID,
                            click() {
                                contentBlocking.unblockAll()
                            },
                        },
                        {
                            label: "Unblock All External Content &Permanently...",
                            id: contentBlocking.UNBLOCK_CONTENT_PERMANENTLY_MENU_ID,
                            click() {
                                contentBlocking.unblockAllPermamently()
                            },
                        },
                        { type: "separator" },
                        {
                            label: "&Manage Unblocked Content...",
                            id: contentBlocking.MANAGE_CONTENT_BLOCKING_MENU_ID,
                            click() {
                                contentBlocking.manageUnblocked()
                            },
                        },
                    ],
                },
                {
                    label: "&View Raw Text",
                    accelerator: "Ctrl+U",
                    id: rawText.VIEW_RAW_TEXT_MENU_ID,
                    click() {
                        rawText.switchRawView()
                    },
                },
                {
                    label: "Table Of &Content",
                    submenu: [
                        {
                            label: "Show For &All Documents",
                            accelerator: "Alt+Shift+C",
                            id: toc.SHOW_FOR_ALL_DOCS_MENU_ID,
                            type: "checkbox",
                            click() {
                                toc.setVisibilityForApplication(
                                    menu.getChecked(currentMenu(), toc.SHOW_FOR_ALL_DOCS_MENU_ID),
                                )
                            },
                        },
                        {
                            label: "Show For &This Document",
                            accelerator: "Alt+C",
                            id: toc.SHOW_FOR_THIS_DOC_MENU_ID,
                            type: "checkbox",
                            click() {
                                toc.setVisibilityForDocument(
                                    menu.getChecked(currentMenu(), toc.SHOW_FOR_THIS_DOC_MENU_ID),
                                )
                            },
                        },
                        { type: "separator" },
                        {
                            label: "Forget Document Override",
                            id: toc.FORGET_DOCUMENT_OVERRIDE_MENU_ID,
                            click() {
                                toc.forgetDocumentOverride()
                            },
                        },
                    ],
                },
                { type: "separator" },
                {
                    label: "&Zoom",
                    submenu: [
                        {
                            label: "Zoom &In",
                            accelerator: "CmdOrCtrl+Plus",
                            click() {
                                zoom.in()
                            },
                        },
                        {
                            label: "Zoom &Out",
                            accelerator: "CmdOrCtrl+-",
                            click() {
                                zoom.out()
                            },
                        },
                        { type: "separator" },
                        {
                            label: "&Reset Zoom",
                            accelerator: "CmdOrCtrl+0",
                            click() {
                                zoom.reset()
                            },
                        },
                    ],
                },
            ],
        },
        {
            label: "En&coding",
            submenu: encodingLib.ENCODINGS.map(encoding => ({
                label: encoding,
                type: "radio",
                id: encodingLib.toId(encoding),
                click() {
                    encodingLib.change(navigation.currentFilePath(), encoding)
                    reload(true, encoding)
                },
            })),
        },
        {
            label: "&Tools",
            submenu: [
                {
                    label: "&Developer Tools",
                    accelerator: "F10",
                    click() {
                        focusedWindow()?.webContents.openDevTools()
                    },
                },
                {
                    label: "De&bug",
                    submenu: [
                        {
                            label: "Throw e&xception",
                            click() {
                                throw new Error("An exception")
                            },
                        },
                        {
                            label: "Close &All Windows",
                            click() {
                                closeAllWindows()
                            },
                        },
                        {
                            label: "Show &error dialog",
                            id: error.SHOW_ERROR_MENU_ID,
                            click() {
                                ipc.send(ipc.messages.showErrorDialog, "An error")
                            },
                        },
                        {
                            label: "Soft &reload",
                            click() {
                                navigation.reloadCurrent()
                            },
                        },
                    ],
                },
            ],
        },
        { role: "windowMenu" },
        ...(!common.isMacOS()
            ? [
                  {
                      label: "&Help",
                      submenu: [aboutEntry],
                  },
              ]
            : []),
    ])
}

function createWindow(options = {}) {
    const contextId =
        options.contextId ??
        (electron.BrowserWindow.getAllWindows().length === 0 && !_mainWindow
            ? "default"
            : `window-${_nextWindowContextNumber++}`)
    const numericSuffix = /^window-(\d+)$/.exec(contextId)?.[1]
    if (numericSuffix !== undefined) {
        _nextWindowContextNumber = Math.max(_nextWindowContextNumber, Number(numericSuffix) + 1)
    }
    const isFirstWindow = !_mainWindow && electron.BrowserWindow.getAllWindows().length === 0
    const windowPosition = options.bounds ?? loadWindowPosition()
    const mainWindow = new electron.BrowserWindow({
        x: windowPosition.x,
        y: windowPosition.y,
        width: windowPosition.width,
        height: windowPosition.height,
        minWidth: MIN_WINDOW_WIDTH,
        minHeight: MIN_WINDOW_HEIGHT,
        backgroundColor: electron.nativeTheme.shouldUseDarkColors ? "#282a36" : "#fff",
        webPreferences: {
            nodeIntegration: true,
            enableRemoteModule: true,
            contextIsolation: false,
        },
    })
    ipc.registerWindow(contextId, mainWindow)
    if (isFirstWindow) {
        _mainWindow = mainWindow
    }
    const state = windowState(contextId)
    state.isFirstWindow = isFirstWindow
    mainWindow.on("query-session-end", () => {
        _isSessionEnding = true
    })
    mainWindow.on("session-end", () => {
        _isSessionEnding = true
    })
    mainWindow.on("close", () => {
        ipc.withContext(contextId, () => {
            storeWindowPosition(mainWindow.getBounds())
            storage.saveWindowBounds?.(contextId, mainWindow.getBounds())
        })
    })
    mainWindow.on("closed", () => {
        if (!_isSessionEnding && !electron.app.isQuitting) {
            storage.clearOpenTabs?.(contextId)
        }
        ipc.unregisterWindow(contextId)
        if (_mainWindow === mainWindow) {
            _mainWindow = electron.BrowserWindow.getAllWindows()[0] ?? null
        }
        _menus.delete(contextId)
        _windowStates.delete(contextId)
        navigation.discardState?.(contextId)
        tabs.discardState?.(contextId)
    })
    mainWindow.webContents.on("did-finish-load", () => {
        ipc.withContext(contextId, () => {
            ipc.send(ipc.messages.updateTabTheme, electron.nativeTheme.shouldUseDarkColors)
            if (state.isReloading) {
                restoreScrollPosition()
                state.isReloading = false
            }
        })
    })
    mainWindow.webContents.on("before-input-event", (event, input) => {
        if (input.type !== "keyDown") {
            return
        }
        if (input.control) {
            switch (input.key) {
                case "+":
                    event.preventDefault()
                    zoom.in()
                    break
                case "-":
                    event.preventDefault()
                    zoom.out()
                    break
            }
        } else if (common.isMacOS() && input.meta && input.key === "q") {
            electron.app.quit()
        }
    })
    remote.enable(mainWindow.webContents)
    mainWindow.loadFile(path.join(__dirname, "index.html"))
    return mainWindow
}

function initWindowContext(contextId, initialFilePath) {
    const menuForWindow = createMainMenu()
    _menus.set(contextId, menuForWindow)
    ipc.withContext(contextId, () => {
        navigation.init(menuForWindow)
        encodingLib.init(menuForWindow)
        contentBlocking.init(menuForWindow)
        rawText.init(menuForWindow)
        search.init(menuForWindow)
        tabs.init()
        fileHistory.init(menuForWindow, initialFilePath)
        about.init(menuForWindow)
    })
    return menuForWindow
}

function ensureWindowExists() {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (electron.BrowserWindow.getAllWindows().length === 0) {
        const window = createWindow()
        const contextId = ipc.contextIdForWindow(window)
        initWindowContext(contextId, null)
        if (!_mainMenu) {
            _mainMenu = _menus.get(contextId)
            electron.Menu.setApplicationMenu(_mainMenu)
        }
    }
}

function createWindowWithContext(options = {}) {
    const window = createWindow(options)
    const contextId = ipc.contextIdForWindow(window)
    const initialFilePath = options.initialFilePath ?? null
    const state = windowState(contextId)
    state.initialFilePath = initialFilePath
    state.internalTarget = options.internalTarget ?? null
    state.shouldRestoreOpenTabs = Boolean(options.shouldRestoreOpenTabs)
    const menuForWindow = initWindowContext(contextId, initialFilePath)
    if (!_mainMenu) {
        _mainMenu = menuForWindow
    }
    electron.Menu.setApplicationMenu(menuForWindow)
    window.on("focus", () => {
        electron.Menu.setApplicationMenu(menuForWindow)
    })
    return { window, contextId, menuForWindow }
}

function restoreSavedWindows(savedWindows = storage.loadAllOpenTabs?.() ?? []) {
    const restored = []
    for (const savedWindow of savedWindows) {
        if (!savedWindow.filePaths?.length) {
            continue
        }
        const { window, contextId } = createWindowWithContext({
            contextId: savedWindow.contextId,
            bounds: savedWindow.bounds,
            shouldRestoreOpenTabs: true,
        })
        restored.push({ window, contextId })
    }
    return restored
}

const args = process.argv
const appDir = path.dirname(path.resolve(args[0]))

// Set the user data directory before acquiring the single-instance lock.
if (cli.isDevelopment()) {
    const testUserDataDir = args.includes("--test") && process.env.MDVIEW_TEST_USER_DATA_DIR
    electron.app.setPath(
        "userData",
        testUserDataDir ||
            path.join(path.resolve(args.slice(1).find(arg => !arg.startsWith("-"))), ".data"),
    )
} else if (
    process.platform === "win32" &&
    !appDir.startsWith(process.env.ProgramFiles) &&
    !appDir.startsWith(process.env.LOCALAPPDATA)
) {
    electron.app.setPath("userData", path.join(appDir, ".data"))
}

const _gotSingleInstanceLock = electron.app.requestSingleInstanceLock?.() ?? true

if (!_gotSingleInstanceLock) {
    electron.app.quit()
} else {
    electron.app.on("second-instance", (_event, argv) => {
        cli.init(electron)
        const secondInstanceArgs = cli.parse(argv)
        const filePath = secondInstanceArgs.hasExplicitFilePath ? secondInstanceArgs.filePath : null

        if (secondInstanceArgs.isNewWindow) {
            const { window } = createWindowWithContext({
                initialFilePath: secondInstanceArgs.filePath,
                internalTarget: secondInstanceArgs.internalTarget,
            })
            window.focus()
            return
        }

        const targetWindow = focusedWindow()
        if (!targetWindow) {
            ensureWindowExists()
            return
        }
        const contextId = ipc.contextIdForWindow(targetWindow)
        if (!contextId) {
            return
        }
        targetWindow.focus()
        ipc.withContext(contextId, () => {
            if (filePath) {
                tabs.addTab(filePath, secondInstanceArgs.internalTarget, 0)
            } else if (secondInstanceArgs.isNewTab) {
                tabs.openFilesDialog(false)
            }
        })
    })
}

electron.app.whenReady().then(() => {
    if (!_gotSingleInstanceLock) {
        return
    }
    cli.init()
    _cliArgs = cli.parse(process.argv)
    _openFilePickerOnStartup =
        _cliArgs.isNewTab && !_cliArgs.isNewWindow && !_cliArgs.hasExplicitFilePath

    log.init(_cliArgs.isTest)
    error.init(process)
    storage.init(_cliArgs.storageDir)
    _applicationSettings = storage.loadApplicationSettings()

    remote.initialize()
    electron.nativeTheme.themeSource = _applicationSettings.theme

    ipc.init(null)
    electron.nativeTheme.on("updated", () => {
        ipc.sendToAll(ipc.messages.updateTabTheme, electron.nativeTheme.shouldUseDarkColors)
    })

    const shouldRestoreOpenTabs = !_finderFilePath && !_cliArgs.hasExplicitFilePath
    const savedWindows = storage.loadAllOpenTabs?.() ?? []
    const restored =
        shouldRestoreOpenTabs && savedWindows.length > 0 ? restoreSavedWindows(savedWindows) : []
    if (restored.length === 0) {
        if (!shouldRestoreOpenTabs) {
            for (const savedWindow of savedWindows) {
                storage.clearOpenTabs?.(savedWindow.contextId)
            }
        }
        const initialFilePath = shouldRestoreOpenTabs ? null : determineCurrentFilePath()
        const { window, menuForWindow } = createWindowWithContext({
            contextId: "default",
            initialFilePath,
            shouldRestoreOpenTabs,
            internalTarget: _cliArgs.internalTarget,
        })
        _mainWindow = window
        _mainMenu = menuForWindow
        electron.Menu.setApplicationMenu(menuForWindow)
        window.on("focus", () => electron.Menu.setApplicationMenu(menuForWindow))
    }

    electron.app.on("activate", ensureWindowExists)
    log.debug("User data directory:", electron.app.getPath("userData"))
})

electron.app.on("before-quit", () => {
    _isSessionEnding = true
})

electron.app.on("window-all-closed", () => {
    // Quit when all windows are closed, except on macOS. There, it's common
    // for applications and their menu bar to stay active until the user quits
    // explicitly with Cmd + Q.
    if (!common.isMacOS()) {
        electron.app.quit()
    }
})

// Mac specific event handler
electron.app.on("open-file", (event, filePath) => {
    event.preventDefault()
    const targetWindow = focusedWindow()
    const contextId = targetWindow ? ipc.contextIdForWindow(targetWindow) : null
    if (contextId && navigation.isInitialized()) {
        targetWindow.focus()
        ipc.withContext(contextId, () => {
            tabs.addTab(filePath, null, 0)
        })
    } else if (electron.BrowserWindow.getAllWindows().length > 0) {
        ensureWindowExists()
        const fallbackWindow = focusedWindow()
        const fallbackContextId = fallbackWindow ? ipc.contextIdForWindow(fallbackWindow) : null
        if (fallbackContextId) {
            ipc.withContext(fallbackContextId, () => {
                tabs.addTab(filePath, null, 0)
            })
        } else {
            _finderFilePath = filePath
        }
    } else {
        _finderFilePath = filePath
    }
})

ipc.listen(ipc.messages.finishLoad, () => {
    const contextId = ipc.currentContextId()
    const state = currentWindowState()
    const menuForWindow = currentMenu()
    const filePath = state.initialFilePath ?? determineCurrentFilePath()
    const shouldRestoreOpenTabs = state.shouldRestoreOpenTabs
    settings.init(menuForWindow, filePath)
    zoom.init()

    if (navigation.hasCurrentLocation()) {
        navigation.reloadCurrent(state.scrollPosition)
    } else if (!state.isInitialized) {
        tabs.openInitial(filePath, state.internalTarget, shouldRestoreOpenTabs)
    }
    state.isInitialized = true
    const activeFilePath = navigation.currentFilePath()
    if (activeFilePath && activeFilePath !== filePath) {
        settings.notifySettingsChanges(activeFilePath)
    }

    if (_finderFilePath && state.isFirstWindow) {
        ipc.getWindow(contextId)?.setBounds(loadWindowPosition())
    }

    toc.init(menuForWindow, _applicationSettings)
    if (_openFilePickerOnStartup && state.isFirstWindow) {
        _openFilePickerOnStartup = false
        tabs.openFilesDialog(false)
    }
})

ipc.listen(ipc.messages.reloadPrepared, (isFileModification, encoding, position) => {
    const state = currentWindowState()
    state.scrollPosition = position
    state.isReloading = true

    if (isFileModification || !encoding) {
        navigation.reloadCurrent(position)
    } else {
        encodingLib.change(navigation.currentFilePath(), encoding)
        ipc.getWindow()?.reload()
    }

    toc.update()
    restoreScrollPosition()
})

ipc.listen(ipc.messages.openFileInNewWindow, filePath =>
    createWindowWithContext({ initialFilePath: filePath }),
)

ipc.listen(ipc.messages.openInternalInNewWindow, target =>
    createWindowWithContext({
        initialFilePath: navigation.currentFilePath(),
        internalTarget: target,
    }),
)

ipc.listen(ipc.messages.closeApplication, () => focusedWindow()?.close())

ipc.listen(ipc.messages.dragDropBehavior, behavior => {
    _applicationSettings.dragDropBehavior = behavior
    settings.notifySettingsChanges(navigation.currentFilePath())
})

// Based on https://stackoverflow.com/a/50703424/13949398 (custom error window/handling in Electron)
process.on("uncaughtException", error => {
    log.error(`Unhandled error: ${error.stack}`)
    if (!process.argv[0].includes("electron")) {
        electron.dialog.showMessageBoxSync({
            type: "error",
            title: "Unhandled error (fault of Markdown Viewer)",
            message: error.stack,
        })
    }
    electron.app.exit(1)
})

setInterval(() => {
    for (const contextId of ipc.contextIds()) {
        ipc.withContext(contextId, () => {
            if (!navigation.hasCurrentLocation()) {
                return
            }
            const state = windowState(contextId)
            const filePath = navigation.currentFilePath()
            fs.stat(filePath, (err, stats) => {
                ipc.withContext(contextId, () => {
                    if (err) {
                        log.error(`Updating file "${filePath}" was aborted with error ${err}`)
                        return
                    }
                    const mtime = stats.mtimeMs
                    if (state.lastModificationTime && mtime !== state.lastModificationTime) {
                        log.debug("Reloading...")
                        state.lastModificationTime = mtime
                        reload(true)
                    }
                })
            })
        })
    }
}, UPDATE_INTERVAL)

navigation.register(UPDATE_FILE_TIME_NAV_ID, lastModificationTime => {
    const state = currentWindowState()
    const time = state.lastModificationTime
    state.lastModificationTime =
        lastModificationTime ?? fs.statSync(navigation.currentFilePath()).mtimeMs
    return time
})

// If set, ouput only paths and exit
let shallExitApplication = false
if (cli.shallOutputAppPath(args)) {
    console.log(appDir)
    shallExitApplication = true
}
if (cli.shallOutputDataPath(args)) {
    console.log(electron.app.getPath("userData"))
    shallExitApplication = true
}
if (shallExitApplication) {
    process.exit(0)
}
