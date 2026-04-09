<script setup>
import { ref, watch, computed, nextTick, onMounted, onUnmounted } from 'vue'
import SqlImportDialog from './SqlImportDialog.vue'
import { EditorView, basicSetup } from 'codemirror'
import { sql } from '@codemirror/lang-sql'
import { EditorState } from '@codemirror/state'
import { format as formatSql } from 'sql-formatter'


const emit = defineEmits(['update-event'])

const props = defineProps({
  event: {
    type: Object,
    default: null
  },
  mode: {
    type: String,
    default: 'use'
  },
  requestConfirm: {
    type: Function,
    default: null
  }
})


// 对话框状态
const showDialog = ref(false)
const dialogTitle = ref('')
const dialogType = ref('')
const dialogData = ref({})
const dialogFirstInputRef = ref(null)

// SQL 编辑器
const sqlEditorRef = ref(null)
let sqlEditorView = null


// 参数输入值
const paramValues = ref({})

// 步骤结果
const stepResults = ref([])

// 当前执行的步骤
const currentStep = ref(0)

// 流程执行状态
const isRunning = ref(false)

// 最终结论
const conclusion = ref('')

// 可用变量
const availableVars = ref({ params: {}, steps: {} })
const varsExpanded = ref(false)

// 行选择弹窗
const showRowSelection = ref(false)
const rowSelectionInfo = ref(null)
const selectedRowIndex = ref(0)
const pendingParams = ref({})
const pendingExecutionContext = ref({ completedSteps: [], outputFields: {} })
const logsBeforeSelection = ref([])

// SQL 导入弹窗
const showSqlImport = ref(false)

// 结果查看弹窗（支持多弹窗）
const resultDialogs = ref([])

// 参数历史
const paramHistory = ref({})
const focusedParamName = ref(null)

// 执行日志
const executionLog = ref([])
const logExpanded = ref(false)

// 监听事件变化，重置参数
watch(() => props.event, (newEvent) => {
  paramValues.value = {}
  stepResults.value = []
  conclusion.value = ''
  currentStep.value = 0
  availableVars.value = { params: {}, steps: {} }
  executionLog.value = []
  logsBeforeSelection.value = []
  if (newEvent && newEvent.event && newEvent.event.params) {
    newEvent.event.params.forEach(param => {
      paramValues.value[param.name] = ''
    })
  }
  loadParamHistory()
}, { deep: true })

watch(showDialog, (visible) => {
  if (visible) {
    nextTick(() => {
      dialogFirstInputRef.value?.focus()
      dialogFirstInputRef.value?.select?.()
      if (dialogType.value === 'add-step' || dialogType.value === 'edit-step') {
        nextTick(() => {
          initSqlEditor(sqlEditorRef.value)
        })
      }
    })
  } else {
    destroySqlEditor()
  }
})

watch(dialogType, (type) => {
  if ((type === 'add-step' || type === 'edit-step') && showDialog.value) {
    destroySqlEditor()
    nextTick(() => {
      initSqlEditor(sqlEditorRef.value)
    })
  }
})

// 全局点击关闭历史下拉
function handleGlobalClick() {
  focusedParamName.value = null
}

onMounted(() => {
  document.addEventListener('click', handleGlobalClick)
})

onUnmounted(() => {
  document.removeEventListener('click', handleGlobalClick)
})

// 弹窗打开时关闭历史下拉
watch([showDialog, showRowSelection, showSqlImport, resultDialogs], () => {
  focusedParamName.value = null
})

// 获取必填参数
const requiredParams = computed(() => {

  if (!props.event || !props.event.event) return []
  return props.event.event.params?.filter(p => p.required) || []
})

// 检查必填参数是否填写
const canExecute = computed(() => {
  return requiredParams.value.every(p => paramValues.value[p.name]?.trim())
})

// 获取步骤列表
const steps = computed(() => {
  if (!props.event || !props.event.event) return []
  return props.event.event.steps || []
})

// 替换 SQL 中的参数
function replaceParams(sql) {
  let result = sql
  for (const [key, value] of Object.entries(paramValues.value)) {
    if (value) {
      result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), value)
    }
  }
  return result
}

// 执行流程（真实SQL执行）
async function executeFlow() {
  if (!canExecute.value) {
    alert('请填写必填参数')
    return
  }
  
  if (!props.event || !props.event.event) {
    alert('请选择事件')
    return
  }
  
  isRunning.value = true
  stepResults.value = []
  conclusion.value = ''
  currentStep.value = 0
  executionLog.value = []
  logsBeforeSelection.value = []

  
  try {
    const plainParams = Object.fromEntries(
      Object.entries(JSON.parse(JSON.stringify(paramValues.value || {}))).map(([k, v]) => [k, String(v ?? '').trim()])
    )

    // 调用后端执行真实SQL
    const result = await window.api.executeFlow({
      eventId: props.event.event.id,
      params: plainParams
    })

    // 处理执行结果
    await handleExecuteResult(result, plainParams)
  } catch (error) {
    stepResults.value.push({
      step: currentStep.value || 1,
      desc: '执行失败',
      sql: '',
      result: error.message,
      status: 'error'
    })
  } finally {
    isRunning.value = false
  }
}

// 处理执行结果（包括需要选择的情况）
async function handleExecuteResult(result, params) {
  // 保存执行日志
  if (Array.isArray(result.executionLog)) {
    if (result.needsSelection) {
      // 第一次执行到“待选择”时，保留当前已产生的完整日志
      executionLog.value = [...result.executionLog]
      logsBeforeSelection.value = [...result.executionLog]
    } else {
      // 继续执行后，拼接“选择前日志 + 继续执行日志”
      const newLogs = result.executionLog
      if (newLogs.length > 0) {
        if (logsBeforeSelection.value.length > 0) {
          executionLog.value = [...logsBeforeSelection.value, ...newLogs]
          logsBeforeSelection.value = []
        } else {
          executionLog.value = [...newLogs]
        }
      }
    }
  }

  
  if (result.needsSelection) {
    // 需要用户选择一行
    pendingParams.value = params
    rowSelectionInfo.value = result.selectionInfo
    pendingExecutionContext.value = {
      completedSteps: result.completedSteps || [],
      outputFields: result.outputFields || {}
    }
    selectedRowIndex.value = 0
    showRowSelection.value = true
    isRunning.value = false
    return
  }
  
  if (result.success) {
    // 显示步骤结果
    if (result.stepResults) {
      for (const sr of result.stepResults) {
        stepResults.value.push({
          step: sr.step,
          desc: sr.desc,
          sql: sr.sql,
          result: sr.result,
          status: 'success'
        })
        currentStep.value = sr.step
      }
    }
    
    // 显示结论
    if (result.conclusion) {
      conclusion.value = result.conclusion
    }
    
    // 保存可用变量
    if (result.availableVars) {
      availableVars.value = result.availableVars
    }
    
    // 保存参数到历史
    for (const [key, value] of Object.entries(params)) {
      if (value) {
        saveParamToHistory(key, value)
      }
    }
  } else {
    // 显示错误
    stepResults.value.push({
      step: currentStep.value || 1,
      desc: '执行失败',
      sql: '',
      result: result.error || '未知错误',
      status: 'error'
    })
  }
  
  isRunning.value = false
}

