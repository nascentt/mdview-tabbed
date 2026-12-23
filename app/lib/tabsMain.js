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
let tabs = []
let activeTabId = null
let nextTabId = 1
let initialized = false

function activeTab() {
    return tabs.find(tab => tab.id === activeTabId)
}

function sendTabs() {
    if (!initialized) {
        return
    }
    ipc.send(
        ipc.messages.tabsUpdated,
        tabs.map(tab => ({
            id: tab.id,
            label: path.basename(tab.filePath),
            filePath: tab.filePath,
        })),
        activeTabId,
    )
}

function persistOpenTabs() {
    if (tabs.length === 0) {
        storage.clearOpenTabs()
        return
    }
    storage.saveOpenTabs({
        filePaths: tabs.map(tab => tab.filePath),
        activeIndex: Math.max(
            0,
            tabs.findIndex(tab => tab.id === activeTabId),
        ),
    })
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
    return tabs.find(tab => normalizePath(tab.filePath) === requestedPath)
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
        if (existingTab.id === activeTabId) {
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
        id: nextTabId++,
        filePath,
        navigationState: navigation.createState(filePath, internalTarget, 0),
    }
    tabs.push(tab)
    activeTabId = tab.id
    navigation.activateState(tab.navigationState)
    sendTabs()
    persistOpenTabs()
}

function switchTo(tabId, scrollPosition = 0) {
    const tab = tabs.find(candidate => candidate.id === Number(tabId))
    if (!tab || tab.id === activeTabId) {
        return
    }

    saveActiveTab(scrollPosition)
    activeTabId = tab.id
    navigation.activateState(tab.navigationState)
    sendTabs()
    persistOpenTabs()
}

function closeTab(tabId, scrollPosition = 0) {
    const index = tabs.findIndex(candidate => candidate.id === Number(tabId))
    if (index < 0) {
        return
    }

    const wasActive = tabs[index].id === activeTabId
    if (wasActive) {
        saveActiveTab(scrollPosition)
    }
    tabs.splice(index, 1)

    if (tabs.length === 0) {
        persistOpenTabs()
        electron.BrowserWindow.getFocusedWindow()?.close()
        return
    }

    if (wasActive) {
        const next = tabs[Math.min(index, tabs.length - 1)]
        activeTabId = next.id
        navigation.activateState(next.navigationState)
    }
    sendTabs()
    persistOpenTabs()
}

function switchRelative(direction, scrollPosition) {
    const index = tabs.findIndex(tab => tab.id === activeTabId)
    if (index < 0 || tabs.length < 2) {
        return
    }
    switchTo(tabs[(index + direction + tabs.length) % tabs.length].id, scrollPosition)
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
    const savedTabs = storage.loadOpenTabs()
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
        storage.clearOpenTabs()
        return false
    }

    tabs = validTabs.map(({ filePath }) => ({
        id: nextTabId++,
        filePath,
        navigationState: navigation.createState(filePath, null, 0),
    }))
    const requestedActiveIndex = Number.isInteger(savedTabs.activeIndex) ? savedTabs.activeIndex : 0
    const requestedPath = savedTabs.filePaths[requestedActiveIndex]
    const matchingIndex = requestedPath
        ? validTabs.findIndex(tab => normalizePath(tab.filePath) === normalizePath(requestedPath))
        : -1
    const activeIndex = matchingIndex < 0 ? 0 : matchingIndex
    activeTabId = tabs[activeIndex].id
    navigation.activateState(tabs[activeIndex].navigationState)
    sendTabs()
    persistOpenTabs()
    return true
}

exports.init = electronMock => {
    electron = electronMock ?? require("electron")
    initialized = true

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
    tabs = []
    activeTabId = null
    nextTabId = 1
    if (shouldRestoreSavedTabs && restoreSavedTabs()) {
        return
    }
    if (!validFile(filePath)) {
        return
    }

    const tab = {
        id: nextTabId++,
        filePath,
        navigationState: navigation.createState(filePath, internalTarget, 0),
    }
    tabs.push(tab)
    activeTabId = tab.id
    navigation.activateState(tab.navigationState)
    sendTabs()
    persistOpenTabs()
}

exports.openFilesDialog = openFilesDialog
exports.openInCurrentTab = openInCurrentTab
exports.requestCloseActive = () => ipc.send(ipc.messages.requestCloseTab)
exports.requestRelative = direction => ipc.send(ipc.messages.requestTabStep, direction)
exports.getOpenTabs = () => tabs.map(tab => ({ id: tab.id, filePath: tab.filePath }))
