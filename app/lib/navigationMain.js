const encodingLib = require("./encodingMain")
const ipc = require("./ipcMain")
const menu = require("./menuMain")

const BACK_MENU_ID = "back"
const FORWARD_MENU_ID = "forward"

const _navigationStates = new Map()
let _listenersInitialized = false

function getState() {
    const contextId = ipc.currentContextId?.() ?? "default"
    if (!_navigationStates.has(contextId)) {
        _navigationStates.set(contextId, {
            isInitialized: false,
            mainMenu: null,
            locations: { back: [], forward: [], current: null },
            callbacks: {},
        })
    }
    return _navigationStates.get(contextId)
}

class Location {
    filePath
    internalTarget
    scrollPosition
    callbackInfo = {}

    constructor(filePath, internalTarget) {
        this.filePath = filePath
        this.internalTarget = internalTarget
    }

    setCallbackInfo(id, info) {
        this.callbackInfo[id] = info
    }

    getCallbackInfo(id) {
        return this.callbackInfo[id]
    }

    // For debugging
    toString() {
        const target = this.filePath
        let targetString = this.internalTarget ? `${target}${this.internalTarget}` : target
        if (this.scrollPosition) {
            targetString += ` (${this.scrollPosition})`
        }
        return targetString
    }
}

function currentFilePath() {
    return getState().locations.current.filePath
}

function allowBack(isAllowed) {
    menu.setEnabled(getState().mainMenu, BACK_MENU_ID, isAllowed)
}

function allowForward(isAllowed) {
    menu.setEnabled(getState().mainMenu, FORWARD_MENU_ID, isAllowed)
}

function clearBack() {
    getState().locations.back.length = 0
    allowBack(false)
}

function clearForward() {
    getState().locations.forward.length = 0
    allowForward(false)
}

function reset() {
    clearBack()
    clearForward()
    getState().locations.current = null
}

function canGoBack() {
    return getState().locations.back.length > 0
}

function canGoForward() {
    return getState().locations.forward.length > 0
}

function openFile(file) {
    ipc.send(ipc.messages.fileOpen, file)
}

function cloneLocation(location) {
    if (!location) {
        return null
    }
    const cloned = new Location(location.filePath, location.internalTarget)
    cloned.scrollPosition = location.scrollPosition
    cloned.callbackInfo = JSON.parse(JSON.stringify(location.callbackInfo))
    return cloned
}

function handleCallbacks(oldLocation, destination) {
    for (const [id, callback] of Object.entries(getState().callbacks)) {
        oldLocation?.setCallbackInfo(id, callback(destination.getCallbackInfo(id)))
    }
}

function goStep(canGoCallback, pushDirection, popDirection) {
    if (!canGoCallback()) {
        return
    }

    const oldLocation = getState().locations.current
    pushDirection.push(oldLocation)

    const destination = popDirection.pop()
    getState().locations.current = destination

    allowBack(canGoBack())
    allowForward(canGoForward())

    const filePath = destination.filePath
    openFile({
        path: filePath,
        internalTarget: destination.internalTarget,
        encoding: encodingLib.load(filePath),
        scrollPosition: destination.scrollPosition,
    })
    handleCallbacks(oldLocation, destination)
}

function go(filePath, internalTarget, encoding, lastScrollPosition) {
    const oldLocation = getState().locations.current
    if (oldLocation) {
        if (Number.isFinite(lastScrollPosition)) {
            oldLocation.scrollPosition = lastScrollPosition
        }
        getState().locations.back.push(oldLocation)
    }
    clearForward()
    const destination = (getState().locations.current = new Location(filePath, internalTarget))
    allowBack(canGoBack())

    if (encoding) {
        encodingLib.change(filePath, encoding)
    } else {
        encoding = encodingLib.load(filePath)
    }

    openFile({
        path: filePath,
        internalTarget: internalTarget,
        encoding: encoding,
        scrollPosition: 0,
    })
    handleCallbacks(oldLocation, destination)
    ipc.send(ipc.messages.currentFilePath, currentFilePath())
}

function back() {
    goStep(canGoBack, getState().locations.forward, getState().locations.back)
}

exports.BACK_MENU_ID = BACK_MENU_ID

exports.FORWARD_MENU_ID = FORWARD_MENU_ID

exports.init = mainMenu => {
    getState().mainMenu = mainMenu
    reset()
    encodingLib.init(mainMenu)

    const generation = ipc.initGeneration?.() ?? 0
    if (!_listenersInitialized || _listenersInitialized.generation !== generation) {
        ipc.listen(ipc.messages.openFile, (filePath, lastScrollPosition) =>
            go(filePath, null, null, lastScrollPosition),
        )
        ipc.listen(ipc.messages.openInternal, (target, lastScrollPosition) =>
            go(getState().locations.current.filePath, target, null, lastScrollPosition),
        )
        ipc.listen(ipc.messages.navigateBack, back)
        _listenersInitialized = { generation }
    }

    getState().isInitialized = true
}

exports.back = back

exports.forward = () =>
    goStep(canGoForward, getState().locations.back, getState().locations.forward)

exports.go = go

exports.reloadCurrent = scrollPosition => {
    const currentLoaction = getState().locations.current
    const filePath = currentLoaction.filePath
    openFile({
        path: filePath,
        internalTarget: currentLoaction.internalTarget,
        encoding: encodingLib.load(filePath),
        scrollPosition: scrollPosition,
    })
}

exports.register = (id, callback) => (getState().callbacks[id] = callback)

exports.captureState = () => ({
    back: getState().locations.back.map(cloneLocation),
    current: cloneLocation(getState().locations.current),
    forward: getState().locations.forward.map(cloneLocation),
})

exports.activateState = state => {
    if (!state?.current) {
        return false
    }
    const oldLocation = getState().locations.current
    getState().locations.back = state.back.map(cloneLocation)
    getState().locations.current = cloneLocation(state.current)
    getState().locations.forward = state.forward.map(cloneLocation)
    allowBack(canGoBack())
    allowForward(canGoForward())
    openFile({
        path: getState().locations.current.filePath,
        internalTarget: getState().locations.current.internalTarget,
        encoding: encodingLib.load(getState().locations.current.filePath),
        scrollPosition: getState().locations.current.scrollPosition,
    })
    ipc.send(ipc.messages.currentFilePath, currentFilePath())
    handleCallbacks(oldLocation, getState().locations.current)
    return true
}

exports.createState = (filePath, internalTarget, scrollPosition = 0) => {
    const current = new Location(filePath, internalTarget)
    current.scrollPosition = scrollPosition
    return { back: [], current, forward: [] }
}

exports.setCurrentScrollPosition = scrollPosition => {
    if (getState().locations.current) {
        getState().locations.current.scrollPosition = scrollPosition
    }
}

exports.currentFilePath = currentFilePath

exports.hasCurrentLocation = () => Boolean(getState().locations.current)

exports.canGoBack = canGoBack

exports.canGoForward = canGoForward

exports.isInitialized = () => getState().isInitialized

exports.discardState = contextId => {
    _navigationStates.delete(contextId)
}
