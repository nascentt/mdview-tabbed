"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")

const storage = require("../app/lib/storageMain")

function createDirectory(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mdview-multiwindow-"))
    t.after(() => {
        storage.reset()
        fs.rmSync(directory, { recursive: true, force: true })
    })
    storage.reset()
    storage.init(directory, {})
    return directory
}

test("open tabs storage keeps independent tab sets per window context", t => {
    createDirectory(t)

    storage.saveOpenTabs("default", {
        filePaths: ["first.md", "second.md"],
        activeIndex: 1,
    })
    storage.saveOpenTabs("window-2", {
        filePaths: ["third.md"],
        activeIndex: 0,
    })

    assert.deepEqual(storage.loadOpenTabs("default"), {
        filePaths: ["first.md", "second.md"],
        activeIndex: 1,
    })
    assert.deepEqual(storage.loadOpenTabs("window-2"), {
        filePaths: ["third.md"],
        activeIndex: 0,
    })
    assert.deepEqual(
        storage
            .loadAllOpenTabs()
            .map(saved => saved.contextId)
            .sort(),
        ["default", "window-2"],
    )

    storage.saveOpenTabs("default", {
        filePaths: ["first.md"],
        activeIndex: 0,
    })
    assert.deepEqual(storage.loadOpenTabs("window-2"), {
        filePaths: ["third.md"],
        activeIndex: 0,
    })

    storage.clearOpenTabs("window-2")
    assert.equal(storage.loadOpenTabs("window-2"), null)
    assert.deepEqual(storage.loadOpenTabs("default"), {
        filePaths: ["first.md"],
        activeIndex: 0,
    })
})

test("open tabs storage migrates the legacy single-window format", t => {
    const directory = createDirectory(t)
    fs.writeFileSync(
        path.join(directory, "open-tabs.json"),
        JSON.stringify({
            version: 0,
            filePaths: ["legacy.md"],
            activeIndex: 0,
        }),
    )
    storage.reset()
    storage.init(directory, {})

    assert.deepEqual(storage.loadOpenTabs(), {
        filePaths: ["legacy.md"],
        activeIndex: 0,
    })
    assert.deepEqual(
        storage.loadAllOpenTabs().map(saved => saved.contextId),
        ["default"],
    )
})

test("open tabs storage persists window bounds alongside tabs", t => {
    createDirectory(t)

    storage.saveOpenTabs("window-3", {
        filePaths: ["bounded.md"],
        activeIndex: 0,
        bounds: { x: 10, y: 20, width: 800, height: 600 },
    })
    assert.deepEqual(storage.loadOpenTabs("window-3"), {
        filePaths: ["bounded.md"],
        activeIndex: 0,
        bounds: { x: 10, y: 20, width: 800, height: 600 },
    })

    storage.saveWindowBounds("window-3", { x: 30, y: 40, width: 900, height: 700 })
    assert.deepEqual(storage.loadOpenTabs("window-3").bounds, {
        x: 30,
        y: 40,
        width: 900,
        height: 700,
    })
})