// 确认行选择，继续执行
async function confirmRowSelection() {
  if (!rowSelectionInfo.value) return
  
  const selection = rowSelectionInfo.value
  const selectedRow = selection.results[selectedRowIndex.value]
  
  showRowSelection.value = false
  isRunning.value = true
  
  try {
    const plainPayload = JSON.parse(JSON.stringify({
      eventId: props.event.event.id,
      params: pendingParams.value,
      selections: {
        selectedRow,
        selectedIndex: selectedRowIndex.value,
        completedSteps: pendingExecutionContext.value.completedSteps,
        outputFields: pendingExecutionContext.value.outputFields,
        nextStepIndex: selection.stepIndex,
        paramName: selection.paramName,
        sourceField: selection.sourceField
      }
    }))

    const result = await window.api.continueFlow(plainPayload)
    
    await handleExecuteResult(result, pendingParams.value)
  } catch (error) {
    stepResults.value.push({
      step: currentStep.value || 1,
      desc: '执行失败',
      sql: '',
      result: error.message,
      status: 'error'
    })
    isRunning.value = false
  }
}


// 取消行选择
function cancelRowSelection() {
  showRowSelection.value = false
  rowSelectionInfo.value = null
  pendingExecutionContext.value = { completedSteps: [], outputFields: {} }
  logsBeforeSelection.value = []
  isRunning.value = false
}

// 打开结果弹窗
function openResultDialog(stepId) {
  const result = stepResults.value.find(r => r.step === stepId)
  if (!result) return
  
  // 检查是否已存在
  const existing = resultDialogs.value.find(d => d.stepId === stepId)
  if (existing) {
    existing.visible = true
    return
  }
  
  // 限制最多3个弹窗
  if (resultDialogs.value.length >= 3) {
    resultDialogs.value.shift()
  }
  
  resultDialogs.value.push({
    stepId: stepId,
    visible: true,
    data: result.result || [],
    search: '',
    page: 1,
    pageSize: 100
  })
}

// 关闭结果弹窗
function closeResultDialog(stepId) {
  const index = resultDialogs.value.findIndex(d => d.stepId === stepId)
  if (index !== -1) {
    resultDialogs.value.splice(index, 1)
  }
}

// 获取结果弹窗的数据
function getResultDialogData(stepId) {
  const dialog = resultDialogs.value.find(d => d.stepId === stepId)
  if (!dialog) return { data: [], filteredData: [], total: 0, totalPages: 0 }
  
  const search = dialog.search.toLowerCase()
  let filteredData = dialog.data
  
  // 搜索过滤
  if (search) {
    filteredData = dialog.data.filter(row => {
      return Object.values(row).some(val => 
        String(val).toLowerCase().includes(search)
      )
    })
  }
  
  // 分页
  const total = filteredData.length
  const totalPages = Math.ceil(total / dialog.pageSize)
  const start = (dialog.page - 1) * dialog.pageSize
  const pagedData = filteredData.slice(start, start + dialog.pageSize)
  
  return { data: pagedData, filteredData, total, totalPages }
}

// 更新结果弹窗搜索
function updateResultSearch(stepId, search) {
  const dialog = resultDialogs.value.find(d => d.stepId === stepId)
  if (dialog) {
    dialog.search = search
    dialog.page = 1
  }
}

// 更新结果弹窗页码
function updateResultPage(stepId, page) {
  const dialog = resultDialogs.value.find(d => d.stepId === stepId)
  if (dialog) {
    dialog.page = page
  }
}

