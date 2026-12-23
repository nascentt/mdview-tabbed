"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const test = require("node:test")

const storage = require("../app/lib/storageMain")

function createDirectory(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mdview-history-"))
    t.after(() => {
        storage.reset()
        fs.rmSync(directory, { recursive: true, force: true })
    })
    storage.reset()
    storage.init(directory, {})
    return directory
}

test(
    "recent history deduplicates case aliases when adding on Windows",
    { skip: process.platform !== "win32" },
    t => {
        const directory = createDirectory(t)
        const filePath = path.join(directory, "document.md")
        const aliasPath = path.join(directory, "DOCUMENT.md")
        fs.writeFileSync(filePath, "# doc")

        const history = storage.loadFileHistory()
        history.add(filePath)
        history.add(aliasPath)

        assert.deepEqual(history.filePaths, [aliasPath])
    },
)

test("recent history cleans duplicates already in the stored list", t => {
    const directory = createDirectory(t)
    const filePath = path.join(directory, "document.md")
    const aliasPath = path.join(directory, ".", "document.md")
    const otherPath = path.join(directory, "other.md")
    fs.writeFileSync(filePath, "# doc")
    fs.writeFileSync(otherPath, "# other")
    fs.writeFileSync(
        path.join(directory, "file-history.json"),
        JSON.stringify({ version: 0, files: [filePath, aliasPath, otherPath] }),
    )

    const history = storage.loadFileHistory()

    assert.deepEqual(history.filePaths, [filePath, otherPath])
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, "file-history.json"))), {
        version: 0,
        files: [filePath, otherPath],
    })
})
