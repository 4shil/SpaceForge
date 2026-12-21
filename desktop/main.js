const { app, BrowserWindow, dialog, shell } = require('electron')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const PREFERRED_PORT = 3002
const HOST = '127.0.0.1'
const HEALTH_TIMEOUT_MS = 30_000

let mainWindow = null
let serverProcess = null
let serverUrl = null
let isQuitting = false

function resolveStandaloneRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'standalone')
  }
  return path.resolve(__dirname, '..', 'apps', 'editor', '.next', 'standalone')
}

function resolveDataDir() {
  if (process.env.PASCAL_DATA_DIR) return process.env.PASCAL_DATA_DIR
  return path.join(os.homedir(), '.pascal', 'data')
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const tester = net.createServer()
    tester.once('error', () => resolve(false))
    tester.once('listening', () => {
      tester.close(() => resolve(true))
    })
    tester.listen(port, HOST)
  })
}

function getEphemeralPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, HOST, () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function choosePort() {
  if (await isPortFree(PREFERRED_PORT)) return PREFERRED_PORT
  return getEphemeralPort()
}

function checkHealth(url) {
  return new Promise((resolve) => {
    const req = http.get(`${url}/api/health`, { timeout: 1500 }, (res) => {
      res.resume()
      resolve(res.statusCode === 200)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (serverProcess && serverProcess.exitCode !== null) {
      throw new Error(`Spaceforge server exited early (code ${serverProcess.exitCode}).`)
    }
    if (await checkHealth(url)) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Timed out waiting for Spaceforge server at ${url}.`)
}

function stopServer() {
  if (!serverProcess) return
  const proc = serverProcess
  serverProcess = null
  try {
    proc.kill()
  } catch {
    // Ignore errors when the process already exited.
  }
}

function startServer(port) {
  const standaloneRoot = resolveStandaloneRoot()
  const serverDir = path.join(standaloneRoot, 'apps', 'editor')
  const serverEntry = path.join(serverDir, 'server.js')

  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      `Standalone server not found at:\n${serverEntry}\n\nBuild apps/editor with PASCAL_PORTABLE_BUILD=1 first.`,
    )
  }

  const dataDir = resolveDataDir()
  fs.mkdirSync(dataDir, { recursive: true })

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: serverDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      HOSTNAME: HOST,
      PORT: String(port),
      PASCAL_DATA_DIR: dataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })

  serverProcess.stdout?.on('data', (chunk) => {
    process.stdout.write(`[spaceforge] ${chunk}`)
  })
  serverProcess.stderr?.on('data', (chunk) => {
    process.stderr.write(`[spaceforge] ${chunk}`)
  })
  serverProcess.on('exit', (code) => {
    if (!isQuitting && code !== 0 && code !== null) {
      dialog.showErrorBox(
        'Spaceforge stopped',
        `The local Spaceforge server exited unexpectedly (code ${code}).`,
      )
    }
  })
}

function createWindow(url) {
  const iconPath = path.join(__dirname, 'icon.png')
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: 'Spaceforge',
    backgroundColor: '#0e1116',
    autoHideMenuBar: true,
    show: false,
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.removeMenu()
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      void shell.openExternal(targetUrl)
    }
    return { action: 'deny' }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  void mainWindow.loadURL(url)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(async () => {
    try {
      const port = await choosePort()
      serverUrl = `http://${HOST}:${port}`
      startServer(port)
      await waitForServer(serverUrl, HEALTH_TIMEOUT_MS)
      createWindow(serverUrl)
    } catch (error) {
      dialog.showErrorBox(
        'Spaceforge failed to start',
        error instanceof Error ? error.message : String(error),
      )
      stopServer()
      app.quit()
    }
  })

  app.on('before-quit', () => {
    isQuitting = true
    stopServer()
  })

  app.on('window-all-closed', () => {
    stopServer()
    app.quit()
  })
}
