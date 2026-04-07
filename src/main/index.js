import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join } from 'path'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import mysql from 'mysql2/promise'
import icon from '../../resources/icon.png?asset'

// 全局变量保存主窗口
let mainWindow = null

function createWindow() {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 700,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function getConfigPath() {
  const dataDir = join(app.getPath('userData'), 'data')
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true })
  }
  return join(dataDir, 'navigation.json')
}

function createDefaultDbConfig() {
  return { host: '', port: 3306, user: '', password: '', database: '', charset: 'utf8mb4' }
}

function createProfileId() {
  return `profile_${Date.now()}_${Math.floor(Math.random() * 10000)}`
}

function normalizeProfile(profile, index = 0) {
  return {
    id: profile?.id || createProfileId(),
    name: profile?.name || `方案${index + 1}`,
    db: profile?.db || createDefaultDbConfig(),
    categories: Array.isArray(profile?.categories) ? profile.categories : []
  }
}

function normalizeConfigStore(rawConfig) {
  if (rawConfig && Array.isArray(rawConfig.profiles)) {
    const profiles = rawConfig.profiles.map((item, index) => normalizeProfile(item, index))
    if (profiles.length === 0) {
      profiles.push(normalizeProfile({ name: '默认方案' }, 0))
    }

    let activeProfileId = rawConfig.activeProfileId
    if (!profiles.find((item) => item.id === activeProfileId)) {
      activeProfileId = profiles[0].id
    }

    return { activeProfileId, profiles }
  }

  const legacyConfig = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const defaultProfile = normalizeProfile({
    id: 'default',
    name: '默认方案',
    db: legacyConfig.db || createDefaultDbConfig(),
    categories: Array.isArray(legacyConfig.categories) ? legacyConfig.categories : []
  }, 0)

  return {
    activeProfileId: defaultProfile.id,
    profiles: [defaultProfile]
  }
}

function readConfigStore() {
  const configPath = getConfigPath()
  let sourceConfig = null

  if (existsSync(configPath)) {
    const content = readFileSync(configPath, 'utf-8')
    sourceConfig = JSON.parse(content)
  }

  const normalizedStore = normalizeConfigStore(sourceConfig)
  writeFileSync(configPath, JSON.stringify(normalizedStore, null, 4), 'utf-8')
  return normalizedStore
}

function saveConfigStore(configStore) {
  const configPath = getConfigPath()
  writeFileSync(configPath, JSON.stringify(configStore, null, 4), 'utf-8')
}

function getActiveProfile(configStore) {
  const activeProfile = configStore.profiles.find((item) => item.id === configStore.activeProfileId)
  return activeProfile || configStore.profiles[0]
}

// 读取当前激活方案配置（db + categories）
function getNavigationConfig() {
  const configStore = readConfigStore()
  const activeProfile = getActiveProfile(configStore)
  return {
    db: activeProfile?.db || createDefaultDbConfig(),
    categories: Array.isArray(activeProfile?.categories) ? activeProfile.categories : []
  }
}

// IPC 处理器
ipcMain.handle('get-navigation-config', () => {
  return getNavigationConfig()
})

// 保存当前激活方案配置
ipcMain.handle('save-navigation-config', (event, config) => {
  try {
    const configStore = readConfigStore()
    const activeProfile = getActiveProfile(configStore)
    if (!activeProfile) {
      return { success: false, error: '未找到激活方案' }
    }

    activeProfile.categories = Array.isArray(config?.categories) ? config.categories : []
    if (config?.db) {
      activeProfile.db = config.db
    }

    saveConfigStore(configStore)
    return { success: true }
  } catch (error) {
    console.error('保存配置失败:', error)
    return { success: false, error: error.message }
  }
})

// 获取方案列表
ipcMain.handle('get-profile-list', () => {
  const configStore = readConfigStore()
  return {
    activeProfileId: configStore.activeProfileId,
    profiles: configStore.profiles.map((item) => ({ id: item.id, name: item.name }))
  }
})

