"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")

const storage = require("../app/lib/storageMain")

test("open tabs persist file paths and selected index and can be cleared", t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mdview-open-tabs-"))
    t.after(() => {
        storage.reset()
        fs.rmSync(directory, { recursive: true, force: true })
    })
    storage.reset()
    storage.init(directory, {})

    const savedTabs = {
        filePaths: ["first.md", "second.md"],
        activeIndex: 1,
    }
    storage.saveOpenTabs(savedTabs)
    assert.deepEqual(storage.loadOpenTabs(), savedTabs)

    storage.reset()
    storage.init(directory, {})
    assert.deepEqual(storage.loadOpenTabs(), savedTabs)

    storage.clearOpenTabs()
    assert.equal(storage.loadOpenTabs(), null)
})
