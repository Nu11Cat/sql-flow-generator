<script setup>
import { ref, watch, computed, nextTick } from 'vue'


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

// 监听事件变化，重置参数
watch(() => props.event, (newEvent) => {
  paramValues.value = {}
  stepResults.value = []
  conclusion.value = ''
  currentStep.value = 0
  if (newEvent && newEvent.event && newEvent.event.params) {
    newEvent.event.params.forEach(param => {
      paramValues.value[param.name] = ''
    })
  }
}, { deep: true })

watch(showDialog, (visible) => {
  if (visible) {
    nextTick(() => {
      dialogFirstInputRef.value?.focus()
      dialogFirstInputRef.value?.select?.()
    })
  }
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
  
  try {
    const plainParams = Object.fromEntries(
      Object.entries(JSON.parse(JSON.stringify(paramValues.value || {}))).map(([k, v]) => [k, String(v ?? '').trim()])
    )


    // 调用后端执行真实SQL
    const result = await window.api.executeFlow({
      eventId: props.event.event.id,
      params: plainParams
    })

    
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

// 重置
function resetFlow() {
  stepResults.value = []
  conclusion.value = ''
  currentStep.value = 0
}

function getResultRows(result) {
  return Array.isArray(result?.result) ? result.result : []
}

function getResultColumns(rows) {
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

function formatCell(value) {
  if (isEmptyCell(value)) return '-'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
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
  dialogData.value = { step: nextStepNum, desc: '新步骤', sql: 'SELECT * FROM table_name WHERE id = 1' }
  showDialog.value = true
}

function openEditStepDialog(step) {
  dialogType.value = 'edit-step'
  dialogTitle.value = '编辑步骤'
  dialogData.value = { ...step }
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
              <textarea v-model="dialogData.sql" rows="5" placeholder="SELECT * FROM table WHERE condition = '{param}'"></textarea>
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
            <input
              v-else
              v-model="paramValues[param.name]"
              type="text"
              class="param-input"
              :placeholder="param.desc"
            />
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
                  共 {{ getResultRows(result).length }} 行，空值 {{ getEmptyCount(getResultRows(result), getResultColumns(getResultRows(result))) }} 个
                </div>
                <div v-if="getResultRows(result).length > 0 && getResultColumns(getResultRows(result)).length > 0" class="result-table-wrapper">
                  <table class="result-table">
                    <thead>
                      <tr>
                        <th v-for="col in getResultColumns(getResultRows(result))" :key="col">{{ col }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, rowIndex) in getResultRows(result)" :key="rowIndex">
                        <td
                          v-for="col in getResultColumns(getResultRows(result))"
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
  padding: 20px;
  height: 100%;
  overflow-y: auto;
  background: #fff;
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
.result-section {
  margin-bottom: 20px;
}

.params-section h3,
.steps-section h3,
.result-section h3 {
  font-size: 16px;
  color: #666;
  margin-bottom: 12px;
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
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 14px;
  outline: none;
}

.param-input:focus {
  border-color: #4caf50;
}

.param-actions {
  display: flex;
  gap: 5px;
  margin-top: 5px;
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
  overflow: auto;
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
</style>