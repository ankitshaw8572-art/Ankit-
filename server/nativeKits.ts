import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';

export interface NativeBinaryStatus {
  available: boolean;
  mode: 'local' | 'external' | 'none';
  fileName: string | null;
  downloadUrl: string | null;
  sizeBytes: number | null;
}

export interface AllNativeBinaryStatuses {
  android: NativeBinaryStatus;
  windows: NativeBinaryStatus;
  appleIos: NativeBinaryStatus;
  appleMac: NativeBinaryStatus;
}

const BINARY_SPECS = {
  android: {
    fileName: 'DharmendraPortal.apk',
    envKey: 'ANDROID_APK_URL',
    mime: 'application/vnd.android.package-archive',
  },
  windows: {
    fileName: 'DharmendraPortal-Setup.exe',
    envKey: 'WINDOWS_EXE_URL',
    mime: 'application/vnd.microsoft.portable-executable',
  },
  appleIos: {
    fileName: 'DharmendraPortal.ipa',
    envKey: 'APPLE_IPA_URL',
    mime: 'application/octet-stream',
  },
  appleMac: {
    fileName: 'DharmendraPortal.dmg',
    envKey: 'APPLE_DMG_URL',
    mime: 'application/x-apple-diskimage',
  },
} as const;

export type NativeBinaryKey = keyof typeof BINARY_SPECS;

export function isValidBinaryKey(val: string): val is NativeBinaryKey {
  return Object.prototype.hasOwnProperty.call(BINARY_SPECS, val);
}

function sanitizeExternalUrl(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function findLocalBinaryPath(key: NativeBinaryKey): string | null {
  const { fileName } = BINARY_SPECS[key];
  const candidates = [
    path.resolve(process.cwd(), 'public', 'downloads', fileName),
    path.resolve(process.cwd(), 'dist', 'downloads', fileName),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const stat = fs.statSync(candidate);
        if (stat.isFile() && stat.size > 0) {
          return candidate;
        }
      } catch {
        // skip
      }
    }
  }
  return null;
}

export function getBinarySpec(key: NativeBinaryKey) {
  return BINARY_SPECS[key];
}

export function getAllNativeBinaryStatuses(): AllNativeBinaryStatuses {
  const resolveOne = (key: NativeBinaryKey): NativeBinaryStatus => {
    const spec = BINARY_SPECS[key];
    const localPath = findLocalBinaryPath(key);
    if (localPath) {
      const stat = fs.statSync(localPath);
      return {
        available: true,
        mode: 'local',
        fileName: spec.fileName,
        downloadUrl: `/api/download/binary/${key}`,
        sizeBytes: stat.size,
      };
    }
    const externalUrl = sanitizeExternalUrl(process.env[spec.envKey]);
    if (externalUrl) {
      return {
        available: true,
        mode: 'external',
        fileName: spec.fileName,
        downloadUrl: `/api/download/binary/${key}`,
        sizeBytes: null,
      };
    }
    return {
      available: false,
      mode: 'none',
      fileName: spec.fileName,
      downloadUrl: null,
      sizeBytes: null,
    };
  };

  return {
    android: resolveOne('android'),
    windows: resolveOne('windows'),
    appleIos: resolveOne('appleIos'),
    appleMac: resolveOne('appleMac'),
  };
}

function readIconBuffer(fileName: string): Buffer | null {
  const candidates = [
    path.resolve(process.cwd(), 'public', fileName),
    path.resolve(process.cwd(), 'dist', fileName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p);
    }
  }
  return null;
}

