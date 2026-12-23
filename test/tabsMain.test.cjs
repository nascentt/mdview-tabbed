"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const Module = require("node:module")
const test = require("node:test")

const tabsModulePath = require.resolve("../app/lib/tabsMain")
const SAVED_DUPLICATE_TAB_INDEX = 2
const FIRST_SCROLL_POSITION = 42
const SECOND_SCROLL_POSITION = 55
const SAVED_ACTIVE_SCROLL_POSITION = 88

function loadTabs(directory, savedTabs = null) {
    const listeners = new Map()
    const messages = []
    const callbacks = new Map()
    let currentState = null
    let response = 0
    let persisted = savedTabs ? structuredClone(savedTabs) : null

    const navigation = {
        register(id, callback) {
            callbacks.set(id, callback)
        },
        createState(filePath, internalTarget, scrollPosition = 0) {
            return { back: [], current: { filePath, internalTarget, scrollPosition }, forward: [] }
        },
        captureState() {
            return structuredClone(currentState)
        },
        activateState(state) {
            currentState = structuredClone(state)
            for (const callback of callbacks.values()) {
                callback()
            }
        },
        setCurrentScrollPosition(scrollPosition) {
            currentState.current.scrollPosition = scrollPosition
        },
        hasCurrentLocation: () => Boolean(currentState?.current),
        currentFilePath: () => currentState.current.filePath,
        go(filePath, internalTarget, ...args) {
            if (currentState) {
                currentState.back.push(currentState.current)
            }
            currentState.current = {
                filePath,
                internalTarget,
                scrollPosition: args[1] ?? 0,
            }
            currentState.forward = []
            for (const callback of callbacks.values()) {
                callback()
            }
        },
    }
    const ipc = {
        messages: {
            tabsUpdated: "tabs-updated",
            openNewTab: "open-new-tab",
            openCurrentTab: "open-current-tab",
            switchTab: "switch-tab",
            saveScrollPosition: "save-scroll-position",
            closeTab: "close-tab",
            nextTab: "next-tab",
            previousTab: "previous-tab",
            requestCloseTab: "request-close-tab",
            requestTabStep: "request-tab-step",
            openFileInNewTab: "open-file-in-new-tab",
            openInternalInNewTab: "open-internal-in-new-tab",
            openFile: "open-file",
            openInternal: "open-internal",
        },
        listen(message, callback) {
            const callbacks = listeners.get(message) ?? []
            callbacks.push(callback)
            listeners.set(message, callbacks)
        },
        send(message, ...args) {
            messages.push({ message, args })
        },
    }
    const storage = {
        loadOpenTabs: () => (persisted ? structuredClone(persisted) : null),
        saveOpenTabs(value) {
            persisted = structuredClone(value)
        },
        clearOpenTabs() {
            persisted = null
        },
        get saved() {
            return persisted
        },
    }
    const electron = {
        dialog: {
            showOpenDialog() {
                return { canceled: true, filePaths: [] }
            },
            showMessageBox() {
                return { response }
            },
        },
        BrowserWindow: { getFocusedWindow: () => ({ close() {} }) },
    }
    const mocks = {
        "./common": { FILE_EXTENSIONS: ["md", "markdown"] },
        "./encodingMain": { load: () => "utf8" },
        "./errorMain": { show: message => assert.fail(message) },
        "./ipcMain": ipc,
        "./navigationMain": navigation,
        "./storageMain": storage,
    }

    delete require.cache[tabsModulePath]
    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
        if (parent?.filename === tabsModulePath && Object.hasOwn(mocks, request)) {
            return mocks[request]
        }
        return originalLoad.call(this, request, parent, isMain)
    }
    const tabs = require(tabsModulePath)
    Module._load = originalLoad
    tabs.init(electron)

    return {
        tabs,
        navigation,
        storage,
        messages,
        setResponse(value) {
            response = value
        },
        async emit(message, ...args) {
            for (const callback of listeners.get(message) ?? []) {
                await callback(...args)
            }
        },
        file(name) {
            return path.join(directory, name)
        },
    }
}

