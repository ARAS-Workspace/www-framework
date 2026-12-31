# www-framework

Türkçe için: [README-TR.md](README-TR.md)

The shared foundation of our websites: the components, the tools and the
packages they are built on. It is made for these sites only and is not a
general-purpose framework.

## Branches

Each shared part is a branch of its own, and a site carries it as a submodule.

| Branch   | What it holds                                                                       | Its place in a site |
|----------|-------------------------------------------------------------------------------------|---------------------|
| `shared` | Components, their texts and styles, the language and theme modules                  | `src/shared`        |
| `tools`  | Build scripts, the prerender, the tests                                             | `tools`             |
| `base`   | The list of shared packages, the Vite and TypeScript configuration, the entry files | `base`              |

A site names one commit of each branch, and its own tests run on those three.
The `main` branch holds no site: only `framework.sh`, `.gitmodules` and this
text.

## framework.sh

It stands in the root of every site and brings the three branches.

| Command                 | What it does                                                                                                                      |
|-------------------------|-----------------------------------------------------------------------------------------------------------------------------------|
| `./framework.sh`        | Brings the commits the site names. It fills the three folders, which a clone leaves empty.                                        |
| `./framework.sh update` | Brings the newest commit of each branch, installs the packages of the site and of the tools and holds the lock file to one React. |

Each run also does the following:

- It says when a folder does not stand on the commit the site names. The branch
  of a folder is not taken back: after an earlier commit of the site is checked
  out, the folders stand further on than that commit names. The last lines give
  the command that shows the site as it was.
- It puts each folder on its branch, so a commit made there goes onto that
  branch.
- It sets the clone so that `git pull` brings the shared parts along.
- It sets the clone so that a site cannot be pushed while GitHub does not have
  the shared commits it names.

The script makes no commit in the site. Commits that were not pushed are kept,
and it stops where it would write over a change that is not committed.

### After a Clone

```bash
./framework.sh
```

```bash
npm ci
```

The tools have packages of their own. The build, the tests and the `llms`
generator use them.

```bash
npm --prefix tools/scripts ci
```

```bash
npm --prefix tools/agentic-data-builder ci
```

### Changing a Shared Part

1. Make the change in its folder, commit it there and push it to its branch.
2. In each site, bring it.

   ```bash
   ./framework.sh update
   ```

3. Write the `llms` texts anew with `npm run generate-llms`.
4. Run `npm run test:structure`, `npm run test:carbon-texts`, `npm run prod`,
   `npm run test:worker` and `npm run test:browser`, in this order. If the
   version of Playwright has changed, install the test browsers first.

   ```bash
   (cd tools/scripts && npx playwright install --only-shell chromium firefox webkit)
   ```

5. Commit what has changed in the site.

### A New Site

1. Add the three branches in the root of the site.

   ```bash
   git submodule add -b shared https://github.com/ARAS-Workspace/www-framework.git src/shared
   ```

   ```bash
   git submodule add -b tools https://github.com/ARAS-Workspace/www-framework.git tools
   ```

   ```bash
   git submodule add -b base https://github.com/ARAS-Workspace/www-framework.git base
   ```

2. Copy `framework.sh` and `.gitmodules` from this branch into the root of the
   site, and run `./framework.sh`.
3. Tie the files in the root of the site to `base`.

   | File             | What it takes                                                      |
   |------------------|--------------------------------------------------------------------|
   | `package.json`   | `base` in its `workspaces`. It lists only the site's own packages. |
   | `tsconfig.json`  | `./base/tsconfig.json` in its `extends`                            |
   | `vite.config.ts` | `./base/vite.config.ts` through `mergeConfig`                      |
   | `index.html`     | `./base/entry/main.tsx` as its script                              |

4. Run `./framework.sh update`. It installs the packages and writes the first
   lock file.

## Deploying

The deploy jobs of the sites and of their workers run on the organization's own
runner, `deploy-ec2`. The tests and the daily check run on GitHub's runners.

- **It is started by hand:** A push publishes nothing. The deploy workflows are
  started by hand only, and run the tests first.
- **The Cloudflare token is read there only:** The tests do not see it. A job ends
  by deleting it from the disk, also when the job has failed.
- **Jobs wait in line:** There is one runner, and it runs other jobs of the
  organization as well. A deploy that is started while it is off waits for it, and
  fails when it is not back within 24 hours.
- **Code from outside does not run without approval:** The workflows of a pull
  request from outside the organization wait for it. Look at what changes in
  `.github` before you approve: a workflow can name this runner for itself.

## Licence

AGPL-3.0-or-later. The full text is in [LICENSE](LICENSE).
