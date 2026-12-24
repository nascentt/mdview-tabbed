const ipc = require("./ipcMain")
const menu = require("./menuMain")

const shared = require("./searchShared")

const FIND_MENU_ID = "find"
const FIND_NEXT_MENU_ID = "find-next"
const FIND_PREVIOUS_MENU_ID = "find-previous"

const _menus = new Map()
let _listenersInitialized = false

function mainMenu() {
    return _menus.get(ipc.currentContextId?.() ?? "default")
}

exports.FIND_MENU_ID = FIND_MENU_ID

exports.FIND_NEXT_MENU_ID = FIND_NEXT_MENU_ID

exports.FIND_PREVIOUS_MENU_ID = FIND_PREVIOUS_MENU_ID

exports.SEARCH_RESULT_CLASS = shared.SEARCH_RESULT_CLASS

exports.SELECTED_SEARCH_RESULT_ID = shared.SELECTED_SEARCH_RESULT_ID

exports.init = mainMenuToRegister => {
    _menus.set(ipc.currentContextId?.() ?? "default", mainMenuToRegister)

    const generation = ipc.initGeneration?.() ?? 0
    if (!_listenersInitialized || _listenersInitialized.generation !== generation) {
        ipc.listen(ipc.messages.searchIsActive, isActive => {
            const menuToUpdate = mainMenu()
            if (!menuToUpdate) {
                return
            }
            menu.setEnabled(menuToUpdate, FIND_NEXT_MENU_ID, isActive)
            menu.setEnabled(menuToUpdate, FIND_PREVIOUS_MENU_ID, isActive)
        })
        _listenersInitialized = { generation }
    }
}

exports.start = () => ipc.send(ipc.messages.search)

exports.next = () => ipc.send(ipc.messages.searchNext)

exports.previous = () => ipc.send(ipc.messages.searchPrevious)
