# Keeping the MDView Tabbed patch portable

MDView Tabbed is a downstream fork of c3er/MDView. Its upstream base is commit `ec12098` (the 4.0.3 development baseline); the fork's maintained branch is `master`. The `origin` remote points to `https://github.com/nascentt/mdview-tabbed.git`, and `upstream` points to `https://github.com/c3er/mdview.git`.

The complete downstream source patch is `patches/0001-mdview-tabbed-features.patch`. It is generated against `upstream/master` at `ec12098`. To apply it to a clean upstream checkout:

```sh
git fetch upstream
git switch --detach ec12098
git switch -c custom/mdview-tabbed
git apply patches/0001-mdview-tabbed-features.patch
```

When moving to a later upstream master, start a new branch from that upstream commit, try `git apply --3way`, resolve conflicts, rerun the checks, and review the rendered UI before refreshing the patch.

To regenerate the patch from the current upstream base and the complete fork working tree, run:

```sh
git diff --binary upstream/master -- . ':(exclude)patches/0001-mdview-tabbed-features.patch' > patches/0001-mdview-tabbed-features.patch
```

The patch excludes itself to avoid recursion. Keep the upstream baseline and these instructions in sync whenever the patch is refreshed.

## Local validation

With Node.js and npm installed, run:

```sh
npm install
npm run test-node
npm run test-all
npm start
```

`npm run test-all` runs ESLint, Prettier, the Mocha suite, and Node tests. The current verified result is 280 Mocha tests and 17 Node tests passing. Electron integration tests use isolated temporary user-data profiles so they do not contend with a normal development instance. The suite can take several minutes on Windows.

The repository keeps version `4.0.3.1` as a Windows build-version increment, but four-component `4.0.3.1` is not valid SemVer and electron-builder rejects it as the source package version. To produce a Windows unpacked app with `4.0.3.1` in the packaged app metadata and executable file version, temporarily use valid SemVer `4.0.3` as the builder input, set the Windows build version and packaged metadata explicitly, then restore the repository package file:

```sh
cp package.json /tmp/mdview-tabbed-package.json
node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8"));p.version="4.0.3";fs.writeFileSync("package.json",JSON.stringify(p,null,2))'
npm run dist -- --win --dir --config.electronDist=C:/Code/mdview-tabbed/node_modules/electron/dist --config.buildVersion=4.0.3.1 --config.extraMetadata.version=4.0.3.1
cp /tmp/mdview-tabbed-package.json package.json
```

Restore the saved package file even if the build fails. The unpacked app is written to `dist/win-unpacked`. For release artifacts, omit `--dir` to build the configured Windows packages (MSI, NSIS installer, and ZIP).
