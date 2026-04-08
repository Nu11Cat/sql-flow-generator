<script setup>
import { ref, onMounted, nextTick } from 'vue'
import NavPanel from './components/NavPanel.vue'
import ContentPanel from './components/ContentPanel.vue'
import DbConfigPanel from './components/DbConfigPanel.vue'

// 模式：use 或 config
const appMode = ref('use')

// 导航配置数据
const categories = ref([])
const selectedEvent = ref(null)

// 方案管理
const profileList = ref([])
const activeProfileId = ref('')

// 数据库配置对话框
const showDbConfig = ref(false)

// 配置文件路径
const configPath = ref('')
const showConfigPath = ref(false)

// 输入框对话框状态
const showInputDialog = ref(false)
const inputDialogTitle = ref('')
const inputDialogValue = ref('')
const inputDialogCallback = ref(null)
const inputDialogRef = ref(null)

// 确认对话框状态
const showConfirmDialog = ref(false)
const confirmDialogMessage = ref('')
const confirmDialogResolver = ref(null)

// 多步输入的临时存储
const inputStepData = ref({})

// 加载配置
async function loadConfig() {
  try {
    const config = await window.api.getNavigationConfig()
    categories.value = config.categories || []
  } catch (error) {
    console.error('加载配置失败:', error)
  }
}

async function loadProfileList() {
  try {
    const result = await window.api.getProfileList()
    profileList.value = result?.profiles || []
    activeProfileId.value = result?.activeProfileId || profileList.value[0]?.id || ''
  } catch (error) {
    console.error('加载方案列表失败:', error)
  }
}

function getActiveProfileName() {
  const target = profileList.value.find(item => item.id === activeProfileId.value)
  return target?.name || '未命名方案'
}

async function handleSwitchProfile(profileId) {
  if (!profileId || profileId === activeProfileId.value) return

  const result = await window.api.switchProfile(profileId)
  if (!result?.success) {
    window.alert(`切换方案失败：${result?.error || '未知错误'}`)
    return
  }

  activeProfileId.value = profileId
  selectedEvent.value = null
  await loadConfig()
}

function handleCreateProfile() {
  openInputDialog('新方案名称', '', async (name) => {
    if (!name) return
    const result = await window.api.createProfile(name)
    if (!result?.success) {
      window.alert(`新建方案失败：${result?.error || '未知错误'}`)
      return
    }

    await loadProfileList()
    selectedEvent.value = null
    await loadConfig()
  })
}

function handleRenameProfile() {
  if (!activeProfileId.value) return

  openInputDialog('重命名方案', getActiveProfileName(), async (name) => {
    if (!name) return
    const result = await window.api.renameProfile({ id: activeProfileId.value, name })
    if (!result?.success) {
      window.alert(`重命名失败：${result?.error || '未知错误'}`)
      return
    }

    await loadProfileList()
  })
}

async function handleDeleteProfile() {
  if (!activeProfileId.value) return

  const confirmed = await openConfirmDialog(`确认删除方案「${getActiveProfileName()}」？`)
  if (!confirmed) return

  const result = await window.api.deleteProfile(activeProfileId.value)
  if (!result?.success) {
    window.alert(`删除方案失败：${result?.error || '未知错误'}`)
    return
  }

  await loadProfileList()
  selectedEvent.value = null
  await loadConfig()
}

// 显示输入对话框
function openInputDialog(title, defaultValue, callback) {
  inputDialogTitle.value = title
  inputDialogValue.value = defaultValue || ''
  inputDialogCallback.value = callback
  showInputDialog.value = true

  nextTick(() => {
    inputDialogRef.value?.focus()
    inputDialogRef.value?.select?.()
  })
}

// 确认输入对话框
function confirmInputDialog() {
  if (inputDialogCallback.value) {
    inputDialogCallback.value(inputDialogValue.value.trim())
  }
  closeInputDialog()
}

// 关闭输入对话框
function closeInputDialog() {
  showInputDialog.value = false
  inputDialogTitle.value = ''
  inputDialogValue.value = ''
  inputDialogCallback.value = null
}

function openConfirmDialog(message) {
  confirmDialogMessage.value = message || '确认执行此操作？'
  showConfirmDialog.value = true
  return new Promise((resolve) => {
    confirmDialogResolver.value = resolve
  })
}

function confirmDialogOk() {
  if (confirmDialogResolver.value) {
    confirmDialogResolver.value(true)
  }
  showConfirmDialog.value = false
  confirmDialogMessage.value = ''
  confirmDialogResolver.value = null
}

