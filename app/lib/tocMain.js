const ipc = require("./ipcMain")
const menu = require("./menuMain")
const navigation = require("./navigationMain")
const storage = require("./storageMain")

const shared = require("./tocShared")

const SHOW_FOR_ALL_DOCS_MENU_ID = "show-for-all-docs"
const SHOW_FOR_THIS_DOC_MENU_ID = "show-for-this-doc"
const FORGET_DOCUMENT_OVERRIDE_MENU_ID = "forget-document-override"

const UPDATE_TOC_NAV_ID = "update-toc"

const _menus = new Map()
const _infos = new Map()
let _applicationSettings
let _listenersInitialized = false

function contextId() {
    return ipc.currentContextId?.() ?? "default"
}

function mainMenu() {
    return _menus.get(contextId())
}

function info() {
    return _infos.get(contextId())
}

function update(documentSettings) {
    documentSettings ??= storage.loadDocumentSettings()
    const menuToUpdate = mainMenu()
    const tocInfo = info()
    if (!menuToUpdate || !tocInfo) {
        return
    }
    const showTocOverridesAppSettings = documentSettings.showTocOverridesAppSettings
    menu.setChecked(menuToUpdate, SHOW_FOR_ALL_DOCS_MENU_ID, _applicationSettings.showToc)
    menu.setChecked(
        menuToUpdate,
        SHOW_FOR_THIS_DOC_MENU_ID,
        showTocOverridesAppSettings && documentSettings.showToc,
    )
    menu.setEnabled(menuToUpdate, FORGET_DOCUMENT_OVERRIDE_MENU_ID, showTocOverridesAppSettings)
    ipc.send(ipc.messages.updateToc, tocInfo)
}

function determineTocVisibility(documentSettings) {
    return documentSettings.showTocOverridesAppSettings
        ? documentSettings.showToc
        : _applicationSettings.showToc
}

exports.SHOW_FOR_ALL_DOCS_MENU_ID = SHOW_FOR_ALL_DOCS_MENU_ID

exports.SHOW_FOR_THIS_DOC_MENU_ID = SHOW_FOR_THIS_DOC_MENU_ID

exports.FORGET_DOCUMENT_OVERRIDE_MENU_ID = FORGET_DOCUMENT_OVERRIDE_MENU_ID

exports.init = (mainMenuToRegister, applicationSettings) => {
    const currentContextId = contextId()
    _menus.set(currentContextId, mainMenuToRegister)
    _applicationSettings = applicationSettings
    const documentSettings = storage.loadDocumentSettings()

    _infos.set(currentContextId, {
        isVisible: determineTocVisibility(documentSettings),
        widthPx: applicationSettings.tocWidth ?? shared.WIDTH_DEFAULT_PX,
        collapsedEntries: documentSettings.collapsedTocEntries,
    })
    update(documentSettings)

    navigation.register(UPDATE_TOC_NAV_ID, () => {
        const currentDocumentSettings = storage.loadDocumentSettings()
        const tocInfo = info()
        if (!tocInfo) {
            return
        }
        tocInfo.isVisible = determineTocVisibility(currentDocumentSettings)
        tocInfo.collapsedEntries = currentDocumentSettings.collapsedTocEntries
        update(currentDocumentSettings)
    })

    const generation = ipc.initGeneration?.() ?? 0
    if (!_listenersInitialized || _listenersInitialized.generation !== generation) {
        ipc.listen(ipc.messages.updateToc, tocInfo => {
            const currentInfo = info()
            if (!currentInfo) {
                return
            }
            storage.loadDocumentSettings().collapsedTocEntries = currentInfo.collapsedEntries =
                tocInfo.collapsedEntries
            _applicationSettings.tocWidth = tocInfo.widthPx
        })
        _listenersInitialized = { generation }
    }
}

exports.setVisibilityForApplication = isVisible => {
    const documentSettings = storage.loadDocumentSettings()
    _applicationSettings.showToc = isVisible
    const tocInfo = info()
    if (tocInfo) {
        tocInfo.isVisible = determineTocVisibility(documentSettings)
    }
    update(documentSettings)
}

exports.setVisibilityForDocument = isVisible => {
    const documentSettings = storage.loadDocumentSettings()
    documentSettings.showTocOverridesAppSettings = true
    documentSettings.showToc = isVisible
    const tocInfo = info()
    if (tocInfo) {
        tocInfo.isVisible = determineTocVisibility(documentSettings)
    }
    update(documentSettings)
}

exports.forgetDocumentOverride = () => {
    const documentSettings = storage.loadDocumentSettings()
    documentSettings.showTocOverridesAppSettings = false
    const tocInfo = info()
    if (tocInfo) {
        tocInfo.isVisible = determineTocVisibility(documentSettings)
    }
    update(documentSettings)
}

exports.update = update
