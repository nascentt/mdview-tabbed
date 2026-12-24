const { AsyncLocalStorage } = require("async_hooks")
const shared = require("./ipcShared")

let electron
let _mainWindow
let _focusedContextId = "default"
let _initGeneration = 0
const _windows = new Map()
const _context = new AsyncLocalStorage()
const _preInitIpcListeners = []

function contextIdForWebContents(webContents) {
    if (!webContents) {
        return null
    }
    for (const [contextId, window] of _windows) {
        if (window?.webContents === webContents) {
            return contextId
        }
    }
    return null
}

function currentContextId() {
    const contextualId = _context.getStore()
    if (contextualId !== undefined) {
        return contextualId
    }
    const focusedWindow = electron?.BrowserWindow?.getFocusedWindow?.()
    if (focusedWindow) {
        const focusedContextId = contextIdForWebContents(focusedWindow.webContents)
        if (focusedContextId) {
            _focusedContextId = focusedContextId
        }
    }
    return _focusedContextId
}

function listen(message, callback) {
    if (electron) {
        electron.ipcMain.on(message, (event, ...args) => {
            const contextId = contextIdForWebContents(event?.sender) ?? currentContextId()
            _context.run(contextId, () => callback(...args))
        })
    } else {
        _preInitIpcListeners.push({ message, callback })
    }
}

exports.messages = shared.messages

exports.init = (mainWindow, electronMock) => {
    if (mainWindow?.ipcMain && !electronMock) {
        electron = mainWindow
    } else {
        _mainWindow = mainWindow?.webContents ? mainWindow : _mainWindow
        electron = electronMock ?? require("electron")
    }
    _initGeneration++
    if (_mainWindow && ![..._windows.values()].includes(_mainWindow)) {
        _windows.set("default", _mainWindow)
        _focusedContextId = "default"
    }

    for (const listener of _preInitIpcListeners) {
        listen(listener.message, listener.callback)
    }
    _preInitIpcListeners.length = 0
}

exports.reset = mainWindow => {
    _mainWindow = mainWindow
    if (mainWindow && ![..._windows.values()].includes(mainWindow)) {
        _windows.set("default", mainWindow)
        _focusedContextId = "default"
    }
}

exports.registerWindow = (contextId, window) => {
    _windows.set(contextId, window)
    _focusedContextId = contextId
    if (!_mainWindow) {
        _mainWindow = window
    }
}

exports.unregisterWindow = contextId => {
    const window = _windows.get(contextId)
    _windows.delete(contextId)
    if (_mainWindow === window) {
        _mainWindow = _windows.values().next().value ?? null
    }
    if (_focusedContextId === contextId) {
        _focusedContextId = _windows.keys().next().value ?? "default"
    }
}

exports.currentContextId = currentContextId

exports.withContext = (contextId, callback) => _context.run(contextId, callback)

exports.initGeneration = () => _initGeneration

exports.contextIdForWebContents = contextIdForWebContents

exports.contextIdForWindow = window => {
    for (const [contextId, candidate] of _windows) {
        if (candidate === window) {
            return contextId
        }
    }
    return contextIdForWebContents(window?.webContents)
}

exports.getWindow = contextId => _windows.get(contextId ?? currentContextId())

exports.hasWindow = contextId => _windows.has(contextId)

exports.contextIds = () => {
    const seenWindows = new Set()
    const contextIds = []
    for (const [contextId, window] of _windows) {
        if (!seenWindows.has(window)) {
            seenWindows.add(window)
            contextIds.push(contextId)
        }
    }
    return contextIds
}

exports.listen = listen

exports.sendTo = (contextId, message, ...args) => {
    _windows.get(contextId)?.webContents.send(message, ...args)
}

exports.sendToAll = (message, ...args) => {
    const seenWebContents = new Set()
    for (const window of _windows.values()) {
        if (window?.webContents && !seenWebContents.has(window.webContents)) {
            seenWebContents.add(window.webContents)
            window.webContents.send(message, ...args)
        }
    }
}

exports.send = (message, ...args) => {
    const target = _windows.get(currentContextId()) ?? _mainWindow
    target?.webContents.send(message, ...args)
}
