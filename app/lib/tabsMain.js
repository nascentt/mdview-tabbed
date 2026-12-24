"use strict"

const fs = require("fs")
const path = require("path")

const common = require("./common")
const encoding = require("./encodingMain")
const error = require("./errorMain")
const ipc = require("./ipcMain")
const navigation = require("./navigationMain")
const storage = require("./storageMain")

const NAVIGATION_CALLBACK_ID = "tab-state"

let electron
const _tabStates = new Map()
let _listenersInitialized = false

function getState() {
    const contextId = ipc.currentContextId?.() ?? "default"
    if (!_tabStates.has(contextId)) {
        _tabStates.set(contextId, { tabs: [], activeTabId: null, nextTabId: 1, initialized: false })
    }
    return _tabStates.get(contextId)
}

function activeTab() {
    return getState().tabs.find(tab => tab.id === getState().activeTabId)
}

function sendTabs() {
    if (!getState().initialized) {
        return
    }
    ipc.send(
        ipc.messages.tabsUpdated,
        getState().tabs.map(tab => ({
            id: tab.id,
            label: path.basename(tab.filePath),
            filePath: tab.filePath,
        })),
        getState().activeTabId,
    )
}

function persistOpenTabs() {
    const openTabs = {
        filePaths: getState().tabs.map(tab => tab.filePath),
        activeIndex: Math.max(
            0,
            getState().tabs.findIndex(tab => tab.id === getState().activeTabId),
        ),
    }
    const contextId = ipc.currentContextId?.() ?? "default"

    // The real storage accepts (contextId, openTabs); test doubles may
    // implement the legacy single-argument form. Detect by arity.
    if (storage.saveOpenTabs.length >= 2) {
        storage.saveOpenTabs(contextId, openTabs)
    } else {
        storage.saveOpenTabs(openTabs)
    }
}

function isExistingFile(filePath) {
    try {
        return fs.statSync(filePath).isFile()
    } catch {
        return false
    }
}

function validFile(filePath) {
    if (isExistingFile(filePath)) {
        return true
    }
    error.show(`Unknown file: "${filePath}"`)
    return false
}

function normalizePath(filePath) {
    let normalizedPath
    try {
        normalizedPath = fs.realpathSync(filePath)
    } catch {
        normalizedPath = path.resolve(filePath)
    }
    return process.platform === "win32" ? normalizedPath.toLowerCase() : normalizedPath
}

function findOpenTab(filePath) {
    const requestedPath = normalizePath(filePath)
    return getState().tabs.find(tab => normalizePath(tab.filePath) === requestedPath)
}

function saveActiveTab(scrollPosition) {
    const tab = activeTab()
    if (!tab || !navigation.hasCurrentLocation()) {
        return
    }
    if (Number.isFinite(scrollPosition)) {
        navigation.setCurrentScrollPosition(scrollPosition)
    }
    tab.navigationState = navigation.captureState()
    tab.filePath = navigation.currentFilePath()
}

async function handleDuplicateFile(filePath, scrollPosition) {
    const existingTab = findOpenTab(filePath)
    if (!existingTab) {
        return false
    }

    let result
    try {
        result = await electron.dialog.showMessageBox(electron.BrowserWindow.getFocusedWindow(), {
            type: "question",
            title: "Document already open",
            message: `"${path.basename(filePath)}" is already open in a tab.`,
            detail: "Reload the existing tab instead of opening another copy?",
            buttons: ["Reload", "Cancel"],
            defaultId: 0,
            cancelId: 1,
        })
    } catch (e) {
        error.show(`Problem checking open document:\n${e}`)
        return true
    }
    if (result.response === 0) {
        if (existingTab.id === getState().activeTabId) {
            saveActiveTab(scrollPosition)
            navigation.activateState(existingTab.navigationState)
        } else {
            switchTo(existingTab.id, scrollPosition)
        }
    }
    return true
}

async function addTab(filePath, internalTarget, scrollPosition) {
    if (!validFile(filePath) || (await handleDuplicateFile(filePath, scrollPosition))) {
        return
    }

    saveActiveTab(scrollPosition)
    const tab = {
        id: getState().nextTabId++,
        filePath,
        navigationState: navigation.createState(filePath, internalTarget, 0),
    }
    getState().tabs.push(tab)
    getState().activeTabId = tab.id
    navigation.activateState(tab.navigationState)
    sendTabs()
    persistOpenTabs()
}

