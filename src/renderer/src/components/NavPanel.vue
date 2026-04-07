<script setup>
import { ref, onMounted, watch, computed } from 'vue'

const props = defineProps({
  categories: {
    type: Array,
    default: () => []
  },
  selectedEvent: {
    type: Object,
    default: null
  },
  mode: {
    type: String,
    default: 'use' // 'use' or 'config'
  }
})

const emit = defineEmits([
  'select-event',
  'add-category',
  'delete-category',
  'update-category',
  'add-event',
  'delete-event',
  'update-event',
  'request-input',
  'request-confirm'
])

// 搜索关键字
const searchKeyword = ref('')

// 本地展开状态，用于切换
const localExpanded = ref({})

// 初始化展开状态
function initExpanded() {
  props.categories.forEach(cat => {
    if (!(cat.id in localExpanded.value)) {
      localExpanded.value[cat.id] = cat.expanded !== false
    }
  })
}

// 切换展开/折叠
function toggleExpand(categoryId) {
  localExpanded.value[categoryId] = !localExpanded.value[categoryId]
}

// 判断是否展开
function isExpanded(categoryId) {
  return localExpanded.value[categoryId] !== false
}

// 展开全部
function expandAll() {
  props.categories.forEach(cat => {
    localExpanded.value[cat.id] = true
  })
}

// 折叠全部
function collapseAll() {
  props.categories.forEach(cat => {
    localExpanded.value[cat.id] = false
  })
}

// 过滤后的分类（包含搜索过滤）
const filteredCategories = computed(() => {
  if (!searchKeyword.value.trim()) {
    return props.categories
  }
  const keyword = searchKeyword.value.toLowerCase()
  return props.categories.map(cat => {
    const filteredChildren = cat.children.filter(event =>
      event.name.toLowerCase().includes(keyword)
    )
    return {
      ...cat,
      children: filteredChildren
    }
  }).filter(cat => cat.children.length > 0)
})

// 搜索时自动展开匹配的分类
watch(searchKeyword, (newVal) => {
  if (newVal.trim()) {
    // 搜索时展开所有分类
    props.categories.forEach(cat => {
      localExpanded.value[cat.id] = true
    })
  }
})

function selectEvent(category, event) {
  emit('select-event', {
    catId: category.id,
    category,
    event
  })
}


// 发送操作请求到父组件
function requestAddCategory() {
  emit('request-input', { type: 'add-category' })
}

function requestEditCategory(catId, currentName) {
  emit('request-input', { type: 'edit-category', catId, currentValue: currentName })
}

function requestAddEvent(catId) {
  emit('request-input', { type: 'add-event', catId })
}

function requestEditEvent(catId, eventId, currentName) {
  emit('request-input', { type: 'edit-event', catId, eventId, currentValue: currentName })
}

function requestDeleteCategory(catId, catName) {
  emit('request-confirm', { 
    type: 'delete-category', 
    catId, 
    message: `确定要删除分类 "${catName}" 及其所有事件吗？` 
  })
}

function requestDeleteEvent(catId, eventId, eventName) {
  emit('request-confirm', { 
    type: 'delete-event', 
    catId, eventId,
    message: `确定要删除事件 "${eventName}" 吗？` 
  })
}

// 监听分类变化，重新初始化
watch(() => props.categories, () => {
  initExpanded()
}, { deep: true })

// 初始化
initExpanded()
</script>