function closeConfirmDialog() {
  if (confirmDialogResolver.value) {
    confirmDialogResolver.value(false)
  }
  showConfirmDialog.value = false
  confirmDialogMessage.value = ''
  confirmDialogResolver.value = null
}

// 保存配置
async function saveConfig() {
  try {
    const result = await window.api.saveNavigationConfig({
      categories: JSON.parse(JSON.stringify(categories.value || []))
    })
    if (!result?.success) {
      console.error('保存配置失败:', result?.error || '未知错误')
      return false
    }
    return true
  } catch (error) {
    console.error('保存配置失败:', error)
    return false
  }
}

async function handleExportConfig() {
  const result = await window.api.exportFullConfig()
  if (result?.success) {
    window.alert(`导出成功：${result.filePath}`)
    return
  }
  if (!result?.cancelled) {
    window.alert(`导出失败：${result?.error || '未知错误'}`)
  }
}

async function handleImportConfig() {
  const result = await window.api.importFullConfig()
  if (!result?.success) {
    if (!result?.cancelled) {
      window.alert(`导入失败：${result?.error || '未知错误'}`)
    }
    return
  }

  const summary = result.summary || {}
  const message = `将导入文件：${result.filePath}\n\n分类：${summary.categoryCount || 0}\n事件：${summary.eventCount || 0}\n步骤：${summary.stepCount || 0}\n参数：${summary.paramCount || 0}\n数据库配置：${summary.hasDbConfig ? '有' : '无'}\n\n确认覆盖当前配置？`
  const confirmed = await openConfirmDialog(message)
  if (!confirmed) return

  const saveResult = await window.api.saveNavigationConfig(result.config)
  if (!saveResult?.success) {
    window.alert(`导入失败：${saveResult?.error || '保存时发生未知错误'}`)
    return
  }

  await loadConfig()
  selectedEvent.value = null
  window.alert('导入成功，已刷新当前配置')
}

// 切换模式
function toggleMode() {
  if (appMode.value === 'use') {
    appMode.value = 'config'
  } else {
    appMode.value = 'use'
    selectedEvent.value = null
  }
}

// 选择事件
function handleSelectEvent(data) {
  selectedEvent.value = data
  console.log('选择事件:', data)
}

// 新增分类
function handleAddCategory(name) {
  const newId = `cat_${Date.now()}_${name}`
  categories.value.push({
    id: newId,
    name: name,
    expanded: false,
    children: []
  })
  saveConfig()
}

// 删除分类
function handleDeleteCategory(catId) {
  categories.value = categories.value.filter(c => c.id !== catId)
  if (selectedEvent.value?.catId === catId) {
    selectedEvent.value = null
  }
  saveConfig()
}

// 更新分类
function handleUpdateCategory(catId, name) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    cat.name = name
    saveConfig()
  }
}

// 新增事件
function handleAddEvent(catId, eventName) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const newId = `${catId}_child_${Date.now()}_${eventName}`
    cat.children.push({
      id: newId,
      name: eventName,
      params: [],
      steps: []
    })
    cat.expanded = true
    saveConfig()
  }
}

// 删除事件
function handleDeleteEvent(catId, eventId) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    cat.children = cat.children.filter(e => e.id !== eventId)
    if (selectedEvent.value?.event?.id === eventId) {
      selectedEvent.value = null
    }
    saveConfig()
  }
}

// 更新事件
function handleUpdateEvent(catId, eventId, name) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const event = cat.children.find(e => e.id === eventId)
    if (event) {
      event.name = name
      saveConfig()
    }
  }
}

// 更新事件数据（参数和步骤）
function handleUpdateEventData(updatedEvent) {
  // 找到当前选中的事件并更新
  if (selectedEvent.value && selectedEvent.value.event) {
    const catId = selectedEvent.value.catId
    const eventId = selectedEvent.value.event.id
    
    const cat = categories.value.find(c => c.id === catId)
    if (cat) {
      const event = cat.children.find(e => e.id === eventId)
      if (event) {
        // 更新事件的 params 和 steps
        event.params = updatedEvent.params
        event.steps = updatedEvent.steps
        saveConfig()
        
        // 更新选中状态
        selectedEvent.value = {
          catId: catId,
          event: { ...event }
        }
      }
    }
  }
}