function switchTo(tabId, scrollPosition = 0) {
    const tab = getState().tabs.find(candidate => candidate.id === Number(tabId))
    if (!tab || tab.id === getState().activeTabId) {
        return
    }

    saveActiveTab(scrollPosition)
    getState().activeTabId = tab.id
    navigation.activateState(tab.navigationState)
    sendTabs()
    persistOpenTabs()
}

function closeTab(tabId, scrollPosition = 0) {
    const index = getState().tabs.findIndex(candidate => candidate.id === Number(tabId))
    if (index < 0) {
        return
    }

    const wasActive = getState().tabs[index].id === getState().activeTabId
    if (wasActive) {
        saveActiveTab(scrollPosition)
    }
    getState().tabs.splice(index, 1)

    if (getState().tabs.length === 0) {
        persistOpenTabs()
        const window =
            ipc.getWindow?.(ipc.currentContextId?.() ?? "default") ??
            electron.BrowserWindow.getFocusedWindow()
        window?.close()
        return
    }

    if (wasActive) {
        const next = getState().tabs[Math.min(index, getState().tabs.length - 1)]
        getState().activeTabId = next.id
        navigation.activateState(next.navigationState)
    }
    sendTabs()
    persistOpenTabs()
}

function switchRelative(direction, scrollPosition) {
    const index = getState().tabs.findIndex(tab => tab.id === getState().activeTabId)
    if (index < 0 || getState().tabs.length < 2) {
        return
    }
    switchTo(
        getState().tabs[(index + direction + getState().tabs.length) % getState().tabs.length].id,
        scrollPosition,
    )
}

async function openFilesDialog(openInCurrentTab = false, scrollPosition) {
    try {
        const result = await electron.dialog.showOpenDialog(
            electron.BrowserWindow.getFocusedWindow(),
            {
                properties: ["openFile", "multiSelections"],
                filters: [{ name: "Markdown and text", extensions: common.FILE_EXTENSIONS }],
            },
        )
        if (result.canceled || result.filePaths.length === 0) {
            return
        }

        const [first, ...rest] = result.filePaths
        if (openInCurrentTab && activeTab()) {
            if (validFile(first) && !(await handleDuplicateFile(first, scrollPosition))) {
                navigation.go(first, null, encoding.load(first), scrollPosition)
            }
        } else {
            await addTab(first, null, scrollPosition)
        }
        for (const filePath of rest) {
            await addTab(filePath, null)
        }
    } catch (e) {
        error.show(`Problem opening file:\n${e}`)
    }
}

function restoreSavedTabs() {
    const contextId = ipc.currentContextId?.() ?? "default"
    const savedTabs =
        storage.loadOpenTabs.length >= 1 ? storage.loadOpenTabs(contextId) : storage.loadOpenTabs()
    if (!savedTabs?.filePaths?.length) {
        return false
    }

    const seenPaths = new Set()
    const validTabs = savedTabs.filePaths
        .map((filePath, index) => ({ filePath, index }))
        .filter(tab => {
            if (!isExistingFile(tab.filePath)) {
                return false
            }
            const normalizedPath = normalizePath(tab.filePath)
            if (seenPaths.has(normalizedPath)) {
                return false
            }
            seenPaths.add(normalizedPath)
            return true
        })
    if (validTabs.length === 0) {
        if (storage.clearOpenTabs.length >= 1) {
            storage.clearOpenTabs(contextId)
        } else {
            storage.clearOpenTabs()
        }
        return false
    }

    getState().tabs = validTabs.map(({ filePath }) => ({
        id: getState().nextTabId++,
        filePath,
        navigationState: navigation.createState(filePath, null, 0),
    }))
    const requestedActiveIndex = Number.isInteger(savedTabs.activeIndex) ? savedTabs.activeIndex : 0
    const requestedPath = savedTabs.filePaths[requestedActiveIndex]
    const matchingIndex = requestedPath
        ? validTabs.findIndex(tab => normalizePath(tab.filePath) === normalizePath(requestedPath))
        : -1
    const activeIndex = matchingIndex < 0 ? 0 : matchingIndex
    getState().activeTabId = getState().tabs[activeIndex].id
    navigation.activateState(getState().tabs[activeIndex].navigationState)
    sendTabs()
    persistOpenTabs()
    return true
}