// 导出CSV
function exportCSV(stepId) {
  const dialog = resultDialogs.value.find(d => d.stepId === stepId)
  if (!dialog) return
  
  const result = stepResults.value.find(r => r.step === stepId)
  const data = dialog.data
  if (!data || data.length === 0) return
  
  // 生成CSV
  const headers = Object.keys(data[0])
  const csvContent = [
    headers.join(','),
    ...data.map(row => headers.map(h => {
      const val = row[h]
      if (val === null || val === undefined) return ''
      const str = String(val)
      // 处理包含逗号、引号、空格的值
      if (str.includes(',') || str.includes('"') || str.includes(' ') || str.includes('\n')) {
        return '"' + str.replace(/"/g, '""') + '"'
      }
      return str
    }).join(','))
  ].join('\n')
  
  // 下载
  const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `步骤${stepId}_结果_${new Date().toISOString().slice(0,10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

// 导出Excel
async function exportExcel(stepId) {
  const ExcelJS = window.ExcelJS || (await import('exceljs')).default
  const dialog = resultDialogs.value.find(d => d.stepId === stepId)
  if (!dialog) return
  
  const data = dialog.data
  if (!data || data.length === 0) return
  
  const workbook = new ExcelJS.Workbook()
  const worksheet = workbook.addWorksheet('结果')
  
  // 添加表头
  const headers = Object.keys(data[0])
  worksheet.addRow(headers)
  
  // 添加数据
  data.forEach(row => {
    worksheet.addRow(headers.map(h => row[h]))
  })
  
  // 导出
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `步骤${stepId}_结果_${new Date().toISOString().slice(0,10)}.xlsx`
  a.click()
  URL.revokeObjectURL(url)
}

// 检查步骤是否有结果
function hasResult(stepId) {
  return stepResults.value.some(r => r.step === stepId && r.result && r.result.length > 0)
}

// 获取结果的列
function getResultColumns(stepId) {
  const result = stepResults.value.find(r => r.step === stepId)
  if (!result || !result.result || result.result.length === 0) return []
  return Object.keys(result.result[0])
}

// 打开 SQL 导入弹窗
function openSqlImport() {
  showSqlImport.value = true
}

// SQL 导入完成
function handleSqlImport(data) {
  if (data) {
    dialogData.value.sql = data.sql
    
    if (sqlEditorView) {
      sqlEditorView.dispatch({
        changes: {
          from: 0,
          to: sqlEditorView.state.doc.length,
          insert: data.sql
        }
      })
    }
    
    if (data.params && props.event && props.event.event) {
      const existingParams = props.event.event.params || []
      const existingNames = existingParams.map(p => p.name)
      
      data.params.forEach(paramName => {
        if (!existingNames.includes(paramName)) {
          existingParams.push({
            name: paramName,
            desc: paramName,
            required: true
          })
        }
      })
      
      emit('update-event', {
        params: existingParams,
        steps: props.event.event.steps
      })
    }
  }
  showSqlImport.value = false
}

// 重置
function resetFlow() {
  stepResults.value = []
  conclusion.value = ''
  currentStep.value = 0
  availableVars.value = { params: {}, steps: {} }
  pendingExecutionContext.value = { completedSteps: [], outputFields: {} }
  executionLog.value = []
  logsBeforeSelection.value = []
}

// 加载参数历史
async function loadParamHistory() {
  try {
    const history = await window.api.getParamHistory()
    paramHistory.value = history.paramHistories || {}
  } catch (e) {
    console.error('加载参数历史失败:', e)
  }
}

// 保存参数到历史
async function saveParamToHistory(paramName, value) {
  if (!value || !paramName) return
  try {
    const history = await window.api.addParamHistory(paramName, value)
    paramHistory.value = history.paramHistories || {}
  } catch (e) {
    console.error('保存参数历史失败:', e)
  }
}

// 清除所有参数历史
async function clearAllParamHistory() {
  try {
    await window.api.clearParamHistory()
    paramHistory.value = {}
    focusedParamName.value = null
  } catch (e) {
    console.error('清除参数历史失败:', e)
  }
}

// 获取参数历史列表
function getParamHistoryList(paramName) {
  return paramHistory.value[paramName] || []
}

// 获取用户输入参数列表
function getUserInputVars() {
  const vars = []
  for (const [key, value] of Object.entries(availableVars.value.params || {})) {
    vars.push({ name: key, value: value, source: 'user' })
  }
  return vars
}

// 获取步骤输出变量列表
function getStepOutputVars() {
  const vars = []
  for (const [key, value] of Object.entries(availableVars.value.steps || {})) {
    vars.push({ name: key, value: value, source: 'step' })
  }
  return vars
}

// 格式化变量值显示
function formatVarValue(value) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'object') {
    const str = JSON.stringify(value)
    return str.length > 100 ? str.substring(0, 100) + '...' : str
  }
  return String(value)
}

// 获取变量的数据预览（用于步骤输出）
function getVarPreview(value) {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    const preview = value.slice(0, 2).map(item => {
      if (typeof item === 'object') return JSON.stringify(item)
      return String(item)
    })
    return value.length > 2 ? `[${preview.join(', ')}, ...]` : `[${preview.join(', ')}]`
  }
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value)
  }
  return String(value)
}

// 获取当前步骤之前的所有步骤
function getPreviousSteps(currentStepNum) {
  if (!props.event?.event?.steps) return []
  return props.event.event.steps.filter(s => s.step < currentStepNum)
}

// 获取用户输入参数（用于点击插入）
function getParamVars(currentStepNum) {
  if (!props.event?.event?.params) return []
  return props.event.event.params.map(p => ({
    name: p.name,
    type: 'param'
  }))
}

// 获取前序步骤的输出字段（用于点击插入）
function getStepFields(currentStepNum) {
  const fields = []
  for (const step of getPreviousSteps(currentStepNum)) {
    const resultDef = step.result_def || []
    for (const field of resultDef) {
      const colName = typeof field === 'string' ? field : (field?.code || field?.name)
      if (colName) {
        fields.push({
          name: colName,
          type: 'step',
          step: step.step
        })
      }
    }
  }
  return fields
}

// 格式化 SQL
function formatSqlText() {
  if (!dialogData.value.sql || !sqlEditorView) return
  try {
    const formatted = formatSql(dialogData.value.sql, {
      language: 'mysql',
      keywordCase: 'upper',
      indentStyle: 'standard',
      tabWidth: 2,
      linesBetweenQueries: 2
    })
    sqlEditorView.dispatch({
      changes: {
        from: 0,
        to: sqlEditorView.state.doc.length,
        insert: formatted
      }
    })
    dialogData.value.sql = formatted
  } catch (e) {
    console.error('SQL 格式化失败:', e)
  }
}

// 初始化 SQL 编辑器
function initSqlEditor(container) {
  if (!container || sqlEditorView) return
  
  const extensions = [
    basicSetup,
    sql(),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        dialogData.value.sql = update.state.doc.toString()
      }
    }),
    EditorView.theme({
      '&': {
        height: '120px',
        minHeight: '120px',
        fontSize: '13px'
      },
      '.cm-scroller': {
        overflow: 'auto',
        maxHeight: '200px'
      },
      '.cm-content': {
        fontFamily: 'monospace'
      }
    })
  ]

  const state = EditorState.create({
    doc: dialogData.value.sql || '',
    extensions
  })

  sqlEditorView = new EditorView({
    state,
    parent: container
  })
}

// 销毁 SQL 编辑器
function destroySqlEditor() {
  if (sqlEditorView) {
    sqlEditorView.destroy()
    sqlEditorView = null
  }
}

// 在编辑器光标位置插入文本
function insertTextIntoSql(text) {
  if (sqlEditorView) {
    const pos = sqlEditorView.state.selection.main.head
    sqlEditorView.dispatch({
      changes: { from: pos, insert: text },
      selection: { anchor: pos + text.length }
    })
    sqlEditorView.focus()
    return
  }
  
  const textarea = document.querySelector('.sql-textarea')
  if (!textarea) return

  const start = textarea.selectionStart
  const end = textarea.selectionEnd
  const currentValue = dialogData.value.sql || ''

  dialogData.value.sql = currentValue.substring(0, start) + text + currentValue.substring(end)

  nextTick(() => {
    textarea.selectionStart = textarea.selectionEnd = start + text.length
    textarea.focus()
  })
}

// 获取前置步骤列表（用于参数配置）
function getPreviousStepsForConfig(currentStepNum) {
  if (!props.event?.event?.steps) return []
  return props.event.event.steps.filter(s => s.step < currentStepNum)
}

// 获取前置步骤的 output_field（用于参数配置）
function getSourceStepOutputField(sourceStepNum) {
  const step = props.event?.event?.steps?.find(s => s.step === sourceStepNum)
  return step?.output_field || ''
}

// 添加步骤参数
function addStepParam() {
  if (!dialogData.value.stepParams) {
    dialogData.value.stepParams = []
  }
  dialogData.value.stepParams.push({
    name: '',
    source: 'user',
    sourceStep: null,
    sourceField: ''
  })
}

// 删除步骤参数
function removeStepParam(index) {
  if (dialogData.value.stepParams) {
    dialogData.value.stepParams.splice(index, 1)
  }
}

// 更新步骤参数来源
function updateStepParamSource(index, source) {
  if (dialogData.value.stepParams && dialogData.value.stepParams[index]) {
    dialogData.value.stepParams[index].source = source
    if (source === 'user') {
      dialogData.value.stepParams[index].sourceStep = null
      dialogData.value.stepParams[index].sourceField = ''
    }
  }
}

// 更新步骤参数来源步骤
function updateStepParamSourceStep(index, sourceStep) {
  if (dialogData.value.stepParams && dialogData.value.stepParams[index]) {
    dialogData.value.stepParams[index].sourceStep = sourceStep
    dialogData.value.stepParams[index].sourceField = ''
  }
}

function getResultRows(result) {
  return Array.isArray(result?.result) ? result.result : []
}

function extractResultColumns(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return []
  const columns = new Set()
  rows.forEach(row => {
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      Object.keys(row).forEach(key => columns.add(key))
    }
  })
  return Array.from(columns)
}

function isEmptyCell(value) {
  return value === null || value === undefined || String(value).trim() === ''
}

function formatLogTime(timestamp) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}

function formatCell(value) {
  if (isEmptyCell(value)) return '-'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function highlightText(text, search) {
  if (!search || !text) return formatCell(text)
  const str = String(text)
  const regex = new RegExp(`(${escapeRegex(search)})`, 'gi')
  return str.replace(regex, '<mark>$1</mark>')
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function getEmptyCount(rows, columns) {
  if (!rows.length || !columns.length) return 0
  let count = 0
  rows.forEach(row => {
    columns.forEach(col => {
      if (isEmptyCell(row?.[col])) count += 1
    })
  })
  return count
}

// 对话框操作



function openAddParamDialog() {
  dialogType.value = 'add-param'
  dialogTitle.value = '添加参数'
  dialogData.value = { name: '', desc: '', required: true }
  showDialog.value = true
}

function openEditParamDialog(param) {
  dialogType.value = 'edit-param'
  dialogTitle.value = '编辑参数'
  dialogData.value = { ...param }
  showDialog.value = true
}

async function openDeleteParamDialog(param) {
  const confirmed = props.requestConfirm
    ? await props.requestConfirm(`确定要删除参数 "${param.desc}" 吗？`)
    : window.confirm(`确定要删除参数 "${param.desc}" 吗？`)
  if (!confirmed) return

  const updatedParams = props.event.event.params.filter(p => p.name !== param.name)
  props.event.event.params = updatedParams
  saveEvent()
}


function openAddStepDialog() {
  dialogType.value = 'add-step'
  dialogTitle.value = '添加步骤'
  const nextStepNum = (props.event.event.steps?.length || 0) + 1
  dialogData.value = { 
    step: nextStepNum, 
    desc: '新步骤', 
    sql: 'SELECT * FROM table_name WHERE id = 1',
    stepParams: []
  }
  showDialog.value = true
}

function openEditStepDialog(step) {
  dialogType.value = 'edit-step'
  dialogTitle.value = '编辑步骤'
  dialogData.value = { 
    ...step,
    stepParams: step.stepParams || []
  }
  showDialog.value = true
}

async function openDeleteStepDialog(step) {
  const confirmed = props.requestConfirm
    ? await props.requestConfirm(`确定要删除步骤 ${step.step} 吗？`)
    : window.confirm(`确定要删除步骤 ${step.step} 吗？`)
  if (!confirmed) return

  let steps = props.event.event.steps.filter(s => s.step !== step.step)
  steps = steps.map((s, i) => ({ ...s, step: i + 1 }))
  props.event.event.steps = steps
  saveEvent()
}



function saveDialog() {
  if (dialogType.value === 'add-param') {
    if (!dialogData.value.name || !dialogData.value.desc) {
      alert('请填写名称和描述')
      return
    }
    props.event.event.params = [...(props.event.event.params || []), { ...dialogData.value }]
  } else if (dialogType.value === 'edit-param') {
    props.event.event.params = props.event.event.params.map(p => 
      p.name === dialogData.value.name ? { ...dialogData.value } : p
    )
  } else if (dialogType.value === 'add-step') {
    props.event.event.steps = [...(props.event.event.steps || []), { ...dialogData.value }]
  } else if (dialogType.value === 'edit-step') {
    props.event.event.steps = props.event.event.steps.map(s => 
      s.step === dialogData.value.step ? { ...dialogData.value } : s
    )
  }
  saveEvent()
  showDialog.value = false
}

function cancelDialog() {
  showDialog.value = false
}

function saveEvent() {
  // 通知父组件保存
  emit('update-event', {
    params: props.event.event.params,
    steps: props.event.event.steps
  })
}
</script>

<template>
  <div class="content-panel">
    <!-- 行选择弹窗 -->
    <div v-if="showRowSelection" class="dialog-overlay" @click="cancelRowSelection">
      <div class="dialog-content row-selection-dialog" @click.stop>
        <div class="dialog-header">
          选择参数值 - {{ rowSelectionInfo?.paramName }}
        </div>
        <div class="dialog-body">
          <p class="selection-hint">
            步骤{{ rowSelectionInfo?.sourceStep }}返回了 {{ rowSelectionInfo?.results?.length || 0 }} 行，请选择 {{ rowSelectionInfo?.paramName }} 的值：
          </p>
          <div class="selection-table-wrapper">
            <table class="selection-table">
              <thead>
                <tr>
                  <th class="row-num">#</th>
                  <th v-for="col in extractResultColumns(rowSelectionInfo?.results || [])" :key="col">{{ col }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, index) in (rowSelectionInfo?.results || [])"
                  :key="index"
                  :class="{ selected: index === selectedRowIndex }"
                  @click="selectedRowIndex = index"
                >
                  <td class="row-num">{{ index + 1 }}</td>
                  <td v-for="col in extractResultColumns(rowSelectionInfo?.results || [])" :key="col">{{ row[col] }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="selection-preview">
            选中行 {{ rowSelectionInfo?.sourceField }} = {{ rowSelectionInfo?.results?.[selectedRowIndex]?.[rowSelectionInfo?.sourceField] }}
          </div>
        </div>
        <div class="dialog-footer">
          <button class="dialog-btn cancel" @click="cancelRowSelection">取消</button>
          <button class="dialog-btn confirm" @click="confirmRowSelection">确定</button>
        </div>
      </div>
    </div>

    <!-- SQL 导入弹窗 -->
    <SqlImportDialog
      :visible="showSqlImport"
      @close="showSqlImport = false"
      @import="handleSqlImport"
    />

    <!-- 结果查看弹窗（支持多弹窗） -->
    <div 
      v-for="dialog in resultDialogs" 
      :key="dialog.stepId"
      class="dialog-overlay result-dialog-overlay"
      :style="{ zIndex: 9999 + resultDialogs.indexOf(dialog) }"
      @click.self="closeResultDialog(dialog.stepId)"
    >
      <div class="dialog-content result-dialog" :style="{ zIndex: 10000 }">
        <div class="dialog-header">
          步骤 {{ dialog.stepId }} 结果查看
          <button class="dialog-close-btn" @click="closeResultDialog(dialog.stepId)">×</button>
        </div>
        <div class="dialog-body">
          <div class="result-dialog-toolbar">
            <input 
              type="text" 
              class="result-search-input"
              :value="dialog.search"
              @input="updateResultSearch(dialog.stepId, $event.target.value)"
              placeholder="搜索..."
            />
            <div class="result-dialog-actions">
              <button class="export-btn" @click="exportCSV(dialog.stepId)">导出 CSV</button>
              <button class="export-btn excel" @click="exportExcel(dialog.stepId)">导出 Excel</button>
            </div>
          </div>
          <div class="result-dialog-info">
            共 {{ getResultDialogData(dialog.stepId).total }} 行
          </div>
          <div class="result-table-wrapper">
            <table class="result-table">
              <thead>
                <tr>
                  <th v-for="col in getResultColumns(dialog.stepId)" :key="col">{{ col }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rowIndex) in getResultDialogData(dialog.stepId).data" :key="rowIndex">
                  <td 
                    v-for="col in getResultColumns(dialog.stepId)" 
                    :key="`${rowIndex}-${col}`"
                    :class="{ 'empty-cell': isEmptyCell(row?.[col]) }"
                  >
                    <span v-html="highlightText(row?.[col], dialog.search)"></span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="result-pagination" v-if="getResultDialogData(dialog.stepId).totalPages > 1">
            <button 
              class="page-btn" 
              :disabled="dialog.page <= 1"
              @click="updateResultPage(dialog.stepId, dialog.page - 1)"
            >
              上一页
            </button>
            <span class="page-info">
              第 {{ dialog.page }} / {{ getResultDialogData(dialog.stepId).totalPages }} 页
            </span>
            <button 
              class="page-btn" 
              :disabled="dialog.page >= getResultDialogData(dialog.stepId).totalPages"
              @click="updateResultPage(dialog.stepId, dialog.page + 1)"
            >
              下一页
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 对话框 -->
    <div v-if="showDialog" class="dialog-overlay" @click="cancelDialog">
      <div class="dialog-content" @click.stop>
        <div class="dialog-header">{{ dialogTitle }}</div>
        <div class="dialog-body">
          <template v-if="dialogType === 'add-param'">
            <div class="form-group">
              <label>参数名称</label>
              <input ref="dialogFirstInputRef" v-model="dialogData.name" type="text" placeholder="请输入参数名称" />

            </div>
            <div class="form-group">
              <label>参数描述</label>
              <input v-model="dialogData.desc" type="text" placeholder="请输入参数描述" />
            </div>
            <div class="form-group">
              <label>
                <input v-model="dialogData.required" type="checkbox" /> 必填
              </label>
            </div>
          </template>
          <template v-else-if="dialogType === 'edit-param'">
            <div class="form-group">
              <label>参数描述</label>
              <input ref="dialogFirstInputRef" v-model="dialogData.desc" type="text" />

            </div>
            <div class="form-group">
              <label>
                <input v-model="dialogData.required" type="checkbox" /> 必填
              </label>
            </div>
          </template>
          <template v-else-if="dialogType === 'add-step' || dialogType === 'edit-step'">
            <div class="form-group">
              <label>步骤描述</label>
              <input ref="dialogFirstInputRef" v-model="dialogData.desc" type="text" placeholder="请输入步骤描述" />

            </div>
            <div class="form-group">
              <label>SQL语句</label>
              <div class="sql-editor-toolbar">
                <button type="button" class="format-sql-btn" @click="formatSqlText">
                  格式化
                </button>
              </div>
              <div ref="sqlEditorRef" class="sql-editor-container"></div>
            </div>
            <div class="sql-import-row">
              <button type="button" class="import-sql-btn" @click="openSqlImport">
                + 导入 SQL
              </button>
            </div>
            <div v-if="getParamVars(dialogData.step || 0).length > 0 || getStepFields(dialogData.step || 0).length > 0" class="clickable-vars-panel">
              <div class="clickable-vars-title">可用变量（点击插入）</div>
              <div class="clickable-vars-content">
                <div v-if="getParamVars(dialogData.step || 0).length > 0" class="clickable-vars-group">
                  <span class="clickable-vars-group-title">用户输入参数：</span>
                  <span
                    v-for="v in getParamVars(dialogData.step || 0)"
                    :key="v.name"
                    class="clickable-var param-var"
                    @click="insertTextIntoSql('{' + v.name + '}')"
                  >{ {{ v.name }} }</span>
                </div>
                <div v-if="getStepFields(dialogData.step || 0).length > 0" class="clickable-vars-group">
                  <span class="clickable-vars-group-title">步骤输出字段：</span>
                  <span
                    v-for="v in getStepFields(dialogData.step || 0)"
                    :key="v.step + '-' + v.name"
                    class="clickable-var step-var"
                    @click="insertTextIntoSql('{' + v.name + '}')"
                  >{ {{ v.name }} }</span>
                </div>
              </div>
            </div>

            <!-- 步骤参数配置 -->
            <div class="step-params-panel">
              <div class="step-params-header">
                <span class="step-params-title">参数配置</span>
                <button type="button" class="add-param-btn" @click="addStepParam">+ 添加参数</button>
              </div>
              <div v-if="!dialogData.stepParams || dialogData.stepParams.length === 0" class="step-params-hint">
                点击"添加参数"配置步骤需要的参数来源
              </div>
              <div v-else class="step-params-list">
                <div v-for="(param, index) in dialogData.stepParams" :key="index" class="step-param-item">
                  <input
                    v-model="param.name"
                    type="text"
                    class="step-param-name"
                    placeholder="参数名"
                  />
                  <select
                    v-model="param.source"
                    class="step-param-source"
                    @change="updateStepParamSource(index, param.source)"
                  >
                    <option value="user">用户填写</option>
                    <option value="step">从步骤选择</option>
                  </select>
                  <select
                    v-if="param.source === 'step'"
                    v-model="param.sourceStep"
                    class="step-param-source-step"
                    @change="updateStepParamSourceStep(index, param.sourceStep)"
                  >
                    <option :value="null">选择步骤</option>
                    <option
                      v-for="step in getPreviousStepsForConfig(dialogData.step || 0)"
                      :key="step.step"
                      :value="step.step"
                    >
                      步骤{{ step.step }} - {{ step.desc }}
                    </option>
                  </select>
                  <span v-if="param.source === 'step' && param.sourceStep" class="step-param-target">
                    → 取 output_field: { {{ getSourceStepOutputField(param.sourceStep) }} }
                  </span>
                  <button type="button" class="remove-param-btn" @click="removeStepParam(index)">×</button>
                </div>
              </div>
            </div>
          </template>
        </div>
        <div class="dialog-footer">
          <button class="dialog-btn confirm" @click="saveDialog">保存</button>
          <button class="dialog-btn cancel" @click="cancelDialog">取消</button>
        </div>
      </div>
    </div>
    
    <div v-if="event && event.event" class="event-detail">
      <h2 class="event-title">{{ event.event.name }}</h2>
      
      <!-- 参数输入区域 -->
      <div class="params-section">
        <div class="section-header">
          <h3>参数{{ mode === 'config' ? '配置' : '输入' }}</h3>
          <button v-if="mode === 'config'" class="add-btn" @click="openAddParamDialog">+ 添加参数</button>
        </div>
        <div v-if="event.event.params && event.event.params.length > 0" class="params-form">
          <div
            v-for="param in event.event.params"
            :key="param.name"
            class="param-item"
          >
            <label :class="{ required: param.required }">
              {{ param.desc }}
              <span v-if="param.required" class="required-mark">*</span>
              <span class="param-name">({{ param.name }})</span>
            </label>
            <div class="param-actions" v-if="mode === 'config'">
              <button class="edit-btn" @click="openEditParamDialog(param)">编辑</button>
              <button class="delete-btn" @click="openDeleteParamDialog(param)">删除</button>
            </div>
            <div v-else class="param-input-wrapper">
              <input
                v-model="paramValues[param.name]"
                type="text"
                class="param-input"
                :placeholder="param.desc"
              />
              <span 
                v-if="getParamHistoryList(param.name).length > 0"
                class="param-history-toggle"
                @click.stop="focusedParamName = focusedParamName === param.name ? null : param.name"
              >▾</span>
              <div 
                v-if="focusedParamName === param.name && getParamHistoryList(param.name).length > 0" 
                class="param-history-dropdown"
                @click.stop
              >
                <div class="param-history-header">
                  <span>历史记录</span>
                  <button class="clear-history-btn" @click.stop="clearAllParamHistory">清除全部</button>
                </div>
                <div 
                  v-for="(value, index) in getParamHistoryList(param.name)" 
                  :key="index"
                  class="param-history-item"
                  @click="paramValues[param.name] = value; focusedParamName = null"
                >
                  {{ value }}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div v-else class="empty-hint">暂无参数</div>
      </div>
      
      <!-- 步骤流程区域 -->
      <div class="steps-section">
        <div class="section-header">
          <h3>执行步骤</h3>
          <button v-if="mode === 'config'" class="add-btn" @click="openAddStepDialog">+ 添加步骤</button>
        </div>
        <div v-if="steps.length > 0" class="steps-list">
          <div
            v-for="step in steps"
            :key="step.step"
            class="step-item"
          >
            <div class="step-header">
              <span class="step-number">步骤 {{ step.step }}</span>
              <span class="step-desc">{{ step.desc }}</span>
              <div class="step-actions" v-if="mode === 'config'">
                <button class="edit-btn" @click="openEditStepDialog(step)">编辑</button>
                <button class="delete-btn" @click="openDeleteStepDialog(step)">删除</button>
              </div>
              <div class="step-actions" v-else>
                <button 
                  v-if="hasResult(step.step)" 
                  class="view-result-btn" 
                  @click="openResultDialog(step.step)"
                >
                  查看结果
                </button>
              </div>
            </div>
            <div class="step-sql">
              <code>{{ step.sql }}</code>
            </div>
          </div>
        </div>
        <div v-else class="empty-hint">暂无步骤</div>
      </div>
      
      <!-- 执行按钮 -->
      <div v-if="mode !== 'config'" class="action-section">
        <button
          class="execute-btn"
          :disabled="isRunning || !canExecute"
          @click="executeFlow"
        >
          {{ isRunning ? '执行中...' : '执行流程' }}
        </button>
        <button
          v-if="stepResults.length > 0"
          class="reset-btn"
          @click="resetFlow"
        >
          重置
        </button>
      </div>
      
      <!-- 结论显示 -->
      <div v-if="conclusion" class="conclusion-section">
        <h3>结论</h3>
        <div class="conclusion-content">{{ conclusion }}</div>
      </div>
      
      <!-- 可用变量面板 -->
      <div v-if="stepResults.length > 0 && (getUserInputVars().length > 0 || getStepOutputVars().length > 0)" class="vars-section">
        <h3 @click="varsExpanded = !varsExpanded" class="vars-header">
          <span class="vars-toggle">{{ varsExpanded ? '▼' : '▶' }}</span>
          可用变量
        </h3>
        <div v-if="varsExpanded" class="vars-content">
          <!-- 用户输入参数 -->
          <div v-if="getUserInputVars().length > 0" class="vars-group">
            <div class="vars-group-title">用户输入参数</div>
            <div v-for="v in getUserInputVars()" :key="v.name" class="var-item">
              <span class="var-name">{ {{ v.name }} }</span>
              <span class="var-value">= {{ v.value }}</span>
            </div>
          </div>
          <!-- 步骤输出变量 -->
          <div v-if="getStepOutputVars().length > 0" class="vars-group">
            <div class="vars-group-title">步骤输出变量</div>
            <div v-for="v in getStepOutputVars()" :key="v.name" class="var-item">
              <span class="var-name">{ {{ v.name }} }</span>
              <span class="var-value">= {{ getVarPreview(v.value) }}</span>
            </div>
          </div>
        </div>
      </div>
      
      <!-- 执行日志 -->
      <div v-if="executionLog.length > 0" class="log-section">
        <h3 @click="logExpanded = !logExpanded" class="log-header">
          <span class="log-toggle">{{ logExpanded ? '▼' : '▶' }}</span>
          执行日志
        </h3>
        <div v-if="logExpanded" class="log-list">
          <div
            v-for="(log, index) in executionLog"
            :key="index"
            class="log-item"
            :class="'log-' + log.type"
          >
            <span class="log-time">{{ formatLogTime(log.timestamp) }}</span>
            <span class="log-message">{{ log.message }}</span>
          </div>
        </div>
      </div>
      
      <!-- 执行结果 -->
      <div v-if="stepResults.length > 0" class="result-section">
        <h3>执行结果</h3>
        <div class="result-list">
          <div
            v-for="result in stepResults"
            :key="result.step"
            class="result-item"
          >
            <div class="result-header">
              步骤 {{ result.step }}: {{ result.desc }}
            </div>
            <div class="result-content">
              <template v-if="Array.isArray(result.result)">
                <div class="result-summary">
                  共 {{ getResultRows(result).length }} 行，空值 {{ getEmptyCount(getResultRows(result), extractResultColumns(getResultRows(result))) }} 个
                </div>
                <div v-if="getResultRows(result).length > 0 && extractResultColumns(getResultRows(result)).length > 0" class="result-table-wrapper">
                  <table class="result-table">
                    <thead>
                      <tr>
                        <th v-for="col in extractResultColumns(getResultRows(result))" :key="col">{{ col }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, rowIndex) in getResultRows(result)" :key="rowIndex">
                        <td
                          v-for="col in extractResultColumns(getResultRows(result))"
                          :key="`${rowIndex}-${col}`"
                          :class="{ 'empty-cell': isEmptyCell(row?.[col]) }"
                        >
                          {{ formatCell(row?.[col]) }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div v-else class="empty-hint">查询成功，但无可展示字段</div>
              </template>
              <template v-else>
                {{ result.result }}
              </template>
            </div>

          </div>
        </div>
      </div>
    </div>
    
    <div v-else class="placeholder">
      请从左侧选择事件
    </div>
  </div>
</template>

<style scoped>
.content-panel {
  flex: 1;
  min-width: 400px;
  padding: 20px;
  height: 100%;
  overflow-y: auto;
  overflow-x: auto;
  background: #fff;
  box-sizing: border-box;
}

.event-title {
  font-size: 20px;
  margin-bottom: 20px;
  color: #333;
  border-bottom: 2px solid #4caf50;
  padding-bottom: 10px;
}

.params-section,
.steps-section,
.result-section,
.log-section {
  margin-bottom: 20px;
}

.params-section h3,
.steps-section h3,
.result-section h3,
.log-section h3 {
  font-size: 16px;
  color: #666;
  margin-bottom: 12px;
}

.log-section {
  margin-top: 20px;
  padding: 15px;
  background: #f5f5f5;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.section-header h3 {
  margin-bottom: 0;
}

.add-btn {
  padding: 4px 12px;
  background: #4caf50;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}

.add-btn:hover {
  background: #45a049;
}

.empty-hint {
  color: #999;
  font-size: 14px;
  padding: 10px;
  text-align: center;
  background: #f5f5f5;
  border-radius: 4px;
}

.params-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.param-item {
  display: flex;
  flex-direction: column;
}

.param-item label {
  font-size: 14px;
  color: #666;
  margin-bottom: 4px;
}

.param-item label.required {
  color: #333;
}

.required-mark {
  color: #f44336;
}

.param-name {
  color: #999;
  font-size: 12px;
  margin-left: 5px;
}

.param-input {
  padding: 8px 12px;
  padding-right: 30px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 14px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
}

.param-input:focus {
  border-color: #4caf50;
}

/* 参数历史下拉箭头 */
.param-history-toggle {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  cursor: pointer;
  color: #999;
  font-size: 14px;
  line-height: 1;
  padding: 4px;
}

.param-history-toggle:hover {
  color: #666;
}

.param-actions {
  display: flex;
  gap: 5px;
  margin-top: 5px;
}

/* 参数输入框包装器 */
.param-input-wrapper {
  position: relative;
  display: inline-block;
  width: 100%;
}

/* 参数历史下拉 */
.param-history-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  background: white;
  border: 1px solid #ddd;
  border-radius: 4px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  z-index: 100;
  max-height: 200px;
  overflow-y: auto;
}

.param-history-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: #f5f5f5;
  border-bottom: 1px solid #eee;
  font-size: 12px;
  color: #666;
}

.clear-history-btn {
  background: none;
  border: none;
  color: #f44336;
  font-size: 12px;
  cursor: pointer;
  padding: 2px 6px;
}

.clear-history-btn:hover {
  text-decoration: underline;
}

.param-history-item {
  padding: 8px 12px;
  font-size: 14px;
  cursor: pointer;
  border-bottom: 1px solid #f0f0f0;
  color: #333;
  font-family: monospace;
}

.param-history-item:last-child {
  border-bottom: none;
}

.param-history-item:hover {
  background: #e8f5e9;
}

.edit-btn, .delete-btn {
  padding: 2px 8px;
  font-size: 11px;
  border: none;
  border-radius: 3px;
  cursor: pointer;
}

.edit-btn {
  background: #2196f3;
  color: white;
}

.edit-btn:hover {
  background: #1976d2;
}

.delete-btn {
  background: #f44336;
  color: white;
}

.delete-btn:hover {
  background: #d32f2f;
}

.steps-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.step-item {
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 12px;
  background: #fafafa;
}

.step-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.step-number {
  background: #4caf50;
  color: white;
  padding: 2px 8px;
  border-radius: 3px;
  font-size: 12px;
}

.step-desc {
  font-size: 14px;
  color: #333;
}

.step-actions {
  margin-left: auto;
  display: flex;
  gap: 5px;
}

.step-sql code {
  display: block;
  background: #f5f5f5;
  padding: 8px;
  border-radius: 4px;
  font-size: 12px;
  color: #666;
  word-break: break-all;
}

.action-section {
  margin: 20px 0;
  padding-top: 20px;
  border-top: 1px solid #eee;
}

.execute-btn {
  padding: 10px 30px;
  background: #4caf50;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 14px;
  cursor: pointer;
}

.execute-btn:hover:not(:disabled) {
  background: #45a049;
}

.execute-btn:disabled {
  background: #ccc;
  cursor: not-allowed;
}

.reset-btn {
  padding: 10px 20px;
  background: #666;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 14px;
  cursor: pointer;
  margin-left: 10px;
}

.reset-btn:hover {
  background: #555555;
}

.result-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.result-item {
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 12px;
}

.result-header {
  font-size: 14px;
  color: #333;
  margin-bottom: 8px;
  font-weight: bold;
}

.result-content {
  font-size: 14px;
  color: #666;
  background: #f5f5f5;
  padding: 8px;
  border-radius: 4px;
}

.result-summary {
  margin-bottom: 8px;
  color: #666;
  font-size: 12px;
}

.result-table-wrapper {
  max-height: 300px;
  overflow-x: auto;
  border: 1px solid #e5e7eb;
  border-radius: 4px;
  background: #fff;
}

.result-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.result-table th,
.result-table td {
  border-bottom: 1px solid #f0f0f0;
  padding: 8px 10px;
  text-align: left;
  white-space: nowrap;
}

.result-table th {
  position: sticky;
  top: 0;
  background: #fafafa;
  color: #333;
  z-index: 1;
}



.empty-cell {
  color: #b0b0b0;
}


.conclusion-section {

  margin-top: 20px;
  padding: 15px;
  background: #e8f5e9;
  border: 1px solid #4caf50;
  border-radius: 4px;
}

.conclusion-section h3 {
  color: #2e7d32;
  margin-bottom: 10px;
}

.conclusion-content {
  font-size: 16px;
  color: #333;
  font-weight: bold;
}

/* 可用变量面板 */
.vars-section {
  margin-top: 20px;
  padding: 15px;
  background: #f5f5f5;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
}

.vars-section .vars-header,
.log-section .log-header {
  cursor: pointer;
  user-select: none;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  color: #666;
  margin: 0;
}

.vars-toggle {
  font-size: 12px;
  color: #999;
}

.vars-content {
  margin-top: 12px;
}

.vars-group {
  margin-bottom: 12px;
}

.vars-group:last-child {
  margin-bottom: 0;
}

.vars-group-title {
  font-size: 12px;
  color: #999;
  margin-bottom: 8px;
  font-weight: bold;
}

.var-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 4px 0;
  font-size: 13px;
}

.var-name {
  color: #4caf50;
  font-family: monospace;
  background: #e8f5e9;
  padding: 2px 6px;
  border-radius: 3px;
  flex-shrink: 0;
}

.var-value {
  color: #666;
  word-break: break-all;
  font-family: monospace;
}

.placeholder {
  color: #999;
  text-align: center;
  margin-top: 100px;
  font-size: 16px;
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
  min-width: 400px;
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

.form-group {
  margin-bottom: 15px;
}

.form-group label {
  display: block;
  font-size: 14px;
  color: #666;
  margin-bottom: 5px;
}

.form-group input[type="text"],
.form-group textarea {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 14px;
  outline: none;
  font-family: inherit;
}

.form-group input:focus,
.form-group textarea:focus {
  border-color: #1a1a2e;
}

.form-group input[type="checkbox"] {
  margin-right: 5px;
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

/* SQL 导入按钮 */
.sql-import-row {
  margin-top: 8px;
  text-align: right;
}

.import-sql-btn {
  padding: 6px 16px;
  background: #2196f3;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;
}

.import-sql-btn:hover {
  background: #1976d2;
}

/* 点击插入变量面板 */
.clickable-vars-panel {
  margin-top: 12px;
  padding: 10px;
  background: #f0f7ff;
  border: 1px solid #d0e8ff;
  border-radius: 4px;
}

.clickable-vars-title {
  font-size: 12px;
  color: #666;
  margin-bottom: 8px;
  font-weight: bold;
}

.clickable-vars-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.clickable-vars-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.clickable-vars-group-title {
  font-size: 11px;
  color: #999;
  margin-right: 4px;
}

.clickable-var {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 12px;
  font-family: monospace;
  cursor: pointer;
  transition: all 0.2s;
}

.clickable-var.param-var {
  background: #4caf50;
  color: white;
}

.clickable-var.param-var:hover {
  background: #45a049;
}

.clickable-var.step-var {
  background: #2196f3;
  color: white;
}

.clickable-var.step-var:hover {
  background: #1976d2;
}

.sql-editor-toolbar {
  margin-bottom: 8px;
}

.format-sql-btn {
  padding: 4px 12px;
  background: #4caf50;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}

.format-sql-btn:hover {
  background: #45a049;
}

.sql-editor-container {
  border: 1px solid #ddd;
  border-radius: 4px;
  overflow: hidden;
  min-width: 400px;
}

.sql-editor-container .cm-editor {
  height: 120px;
  min-height: 120px;
}

.sql-editor-container .cm-focused {
  outline: none;
}

/* 行选择弹窗 */
.row-selection-dialog {
  width: 600px;
  max-width: 90vw;
}

.selection-hint {
  margin: 0 0 15px 0;
  font-size: 14px;
  color: #666;
}

.selection-table-wrapper {
  max-height: 300px;
  overflow: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  margin-bottom: 15px;
}

.selection-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.selection-table th,
.selection-table td {
  padding: 8px 12px;
  text-align: left;
  border-bottom: 1px solid #f0f0f0;
}

.selection-table th {
  background: #f5f5f5;
  font-weight: bold;
  position: sticky;
  top: 0;
}

.selection-table .row-num {
  width: 40px;
  text-align: center;
  color: #999;
  background: #fafafa;
}

.selection-table tbody tr {
  cursor: pointer;
}

.selection-table tbody tr:hover {
  background: #f0f7ff;
}

.selection-table tbody tr.selected {
  background: #e3f2fd;
}

.selection-preview {
  padding: 10px;
  background: #f5f5f5;
  border-radius: 4px;
  font-size: 13px;
  color: #333;
  font-family: monospace;
}

/* 步骤参数配置 */
.step-params-panel {
  margin-top: 15px;
  padding: 12px;
  background: #fff8e1;
  border: 1px solid #ffe082;
  border-radius: 4px;
}

.step-params-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.step-params-title {
  font-size: 13px;
  font-weight: bold;
  color: #666;
}

.add-param-btn {
  padding: 4px 12px;
  background: #ff9800;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}

.add-param-btn:hover {
  background: #f57c00;
}

.step-params-hint {
  font-size: 12px;
  color: #999;
  text-align: center;
  padding: 10px;
}

.step-params-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.step-param-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.step-param-name {
  width: 120px;
  padding: 6px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
}

.step-param-source {
  width: 100px;
  padding: 6px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
}

.step-param-source-step {
  width: 150px;
  padding: 6px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
}

.step-param-target {
  font-size: 12px;
  color: #4caf50;
  font-family: monospace;
}

.remove-param-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  background: #f44336;
  color: white;
  border: none;
  border-radius: 50%;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.remove-param-btn:hover {
  background: #d32f2f;
}

/* 执行日志样式 */
.log-toggle {
  font-size: 12px;
  color: #999;
}

.log-list {
  margin-top: 12px;
  background: #f5f5f5;
  border-radius: 4px;
  padding: 10px;
  max-height: 250px;
  overflow-y: auto;
}

.log-item {
  display: flex;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 4px;
  margin-bottom: 4px;
  font-size: 13px;
  font-family: monospace;
}

.log-item:last-child {
  margin-bottom: 0;
}

.log-time {
  color: #999;
  flex-shrink: 0;
}

.log-message {
  color: #333;
  word-break: break-all;
}

.log-item.log-info {
  background: #e3f2fd;
}

.log-item.log-success {
  background: #e8f5e9;
}

.log-item.log-warning {
  background: #fff3e0;
}

.log-item.log-error {
  background: #ffebee;
  color: #c62828;
}

.log-item.log-error .log-message {
  color: #c62828;
}

/* 结果查看弹窗样式 */
.result-dialog-overlay {
  background: rgba(0, 0, 0, 0.6);
}

.result-dialog {
  width: 900px;
  max-width: 90vw;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
}

.dialog-close-btn {
  position: absolute;
  right: 15px;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  font-size: 20px;
  color: #999;
  cursor: pointer;
  padding: 0;
  line-height: 1;
}

.dialog-close-btn:hover {
  color: #333;
}

.result-dialog .dialog-body {
  padding: 15px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  max-height: calc(85vh - 60px);
}

.result-dialog-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  gap: 12px;
}

.result-search-input {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
}

.result-search-input:focus {
  border-color: #4caf50;
  outline: none;
}

.result-dialog-actions {
  display: flex;
  gap: 8px;
}

.export-btn {
  padding: 6px 16px;
  background: #4caf50;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;
}

.export-btn:hover {
  background: #45a049;
}

.export-btn.excel {
  background: #2a7d2a;
}

.export-btn.excel:hover {
  background: #236623;
}

.result-dialog-info {
  font-size: 13px;
  color: #666;
  margin-bottom: 10px;
}

.result-dialog .result-table-wrapper {
  flex: 1;
  overflow: auto;
  border: 1px solid #e5e7eb;
  border-radius: 4px;
  background: #fff;
}

.result-dialog .result-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.result-dialog .result-table th,
.result-dialog .result-table td {
  border-bottom: 1px solid #f0f0f0;
  padding: 8px 10px;
  text-align: left;
  white-space: nowrap;
}

.result-dialog .result-table th {
  position: sticky;
  top: 0;
  background: #fafafa;
  color: #333;
  z-index: 1;
}

.result-pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 15px;
  margin-top: 15px;
  padding-top: 15px;
  border-top: 1px solid #eee;
}

.page-btn {
  padding: 6px 16px;
  background: #f5f5f5;
  color: #333;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;
}

.page-btn:hover:not(:disabled) {
  background: #e5e5e5;
}

.page-btn:disabled {
  background: #f5f5f5;
  color: #ccc;
  cursor: not-allowed;
}

.page-info {
  font-size: 13px;
  color: #666;
}

/* 查看结果按钮 */
.view-result-btn {
  padding: 4px 12px;
  background: #2196f3;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}

.view-result-btn:hover {
  background: #1976d2;
}

/* 高亮搜索结果 */
mark {
  background-color: #ffff00;
  color: #333;
  padding: 0 2px;
  border-radius: 2px;
}
</style>