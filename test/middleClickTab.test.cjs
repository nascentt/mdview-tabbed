"use strict"

const assert = require("node:assert/strict")
const Module = require("node:module")
const path = require("node:path")
const test = require("node:test")

const navigationRendererPath = require.resolve("../app/lib/navigationRenderer")
const LINK_SCROLL_POSITION = 73

test("middle-clicking a local document link requests a new tab", t => {
    const sent = []
    const ipc = {
        messages: {
            currentFilePath: "current-file-path",
            openFile: "open-file",
            openFileInNewTab: "open-file-in-new-tab",
            openFileInNewWindow: "open-file-in-new-window",
            openInternal: "open-internal",
            openInternalInNewTab: "open-internal-in-new-tab",
            openInternalInNewWindow: "open-internal-in-new-window",
            navigateBack: "navigate-back",
        },
        listen() {},
        send: (message, ...args) => sent.push({ message, args }),
    }
    const mocks = {
        "./common": { prepareUrl: value => value, isWebURL: () => false },
        "./errorRenderer": { show: message => assert.fail(message) },
        "./file": {
            isAbsolutePath: () => false,
            transformRelativePath: (directory, target) => path.join(directory, target),
            isMarkdown: () => true,
            isText: () => true,
        },
        "./ipcRenderer": ipc,
        "./commonRenderer": { contentElement: () => ({ scrollTop: LINK_SCROLL_POSITION }) },
    }
    delete require.cache[navigationRendererPath]
    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
        if (parent?.filename === navigationRendererPath && Object.hasOwn(mocks, request)) {
            return mocks[request]
        }
        return originalLoad.call(this, request, parent, isMain)
    }
    const navigation = require(navigationRendererPath)
    Module._load = originalLoad
    navigation.init({ shell: { openExternal() {}, openPath() {} } })

    const link = { onclick: null, onauxclick: null }
    const documentDirectory = path.dirname(path.resolve(__dirname, "documents", "default.md"))
    navigation.registerLink(link, "default.md", documentDirectory)
    link.onauxclick({
        button: 1,
        preventDefault() {},
    })

    assert.deepEqual(sent, [
        {
            message: "open-file-in-new-tab",
            args: [path.join(documentDirectory, "default.md"), LINK_SCROLL_POSITION],
        },
    ])
    t.after(() => {
        delete require.cache[navigationRendererPath]
    })
})