function createRedirectHtml(safeOrigin: string): string {
  const target = `${safeOrigin}/`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Dharmendra Working Portal</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #0f172a;
        color: #f8fafc;
        font-family: system-ui, -apple-system, sans-serif;
        text-align: center;
        padding: 24px;
      }
      .btn {
        display: inline-block;
        margin-top: 16px;
        padding: 10px 18px;
        border-radius: 10px;
        background: #2563eb;
        color: #fff;
        text-decoration: none;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <div>
      <h2>Opening Dharmendra Working Portal...</h2>
      <p>Connecting to ${target}</p>
      <a class="btn" href="${target}">Open Portal</a>
    </div>
    <script>
      window.location.replace(${JSON.stringify(target)});
    </script>
  </body>
</html>
`;
}

export async function buildAndroidKitZip(safeOrigin: string): Promise<Buffer> {
  const zip = new JSZip();
  const icon512 = readIconBuffer('pwa-512x512.png');

  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'dharmendra-working-portal-android',
        version: '1.0.0',
        private: true,
        scripts: {
          sync: 'npx cap sync android',
          build: 'cd android && ./gradlew assembleDebug',
        },
        dependencies: {
          '@capacitor/android': '^6.1.2',
          '@capacitor/core': '^6.1.2',
        },
        devDependencies: {
          '@capacitor/cli': '^6.1.2',
        },
      },
      null,
      2
    )
  );

  zip.file(
    'capacitor.config.json',
    JSON.stringify(
      {
        appId: 'com.dharmendra.workingportal',
        appName: 'DW Portal',
        webDir: 'www',
        server: {
          url: `${safeOrigin}/`,
          cleartext: safeOrigin.startsWith('http://'),
          allowNavigation: ['*'],
        },
        android: {
          allowMixedContent: false,
          captureInput: true,
          webContentsDebuggingEnabled: false,
        },
      },
      null,
      2
    )
  );

  zip.file('www/index.html', createRedirectHtml(safeOrigin));
  if (icon512) {
    zip.file('resources/icon.png', icon512);
  }

  zip.file(
    '.github/workflows/build-apk.yml',
    `name: Build Android APK

on:
  workflow_dispatch:
  push:
    branches: [ main ]

jobs:
  build-android-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - name: Install dependencies
        run: npm install
      - name: Add Android platform
        run: |
          if [ ! -d "android" ]; then
            npx cap add android
          fi
          npx cap sync android
      - name: Build Debug APK
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug
      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: DharmendraPortal-APK
          path: android/app/build/outputs/apk/debug/app-debug.apk
`
  );

  zip.file(
    'BUILD_APK.md',
    `# Build Full Android APK — Dharmendra Working Portal

Portal URL configured: ${safeOrigin}/

## Option A — Automatic Cloud Build (No Android Studio Needed)
1. Create a new GitHub repository and upload all files from this ZIP (including \`.github/workflows/build-apk.yml\`).
2. Open the **Actions** tab on GitHub.
3. Wait ~3 minutes for **Build Android APK** to finish.
4. Download the **DharmendraPortal-APK** artifact (\`app-debug.apk\`).
5. Rename it to \`DharmendraPortal.apk\` and either:
   - Place it inside \`public/downloads/DharmendraPortal.apk\` in your portal project, **OR**
   - Upload it to GitHub Releases / Drive and set \`ANDROID_APK_URL\` in your portal environment.

The login page download button will automatically switch to direct \`.apk\` download!

## Option B — Local Build (Requires Node 20 + Java 17 + Android SDK)
\`\`\`bash
npm install
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
\`\`\`
Output APK: \`android/app/build/outputs/apk/debug/app-debug.apk\`
`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildWindowsKitZip(safeOrigin: string): Promise<Buffer> {
  const zip = new JSZip();
  const icon512 = readIconBuffer('pwa-512x512.png');

  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'dharmendra-working-portal-desktop',
        productName: 'Dharmendra Working Portal',
        version: '1.0.0',
        description: 'Desktop application wrapper for Dharmendra Working Portal',
        main: 'main.js',
        scripts: {
          start: 'electron .',
          'build:win': 'electron-builder --win nsis',
          'build:mac': 'electron-builder --mac dmg',
        },
        devDependencies: {
          electron: '^33.2.0',
          'electron-builder': '^25.1.8',
        },
        build: {
          appId: 'com.dharmendra.workingportal.desktop',
          productName: 'Dharmendra Working Portal',
          directories: {
            output: 'release',
          },
          files: ['main.js', 'assets/**/*'],
          win: {
            target: [{ target: 'nsis', arch: ['x64'] }],
            icon: 'assets/icon.png',
          },
          nsis: {
            oneClick: false,
            allowToChangeInstallationDirectory: true,
            createDesktopShortcut: true,
            createStartMenuShortcut: true,
            shortcutName: 'Dharmendra Working Portal',
            artifactName: 'DharmendraPortal-Setup.exe',
          },
          mac: {
            target: ['dmg'],
            icon: 'assets/icon.png',
            category: 'public.app-category.business',
            artifactName: 'DharmendraPortal.dmg',
          },
        },
      },
      null,
      2
    )
  );

  zip.file(
    'main.js',
    `const { app, BrowserWindow, session, shell } = require('electron');
const path = require('path');

const PORTAL_URL = ${JSON.stringify(`${safeOrigin}/`)};

app.setAppUserModelId('com.dharmendra.workingportal.desktop');

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Dharmendra Working Portal',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  // Grant notifications, camera, and microphone for portal alerts & calls
  const allowed = new Set(['notifications', 'media', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowed.has(permission));
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(PORTAL_URL)) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.loadURL(PORTAL_URL);
}

app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`
  );

  if (icon512) {
    zip.file('assets/icon.png', icon512);
  }

  zip.file(
    '.github/workflows/build-exe.yml',
    `name: Build Windows EXE Installer

on:
  workflow_dispatch:
  push:
    branches: [ main ]

jobs:
  build-windows-exe:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Install dependencies
        run: npm install
      - name: Build NSIS EXE installer
        run: npx electron-builder --win nsis --publish never
      - name: Upload EXE artifact
        uses: actions/upload-artifact@v4
        with:
          name: DharmendraPortal-Setup-EXE
          path: release/DharmendraPortal-Setup.exe
`
  );

  zip.file(
    'BUILD-EXE-WINDOWS.bat',
    [
      '@echo off',
      'title Dharmendra Working Portal - Build Setup EXE',
      'echo ========================================================',
      'echo  Building DharmendraPortal-Setup.exe (Windows Installer)',
      'echo ========================================================',
      'where node >nul 2>nul',
      'if errorlevel 1 (',
      '  echo [ERROR] Node.js is not installed!',
      '  echo Install Node.js LTS from https://nodejs.org and run this file again.',
      '  pause',
      '  exit /b 1',
      ')',
      'echo [1/2] Installing Electron and Electron-Builder...',
      'call npm install',
      'if errorlevel 1 (',
      '  echo [ERROR] npm install failed. Check your internet connection.',
      '  pause',
      '  exit /b 1',
      ')',
      'echo [2/2] Building Windows Setup Wizard (DharmendraPortal-Setup.exe)...',
      'call npm run build:win',
      'if errorlevel 1 (',
      '  echo [ERROR] EXE build failed.',
      '  pause',
      '  exit /b 1',
      ')',
      'echo.',
      'echo [SUCCESS] Your installer is ready at release\\DharmendraPortal-Setup.exe',
      'if exist "release" explorer "release"',
      'pause',
      '',
    ].join('\r\n')
  );

  zip.file(
    'BUILD_EXE.md',
    `# Build Full Windows .EXE Installer — Dharmendra Working Portal

Portal URL configured: ${safeOrigin}/

This produces a full **Windows Setup Wizard** (\`DharmendraPortal-Setup.exe\`) with:
- Custom install location chooser
- Desktop shortcut & Start Menu shortcut
- Built-in Windows Uninstaller
- Real OS Notifications, Camera & Microphone permissions

## Option A — 1-Click Build on Windows PC (Easiest)
1. Unzip this folder on your Windows PC (with Node.js 20+ installed from nodejs.org).
2. Double-click **\`BUILD-EXE-WINDOWS.bat\`**.
3. Wait 1–2 minutes — \`release\\DharmendraPortal-Setup.exe\` opens automatically!

## Option B — Automatic Cloud Build (GitHub Actions — No Local Setup)
1. Upload all files from this ZIP (including \`.github/workflows/build-exe.yml\`) to a GitHub repository.
2. Open the **Actions** tab and run **Build Windows EXE Installer**.
3. Download \`DharmendraPortal-Setup.exe\` from Artifacts.

## Add Direct Download to Login Page
Put \`DharmendraPortal-Setup.exe\` at \`public/downloads/DharmendraPortal-Setup.exe\` (or set \`WINDOWS_EXE_URL\`) so the login page **Windows (.exe)** button downloads the Setup Wizard directly!
`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildAppleKitZip(safeOrigin: string): Promise<Buffer> {
  const zip = new JSZip();
  const icon512 = readIconBuffer('pwa-512x512.png');

  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'dharmendra-working-portal-apple',
        version: '1.0.0',
        private: true,
        scripts: {
          sync: 'npx cap sync ios',
        },
        dependencies: {
          '@capacitor/core': '^6.1.2',
          '@capacitor/ios': '^6.1.2',
        },
        devDependencies: {
          '@capacitor/cli': '^6.1.2',
        },
      },
      null,
      2
    )
  );

  zip.file(
    'capacitor.config.json',
    JSON.stringify(
      {
        appId: 'com.dharmendra.workingportal',
        appName: 'DW Portal',
        webDir: 'www',
        server: {
          url: `${safeOrigin}/`,
          allowNavigation: ['*'],
        },
      },
      null,
      2
    )
  );

  zip.file('www/index.html', createRedirectHtml(safeOrigin));
  if (icon512) {
    zip.file('resources/icon.png', icon512);
  }

  zip.file(
    '.github/workflows/build-apple.yml',
    `name: Build iOS IPA (Unsigned)

on:
  workflow_dispatch:
  push:
    branches: [ main ]

jobs:
  build-ios-ipa:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Install dependencies
        run: npm install
      - name: Add iOS platform
        run: |
          if [ ! -d "ios" ]; then
            npx cap add ios
          fi
          npx cap sync ios
      - name: Build unsigned IPA archive
        run: |
          cd ios/App
          xcodebuild -workspace App.xcworkspace -scheme App -configuration Release -sdk iphoneos -archivePath build/App.xcarchive CODE_SIGNING_ALLOWED=NO archive
          mkdir -p build/Payload
          cp -R build/App.xcarchive/Products/Applications/App.app build/Payload/
          cd build && zip -r DharmendraPortal.ipa Payload
      - name: Upload IPA artifact
        uses: actions/upload-artifact@v4
        with:
          name: DharmendraPortal-IPA
          path: ios/App/build/DharmendraPortal.ipa
`
  );

  zip.file(
    'BUILD_IOS_MAC.md',
    `# Build Full Apple Package (.IPA / .DMG) — Dharmendra Working Portal

Portal URL configured: ${safeOrigin}/

- **Instant Install (No Mac / No Developer Account Needed):** Use the \`.mobileconfig\` profile button on the portal login page for iPhone, iPad, and Mac.
- **Full Unsigned \`.ipa\` (for AltStore / Sideloadly / Xcode):** Push this folder to GitHub and run **Build iOS IPA (Unsigned)** on macOS runner, or open \`ios/App/App.xcworkspace\` in Xcode on a Mac to sign with your Apple Developer account.
- Place compiled files at \`public/downloads/DharmendraPortal.ipa\` (or \`APPLE_IPA_URL\`) and \`public/downloads/DharmendraPortal.dmg\` (or \`APPLE_DMG_URL\`) to enable direct one-click downloads on the login page.
`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
