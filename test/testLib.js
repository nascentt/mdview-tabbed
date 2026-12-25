const fsSync = require("node:fs")
const fsPromises = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")

const mocking = require("./mocking")

const DEFAULT_DOCUMENT_FILE = "without-mermaid.md"
const DEFAULT_DOCUMENT_DIR = path.join(__dirname, "documents")

exports.DEFAULT_DOCUMENT_FILE = DEFAULT_DOCUMENT_FILE

exports.DEFAULT_DOCUMENT_DIR = DEFAULT_DOCUMENT_DIR

exports.DEFAULT_DOCUMENT_PATH = path.join(DEFAULT_DOCUMENT_DIR, DEFAULT_DOCUMENT_FILE)

exports.removeDataDir = () => fsPromises.rm(mocking.dataDir, { force: true, recursive: true })

exports.createTestUserDataDir = () =>
    fsSync.mkdtempSync(path.join(os.tmpdir(), "mdview-tabbed-test-"))

exports.removeTestUserDataDir = userDataDir =>
    userDataDir ? fsPromises.rm(userDataDir, { force: true, recursive: true }) : Promise.resolve()

exports.prepareMdContent = content =>
    content
        .split("\n")
        .map(line => line.trimStart())
        .join("\n")
        .trim()

exports.isNear = (number1, number2, tolerance) =>
    number1 > number2 - tolerance && number1 < number2 + tolerance
