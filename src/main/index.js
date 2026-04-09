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

function getParamHistoryPath() {
  const dataDir = join(app.getPath('userData'), 'data')
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true })
  }
  return join(dataDir, 'param-history.json')
}

function readParamHistory() {
  try {
    const filePath = getParamHistoryPath()
    if (existsSync(filePath)) {
      const content = readFileSync(filePath, 'utf-8')
      return JSON.parse(content)
    }
  } catch (e) {
    console.error('读取参数历史失败:', e)
  }
  return { paramHistories: {} }
}

function writeParamHistory(history) {
  try {
    const filePath = getParamHistoryPath()
    writeFileSync(filePath, JSON.stringify(history, null, 2), 'utf-8')
  } catch (e) {
    console.error('保存参数历史失败:', e)
  }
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

// 获取参数历史
ipcMain.handle('get-param-history', () => {
  return readParamHistory()
})

// 添加参数历史
ipcMain.handle('add-param-history', (event, { paramName, value }) => {
  const history = readParamHistory()
  if (!history.paramHistories) {
    history.paramHistories = {}
  }
  if (!history.paramHistories[paramName]) {
    history.paramHistories[paramName] = []
  }
  const values = history.paramHistories[paramName]
  const index = values.indexOf(value)
  if (index !== -1) {
    values.splice(index, 1)
  }
  values.unshift(value)
  if (values.length > 10) {
    values.pop()
  }
  writeParamHistory(history)
  return history
})

// 清除所有参数历史
ipcMain.handle('clear-param-history', () => {
  const history = { paramHistories: {} }
  writeParamHistory(history)
  return history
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
ipcMain.handle('show-input-dialog', async (event, { title, defaultValue: _defaultValue }) => {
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

// 获取数据库表列表
ipcMain.handle('get-table-list', async () => {
  const dbConfig = getDbConfig()
  if (!dbConfig) {
    return { success: false, error: '未配置数据库连接' }
  }
  
  let connection = null
  try {
    connection = await mysql.createConnection({
      host: dbConfig.host,
      port: dbConfig.port || 3306,
      user: dbConfig.user,
      password: dbConfig.password,
      database: dbConfig.database,
      charset: dbConfig.charset || 'utf8mb4'
    })
    
    const [rows] = await connection.execute(
      "SELECT TABLE_NAME, TABLE_COMMENT FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME"
    )
    
    return { success: true, tables: toSerializable(rows) }
  } catch (error) {
    return { success: false, error: error.message }
  } finally {
    if (connection) await connection.end()
  }
})

// 获取表的字段列表
ipcMain.handle('get-table-columns', async (event, { tableName }) => {
  const dbConfig = getDbConfig()
  if (!dbConfig) {
    return { success: false, error: '未配置数据库连接' }
  }
  
  let connection = null
  try {
    connection = await mysql.createConnection({
      host: dbConfig.host,
      port: dbConfig.port || 3306,
      user: dbConfig.user,
      password: dbConfig.password,
      database: dbConfig.database,
      charset: dbConfig.charset || 'utf8mb4'
    })
    
    const [rows] = await connection.execute(
      "SELECT COLUMN_NAME, DATA_TYPE, COLUMN_COMMENT, COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
      [tableName]
    )
    
    return { success: true, columns: toSerializable(rows) }
  } catch (error) {
    return { success: false, error: error.message }
  } finally {
    if (connection) await connection.end()
  }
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

// 执行日志辅助函数
function createLog(type, message, data = null) {
  return {
    type, // 'info' | 'success' | 'error' | 'warning'
    message,
    data,
    timestamp: new Date().toISOString()
  }
}

// 执行SQL流程的内部逻辑
async function executeFlowInternal(eventId, params, context) {
  const executionLog = []
  
  const dbConfig = getDbConfig()
  
  if (!dbConfig) {
    executionLog.push(createLog('error', '未配置数据库连接信息，请在配置文件中设置 db 配置'))
    return { success: false, error: '未配置数据库连接信息，请在配置文件中设置 db 配置', executionLog }
  }
  
  executionLog.push(createLog('info', '开始执行流程'))
  
  const navConfig = getNavigationConfig()
  let targetEvent = null
  
  for (const cat of navConfig.categories || []) {
    const evt = cat.children?.find(c => c.id === eventId)
    if (evt) {
      targetEvent = evt
      break
    }
  }
  
  if (!targetEvent) {
    executionLog.push(createLog('error', '未找到对应的流程配置'))
    return { success: false, error: '未找到对应的流程配置', executionLog }
  }
  
  let connection = null
  const stepResults = context?.completedSteps ? [...context.completedSteps] : []
  const outputFields = context?.outputFields || {}
  
  try {
    connection = await mysql.createConnection({
      host: dbConfig.host,
      port: dbConfig.port || 3306,
      user: dbConfig.user,
      password: dbConfig.password,
      database: dbConfig.database,
      charset: dbConfig.charset || 'utf8mb4'
    })
    
    executionLog.push(createLog('info', '数据库连接成功'))
    
    const steps = targetEvent.steps || []
    const startIndex = context?.nextStepIndex || 0
    
    for (let i = startIndex; i < steps.length; i++) {
      const step = steps[i]
      
      executionLog.push(createLog('info', `开始执行步骤${step.step}: ${step.desc || ''}`))
      
      let sql = step.sql || ''
      
      // 替换用户输入的参数
      for (const [key, value] of Object.entries(params || {})) {
        const safeKey = escapeRegExp(key)
        const normalizedValue = normalizeParamValue(value)
        sql = sql.replace(new RegExp(`\\{${safeKey}\\}|｛${safeKey}｝`, 'g'), normalizedValue)
      }
      executionLog.push(createLog('info', `替换用户参数后: ${sql}`))
      
      // 替换前置步骤的输出字段
      for (const [key, value] of Object.entries(outputFields)) {
        sql = sql.replace(new RegExp(`\\{${key}\\}`, 'g'), value)
      }
      
      // 检查是否需要从前置步骤选择参数
      const stepParams = step.stepParams || []
      const paramsNeedSelection = stepParams.filter((p) => {
        if (p.source !== 'step') return false
        const existedValue = params?.[p.name]
        return normalizeParamValue(existedValue) === ''
      })
      
      if (paramsNeedSelection.length > 0) {
        executionLog.push(createLog('warning', `步骤${step.step}需要用户选择参数`))
        for (const param of paramsNeedSelection) {
          const sourceStepResult = stepResults.find(r => r.step === param.sourceStep)
          
          if (!sourceStepResult || !sourceStepResult.result || sourceStepResult.result.length === 0) {
            executionLog.push(createLog('error', `步骤${param.sourceStep}的结果为空，无法提供选择`))
            return { success: false, error: `步骤${param.sourceStep}的结果为空，无法提供选择`, executionLog }
          }
          
          // 获取源步骤的 output_field
          const sourceStepConfig = targetEvent.steps.find(s => s.step === param.sourceStep)
          const sourceOutputField = sourceStepConfig?.output_field || ''
          
          // 返回需要选择的参数信息
          return {
            success: true,
            needsSelection: true,
            selectionInfo: {
              step: step.step,
              stepIndex: i,
              paramName: param.name,
              sourceStep: param.sourceStep,
              sourceField: param.sourceField || param.name,
              outputField: sourceOutputField,
              results: toSerializable(sourceStepResult.result)
            },
            completedSteps: toSerializable(stepResults),
            outputFields: toSerializable(outputFields),
            executionLog
          }
        }
      }
      
      // 执行SQL
      executionLog.push(createLog('info', `执行SQL: ${sql}`))
      const [rows, fields] = await connection.execute(sql)
      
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
      
      executionLog.push(createLog('success', `返回 ${resultData.length} 行数据`))
      
      const stepResult = {
        step: step.step,
        desc: step.desc,
        sql: sql,
        result: resultData,
        output_field: step.output_field
      }
      
      if (step.output_field && resultData && resultData.length > 0) {
        outputFields[step.output_field] = toSerializable(resultData[0])
        executionLog.push(createLog('info', `保存变量 ${step.output_field} = ${JSON.stringify(resultData[0])}`))
      }
      
      stepResults.push(stepResult)
      
      // 检查 result_map
      if (step.result_map) {
        let shouldContinue = true
        let nextStep = null
        
        if (resultData && resultData.length > 0) {
          for (const [key, value] of Object.entries(step.result_map)) {
            if (key === '没有' && resultData.length === 0) {
              shouldContinue = false
              executionLog.push(createLog('warning', `结果为空，跳过后续步骤`))
            } else if (key !== '没有' && resultData.length > 0) {
              if (value.next === 'conclusion') {
                executionLog.push(createLog('success', `流程结束: ${value.conclusion || key}`))
                return { success: true, conclusion: value.conclusion || key, stepResults: toSerializable(stepResults), executionLog }
              } else {
                nextStep = value.next
                executionLog.push(createLog('info', `跳转到步骤 ${nextStep}`))
              }
              break
            }
          }
        }
        
        if (nextStep !== null) {
          const targetIndex = steps.findIndex(s => s.step === nextStep)
          if (targetIndex >= 0) {
            i = targetIndex - 1
          }
        }
        
        if (!shouldContinue) break
      }
    }
    
    executionLog.push(createLog('success', '流程执行完成'))
    
    return { 
      success: true, 
      stepResults: toSerializable(stepResults),
      availableVars: {
        params: params || {},
        steps: toSerializable(outputFields)
      },
      executionLog
    }
  } catch (error) {
    executionLog.push(createLog('error', `执行失败: ${error.message}`))
    return { success: false, error: error.message, stepResults: toSerializable(stepResults), executionLog }
  } finally {
    if (connection) {
      await connection.end()
    }
  }
}

// 执行SQL流程
ipcMain.handle('execute-flow', async (event, { eventId, params }) => {
  return executeFlowInternal(eventId, params, null)
})

// continue-flow: 用户选择后的继续执行
ipcMain.handle('continue-flow', async (event, { eventId, params, selections }) => {
  const { selectedRow, completedSteps, outputFields, nextStepIndex, paramName, sourceField, selectedIndex } = selections
  
  // 构建用户选择的值，确保可以被序列化
  const userSelections = { ...params }
  if (selectedRow !== undefined && sourceField) {
    const rawValue = selectedRow[sourceField]
    // 处理无法直接克隆的值
    userSelections[paramName] = toSerializable(rawValue)
  }
  
  // 继续执行
  const result = await executeFlowInternal(eventId, userSelections, {
    completedSteps,
    outputFields,
    nextStepIndex
  })
  
  // 如果是新流程，则添加继续执行的日志前缀
  if (result.executionLog && result.executionLog.length > 0) {
    result.executionLog.unshift(createLog('info', `用户选择了第 ${selectedIndex + 1} 行，继续执行...`))
  }
  
  return result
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
