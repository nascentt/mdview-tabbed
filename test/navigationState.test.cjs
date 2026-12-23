"use strict"

const assert = require("node:assert/strict")
const Module = require("node:module")
const test = require("node:test")

const navigationModulePath = require.resolve("../app/lib/navigationMain")
const INITIAL_SCROLL_POSITION = 37
const SAVED_SCROLL_POSITION = 128
const RESTORED_SCROLL_POSITION = SAVED_SCROLL_POSITION

test("captures and restores independent navigation history and scroll state", () => {
    const sent = []
    const listeners = new Map()
    const ipc = {
        messages: {
            fileOpen: "file-open",
            currentFilePath: "current-file-path",
            openFile: "open-file",
            openInternal: "open-internal",
            navigateBack: "navigate-back",
        },
        send: (message, ...args) => sent.push({ message, args }),
        listen(message, callback) {
            listeners.set(message, callback)
        },
    }
    const encoding = { init() {}, load: () => "utf8", change() {} }
    const menu = { setEnabled() {} }
    const mocks = {
        "./encodingMain": encoding,
        "./ipcMain": ipc,
        "./menuMain": menu,
    }

    delete require.cache[navigationModulePath]
    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
        if (parent?.filename === navigationModulePath && Object.hasOwn(mocks, request)) {
            return mocks[request]
        }
        return originalLoad.call(this, request, parent, isMain)
    }
    const navigation = require(navigationModulePath)
    Module._load = originalLoad

    navigation.init({})
    navigation.go("first.md")
    navigation.go("second.md", "#heading", null, INITIAL_SCROLL_POSITION)
    navigation.setCurrentScrollPosition(SAVED_SCROLL_POSITION)
    const firstTabState = navigation.captureState()

    navigation.go("third.md")
    assert.equal(navigation.currentFilePath(), "third.md")
    navigation.activateState(firstTabState)

    assert.equal(navigation.currentFilePath(), "second.md")
    assert.equal(navigation.canGoBack(), true)
    assert.equal(navigation.canGoForward(), false)
    const restoredState = navigation.captureState()
    assert.equal(restoredState.current.internalTarget, "#heading")
    assert.equal(restoredState.current.scrollPosition, RESTORED_SCROLL_POSITION)

    navigation.back()
    assert.equal(navigation.currentFilePath(), "first.md")
    assert.equal(navigation.canGoForward(), true)
    assert(sent.some(message => message.message === "file-open"))
})
