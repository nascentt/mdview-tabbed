const ipc = require("./ipcMain")

const shared = require("./logShared")

let _listenersInitialized = false

function debug(...args) {
    shared.output(shared.debugMessages, console.debug, args)
}

function info(...args) {
    shared.output(shared.infoMessages, console.log, args)
}

function error(...args) {
    shared.output(shared.errorMessages, console.error, args)
}

exports.init = isTest => {
    shared.init(isTest)
    shared.clearMessages()

    const generation = ipc.initGeneration?.() ?? 0
    if (!_listenersInitialized || _listenersInitialized.generation !== generation) {
        ipc.listen(ipc.messages.logToMainDebug, debug)
        ipc.listen(ipc.messages.logToMainInfo, info)
        ipc.listen(ipc.messages.logToMainError, error)
        _listenersInitialized = { generation }
    }
}

exports.debug = debug

exports.info = info

exports.error = error

// For testing

exports.debugMessages = shared.debugMessages

exports.infoMessages = shared.infoMessages

exports.errorMessages = shared.errorMessages

exports.reset = shared.clearMessages
