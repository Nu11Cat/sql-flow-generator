<script setup>
import { ref, computed, watch } from 'vue'

const props = defineProps({
  visible: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close', 'import'])

// 状态
const tableList = ref([])
const selectedTable = ref('')
const tableColumns = ref([])
const selectedColumns = ref([])
const whereConditions = ref([])
const limitValue = ref(100)
const loading = ref(false)
const error = ref('')

// 加载表列表
async function loadTableList() {
  loading.value = true
  error.value = ''
  try {
    const result = await window.api.getTableList()
    if (result.success) {
      tableList.value = result.tables || []
    } else {
      error.value = result.error || '获取表列表失败'
    }
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

// 加载表字段
async function loadTableColumns() {
  if (!selectedTable.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await window.api.getTableColumns(selectedTable.value)
    if (result.success) {
      tableColumns.value = result.columns || []
      // 默认全选
      selectedColumns.value = tableColumns.value.map(c => c.COLUMN_NAME)
    } else {
      error.value = result.error || '获取字段列表失败'
    }
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

// 选择表
function onTableSelect(tableName) {
  selectedTable.value = tableName
  selectedColumns.value = []
  whereConditions.value = []
  loadTableColumns()
}

// 切换字段选择
function toggleColumn(colName) {
  const index = selectedColumns.value.indexOf(colName)
  if (index >= 0) {
    selectedColumns.value.splice(index, 1)
  } else {
    selectedColumns.value.push(colName)
  }
}

// 全选/取消全选
function toggleSelectAll() {
  if (selectedColumns.value.length === tableColumns.value.length) {
    selectedColumns.value = []
  } else {
    selectedColumns.value = tableColumns.value.map(c => c.COLUMN_NAME)
  }
}

// 添加 WHERE 条件
function addWhereCondition() {
  whereConditions.value.push({
    field: tableColumns.value.length > 0 ? tableColumns.value[0].COLUMN_NAME : '',
    operator: '=',
    value: ''
  })
}

// 删除 WHERE 条件
function removeWhereCondition(index) {
  whereConditions.value.splice(index, 1)
}

// 生成的 SQL 预览
const generatedSql = computed(() => {
  if (!selectedTable.value || selectedColumns.value.length === 0) {
    return ''
  }
  
  const cols = selectedColumns.value.map(c => `\`${c}\``).join(', ')
  let sql = `SELECT ${cols}\nFROM \`${selectedTable.value}\``
  
  // WHERE 条件
  const validConditions = whereConditions.value.filter(w => w.field && w.value)
  if (validConditions.length > 0) {
    const whereStr = validConditions.map(w => {
      return `\`${w.field}\` ${w.operator} ${w.value}`
    }).join(' AND ')
    sql += `\nWHERE ${whereStr}`
  }
  
  // LIMIT
  if (limitValue.value > 0) {
    sql += `\nLIMIT ${limitValue.value}`
  }
  
  return sql
})

// 从 SQL 中提取参数名
const extractedParams = computed(() => {
  const params = new Set()
  const regex = /\{([^}]+)\}/g
  let match
  while ((match = regex.exec(generatedSql.value)) !== null) {
    params.add(match[1])
  }
  return Array.from(params)
})

// 导入
function handleImport() {
  if (!generatedSql.value) return
  
  emit('import', {
    sql: generatedSql.value,
    params: extractedParams.value,
    tableName: selectedTable.value,
    columns: selectedColumns.value
  })
  handleClose()
}

// 关闭
function handleClose() {
  selectedTable.value = ''
  tableColumns.value = []
  selectedColumns.value = []
  whereConditions.value = []
  limitValue.value = 100
  error.value = ''
  emit('close')
}

// 监听 visible 变化
watch(() => props.visible, (newVal) => {
  if (newVal) {
    loadTableList()
  }
})
</script>

<template>
  <div v-if="visible" class="dialog-overlay" @click.self="handleClose">
    <div class="dialog-content sql-import-dialog">
      <div class="dialog-header">
        <span>导入 SQL</span>
        <button class="close-btn" @click="handleClose">×</button>
      </div>
      
      <div class="dialog-body">
        <div v-if="error" class="error-message">{{ error }}</div>
        
        <!-- 表选择 -->
        <div class="form-section">
          <div class="section-title">选择表</div>
          <div v-if="loading && !tableList.length" class="loading">加载中...</div>
          <div v-else-if="tableList.length === 0" class="empty-hint">暂无可用表</div>
          <div v-else class="table-list">
            <div
              v-for="table in tableList"
              :key="table.TABLE_NAME"
              class="table-item"
              :class="{ selected: selectedTable === table.TABLE_NAME }"
              @click="onTableSelect(table.TABLE_NAME)"
            >
              <span class="table-name">{{ table.TABLE_NAME }}</span>
              <span class="table-comment">{{ table.TABLE_COMMENT || '' }}</span>
            </div>
          </div>
        </div>
        
        <!-- 字段选择 -->
        <div v-if="selectedTable" class="form-section">
          <div class="section-title">
            <span>选择字段</span>
            <button class="link-btn" @click="toggleSelectAll">
              {{ selectedColumns.length === tableColumns.length ? '取消全选' : '全选' }}
            </button>
          </div>
          <div class="column-list">
            <label
              v-for="col in tableColumns"
              :key="col.COLUMN_NAME"
              class="column-item"
              :class="{ selected: selectedColumns.includes(col.COLUMN_NAME) }"
            >
              <input
                type="checkbox"
                :checked="selectedColumns.includes(col.COLUMN_NAME)"
                @change="toggleColumn(col.COLUMN_NAME)"
              />
              <span class="col-name">{{ col.COLUMN_NAME }}</span>
              <span class="col-type">{{ col.DATA_TYPE }}</span>
              <span v-if="col.COLUMN_KEY === 'PRI'" class="col-key">PK</span>
              <span class="col-comment">{{ col.COLUMN_COMMENT || '' }}</span>
            </label>
          </div>
        </div>
        
        <!-- WHERE 条件 -->
        <div v-if="selectedTable && tableColumns.length > 0" class="form-section">
          <div class="section-title">
            <span>WHERE 条件</span>
            <button class="link-btn" @click="addWhereCondition">+ 添加条件</button>
          </div>
          <div v-if="whereConditions.length === 0" class="empty-hint small">暂无条件（SQL 将查询所有数据）</div>
          <div v-else class="where-list">
            <div v-for="(cond, index) in whereConditions" :key="index" class="where-item">
              <select v-model="cond.field" class="where-field">
                <option v-for="col in tableColumns" :key="col.COLUMN_NAME" :value="col.COLUMN_NAME">
                  {{ col.COLUMN_NAME }}
                </option>
              </select>
              <select v-model="cond.operator" class="where-operator">
                <option value="=">=</option>
                <option value="<>"><></option>
                <option value=">">></option>
                <option value="<"><</option>
                <option value=">=">>=</option>
                <option value="<="><=</option>
                <option value="LIKE">LIKE</option>
                <option value="IN">IN</option>
              </select>
              <input
                v-model="cond.value"
                type="text"
                class="where-value"
                placeholder="值或 {参数名}"
              />
              <button class="remove-btn" @click="removeWhereCondition(index)">×</button>
            </div>
          </div>
        </div>
        
        <!-- LIMIT -->
        <div v-if="selectedTable" class="form-section">
          <div class="section-title">LIMIT</div>
          <input v-model.number="limitValue" type="number" class="limit-input" min="1" max="10000" />
        </div>
        
        <!-- SQL 预览 -->
        <div v-if="generatedSql" class="form-section">
          <div class="section-title">生成的 SQL 预览</div>
          <pre class="sql-preview">{{ generatedSql }}</pre>
        </div>
      </div>
      
      <div class="dialog-footer">
        <button class="dialog-btn cancel" @click="handleClose">取消</button>
        <button 
          class="dialog-btn confirm" 
          @click="handleImport"
          :disabled="!generatedSql"
        >
          导入
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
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
  z-index: 3000;
}

.sql-import-dialog {
  width: 700px;
  max-width: 90vw;
  max-height: 85vh;
  background: white;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2);
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 15px 20px;
  border-bottom: 1px solid #eee;
  font-weight: bold;
  font-size: 16px;
}

.close-btn {
  background: none;
  border: none;
  font-size: 20px;
  cursor: pointer;
  color: #999;
  padding: 0;
  line-height: 1;
}

.close-btn:hover {
  color: #333;
}

.dialog-body {
  flex: 1;
  padding: 20px;
  overflow-y: auto;
}

.dialog-footer {
  padding: 15px 20px;
  border-top: 1px solid #eee;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.dialog-btn {
  padding: 8px 20px;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
}

.dialog-btn.confirm {
  background: #4caf50;
  color: white;
}

.dialog-btn.confirm:disabled {
  background: #ccc;
  cursor: not-allowed;
}

.dialog-btn.cancel {
  background: #f5f5f5;
  color: #666;
}

.error-message {
  padding: 10px;
  background: #ffebee;
  color: #c62828;
  border-radius: 4px;
  margin-bottom: 15px;
  font-size: 13px;
}

.form-section {
  margin-bottom: 20px;
}

.section-title {
  font-size: 14px;
  font-weight: bold;
  color: #333;
  margin-bottom: 10px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.link-btn {
  background: none;
  border: none;
  color: #4caf50;
  cursor: pointer;
  font-size: 12px;
  padding: 0;
}

.link-btn:hover {
  text-decoration: underline;
}

.loading, .empty-hint {
  padding: 20px;
  text-align: center;
  color: #999;
  font-size: 13px;
}

.empty-hint.small {
  padding: 10px;
  font-size: 12px;
}

.table-list {
  max-height: 150px;
  overflow-y: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
}

.table-item {
  padding: 8px 12px;
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid #f0f0f0;
}

.table-item:last-child {
  border-bottom: none;
}

.table-item:hover {
  background: #f5f5f5;
}

.table-item.selected {
  background: #e3f2fd;
}

.table-name {
  font-family: monospace;
  font-size: 13px;
  color: #333;
}

.table-comment {
  font-size: 12px;
  color: #999;
}

.column-list {
  max-height: 180px;
  overflow-y: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
}

.column-item {
  display: flex;
  align-items: center;
  padding: 6px 12px;
  cursor: pointer;
  border-bottom: 1px solid #f0f0f0;
  font-size: 13px;
}

.column-item:last-child {
  border-bottom: none;
}

.column-item:hover {
  background: #f5f5f5;
}

.column-item.selected {
  background: #e8f5e9;
}

.column-item input[type="checkbox"] {
  margin-right: 8px;
}

.col-name {
  font-family: monospace;
  min-width: 120px;
  color: #333;
}

.col-type {
  color: #999;
  font-size: 12px;
  min-width: 60px;
}

.col-key {
  background: #ff9800;
  color: white;
  padding: 1px 4px;
  border-radius: 2px;
  font-size: 10px;
  margin-left: 8px;
}

.col-comment {
  color: #999;
  font-size: 12px;
  margin-left: 10px;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.where-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.where-item {
  display: flex;
  gap: 8px;
  align-items: center;
}

.where-field, .where-operator {
  padding: 6px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
}

.where-field {
  min-width: 120px;
}

.where-operator {
  min-width: 70px;
}

.where-value {
  flex: 1;
  padding: 6px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
  font-family: monospace;
}

.remove-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  background: #f44336;
  color: white;
  border: none;
  border-radius: 50%;
  font-size: 14px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.limit-input {
  width: 100px;
  padding: 6px 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 13px;
}

.sql-preview {
  background: #f5f5f5;
  padding: 12px;
  border-radius: 4px;
  font-family: monospace;
  font-size: 13px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 150px;
  overflow-y: auto;
  margin: 0;
  color: #333;
}
</style>