// 切换激活方案
ipcMain.handle('switch-profile', (event, profileId) => {
  try {
    const configStore = readConfigStore()
    const targetProfile = configStore.profiles.find((item) => item.id === profileId)
    if (!targetProfile) {
      return { success: false, error: '未找到目标方案' }
    }

    configStore.activeProfileId = targetProfile.id
    saveConfigStore(configStore)
    return { success: true }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// 新建方案
ipcMain.handle('create-profile', (event, profileName) => {
  try {
    const configStore = readConfigStore()
    const name = String(profileName || '').trim() || `方案${configStore.profiles.length + 1}`
    const newProfile = normalizeProfile({ id: createProfileId(), name, db: createDefaultDbConfig(), categories: [] }, configStore.profiles.length)

    configStore.profiles.push(newProfile)
    configStore.activeProfileId = newProfile.id
    saveConfigStore(configStore)

    return { success: true, profile: { id: newProfile.id, name: newProfile.name } }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// 重命名方案
ipcMain.handle('rename-profile', (event, payload) => {
  try {
    const profileId = payload?.id
    const nextName = String(payload?.name || '').trim()
    if (!profileId || !nextName) {
      return { success: false, error: '参数不完整' }
    }

    const configStore = readConfigStore()
    const targetProfile = configStore.profiles.find((item) => item.id === profileId)
    if (!targetProfile) {
      return { success: false, error: '未找到目标方案' }
    }

    targetProfile.name = nextName
    saveConfigStore(configStore)
    return { success: true }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// 删除方案
ipcMain.handle('delete-profile', (event, profileId) => {
  try {
    const configStore = readConfigStore()
    if (configStore.profiles.length <= 1) {
      return { success: false, error: '至少保留一个方案' }
    }

    const deleteIndex = configStore.profiles.findIndex((item) => item.id === profileId)
    if (deleteIndex < 0) {
      return { success: false, error: '未找到目标方案' }
    }

    const deletedProfile = configStore.profiles[deleteIndex]
    configStore.profiles.splice(deleteIndex, 1)

    if (configStore.activeProfileId === deletedProfile.id) {
      configStore.activeProfileId = configStore.profiles[0].id
    }

    saveConfigStore(configStore)
    return { success: true, activeProfileId: configStore.activeProfileId }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

// 导出当前激活方案配置（db + categories + steps）
ipcMain.handle('export-full-config', async () => {
  try {
    const config = getNavigationConfig()
    const saveResult = await dialog.showSaveDialog(mainWindow, {
      title: '导出配置',
      defaultPath: 'sql-flow-config.json',
      filters: [{ name: 'JSON 文件', extensions: ['json'] }]
    })

    if (saveResult.canceled || !saveResult.filePath) {
      return { success: false, cancelled: true }
    }

    writeFileSync(saveResult.filePath, JSON.stringify(config, null, 4), 'utf-8')
    return { success: true, filePath: saveResult.filePath }
  } catch (error) {
    console.error('导出配置失败:', error)
    return { success: false, error: error.message }
  }
})

// 导入完整配置（先返回预览，前端确认后再落盘）
ipcMain.handle('import-full-config', async () => {
  try {
    const openResult = await dialog.showOpenDialog(mainWindow, {
      title: '导入配置',
      properties: ['openFile'],
      filters: [{ name: 'JSON 文件', extensions: ['json'] }]
    })

    if (openResult.canceled || !openResult.filePaths?.length) {
      return { success: false, cancelled: true }
    }

    const importFilePath = openResult.filePaths[0]
    const content = readFileSync(importFilePath, 'utf-8')
    const importedConfig = JSON.parse(content)

    if (!importedConfig || typeof importedConfig !== 'object' || !Array.isArray(importedConfig.categories)) {
      return { success: false, error: '配置格式不正确，缺少 categories 数组' }
    }

    const categoryCount = importedConfig.categories.length
    let eventCount = 0
    let stepCount = 0
    let paramCount = 0

    for (const category of importedConfig.categories) {
      const children = Array.isArray(category.children) ? category.children : []
      eventCount += children.length
      for (const event of children) {
        const steps = Array.isArray(event.steps) ? event.steps : []
        stepCount += steps.length
        const params = Array.isArray(event.params) ? event.params : []
        paramCount += params.length
      }
    }

    return {
      success: true,
      filePath: importFilePath,
      summary: {
        categoryCount,
        eventCount,
        stepCount,
        paramCount,
        hasDbConfig: !!importedConfig.db
      },
      config: importedConfig
    }
  } catch (error) {
    console.error('导入配置失败:', error)
    return { success: false, error: error.message }
  }
})

// 获取配置文件路径
ipcMain.handle('get-config-path', () => {
  return getConfigPath()
})

// 获取当前激活方案数据库配置
ipcMain.handle('get-db-config', () => {
  const dbConfig = getDbConfig()
  return dbConfig || createDefaultDbConfig()
})

// 保存当前激活方案数据库配置
ipcMain.handle('save-db-config', (event, dbConfig) => {
  try {
    const configStore = readConfigStore()
    const activeProfile = getActiveProfile(configStore)
    if (!activeProfile) {
      return { success: false, error: '未找到激活方案' }
    }

    activeProfile.db = dbConfig || createDefaultDbConfig()
    saveConfigStore(configStore)
    return { success: true }
  } catch (error) {
    console.error('保存数据库配置失败:', error)
    return { success: false, error: error.message }
  }
})

// 处理输入请求 - 显示输入对话框
ipcMain.handle('show-input-dialog', async (event, { title, defaultValue }) => {
  // 由于 Electron dialog 无法直接获取输入文本，使用 messageBox 模拟
  // 返回结果让渲染进程处理
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    title: title,
    message: title + '\n\n(注意: 由于 Electron 限制，请直接在界面操作)',
    buttons: ['确定'],
    defaultId: 0
  })
  return { success: true, confirmed: result.response === 0 }
})

// 处理确认请求 - 显示确认对话框
ipcMain.handle('show-confirm-dialog', async (event, { message }) => {
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    title: '确认',
    message: message,
    buttons: ['确定', '取消'],
    defaultId: 1,
    cancelId: 1
  })
  mainWindow?.focus()
  return result.response === 0
})

// 当前激活方案数据库连接配置
function getDbConfig() {
  const configStore = readConfigStore()
  const activeProfile = getActiveProfile(configStore)
  return activeProfile?.db || null
}

function toSerializable(data) {
  return JSON.parse(JSON.stringify(data, (key, value) => {
    if (typeof value === 'bigint') return value.toString()
    if (Buffer.isBuffer(value)) return value.toString('utf-8')
    return value
  }))
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeParamValue(value) {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

// 执行SQL流程
ipcMain.handle('execute-flow', async (event, { eventId, params }) => {
  const dbConfig = getDbConfig()
  
  if (!dbConfig) {
    return { success: false, error: '未配置数据库连接信息，请在配置文件中设置 db 配置' }
  }
  
  // 读取流程配置
  const navConfig = getNavigationConfig()
  let targetEvent = null
  
  // 查找对应的事件
  for (const cat of navConfig.categories || []) {
    const event = cat.children?.find(c => c.id === eventId)
    if (event) {
      targetEvent = event
      break
    }
  }
  
  if (!targetEvent) {
    return { success: false, error: '未找到对应的流程配置' }
  }
  
  let connection = null
  const stepResults = []
  const outputFields = {} // 存储上一步的输出字段
  
  try {
    // 创建数据库连接
    connection = await mysql.createConnection({
      host: dbConfig.host,
      port: dbConfig.port || 3306,
      user: dbConfig.user,
      password: dbConfig.password,
      database: dbConfig.database,
      charset: dbConfig.charset || 'utf8mb4'
    })
    
    // 逐个执行步骤
    for (const step of targetEvent.steps || []) {
      // 替换SQL中的参数
      let sql = step.sql || ''
      
      // 替换用户输入的参数（兼容中英文花括号）
      for (const [key, value] of Object.entries(params || {})) {
        const safeKey = escapeRegExp(key)
        const normalizedValue = normalizeParamValue(value)
        sql = sql.replace(new RegExp(`\\{${safeKey}\\}|｛${safeKey}｝`, 'g'), normalizedValue)
      }
      
      // 替换上一步的输出字段
      for (const [key, value] of Object.entries(outputFields)) {
        sql = sql.replace(new RegExp(`\\{${key}\\}`, 'g'), value)
      }
      
      // 执行SQL
      const [rows, fields] = await connection.execute(sql)
      
      // 处理结果，确保可通过 IPC 结构化克隆
      let resultData = rows
      if (Array.isArray(rows) && rows.length > 0 && Array.isArray(step.result_def) && step.result_def.length > 0) {
        resultData = rows.map(row => {
          const extracted = {}
          for (const field of step.result_def) {
            if (typeof field === 'string') {
              extracted[field] = row[field]
            } else if (field && typeof field === 'object' && field.code) {
              extracted[field.code] = row[field.code]
            }
          }
          return extracted
        })
      }
      resultData = toSerializable(resultData ?? [])
      
      // 根据 result_map 决定下一步
      const stepResult = {
        step: step.step,
        desc: step.desc,
        sql: sql,
        result: resultData,
        output_field: step.output_field
      }
      
      // 如果有 output_field，保存结果
      if (step.output_field && resultData && resultData.length > 0) {
        outputFields[step.output_field] = toSerializable(resultData[0])
      }
      
      stepResults.push(stepResult)
      
      // 检查 result_map 决定是否继续
      if (step.result_map) {
        let shouldContinue = true
        let nextStep = null
        
        // 根据结果决定分支
        if (resultData && resultData.length > 0) {
          // 检查 result_map 中的条件
          for (const [key, value] of Object.entries(step.result_map)) {
            if (key === '没有' && resultData.length === 0) {
              // 没有结果，跳过
              shouldContinue = false
            } else if (key !== '没有' && resultData.length > 0) {
              // 有结果，使用对应分支
              if (value.next === 'conclusion') {
                // 到达结论
                return { success: true, conclusion: value.conclusion || key, stepResults: toSerializable(stepResults) }
              } else {
                // 跳转到某步骤
                nextStep = value.next
              }
              break
            }
          }
        }
        
        // 如果有 nextStep，跳转到该步骤
        if (nextStep !== null) {
          const targetIndex = targetEvent.steps.findIndex(s => s.step === nextStep)
          if (targetIndex >= 0) {
            // 跳转到目标步骤（需要继续循环）
          }
        }
        
        if (!shouldContinue) break
      }
    }
    
    return { success: true, stepResults: toSerializable(stepResults) }
  } catch (error) {
    return { success: false, error: error.message, stepResults: toSerializable(stepResults) }
  } finally {
    if (connection) {
      await connection.end()
    }
  }
})

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