exports.init = electronMock => {
    electron = electronMock ?? require("electron")
    getState().initialized = true

    navigation.register(NAVIGATION_CALLBACK_ID, () => {
        const tab = activeTab()
        if (!tab || !navigation.hasCurrentLocation()) {
            return
        }
        tab.navigationState = navigation.captureState()
        tab.filePath = navigation.currentFilePath()
        sendTabs()
        persistOpenTabs()
    })

    const generation = ipc.initGeneration?.() ?? 0
    if (_listenersInitialized && _listenersInitialized.generation === generation) {
        return
    }
    _listenersInitialized = { generation }

    ipc.listen(ipc.messages.openNewTab, scrollPosition => openFilesDialog(false, scrollPosition))
    ipc.listen(ipc.messages.openCurrentTab, scrollPosition => openFilesDialog(true, scrollPosition))
    ipc.listen(ipc.messages.switchTab, (tabId, scrollPosition) => switchTo(tabId, scrollPosition))
    ipc.listen(ipc.messages.saveScrollPosition, (tabId, scrollPosition) => {
        const tab = activeTab()
        if (!tab || tab.id !== Number(tabId) || !navigation.hasCurrentLocation()) {
            return
        }
        navigation.setCurrentScrollPosition(scrollPosition)
        tab.navigationState = navigation.captureState()
    })
    ipc.listen(ipc.messages.closeTab, (tabId, scrollPosition) => closeTab(tabId, scrollPosition))
    ipc.listen(ipc.messages.nextTab, scrollPosition => switchRelative(1, scrollPosition))
    ipc.listen(ipc.messages.previousTab, scrollPosition => switchRelative(-1, scrollPosition))
    ipc.listen(ipc.messages.requestCloseTab, () => ipc.send(ipc.messages.requestCloseTab))
    ipc.listen(ipc.messages.requestTabStep, direction =>
        ipc.send(ipc.messages.requestTabStep, direction),
    )
    ipc.listen(ipc.messages.openFileInNewTab, (filePath, scrollPosition) =>
        addTab(filePath, null, scrollPosition),
    )
    ipc.listen(ipc.messages.openInternalInNewTab, (target, scrollPosition) =>
        addTab(navigation.currentFilePath(), target, scrollPosition),
    )
    ipc.listen(ipc.messages.openFile, (filePath, scrollPosition) =>
        openInCurrentTab(filePath, null, encoding.load(filePath), scrollPosition),
    )
    ipc.listen(ipc.messages.openInternal, (target, scrollPosition) =>
        navigation.go(navigation.currentFilePath(), target, null, scrollPosition),
    )
}

async function openInCurrentTab(filePath, internalTarget, encodingName, scrollPosition = 0) {
    if (!validFile(filePath)) {
        return
    }
    if (await handleDuplicateFile(filePath, scrollPosition)) {
        return
    }
    navigation.go(filePath, internalTarget, encodingName, scrollPosition)
}

exports.openInitial = (filePath, internalTarget, shouldRestoreSavedTabs = false) => {
    getState().tabs = []
    getState().activeTabId = null
    getState().nextTabId = 1
    if (shouldRestoreSavedTabs && restoreSavedTabs()) {
        return
    }
    if (!validFile(filePath)) {
        return
    }

    const tab = {
        id: getState().nextTabId++,
        filePath,
        navigationState: navigation.createState(filePath, internalTarget, 0),
    }
    getState().tabs.push(tab)
    getState().activeTabId = tab.id
    navigation.activateState(tab.navigationState)
    sendTabs()
    persistOpenTabs()
}

exports.openFilesDialog = openFilesDialog
exports.openInCurrentTab = openInCurrentTab
exports.requestCloseActive = () => ipc.send(ipc.messages.requestCloseTab)
exports.requestRelative = direction => ipc.send(ipc.messages.requestTabStep, direction)
exports.getOpenTabs = () => getState().tabs.map(tab => ({ id: tab.id, filePath: tab.filePath }))

exports.addTab = addTab

exports.closeTab = closeTab

exports.switchTo = switchTo

exports.hasTabs = () => getState().tabs.length > 0

exports.discardState = contextId => {
    _tabStates.delete(contextId)
}
