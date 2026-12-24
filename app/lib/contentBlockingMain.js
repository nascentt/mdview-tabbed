const common = require("./common")
const ipc = require("./ipcMain")
const log = require("./log")
const menu = require("./menuMain")
const navigation = require("./navigationMain")
const storage = require("./storageMain")

const UNBLOCK_CONTENT_TEMPORARY_MENU_ID = "unblock-content"
const UNBLOCK_CONTENT_PERMANENTLY_MENU_ID = "unblock-content-permanently"
const MANAGE_CONTENT_BLOCKING_MENU_ID = "manage-content-blocking"
const CONTENT_BLOCKING_NAV_ID = "content-blocking"

const _menus = new Map()
const _states = new Map()
let _shallBlockContent = true
let _blockingStorage
let _listenersInitialized = false
let _webRequestInitialized = false
let _webRequestGeneration = -1

function contextId() {
    return ipc.currentContextId?.() ?? "default"
}

function mainMenu() {
    return _menus.get(contextId())
}

function getState() {
    const currentContextId = contextId()
    if (!_states.has(currentContextId)) {
        _states.set(currentContextId, { contentIsBlocked: false, allowedURLs: [] })
    }
    return _states.get(currentContextId)
}

function unblockUrl(url) {
    if (!url) {
        throw new Error("No url given to unblock")
    }
    log.info(`Unblocked: ${url}`)
    getState().allowedURLs.push(url)
    if (!exports.unblockedURLs.includes(url)) {
        exports.unblockedURLs.push(url)
    }
}

function canManageContentBlocking() {
    return getState().contentIsBlocked || !_blockingStorage.isEmpty
}

function allowManageContentBlocking(isAllowed) {
    const menuToUpdate = mainMenu()
    if (menuToUpdate) {
        menu.setEnabled(menuToUpdate, MANAGE_CONTENT_BLOCKING_MENU_ID, isAllowed)
    }
}

function allowUnblockContent(isAllowed) {
    const menuToUpdate = mainMenu()
    if (!menuToUpdate) {
        return
    }
    menu.setEnabled(menuToUpdate, UNBLOCK_CONTENT_TEMPORARY_MENU_ID, isAllowed)
    menu.setEnabled(menuToUpdate, UNBLOCK_CONTENT_PERMANENTLY_MENU_ID, isAllowed)
}

function update() {
    ipc.send(ipc.messages.updateBlockedContents, _blockingStorage.toObject())
}

exports.UNBLOCK_CONTENT_TEMPORARY_MENU_ID = UNBLOCK_CONTENT_TEMPORARY_MENU_ID

exports.UNBLOCK_CONTENT_PERMANENTLY_MENU_ID = UNBLOCK_CONTENT_PERMANENTLY_MENU_ID

exports.MANAGE_CONTENT_BLOCKING_MENU_ID = MANAGE_CONTENT_BLOCKING_MENU_ID

exports.unblockedURLs = []

exports.init = (mainMenuToRegister, electronMock) => {
    const electron = electronMock ?? require("electron")
    const currentContextId = contextId()
    _menus.set(currentContextId, mainMenuToRegister)
    getState()

    _blockingStorage = storage.loadContentBlocking()
    const generation = ipc.initGeneration?.() ?? 0
    if (!_webRequestInitialized || _webRequestGeneration !== generation) {
        for (const url of _blockingStorage.contents
            .filter(content => !content.isBlocked)
            .map(content => content.url)) {
            getState().allowedURLs.push(url)
            if (!exports.unblockedURLs.includes(url)) {
                exports.unblockedURLs.push(url)
            }
        }
    }
    _shallBlockContent = storage.loadApplicationSettings().blockContent

    if (!_webRequestInitialized || _webRequestGeneration !== generation) {
        _webRequestInitialized = true
        _webRequestGeneration = generation
        let lastTime = Date.now()

        const webRequest = electron.session.defaultSession.webRequest
        webRequest.onBeforeRequest((details, callback) => {
            const currentTime = Date.now()
            const requestContextId =
                ipc.contextIdForWebContents?.(details.webContents) ?? contextId()
            const runForRequest = () => {
                const url = details.url
                const state = getState()
                const isBlocked =
                    _shallBlockContent && common.isWebURL(url) && !state.allowedURLs.includes(url)
                log.info(
                    `${isBlocked ? "Blocked" : "Loading"}: ${url} (${currentTime - lastTime} ms since last load)`,
                )
                callback({ cancel: isBlocked })
                if (isBlocked) {
                    state.contentIsBlocked = true
                    ipc.send(ipc.messages.contentBlocked, url)
                }
                allowUnblockContent(state.contentIsBlocked)
                allowManageContentBlocking(canManageContentBlocking())
            }
            if (ipc.withContext) {
                ipc.withContext(requestContextId, runForRequest)
            } else {
                runForRequest()
            }

            lastTime = currentTime
        })
        webRequest.onBeforeRedirect(details => {
            unblockUrl(details.redirectURL)
        })
    }

    navigation.register(CONTENT_BLOCKING_NAV_ID, info => {
        const state = getState()
        const contentIsBlocked = state.contentIsBlocked
        const unblockedURLs = state.allowedURLs

        state.contentIsBlocked = info?.contentIsBlocked ?? false
        state.allowedURLs = info?.unblockedURLs ?? []

        ipc.send(ipc.messages.resetContentBlocking)

        return {
            contentIsBlocked: contentIsBlocked,
            unblockedURLs: unblockedURLs,
        }
    })

    if (!_listenersInitialized || _listenersInitialized.generation !== generation) {
        ipc.listen(ipc.messages.unblock, (url, isBlocked) => {
            if (!isBlocked) {
                unblockUrl(url)
            }
        })
        ipc.listen(ipc.messages.storeUrl, (url, isBlocked, originDocuments) => {
            if (!url) {
                throw new Error("No url given to store")
            }
            log.info(`Stored ${isBlocked ? "blocked" : "unblocked"} URL: ${url}`)
            _blockingStorage.save(url, isBlocked, originDocuments)
        })
        ipc.listen(ipc.messages.allContentUnblocked, () => {
            getState().contentIsBlocked = false
            allowUnblockContent(false)
        })
        ipc.listen(ipc.messages.updateBlockedContentsRequest, update)
        ipc.listen(ipc.messages.unblockDialogIsOpen, isOpen => {
            const menuToUpdate = mainMenu()
            if (menuToUpdate) {
                menu.setEnabled(menuToUpdate, UNBLOCK_CONTENT_PERMANENTLY_MENU_ID, !isOpen)
            }
        })
        ipc.listen(ipc.messages.contentManagementDialogIsOpen, isOpen => {
            const menuToUpdate = mainMenu()
            if (menuToUpdate) {
                menu.setEnabled(menuToUpdate, MANAGE_CONTENT_BLOCKING_MENU_ID, !isOpen)
            }
        })
        _listenersInitialized = { generation }
    }
}

exports.unblockAll = () => ipc.send(ipc.messages.unblockAll)

exports.unblockAllPermamently = update

exports.manageUnblocked = () =>
    ipc.send(ipc.messages.manageContentBlocking, _blockingStorage.toObject())

exports.clearUnblockedURLs = () => {
    for (const state of _states.values()) {
        state.allowedURLs.length = 0
    }
    exports.unblockedURLs.length = 0
}

exports.setShallBlockContent = value => (_shallBlockContent = value)