function makeFiles() {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mdview-tabbed-"))
    for (const name of ["one.md", "two.md", "three.md"]) {
        fs.writeFileSync(path.join(directory, name), `# ${name}`)
    }
    return directory
}

test("restores available tabs, removes aliases, and maps the selected duplicate to its tab", t => {
    const directory = makeFiles()
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const one = path.join(directory, "one.md")
    const oneAlias =
        process.platform === "win32"
            ? path.join(directory, "ONE.md")
            : path.join(directory, "one.md")
    const two = path.join(directory, "two.md")
    const app = loadTabs(directory, {
        filePaths: [one, two, oneAlias],
        activeIndex: SAVED_DUPLICATE_TAB_INDEX,
    })

    app.tabs.openInitial(one, null, true)

    assert.deepEqual(
        app.tabs.getOpenTabs().map(tab => tab.filePath),
        [one, two],
    )
    assert.equal(app.navigation.currentFilePath(), one)
    assert.deepEqual(app.storage.saved.filePaths, [one, two])
    assert.equal(app.storage.saved.activeIndex, 0)
})

test("falls back to the initial file when no saved tab set exists", t => {
    const directory = makeFiles()
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const app = loadTabs(directory)
    const one = app.file("one.md")

    app.tabs.openInitial(one, null, true)

    assert.deepEqual(
        app.tabs.getOpenTabs().map(tab => tab.filePath),
        [one],
    )
    assert.deepEqual(app.storage.saved.filePaths, [one])
})

test("explicit startup file overrides a saved tab set", t => {
    const directory = makeFiles()
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const one = path.join(directory, "one.md")
    const two = path.join(directory, "two.md")
    const app = loadTabs(directory, { filePaths: [two], activeIndex: 0 })

    app.tabs.openInitial(one, null, false)

    assert.deepEqual(
        app.tabs.getOpenTabs().map(tab => tab.filePath),
        [one],
    )
    assert.deepEqual(app.storage.saved.filePaths, [one])
})

test("duplicate open prompts reload/cancel and never creates a second copy", async t => {
    const directory = makeFiles()
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const app = loadTabs(directory)
    const one = app.file("one.md")
    app.tabs.openInitial(one, null)

    app.setResponse(1)
    await app.emit("open-file-in-new-tab", one)
    assert.equal(app.tabs.getOpenTabs().length, 1)

    app.setResponse(0)
    await app.emit("open-file-in-new-tab", one)
    assert.equal(app.tabs.getOpenTabs().length, 1)
    assert.equal(app.navigation.currentFilePath(), one)
})

test("switches and closes tabs while persisting the selected tab", async t => {
    const directory = makeFiles()
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
    const app = loadTabs(directory)
    const one = app.file("one.md")
    const two = app.file("two.md")
    app.tabs.openInitial(one, null)
    await app.emit("open-file-in-new-tab", two)

    const tabs = app.tabs.getOpenTabs()
    assert.equal(tabs.length, 2)
    await app.emit("save-scroll-position", tabs[1].id, SAVED_ACTIVE_SCROLL_POSITION)
    await app.emit("switch-tab", tabs[0].id, SAVED_ACTIVE_SCROLL_POSITION)
    assert.equal(app.navigation.currentFilePath(), one)
    assert.equal(app.storage.saved.activeIndex, 0)

    await app.emit("switch-tab", tabs[1].id, FIRST_SCROLL_POSITION)
    assert.equal(app.navigation.captureState().current.scrollPosition, SAVED_ACTIVE_SCROLL_POSITION)
    await app.emit("switch-tab", tabs[0].id, SECOND_SCROLL_POSITION)
    await app.emit("close-tab", tabs[0].id, SECOND_SCROLL_POSITION)
    assert.deepEqual(
        app.tabs.getOpenTabs().map(tab => tab.filePath),
        [two],
    )
    assert.equal(app.storage.saved.activeIndex, 0)
})
