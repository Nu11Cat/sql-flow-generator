<script setup>
import { ref, onMounted, watch } from 'vue'


const props = defineProps({
  visible: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close', 'save'])

// 数据库配置
const dbConfig = ref({
  host: 'localhost',
  port: 3306,
  user: 'root',
  password: '',
  database: '',
  charset: 'utf8mb4'
})

const isSaving = ref(false)
const error = ref('')
const configPath = ref('')

// 加载配置
async function loadDbConfig() {
  try {
    const config = await window.api.getDbConfig()
    if (config) {
      // 确保是普通对象
      dbConfig.value = {
        host: config.host || 'localhost',
        port: config.port || 3306,
        user: config.user || 'root',
        password: config.password || '',
        database: config.database || '',
        charset: config.charset || 'utf8mb4'
      }
    }
  } catch (err) {
    error.value = '加载数据库配置失败: ' + err.message
  }
}

async function loadConfigPath() {
  try {
    configPath.value = await window.api.getConfigPath()
  } catch (err) {
    console.error('加载配置路径失败:', err)
  }
}

// 保存配置
async function saveConfig() {
  isSaving.value = true
  error.value = ''
  
  try {
    // 将 ref 转为普通对象
    const configData = {
      ...dbConfig.value,
      port: Number(dbConfig.value.port) || 3306
    }

    const result = await window.api.saveDbConfig(configData)
    if (result.success) {
      emit('save', dbConfig.value)
      emit('close')
    } else {
      error.value = result.error || '保存失败'
    }
  } catch (err) {
    error.value = err.message
  } finally {
    isSaving.value = false
  }
}

// 关闭
function close() {
  emit('close')
}

watch(() => props.visible, (visible) => {
  if (visible) {
    loadDbConfig()
    loadConfigPath()
  }
})

onMounted(() => {
  if (props.visible) {
    loadDbConfig()
    loadConfigPath()
  }
})

</script>

<template>
  <div v-if="visible" class="db-config-overlay" @click="close">
    <div class="db-config-dialog" @click.stop>
      <div class="dialog-header">
        <h3>数据库配置</h3>
        <button class="close-btn" @click="close">×</button>
      </div>
      
      <div class="dialog-body">
        <div class="form-group">
          <label>主机</label>
          <input v-model="dbConfig.host" type="text" placeholder="localhost" />
        </div>
        
        <div class="form-group">
          <label>端口</label>
          <input v-model="dbConfig.port" type="number" placeholder="3306" />
        </div>
        
        <div class="form-group">
          <label>用户名</label>
          <input v-model="dbConfig.user" type="text" placeholder="root" />
        </div>
        
        <div class="form-group">
          <label>密码</label>
          <input v-model="dbConfig.password" type="password" placeholder="请输入密码" />
        </div>
        
        <div class="form-group">
          <label>数据库名</label>
          <input v-model="dbConfig.database" type="text" placeholder="请输入数据库名" />
        </div>
        
        <div class="form-group">
          <label>字符集</label>
          <select v-model="dbConfig.charset">
            <option value="utf8mb4">utf8mb4</option>
            <option value="utf8">utf8</option>
            <option value="latin1">latin1</option>
          </select>
        </div>
        
        <div v-if="error" class="error-message">{{ error }}</div>

        <div class="config-path-info">
          <span class="config-path-label">配置文件路径：</span>
          <span class="config-path-value">{{ configPath }}</span>
        </div>
      </div>
      
      <div class="dialog-footer">
        <button class="save-btn" @click="saveConfig" :disabled="isSaving">
          {{ isSaving ? '保存中...' : '保存' }}
        </button>
        <button class="cancel-btn" @click="close">取消</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.db-config-overlay {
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

.db-config-dialog {
  background: white;
  border-radius: 8px;
  width: 400px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 15px 20px;
  border-bottom: 1px solid #eee;
}

.dialog-header h3 {
  margin: 0;
  font-size: 16px;
  color: #333;
}

.close-btn {
  background: none;
  border: none;
  font-size: 24px;
  color: #999;
  cursor: pointer;
  padding: 0;
  line-height: 1;
}

.close-btn:hover {
  color: #333;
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

.form-group input,
.form-group select {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 14px;
  outline: none;
}

.form-group input:focus,
.form-group select:focus {
  border-color: #1a1a2e;
}

.error-message {
  color: #f44336;
  font-size: 14px;
  margin-top: 10px;
}

.config-path-info {
  margin-top: 15px;
  padding: 10px;
  background: #f5f5f5;
  border-radius: 4px;
  font-size: 12px;
  word-break: break-all;
}

.config-path-label {
  color: #666;
  font-weight: bold;
}

.config-path-value {
  color: #333;
}

.dialog-footer {
  padding: 15px 20px;
  border-top: 1px solid #eee;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.save-btn {
  padding: 8px 20px;
  background: #1a1a2e;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 14px;
  cursor: pointer;
}

.save-btn:hover:not(:disabled) {
  background: #2a2a3e;
}

.save-btn:disabled {
  background: #ccc;
  cursor: not-allowed;
}

.cancel-btn {
  padding: 8px 20px;
  background: #f5f5f5;
  color: #666;
  border: none;
  border-radius: 4px;
  font-size: 14px;
  cursor: pointer;
}

.cancel-btn:hover {
  background: #e5e5e5;
}
</style>