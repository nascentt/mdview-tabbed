"use strict"

const assert = require("node:assert/strict")
const test = require("node:test")

const ipcModulePath = require.resolve("../app/lib/ipcMain")

function loadIpc() {
    delete require.cache[ipcModulePath]
    return require(ipcModulePath)
}

function makeWindow(id) {
    const sent = []
    return {
        id,
        sent,
        webContents: {
            send(message, ...args) {
                sent.push({ message, args })
            },
        },
    }
}

test("ipc routes sends and listeners to the originating window context", t => {
    const ipc = loadIpc()
    t.after(() => {
        delete require.cache[ipcModulePath]
    })

    const firstWindow = makeWindow("first")
    const secondWindow = makeWindow("second")
    const listeners = new Map()
    const electron = {
        ipcMain: {
            on(message, callback) {
                listeners.set(message, callback)
            },
        },
        BrowserWindow: {
            getFocusedWindow: () => secondWindow,
        },
    }

    ipc.init(firstWindow, electron)
    ipc.registerWindow("window-2", secondWindow)

    assert.equal(ipc.currentContextId(), "window-2")
    ipc.send("hello", 1)
    assert.deepEqual(firstWindow.sent, [])
    assert.deepEqual(secondWindow.sent, [{ message: "hello", args: [1] }])

    ipc.sendTo("default", "only-first")
    assert.deepEqual(firstWindow.sent, [{ message: "only-first", args: [] }])

    ipc.withContext("default", () => {
        ipc.send("inside-first")
    })
    assert.equal(firstWindow.sent.at(-1).message, "inside-first")

    const seenContexts = []
    ipc.listen("ping", value => {
        seenContexts.push(ipc.currentContextId())
        return value
    })
    listeners.get("ping")({ sender: firstWindow.webContents }, "a")
    listeners.get("ping")({ sender: secondWindow.webContents }, "b")
    listeners.get("ping")(null, "c")
    assert.deepEqual(seenContexts, ["default", "window-2", "window-2"])

    ipc.unregisterWindow("window-2")
    assert.equal(ipc.currentContextId(), "default")
    assert.deepEqual(ipc.contextIds(), ["default"])
})
