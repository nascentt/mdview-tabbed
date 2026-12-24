const fs = require("fs")
const path = require("path")

const log = require("./log")

let electron

function extractInternalTarget(args) {
    return args.find(arg => arg.startsWith("#"))
}

function findDefaultFile() {
    const FILENAME = "README.md"
    let dir = __dirname
    do {
        dir = path.resolve(dir, "..")
        const filePath = path.join(dir, FILENAME)
        if (fs.existsSync(filePath)) {
            return filePath
        }
    } while (!dir.replaceAll("\\", "/").endsWith("/"))
    throw new Error(`Could not find default file "${FILENAME}.`)
}

function isFilePathArgument(arg, index, storageDirArgIndex) {
    return (
        arg !== process.execPath &&
        arg !== "." &&
        arg !== electron.app.getAppPath() &&
        arg !== "data:," &&
        !arg.startsWith("-") &&
        !arg.startsWith("#") &&
        index !== storageDirArgIndex
    )
}

function extractFilePath(args, storageDirArgIndex) {
    return (
        args.find((arg, index) => isFilePathArgument(arg, index, storageDirArgIndex)) ??
        findDefaultFile()
    )
}

function isDevelopment() {
    return Boolean(process.defaultApp)
}

function parseTestArgs(args) {
    const testArgIndex = args.indexOf("--test")
    const isTest = testArgIndex >= 0

    let storageDirArgIndex = -1
    if (isTest && testArgIndex < args.length - 1) {
        storageDirArgIndex = testArgIndex + 1
    }
    const storageDir = isDevelopment()
        ? path.join(__dirname, "..", "..", ".storage")
        : path.join(electron.app.getPath("userData"), "storage")

    return {
        isTest: isTest,
        storageDir: storageDirArgIndex >= 0 ? args[storageDirArgIndex] : storageDir,
        storageDirArgIndex: storageDirArgIndex,
    }
}

exports.init = electronMock => (electron = electronMock ?? require("electron"))

exports.parse = args => {
    log.debug(args)
    const { isTest, storageDir, storageDirArgIndex } = parseTestArgs(args)
    const hasExplicitFilePath = args.some((arg, index) =>
        isFilePathArgument(arg, index, storageDirArgIndex),
    )
    const parsedArgs = {
        filePath: extractFilePath(args, storageDirArgIndex),
        hasExplicitFilePath,
        internalTarget: extractInternalTarget(args),
        isNewWindow: args.includes("--new-window"),
        isNewTab: args.includes("--new-tab"),
        isTest: isTest,
        storageDir: storageDir,
    }
    log.debug(parsedArgs)
    return parsedArgs
}

exports.isDevelopment = isDevelopment

exports.shallOutputAppPath = args => args.includes("--app-path")

exports.shallOutputDataPath = args => args.includes("--data-path")
