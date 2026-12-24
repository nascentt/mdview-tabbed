const ipc = require("./ipcMain")
const menu = require("./menuMain")
const navigation = require("./navigationMain")
const storage = require("./storageMain")

let electron

const RECENT_FILES_MENU_ID = "recent-files"
const REMOVE_RECENT_FILES_MENU_ID = "remove-recent-files"
const ADD_TO_FILE_HISTORY_NAV_ID = "add-to-file-history"

const _menus = new Map()
let _listenersInitialized = false

function updateMenuFor(menuToUpdate) {
    if (!menuToUpdate) {
        return
    }
    const fileHistory = storage.loadFileHistory()
    const subMenu = menuToUpdate.getMenuItemById(RECENT_FILES_MENU_ID).submenu

    // Workaround: it is not easily possible to remove existing menu items.
    // Instead, make all menu items invisible and add the updated file history list to the menu.
    for (const menuItem of subMenu.items) {
        menuItem.visible = false
    }
    for (const filePath of fileHistory.filePaths) {
        const contextId = ipc.currentContextId?.() ?? "default"
        subMenu.append(
            new electron.MenuItem({
                label: filePath,
                click() {
                    const openRecent = () => navigation.go(filePath)
                    if (ipc.withContext) {
                        ipc.withContext(contextId, openRecent)
                    } else {
                        openRecent()
                    }
                },
            }),
        )
    }

    menu.setEnabled(menuToUpdate, REMOVE_RECENT_FILES_MENU_ID, fileHistory.hasFiles())

    // Additional workaround for macOS
    electron.Menu.setApplicationMenu(menuToUpdate)
}

function updateMenu() {
    for (const menuToUpdate of _menus.values()) {
        updateMenuFor(menuToUpdate)
    }
}

function addFile(filePath) {
    storage.loadFileHistory().add(filePath)
    updateMenu()
}

function clear() {
    storage.loadFileHistory().clear()
    updateMenu()
}

exports.RECENT_FILES_MENU_ID = RECENT_FILES_MENU_ID

exports.REMOVE_RECENT_FILES_MENU_ID = REMOVE_RECENT_FILES_MENU_ID

exports.init = (mainMenuToRegister, initialFilePath, electronMock) => {
    _menus.set(ipc.currentContextId?.() ?? "default", mainMenuToRegister)
    electron = electronMock ?? require("electron")

    if (initialFilePath) {
        addFile(initialFilePath)
    }

    navigation.register(ADD_TO_FILE_HISTORY_NAV_ID, () => addFile(navigation.currentFilePath()))

    const generation = ipc.initGeneration?.() ?? 0
    if (!_listenersInitialized || _listenersInitialized.generation !== generation) {
        ipc.listen(ipc.messages.clearFileHistory, clear)
        _listenersInitialized = { generation }
    }
}

exports.clear = clear

exports.updateMenu = updateMenu