// 处理输入请求（新增/编辑时弹出输入框）
function handleRequestInput(data) {
  const { type, currentValue, paramName, paramRequired, stepData } = data

  const catId = data?.catId ?? selectedEvent.value?.catId
  const eventId = data?.eventId ?? selectedEvent.value?.event?.id

  let title = ''
  let defaultValue = currentValue || ''
  
  if (type === 'add-category') {
    title = '新增分类'
    openInputDialog(title, defaultValue, (name) => handleAddCategory(name))
  } else if (type === 'edit-category') {
    title = '编辑分类'
    openInputDialog(title, defaultValue, (name) => handleUpdateCategory(catId, name))
  } else if (type === 'add-event') {
    title = '新增事件'
    openInputDialog(title, defaultValue, (name) => handleAddEvent(catId, name))
  } else if (type === 'edit-event') {
    title = '编辑事件'
    openInputDialog(title, defaultValue, (name) => handleUpdateEvent(catId, eventId, name))
  } else if (type === 'add-param') {
    // 添加参数需要两个输入，先名称后描述
    inputStepData.value = { type: 'add-param', catId, eventId }
    openInputDialog('参数名称', '', (name) => {
      if (name) {
        inputStepData.value.name = name
        openInputDialog('参数描述', '', (desc) => {
          if (desc) {
            addParamToEvent(inputStepData.value.catId, inputStepData.value.eventId, inputStepData.value.name, desc)
            inputStepData.value = {}
          }
        })
      }
    })
  } else if (type === 'edit-param') {
    openInputDialog('参数描述', currentValue, (desc) => {
      if (desc) {
        editParamInEvent(catId, eventId, paramName, desc, paramRequired !== false)
      }
    })
  } else if (type === 'add-step') {
    // 添加步骤需要两个输入，先描述后SQL
    inputStepData.value = { type: 'add-step', catId, eventId }
    openInputDialog('步骤描述', '新步骤', (desc) => {
      if (desc) {
        inputStepData.value.desc = desc
        openInputDialog('SQL语句', 'SELECT * FROM table_name', (sql) => {
          if (sql) {
            addStepToEvent(inputStepData.value.catId, inputStepData.value.eventId, inputStepData.value.desc, sql)
            inputStepData.value = {}
          }
        })
      }
    })
  } else if (type === 'edit-step') {
    // 编辑步骤需要两个输入
    inputStepData.value = { type: 'edit-step', catId, eventId, stepNum: stepData.step }
    openInputDialog('步骤描述', stepData?.desc || '', (desc) => {
      if (desc) {
        inputStepData.value.desc = desc
        openInputDialog('SQL语句', stepData?.sql || '', (sql) => {
          if (sql) {
            editStepInEvent(inputStepData.value.catId, inputStepData.value.eventId, inputStepData.value.stepNum, inputStepData.value.desc, sql)
            inputStepData.value = {}
          }
        })
      }
    })
  }
}

// 处理确认请求
async function handleRequestConfirm(data) {
  const { type, message, paramName, stepNum } = data

  const catId = data?.catId ?? selectedEvent.value?.catId
  const eventId = data?.eventId ?? selectedEvent.value?.event?.id

  const confirmed = await openConfirmDialog(message)
  if (confirmed) {
    if (type === 'delete-category') {
      handleDeleteCategory(catId)
    } else if (type === 'delete-event') {
      handleDeleteEvent(catId, eventId)
    } else if (type === 'delete-param') {
      deleteParamFromEvent(catId, eventId, paramName)
    } else if (type === 'delete-step') {
      deleteStepFromEvent(catId, eventId, stepNum)
    }
  }
}

// 添加参数到事件
function addParamToEvent(catId, eventId, name, desc) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const event = cat.children.find(e => e.id === eventId)
    if (event) {
      if (!event.params) event.params = []
      event.params.push({ name, desc, required: true })
      saveConfig()
      // 更新选中状态
      selectedEvent.value = { catId, event: { ...event } }
    }
  }
}

// 编辑参数
function editParamInEvent(catId, eventId, paramName, desc, required) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const event = cat.children.find(e => e.id === eventId)
    if (event && event.params) {
      event.params = event.params.map(p => 
        p.name === paramName ? { ...p, desc, required } : p
      )
      saveConfig()
      selectedEvent.value = { catId, event: { ...event } }
    }
  }
}

// 删除参数
function deleteParamFromEvent(catId, eventId, paramName) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const event = cat.children.find(e => e.id === eventId)
    if (event && event.params) {
      event.params = event.params.filter(p => p.name !== paramName)
      saveConfig()
      selectedEvent.value = { catId, event: { ...event } }
    }
  }
}

