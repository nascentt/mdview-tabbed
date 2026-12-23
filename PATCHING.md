# Keeping the MDView Tabbed patch portable

This checkout is based on c3er/MDView tag `v4.0.2`. The `origin` remote points to the maintained fork, `https://github.com/nascentt/mdview-tabbed.git`; `upstream` stays pointed at `https://github.com/c3er/mdview.git`. Custom work belongs on `custom/mdview-4.0.2`.

A ready-to-apply source patch is kept at `patches/0001-mdview-tabbed-features.patch`. It is generated from the v4.0.2 base, so apply it to a fresh v4.0.2 checkout with:

```sh
git switch --detach v4.0.2
git switch -c custom/mdview-4.0.2
git apply patches/0001-mdview-tabbed-features.patch
```

When upstream changes, fetch its tags, check out the desired upstream tag on a new branch, then try `git apply --3way` with the patch and resolve any conflicts. Re-run the tests and review the rendered UI before exporting a refreshed patch.

## Local validation

With Node.js and npm installed, set up the checkout and run its checks:

```sh
npm install
npm run test-node
npm run test-all
npm start
```

`test-node` covers open-tab storage/restore/launch precedence, switching/duplicate handling, per-tab navigation snapshots, middle-click links, and Recent Files deduplication; the suite currently has 10 tests. On Windows, Node.js 26.15.1/npm 11.21.3 and project dependencies installed successfully. `npm run test-all` passes ESLint, Prettier, 275 Mocha tests, and all 10 downstream Node tests. The Electron integration suite can take several minutes on this machine, so its Mocha timeout and page-load wait are extended. `npm start` loads the renderer without a startup exception; automated packaged-app UI smoke tests passed tab open/switch, duplicate cancel, session restore/active-tab selection, and close. The full Windows build produced the x64 ZIP, MSI, and NSIS EXE; `unzip -tq` verified the ZIP. If the build cannot reach GitHub to fetch Electron, pass the local distribution with `npm run dist -- --config.electronDist=C:/Code/mdview-tabbed/node_modules/electron/dist`.
