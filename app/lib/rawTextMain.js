const ipc = require("./ipcMain")
const menu = require("./menuMain")

const VIEW_RAW_TEXT_MENU_ID = "view-raw-text"

const _menus = new Map()
const _rawViewStates = new Map()
let _listenersInitialized = false

function mainMenu() {
    return _menus.get(ipc.currentContextId?.() ?? "default")
}

function isInRawView() {
    return _rawViewStates.get(ipc.currentContextId?.() ?? "default") ?? false
}

function setInRawView(value) {
    _rawViewStates.set(ipc.currentContextId?.() ?? "default", value)
}

function enterRawTextView(shallEnterRawTextView) {
    if (isInRawView() !== shallEnterRawTextView) {
        setInRawView(shallEnterRawTextView)
        ipc.send(shallEnterRawTextView ? ipc.messages.viewRawText : ipc.messages.leaveRawText)
    }
}

exports.VIEW_RAW_TEXT_MENU_ID = VIEW_RAW_TEXT_MENU_ID

exports.init = mainMenuToRegister => {
    const contextId = ipc.currentContextId?.() ?? "default"
    _menus.set(contextId, mainMenuToRegister)
    _rawViewStates.set(contextId, false)

    const generation = ipc.initGeneration?.() ?? 0
    if (!_listenersInitialized || _listenersInitialized.generation !== generation) {
        ipc.listen(ipc.messages.disableRawView, () => {
            enterRawTextView(false)
            const menuToUpdate = mainMenu()
            if (menuToUpdate) {
                menu.setEnabled(menuToUpdate, VIEW_RAW_TEXT_MENU_ID, false)
            }
        })
        ipc.listen(ipc.messages.enableRawView, () => {
            enterRawTextView(isInRawView())
            const menuToUpdate = mainMenu()
            if (menuToUpdate) {
                menu.setEnabled(menuToUpdate, VIEW_RAW_TEXT_MENU_ID, true)
            }
        })
        _listenersInitialized = { generation }
    }
}

exports.switchRawView = () => enterRawTextView(!isInRawView())