// 添加步骤
function addStepToEvent(catId, eventId, desc, sql) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const event = cat.children.find(e => e.id === eventId)
    if (event) {
      if (!event.steps) event.steps = []
      event.steps.push({
        step: event.steps.length + 1,
        type: 'query',
        desc,
        sql,
        result_def: [],
        result_map: {},
        output_field: ''
      })
      saveConfig()
      selectedEvent.value = { catId, event: { ...event } }
    }
  }
}

// 编辑步骤
function editStepInEvent(catId, eventId, stepNum, desc, sql) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const event = cat.children.find(e => e.id === eventId)
    if (event && event.steps) {
      event.steps = event.steps.map(s => 
        s.step === stepNum ? { ...s, desc, sql } : s
      )
      saveConfig()
      selectedEvent.value = { catId, event: { ...event } }
    }
  }
}

// 删除步骤
function deleteStepFromEvent(catId, eventId, stepNum) {
  const cat = categories.value.find(c => c.id === catId)
  if (cat) {
    const event = cat.children.find(e => e.id === eventId)
    if (event && event.steps) {
      let steps = event.steps.filter(s => s.step !== stepNum)
      // 重新编号
      steps = steps.map((s, i) => ({ ...s, step: i + 1 }))
      event.steps = steps
      saveConfig()
      selectedEvent.value = { catId, event: { ...event } }
    }
  }
}

async function loadConfigPath() {
  try {
    configPath.value = await window.api.getConfigPath()
  } catch (err) {
    console.error('加载配置路径失败:', err)
  }
}

function toggleConfigPath() {
  showConfigPath.value = !showConfigPath.value
}

onMounted(async () => {
  await loadProfileList()
  await loadConfig()
  await loadConfigPath()
})
</script>

<template>
  <div class="app-container">
    <!-- 数据库配置对话框 -->
    <DbConfigPanel 
      :visible="showDbConfig" 
      @close="showDbConfig = false" 
    />
    
    <!-- 输入对话框 -->
    <div v-if="showInputDialog" class="dialog-overlay" @click="closeInputDialog">
      <div class="dialog-content" @click.stop>
        <div class="dialog-header">{{ inputDialogTitle }}</div>
        <div class="dialog-body">
          <input 
            ref="inputDialogRef"
            v-model="inputDialogValue" 
            type="text" 
            class="dialog-input"
            @keyup.enter="confirmInputDialog"
            autofocus
          />
        </div>
        <div class="dialog-footer">
          <button class="dialog-btn confirm" @click="confirmInputDialog">确定</button>
          <button class="dialog-btn cancel" @click="closeInputDialog">取消</button>
        </div>
      </div>
    </div>

    <!-- 确认对话框 -->
    <div v-if="showConfirmDialog" class="dialog-overlay" @click="closeConfirmDialog">
      <div class="dialog-content" @click.stop>
        <div class="dialog-header">确认</div>
        <div class="dialog-body">
          <div class="confirm-message">{{ confirmDialogMessage }}</div>
        </div>
        <div class="dialog-footer">
          <button class="dialog-btn confirm" @click="confirmDialogOk">确定</button>
          <button class="dialog-btn cancel" @click="closeConfirmDialog">取消</button>
        </div>
      </div>
    </div>
    
    <div class="header">
      <div class="header-left">
        <span class="title">SQL Flow Generator</span>
      </div>
      <div class="header-right">
        <template v-if="appMode === 'config'">
          <select
            class="profile-select"
            :value="activeProfileId"
            @change="handleSwitchProfile($event.target.value)"
          >
            <option v-for="profile in profileList" :key="profile.id" :value="profile.id">
              {{ profile.name }}
            </option>
          </select>
          <button class="profile-btn" @click="handleCreateProfile">新建方案</button>
          <button class="profile-btn" @click="handleRenameProfile">重命名</button>
          <button class="profile-btn danger" @click="handleDeleteProfile">删除</button>
        </template>
        <button
          v-if="appMode === 'config'"
          class="import-export-btn"
          @click="handleImportConfig"
        >
          导入配置
        </button>
        <button
          v-if="appMode === 'config'"
          class="import-export-btn"
          @click="handleExportConfig"
        >
          导出配置
        </button>
        <div v-if="appMode === 'config'" class="db-config-wrapper">
          <button
            class="db-config-btn"
            @click="showDbConfig = true"
          >
            数据库配置
          </button>
          <button
            class="config-path-btn"
            title="查看配置文件路径"
            @click="toggleConfigPath"
          >
            ℹ
          </button>
          <div v-if="showConfigPath" class="config-path-tooltip">
            <div class="config-path-content">
              <div class="config-path-label">配置文件路径：</div>
              <div class="config-path-value">{{ configPath }}</div>
            </div>
          </div>
        </div>
        <button
          class="mode-btn"
          :class="{ config: appMode === 'config' }"
          @click="toggleMode"
        >
          {{ appMode === 'use' ? '⚙ 配置' : '◀ 返回' }}
        </button>
      </div>
    </div>
    <div class="main-content">
      <NavPanel
        :categories="categories"
        :selected-event="selectedEvent"
        :mode="appMode"
        @select-event="handleSelectEvent"
        @add-category="handleAddCategory"
        @delete-category="handleDeleteCategory"
        @update-category="handleUpdateCategory"
        @add-event="handleAddEvent"
        @delete-event="handleDeleteEvent"
        @update-event="handleUpdateEvent"
        @request-input="handleRequestInput"
        @request-confirm="handleRequestConfirm"
      />
      <ContentPanel 
        :event="selectedEvent" 
        :mode="appMode"
        :request-confirm="openConfirmDialog"
        @update-event="handleUpdateEventData"
      />
    </div>
  </div>
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body, #app {
  height: 100%;
  width: 100%;
  font-family: Arial, sans-serif;
  overflow: hidden;
  background: #fff;
  color: #333;
}

