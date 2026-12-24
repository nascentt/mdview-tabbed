"use strict"

const assert = require("node:assert/strict")
const test = require("node:test")

const cli = require("../app/lib/cliMain")

const applicationPath = "/test/mdview"
const electronMock = {
    app: {
        getAppPath: () => applicationPath,
        getPath: name => `/test/${name}`,
    },
}

cli.init(electronMock)

test("CLI recognizes a new-window action without treating it as a path", () => {
    const filePath = "C:/Documents/notes.md"
    const parsed = cli.parse([process.execPath, applicationPath, "--new-window", filePath])

    assert.equal(parsed.isNewWindow, true)
    assert.equal(parsed.isNewTab, false)
    assert.equal(parsed.hasExplicitFilePath, true)
    assert.equal(parsed.filePath, filePath)
})

test("CLI recognizes a new-tab request with a file path", () => {
    const filePath = "C:/Documents/notes.md"
    const parsed = cli.parse([process.execPath, applicationPath, "--new-tab", filePath])

    assert.equal(parsed.isNewTab, true)
    assert.equal(parsed.isNewWindow, false)
    assert.equal(parsed.hasExplicitFilePath, true)
    assert.equal(parsed.filePath, filePath)
})

test("CLI recognizes a new-tab request without a file path", () => {
    const parsed = cli.parse([process.execPath, applicationPath, "--new-tab"])

    assert.equal(parsed.isNewTab, true)
    assert.equal(parsed.isNewWindow, false)
    assert.equal(parsed.hasExplicitFilePath, false)
})