<template>
  <div class="nav-panel">
    <div class="toolbar">
      <input
        v-model="searchKeyword"
        type="text"
        class="search-input"
        placeholder="搜索..."
      />
      <div class="tool-buttons">
        <span class="tool-btn" @click="expandAll" title="展开全部">⊞</span>
        <span class="tool-btn" @click="collapseAll" title="折叠全部">⊟</span>
      </div>
    </div>
    
    <!-- 配置模式下显示新增分类按钮 -->
    <div v-if="mode === 'config'" class="add-category-btn">
      <button @click="requestAddCategory">+ 新增分类</button>
    </div>
    
    <div
      v-for="category in filteredCategories"
      :key="category.id"
      class="category"
    >
      <div class="category-header" @click="toggleExpand(category.id)">
        <span class="arrow" :class="{ expanded: isExpanded(category.id) }">▶</span>
        <span class="category-name">{{ category.name }}</span>
        
        <!-- 配置模式下的操作按钮 -->
        <template v-if="mode === 'config'">
          <span class="edit-btn" @click.stop="requestEditCategory(category.id, category.name)" title="编辑">✎</span>
          <span class="delete-btn" @click.stop="requestDeleteCategory(category.id, category.name)" title="删除">✕</span>
        </template>
      </div>
      
      <div v-show="isExpanded(category.id)" class="category-children">
        <div
          v-for="event in category.children"
          :key="event.id"
          class="event-item"
          :class="{ selected: selectedEvent && selectedEvent.event.id === event.id }"
          @click="selectEvent(category, event)"
        >
          <span class="event-name">• {{ event.name }}</span>
          
          <!-- 配置模式下的操作按钮 -->
          <template v-if="mode === 'config'">
            <span class="edit-btn" @click.stop="requestEditEvent(category.id, event.id, event.name)" title="编辑">✎</span>
            <span class="delete-btn" @click.stop="requestDeleteEvent(category.id, event.id, event.name)" title="删除">✕</span>
          </template>
        </div>
        
        <!-- 配置模式下显示新增事件按钮 -->
        <div v-if="mode === 'config'" class="add-event-btn">
          <button @click.stop="requestAddEvent(category.id)">+ + 添加事件</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.nav-panel {
  width: 260px;
  background: #f5f5f5;
  padding: 10px;
  border-right: 1px solid #ddd;
  overflow-y: auto;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid #ddd;
}

.search-input {
  flex: 1;
  padding: 4px 8px;
  border: 1px solid #ccc;
  border-radius: 4px;
  font-size: 12px;
  outline: none;
}

.search-input:focus {
  border-color: #4caf50;
}

.tool-buttons {
  display: flex;
  gap: 4px;
  margin-left: 8px;
}

.tool-btn {
  cursor: pointer;
  font-size: 14px;
  padding: 2px 6px;
  border-radius: 4px;
  background: #e0e0e0;
}

.tool-btn:hover {
  background: #ccc;
}

.add-category-btn {
  margin-bottom: 10px;
}

.add-category-btn button {
  width: 100%;
  padding: 6px;
  background: #d0d0d0;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}

.add-category-btn button:hover {
  background: #c0c0c0;
}

.category {
  margin-bottom: 10px;
}

.category-header {
  display: flex;
  align-items: center;
  padding: 8px;
  cursor: pointer;
  user-select: none;
  background: #e0e0e0;
  border-radius: 4px;
}

.category-header:hover {
  background: #d0d0d0;
}

.arrow {
  font-size: 10px;
  margin-right: 6px;
  transition: transform 0.2s;
}

.arrow.expanded {
  transform: rotate(90deg);
}

.category-name {
  font-weight: bold;
  color: #333;
  flex: 1;
}

.edit-btn, .delete-btn {
  font-size: 12px;
  padding: 2px 4px;
  margin-left: 4px;
  cursor: pointer;
  border-radius: 3px;
}

.edit-btn {
  background: #e0e0e0;
}

.edit-btn:hover {
  background: #ccc;
}

.delete-btn {
  background: #ffdddd;
}

.delete-btn:hover {
  background: #ffcccc;
}

.category-children {
  margin-left: 10px;
}

.event-item {
  display: flex;
  align-items: center;
  padding: 8px 8px 8px 20px;
  cursor: pointer;
  border-radius: 4px;
  margin: 2px 0;
}

.event-item:hover {
  background: #e0e0e0;
}

.event-item.selected {
  background: #4caf50;
  color: white;
}

.event-name {
  flex: 1;
}

.add-event-btn {
  padding: 4px 20px;
}

.add-event-btn button {
  width: 100%;
  padding: 4px;
  background: #f0f0f0;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 11px;
}

.add-event-btn button:hover {
  background: #e0e0e0;
}
</style>