.app-container {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 20px;
  background: #1a1a2e;
  color: white;
}

.header-left {
  display: flex;
  align-items: center;
}

.title {
  font-size: 16px;
  font-weight: bold;
}

.header-right {
  display: flex;
  align-items: center;
}

.profile-select {
  height: 30px;
  min-width: 150px;
  border: none;
  border-radius: 4px;
  padding: 0 10px;
  margin-right: 8px;
  font-size: 12px;
}

.profile-btn {
  padding: 6px 10px;
  background: #3f475f;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  margin-right: 8px;
}

.profile-btn:hover {
  background: #4d5775;
}

.profile-btn.danger {
  background: #c0392b;
}

.profile-btn.danger:hover {
  background: #a93226;
}

.mode-btn {
  padding: 6px 15px;
  background: #444444;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}

.mode-btn:hover {
  background: #555555;
}

.mode-btn.config {
  background: #666666;
}

.import-export-btn {
  padding: 6px 15px;
  background: #2f6feb;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  margin-right: 10px;
}

.import-export-btn:hover {
  background: #255bc2;
}

.db-config-btn {
  padding: 6px 15px;
  background: #4caf50;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  margin-right: 10px;
}

.db-config-btn:hover {
  background: #45a049;
}

.db-config-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  margin-right: 10px;
}

.config-path-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  background: #4caf50;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  margin-left: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.config-path-btn:hover {
  background: #45a049;
}

.config-path-tooltip {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 8px;
  z-index: 1001;
}

.config-path-content {
  background: white;
  border-radius: 6px;
  padding: 12px 15px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2);
  max-width: 400px;
  word-break: break-all;
  font-size: 12px;
}

.config-path-label {
  color: #666;
  font-weight: bold;
  margin-bottom: 6px;
}

.config-path-value {
  color: #333;
}

.main-content {
  display: flex;
  flex: 1;
  overflow: hidden;
  min-width: 0;
}

/* 对话框样式 */
.dialog-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.dialog-content {
  background: white;
  border-radius: 8px;
  min-width: 300px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
}

.dialog-header {
  padding: 15px 20px;
  border-bottom: 1px solid #eee;
  font-weight: bold;
  font-size: 14px;
}

.dialog-body {
  padding: 20px;
}

.confirm-message {
  white-space: pre-line;
  line-height: 1.7;
}

.dialog-input {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 14px;
  outline: none;
}

.dialog-input:focus {
  border-color: #1a1a2e;
}

.dialog-footer {
  padding: 15px 20px;
  border-top: 1px solid #eee;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.dialog-btn {
  padding: 6px 16px;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}

.dialog-btn.confirm {
  background: #1a1a2e;
  color: white;
}

.dialog-btn.confirm:hover {
  background: #2a2a3e;
}

.dialog-btn.cancel {
  background: #f5f5f5;
  color: #666;
}

.dialog-btn.cancel:hover {
  background: #e5e5e5;
}
</style>
