"use strict"

const ipc = require("./ipcRenderer")
const renderer = require("./commonRenderer")

let documentRef
let tabList
let activeTabId = null

function currentScrollPosition() {
    return renderer.contentElement()?.scrollTop ?? 0
}

function makeTab(tab, selectedTabId) {
    const element = documentRef.createElement("div")
    const isActive = tab.id === selectedTabId
    element.className = `document-tab${isActive ? " active" : ""}`
    element.title = tab.filePath
    element.setAttribute("role", "tab")
    element.setAttribute("aria-selected", String(isActive))
    element.onclick = () => ipc.send(ipc.messages.switchTab, tab.id, currentScrollPosition())

    const label = documentRef.createElement("span")
    label.className = "document-tab-label"
    label.textContent = tab.label
    element.append(label)

    const close = documentRef.createElement("button")
    close.className = "document-tab-close"
    close.type = "button"
    close.title = `Close ${tab.label}`
    close.setAttribute("aria-label", `Close ${tab.label}`)
    close.textContent = "×"
    close.onclick = event => {
        event.stopPropagation()
        ipc.send(ipc.messages.closeTab, tab.id, currentScrollPosition())
    }
    element.append(close)
    return element
}

exports.init = document => {
    documentRef = document
    tabList = document.getElementById("tab-list")

    ipc.listen(ipc.messages.updateTabTheme, isDark => {
        document.documentElement.classList.toggle("dark-theme", isDark)
        for (const [theme, isDisabled] of [
            ["light", isDark],
            ["dark", !isDark],
        ]) {
            for (const stylesheet of ["markdown", "highlight"]) {
                document.getElementById(`${stylesheet}-${theme}-theme`).disabled = isDisabled
            }
        }
        window.dispatchEvent(new CustomEvent("app-theme-changed", { detail: { isDark } }))
    })

    document.getElementById("new-tab-button").onclick = () =>
        ipc.send(ipc.messages.openNewTab, currentScrollPosition())

    renderer
        .contentElement()
        ?.addEventListener("scroll", () =>
            ipc.send(ipc.messages.saveScrollPosition, activeTabId, currentScrollPosition()),
        )

    ipc.listen(ipc.messages.tabsUpdated, (tabs, selectedTabId) => {
        activeTabId = selectedTabId
        tabList.replaceChildren(...tabs.map(tab => makeTab(tab, activeTabId)))
        tabList.querySelector('[aria-selected="true"]')?.scrollIntoView({
            block: "nearest",
            inline: "nearest",
        })
    })

    ipc.listen(ipc.messages.requestCloseTab, () =>
        ipc.send(ipc.messages.closeTab, activeTabId, currentScrollPosition()),
    )
    ipc.listen(ipc.messages.requestTabStep, direction =>
        ipc.send(
            direction > 0 ? ipc.messages.nextTab : ipc.messages.previousTab,
            currentScrollPosition(),
        ),
    )
}

exports.currentScrollPosition = currentScrollPosition
