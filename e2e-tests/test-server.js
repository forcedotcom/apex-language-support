#!/usr/bin/env node

/**
 * VS Code Web Test Server
 * Starts a VS Code Web instance with the Apex Language Server extension loaded
 * for e2e testing with Playwright.
 */

const { runTests } = require('@vscode/test-web');
const path = require('path');
const fs = require('fs');
const os = require('os');
const {
  readLocalVSCodeVersion,
  resolveVscodeWebBuildOptions,
} = require('../scripts/sync-vscode-version');

async function startTestServer() {
  try {
    const extensionDevelopmentPath = path.resolve(
      __dirname,
      '../packages/apex-lsp-vscode-extension',
    );
    // e2e-tests/test-workspace is the tracked SEED; the served workspace is a
    // per-run temp copy so tests never modify the repository.
    const workspacePath = path.join(
      process.env.RUNNER_TEMP || os.tmpdir(),
      'apex-e2e-workspace',
    );
    const workspaceSeederPath = path.resolve(
      __dirname,
      './test-extensions/services-workspace-seeder',
    );

    // Verify paths exist
    if (!fs.existsSync(extensionDevelopmentPath)) {
      throw new Error(
        `Extension development path not found: ${extensionDevelopmentPath}`,
      );
    }

    const packageJsonPath = path.join(extensionDevelopmentPath, 'package.json');
    const extensionJsPath = path.join(
      extensionDevelopmentPath,
      'dist',
      'extension.js',
    );
    const extensionWebJsPath = path.join(
      extensionDevelopmentPath,
      'dist',
      'extension.web.js',
    );

    if (!fs.existsSync(extensionDevelopmentPath)) {
      throw new Error(
        `Extension directory not found: ${extensionDevelopmentPath}. Run 'pnpm run bundle' first.`,
      );
    }

    if (!fs.existsSync(packageJsonPath)) {
      throw new Error(
        `Extension package.json not found: ${packageJsonPath}. Extension build may be incomplete.`,
      );
    }

    if (!fs.existsSync(extensionJsPath)) {
      throw new Error(
        `Extension main file not found: ${extensionJsPath}. Extension build may be incomplete.`,
      );
    }

    if (!fs.existsSync(extensionWebJsPath)) {
      console.warn(
        `⚠️ Extension web file not found: ${extensionWebJsPath}. Web functionality may be limited.`,
      );
    }

    if (!fs.existsSync(workspaceSeederPath)) {
      throw new Error(
        `Services workspace seeder extension not found: ${workspaceSeederPath}`,
      );
    }

    fs.mkdirSync(workspacePath, { recursive: true });

    // Populate the workspace from a complete DX project fixture. ComponentSet
    // discovery requires the standard source layout and .cls-meta.xml files;
    // loose root-level classes are not complete metadata components.
    const testDataProjectDir = path.resolve(
      __dirname,
      './test-workspace',
    );
    if (fs.existsSync(testDataProjectDir)) {
      console.log(
        `📋 Copying Apex DX project from ${testDataProjectDir} to ${workspacePath}`,
      );
      for (const entry of fs.readdirSync(workspacePath, {
        withFileTypes: true,
      })) {
        if (entry.isFile() && entry.name.endsWith('.cls')) {
          fs.rmSync(path.join(workspacePath, entry.name), { force: true });
        }
      }

      fs.rmSync(path.join(workspacePath, 'force-app'), {
        recursive: true,
        force: true,
      });
      fs.cpSync(testDataProjectDir, workspacePath, {
        recursive: true,
        force: true,
        filter: (src) =>
          !['.vscode', 'README.md'].includes(path.basename(src)),
      });
      console.log('✅ Apex DX project copied successfully');
    } else {
      console.warn(
        '⚠️ test-workspace fixture project not found — workspace will be empty',
      );
    }

    // Apply test settings before VS Code opens the workspace. This suppresses
    // both the Welcome editor and extension-contributed walkthroughs.
    const vscodeDir = path.join(workspacePath, '.vscode');
    fs.mkdirSync(vscodeDir, { recursive: true });
    const settingsPath = path.join(vscodeDir, 'settings.json');
    const workspaceSettings = fs.existsSync(settingsPath)
      ? JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
      : {};
    fs.writeFileSync(
      settingsPath,
      JSON.stringify(
        {
          ...workspaceSettings,
          'apex.logLevel':
            process.env.E2E_APEX_DIAGNOSTICS === '1' ? 'debug' : 'error',
          'apex.environment.serverMode': 'development',
          // Web E2E exercises graph-backed language features. Explicitly enable
          // the worker topology instead of relying on configuration-default
          // materialization in the browser extension host.
          'apex.experimental.workers': {
            ...(workspaceSettings['apex.experimental.workers'] ?? {}),
            enabled: true,
          },
          'workbench.startupEditor': 'none',
          'workbench.welcomePage.walkthroughs.openOnInstall': false,
          ...(process.env.E2E_APEX_DIAGNOSTICS === '1' && {
            'apex.trace.server': 'verbose',
          }),
        },
        null,
        2,
      ),
    );

    console.log('🌐 Starting VS Code Web Test Server...');
    console.log(`📁 Extension path: ${extensionDevelopmentPath}`);
    console.log(`📂 Workspace path: ${workspacePath}`);
    console.log(`🔍 CI environment: ${process.env.CI ? 'Yes' : 'No'}`);

    const vsCodeVersion = readLocalVSCodeVersion();
    const vscodeWebBuildOptions = await resolveVscodeWebBuildOptions(vsCodeVersion);
    console.log(
      `🔒 VS Code Web build: ${JSON.stringify(vscodeWebBuildOptions)}`,
    );

    // Log extension files for debugging
    console.log('📋 Extension files:');
    const distFiles = fs.readdirSync(extensionDevelopmentPath);
    distFiles.forEach((file) => {
      const filePath = path.join(extensionDevelopmentPath, file);
      const stats = fs.statSync(filePath);
      console.log(
        `   ${file} (${stats.isDirectory() ? 'dir' : stats.size + ' bytes'})`,
      );
    });

    // Log workspace files for debugging
    console.log('📋 Workspace files:');
    const workspaceFiles = fs.readdirSync(workspacePath);
    workspaceFiles.forEach((file) => {
      const filePath = path.join(workspacePath, file);
      const stats = fs.statSync(filePath);
      console.log(
        `   ${file} (${stats.isDirectory() ? 'dir' : stats.size + ' bytes'})`,
      );
    });

    // Salesforce Services owns the memfs: provider used by its Web runtime.
    // Package the host-side fixture into a test-only extension so it can seed
    // that provider through vscode.workspace.fs before the Apex extension's
    // onStartupFinished activation runs.
    const workspaceManifest = {};
    const collectWorkspaceFiles = (directory, prefix = '') => {
      for (const entry of fs.readdirSync(directory)) {
        const filePath = path.join(directory, entry);
        const relativePath = prefix ? `${prefix}/${entry}` : entry;
        const stats = fs.statSync(filePath);
        if (stats.isDirectory()) {
          collectWorkspaceFiles(filePath, relativePath);
        } else if (stats.isFile()) {
          workspaceManifest[relativePath] = fs.readFileSync(filePath, 'utf8');
        }
      }
    };
    collectWorkspaceFiles(workspacePath);
    fs.writeFileSync(
      path.join(workspaceSeederPath, 'workspace-files.json'),
      JSON.stringify(workspaceManifest),
    );
    console.log(
      `✅ Packaged ${Object.keys(workspaceManifest).length} files for the Services memfs workspace`,
    );

    // Start the web server (this will keep running)
    await runTests({
      extensionDevelopmentPath,
      folderUri: 'memfs:/dx-project',
      extensionPaths: [workspaceSeederPath],
      headless: true, // Always headless - Playwright will open its own browser window
      browserType: 'chromium',
      ...vscodeWebBuildOptions,
      printServerLog: true,
      verbose: true,
      ...(process.argv.includes('--with-services')
        ? {
            extensionIds: [{ id: 'salesforce.salesforcedx-vscode-services' }],
          }
        : {}),
      // Don't run any tests, just keep server running
      extensionTestsPath: undefined,
      port: 3000, // Fixed port for Playwright
      launchOptions: {
        args: [
          '--disable-web-security',
          '--disable-features=VizDisplayCompositor',
          '--enable-logging=stderr',
          '--log-level=0',
          '--v=1',
          ...(process.env.CI
            ? [
                '--no-sandbox',
                '--disable-dev-shm-usage',
                '--disable-background-timer-throttling',
                '--disable-backgrounding-occluded-windows',
                '--disable-renderer-backgrounding',
              ]
            : []),
        ],
      },
    });
  } catch (error) {
    console.error('❌ Failed to start test server:', error.message);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down test server...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n🛑 Shutting down test server...');
  process.exit(0);
});

if (require.main === module) {
  startTestServer();
}
