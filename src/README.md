# IA Media Downloader - 重构版

这是重构后的代码结构，采用模块化设计，提高可维护性和可测试性。

## 目录结构

```
src/
├── types.js                    # JSDoc 类型定义
├── config/
│   ├── defaults.js             # 默认配置
│   └── index.js                # 配置加载和验证
├── utils/
│   ├── http.js                 # HTTP 请求工具
│   └── fs.js                   # 文件系统工具
├── services/
│   ├── WaybackService.js       # Internet Archive API 封装
│   ├── MediaExtractor.js       # HTML 媒体提取
│   └── Downloader.js           # 文件下载服务
└── core/
    ├── ProgressTracker.js      # 进度跟踪和持久化
    ├── ArchiveExplorer.js      # 存档探索核心流程
    └── DownloadManager.js      # 下载管理
```

## 设计原则

### 1. 单一职责 (Single Responsibility)
- 每个模块只负责一个明确的功能
- `WaybackService`：只处理 IA API 调用
- `MediaExtractor`：只负责 HTML 解析
- `Downloader`：只负责文件下载

### 2. 依赖注入 (Dependency Injection)
- 服务通过构造函数接收依赖
- 便于单元测试时 Mock

```javascript
// 示例：可替换的 HTTP 客户端
const service = new WaybackService({
  request: mockRequest
});
```

### 3. 事件驱动 (Event-Driven)
- `ArchiveExplorer` 和 `DownloadManager` 继承 EventEmitter
- 支持进度报告和状态监控

```javascript
explorer.on('progress', ({ current, total }) => {
  console.log(`${current}/${total}`);
});
```

### 4. 配置集中管理
- 环境变量统一通过 `loadConfig()` 处理
- 配置验证在启动时完成

## 使用方式

### CLI 使用（与之前相同）

```bash
# 完整流程：提取 + 下载
node app.js "https://twitter.com/username"

# 只提取媒体 URL
node app.js "https://twitter.com/username" --extract

# 只下载（基于已提取的列表）
node app.js "https://twitter.com/username" --download

# 重试失败的下载
node app.js "https://twitter.com/username" --retry-failed-downloads

# 环境变量配置
PAGE_LIMIT=100 node app.js "https://twitter.com/username"
```

### 程序化使用

```javascript
const { ArchiveExplorer } = require('./src/core/ArchiveExplorer');
const { WaybackService } = require('./src/services/WaybackService');
const { MediaExtractor } = require('./src/services/MediaExtractor');
const { ProgressTracker } = require('./src/core/ProgressTracker');

async function main() {
  const explorer = new ArchiveExplorer({
    waybackService: new WaybackService(),
    mediaExtractor: new MediaExtractor(),
    progressTracker: new ProgressTracker('./downloads/user'),
    config: { pageLimit: 100 },
  });

  explorer.on('progress', console.log);
  
  const media = await explorer.explore('https://twitter.com/user');
  console.log(`Found ${media.length} media files`);
}
```

## 与原版的兼容性

- ✅ 保留原有下载目录结构
- ✅ 保留 progress.json 格式
- ✅ 保留 media-list.jsonl 格式
- ✅ 保留命令行参数
- ✅ 保留环境变量配置

## 新增功能

1. **更好的帮助信息**：`--help` 显示完整使用说明
2. **版本信息**：`--version` 显示版本号
3. **配置验证**：启动时验证配置有效性
4. **事件驱动进度**：更细粒度的进度事件
5. **可测试性**：支持依赖注入便于单元测试

## 原代码备份

原版代码已备份为 `app.js.backup`
