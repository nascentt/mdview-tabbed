const assert = require("assert/strict")
const path = require("path")
const electronPath = require("electron")
const playwright = require("playwright")

const lib = require("./testLib")
const mocking = require("./mocking")
const storage = require("../app/lib/storageMain")

const electron = playwright._electron
const EXTENDED_TIMEOUT = 120000
const WINDOW_COUNT_WAIT_ATTEMPTS = 300
const WINDOW_COUNT_WAIT_INTERVAL_MS = 100
const SECOND_WINDOW_TAB_COUNT = 3

async function waitForLoaded(page) {
    await page.locator("#loading-indicator #loaded").waitFor({ state: "attached", timeout: 30000 })
}

async function openDocumentAsTab(page, filePath) {
    await page.evaluate(
        targetPath => require("electron").ipcRenderer.send("open-file-in-new-tab", targetPath, 0),
        filePath,
    )
    await page.waitForFunction(
        targetPath =>
            [...document.querySelectorAll(".document-tab")].some(tab => tab.title === targetPath),
        filePath,
    )
}

function labels(page) {
    return page.locator(".document-tab-label").allTextContents()
}

function selectedLabel(page) {
    return page.locator('.document-tab[aria-selected="true"] .document-tab-label').textContent()
}

describe("Multiple windows", function () {
    this.timeout(EXTENDED_TIMEOUT)

    let app
    let userDataDir
    const appPath = path.join(__dirname, "..")
    const firstDocument = path.join(lib.DEFAULT_DOCUMENT_DIR, "metadata.md")
    const secondDocument = path.join(lib.DEFAULT_DOCUMENT_DIR, "gh-issue23.md")

    async function waitForWindowCount(expectedCount) {
        for (let attempt = 0; attempt < WINDOW_COUNT_WAIT_ATTEMPTS; attempt++) {
            if (app.windows().length === expectedCount) {
                return
            }
            await new Promise(resolve => setTimeout(resolve, WINDOW_COUNT_WAIT_INTERVAL_MS))
        }
        assert.equal(app.windows().length, expectedCount)
    }

    async function launchApp(documentPath) {
        userDataDir = lib.createTestUserDataDir()
        app = await electron.launch({
            args: [appPath, ...(documentPath ? [documentPath] : []), "--test", mocking.dataDir],
            env: { ...process.env, MDVIEW_TEST_USER_DATA_DIR: userDataDir },
            executablePath: electronPath,
        })
        const firstPage = await app.firstWindow()
        await waitForLoaded(firstPage)
        return firstPage
    }

    async function closeApp() {
        const currentApp = app
        const currentUserDataDir = userDataDir
        app = userDataDir = null
        try {
            await currentApp?.close()
        } finally {
            await lib.removeTestUserDataDir(currentUserDataDir)
        }
    }

    before(async () => {
        await lib.removeDataDir()
        storage.init(mocking.dataDir)
        const first = await launchApp()
        await openDocumentAsTab(first, firstDocument)
        await first.locator('.document-tab[title$="README.md"]').click()

        await app.evaluate(({ Menu }) =>
            Menu.getApplicationMenu().getMenuItemById("new-window").click(),
        )
        await waitForWindowCount(2)
        const pages = app.windows()
        const second = pages[pages.length - 1]
        await waitForLoaded(second)
        await openDocumentAsTab(second, secondDocument)
        await openDocumentAsTab(second, firstDocument)
        assert.deepEqual((await labels(first)).sort(), ["README.md", "metadata.md"].sort())
        assert.deepEqual(
            (await labels(second)).sort(),
            ["README.md", "gh-issue23.md", "metadata.md"].sort(),
        )
        assert.equal(await selectedLabel(first), "README.md")
        assert.equal(await selectedLabel(second), "metadata.md")

        await closeApp()
        assert.equal((await storage.loadAllOpenTabs()).length, 2)
    })

    after(async () => {
        await closeApp()
        await lib.removeDataDir()
    })

    it("restores each window with its own tabs after relaunch", async () => {
        const first = await launchApp()
        await first.waitForSelector(".document-tab")
        await waitForWindowCount(2)
        const pages = app.windows()
        assert.equal(pages.length, 2)
        for (const page of pages) {
            await waitForLoaded(page)
        }
        const tabSets = await Promise.all(pages.map(labels))
        assert(tabSets.some(set => set.length === 2 && set.includes("metadata.md")))
        assert(
            tabSets.some(
                set => set.length === SECOND_WINDOW_TAB_COUNT && set.includes("gh-issue23.md"),
            ),
        )
        const selectedLabels = await Promise.all(pages.map(selectedLabel))
        assert(selectedLabels.includes("README.md"))
        assert(selectedLabels.includes("metadata.md"))
        assert(first)

        await closeApp()
        storage.reset()
        storage.init(mocking.dataDir)

        const explicitPage = await launchApp(firstDocument)
        await waitForWindowCount(1)
        await waitForLoaded(explicitPage)
        assert.deepEqual(await labels(explicitPage), ["metadata.md"])

        await closeApp()
        storage.reset()
        storage.init(mocking.dataDir)
        assert.deepEqual(
            storage
                .loadAllOpenTabs()
                .map(saved => ({ contextId: saved.contextId, filePaths: saved.filePaths })),
            [{ contextId: "default", filePaths: [firstDocument] }],
        )
    })

    it("routes new-window and new-tab command-line arguments from a second launch", async () => {
        const first = await launchApp(firstDocument)
        await app.evaluate(
            (electron, applicationPath) =>
                electron.app.emit("second-instance", {}, [
                    process.execPath,
                    applicationPath,
                    "--new-window",
                ]),
            appPath,
        )
        await waitForWindowCount(2)

        const second = app.windows()[1]
        await waitForLoaded(second)
        assert.deepEqual(await labels(first), ["metadata.md"])
        assert.deepEqual(await labels(second), ["README.md"])

        await second.bringToFront()
        await app.evaluate(
            (electron, [applicationPath, filePath]) => {
                electron.app.emit("second-instance", {}, [
                    process.execPath,
                    applicationPath,
                    "--new-tab",
                    filePath,
                ])
            },
            [appPath, secondDocument],
        )
        await second.waitForFunction(() =>
            [...document.querySelectorAll(".document-tab")].some(tab =>
                tab.title.endsWith("gh-issue23.md"),
            ),
        )
        assert.deepEqual((await labels(first)).sort(), ["metadata.md"])
        assert.deepEqual((await labels(second)).sort(), ["README.md", "gh-issue23.md"].sort())
        assert.equal(await selectedLabel(second), "gh-issue23.md")

        await closeApp()
        storage.reset()
        await lib.removeDataDir()
    })
})
