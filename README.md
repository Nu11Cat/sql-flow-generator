# SQL Flow Generator

一个基于 Electron + Vue 的 SQL 流程管理工具，通过图形化界面轻松配置和管理多步骤 SQL 执行流程。

## 功能特点

- **多步骤 SQL 流程**：将复杂业务拆分为多个步骤，支持参数传递和条件跳转
- **数据库表结构导入**：从数据库直接导入表结构，快速生成 SQL 语句
- **参数化管理**：支持用户输入参数、参数历史记录自动补全
- **结果实时查看**：执行结果支持搜索、分页、导出（CSV/Excel）
- **执行日志**：完整的执行过程日志，便于排查问题
- **配置导入/导出**：轻松备份和迁移配置
- **多方案管理**：支持多个独立配置方案

## 技术栈

- **前端框架**：Vue 3 + Element Plus
- **桌面框架**：Electron
- **构建工具**：electron-vite + electron-builder
- **SQL 编辑器**：CodeMirror 6 + sql-formatter
- **数据库驱动**：mysql2
- **Excel 导出**：exceljs

## 系统要求

- Node.js >= 18
- MySQL 数据库（用于执行 SQL 流程）
- Windows / macOS / Linux

## 安装

```bash
# 克隆项目
git clone <repository-url>
cd sql-flow-generator

# 安装依赖
npm install
```

## 开发

```bash
# 启动开发服务器
npm run dev
```

## 构建

```bash
# 构建 Windows 安装包
npm run build:win

# 构建 macOS 安装包
npm run build:mac

# 构建 Linux 安装包
npm run build:linux
```

构建产物位于 `dist` 目录下。

## 使用说明

### 1. 配置数据库连接

首次使用需要在「配置」模式下设置数据库连接信息。

### 2. 创建分类和事件

- 在左侧导航栏创建分类
- 在分类下创建具体的事件（业务场景）

### 3. 配置 SQL 流程

为每个事件添加多个步骤，每个步骤包含：

- **步骤描述**：说明步骤作用
- **SQL 语句**：使用 `{参数名}` 引用用户输入参数，使用 `{步骤变量名}` 引用前置步骤结果
- **参数配置**：设置参数来源（用户填写 / 从前置步骤选择）

### 4. 执行流程

切换到「使用」模式，选择事件并填写参数后执行。

## 项目结构

```
sql-flow-generator/
├── src/
│   ├── main/           # Electron 主进程
│   ├── preload/        # 预加载脚本
│   └── renderer/       # Vue 渲染进程
│       └── src/
│           ├── components/   # Vue 组件
│           ├── assets/       # 静态资源
│           ├── App.vue       # 根组件
│           └── main.js       # 入口文件
├── resources/          # 应用资源（图标等）
├── build/              # 构建配置
└── dist/               # 构建输出
```

## 许可证

MIT License
