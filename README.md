# 小安问答 · XiaoAn Chat

一个基于 **FastAPI + DeepSeek** 的本地对话助手。前端用原生 HTML/CSS/JS 手写，后端只保留必要接口，会话数据以 JSON 文件落盘，不需要数据库。

适合作为 FastAPI 入门实践，或作为理解「一个最小可用的 LLM 对话应用需要哪些部件」的参考。

## 界面预览

**对话首页**：左侧是会话历史与新建入口，右侧是空状态引导，右上角可切换深浅主题

![对话首页](docs/screenshots/01-home.png)

**对话过程**：用户消息右对齐，模型回复支持 Markdown 列表渲染；左侧按「今天」等时间分组展示历史会话

![对话过程](docs/screenshots/02-chat.png)

## 功能特性

- **多会话管理**：新建对话、侧栏历史列表、切换会话、删除会话
- **上下文保持**：同一会话内的多轮消息按顺序带入模型，形成连续对话
- **消息持久化**：每轮问答实时写入 `sessions/{会话ID}.json`，重启服务后可继续
- **Markdown 渲染**：前端自实现简易解析，支持标题、列表、行内代码和代码块高亮
- **深浅主题**：一键切换，选择记录在 `localStorage`
- **统一响应结构**：所有接口返回 `{code, message, data}`
- **全局异常兜底**：未捕获异常统一返回 500 与友好提示，避免把堆栈暴露给前端

## 技术栈

| 层次 | 技术 |
| --- | --- |
| Web 框架 | FastAPI 0.162 |
| ASGI 服务器 | Uvicorn 0.54 |
| 大模型 SDK | OpenAI Python SDK（指向 DeepSeek 兼容接口） |
| 模型 | DeepSeek（`deepseek-flash`，开启 thinking） |
| 前端 | 原生 HTML / CSS / JavaScript，无构建步骤 |
| 数据存储 | 本地 JSON 文件 |

## 目录结构

```
xiaoan-qa/
├── main.py              # 后端全部逻辑：路由、会话读写、模型调用
├── requirements.txt
├── static/
│   ├── index.html       # 页面骨架
│   ├── style.css        # 样式与主题变量
│   └── app.js           # 会话管理、消息渲染、主题切换
├── sessions/            # 会话数据，运行时自动创建（不纳入版本管理）
├── .env.example
└── README.md
```

## 快速开始

### 环境要求

- Python 3.10+

### 1. 安装依赖

```bash
git clone git@github.com:anlan1023/xiaoan-qa.git
cd xiaoan-qa

python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

### 2. 配置 API Key

复制模板并填入你的 Key：

```bash
cp .env.example .env
```

```dotenv
DEEPSEEK_API_KEY=sk-your-deepseek-api-key
```

Key 可在 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) 创建。也支持直接设置同名系统环境变量，此时系统环境变量优先于 `.env`。

### 3. 启动

```bash
python main.py
```

浏览器打开 http://127.0.0.1:8000 即可对话。

## API 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/` | 返回前端页面 |
| POST | `/api/sessions` | 新建会话，返回会话 ID |
| GET | `/api/sessions` | 会话列表，按创建时间倒序 |
| GET | `/api/sessions/{session_id}` | 读取指定会话的全部消息 |
| POST | `/api/sessions/{session_id}/messages` | 发送一条消息并返回模型回复 |
| DELETE | `/api/sessions/{session_id}` | 删除指定会话 |

发送消息示例：

```bash
curl -X POST http://127.0.0.1:8000/api/sessions/2026-11-23_21-44-43/messages \
  -H "Content-Type: application/json" \
  -d '{"message": "帮我总结一下 FastAPI 和 Flask 的区别"}'
```

响应结构：

```json
{
  "code": 200,
  "message": "ok",
  "data": {
    "current_session": "2026-11-23_21-44-43",
    "messages": [
      {"role": "user", "content": "..."},
      {"role": "assistant", "content": "..."}
    ]
  }
}
```

## 数据存储说明

会话文件名即会话 ID，格式为 `YYYY-MM-DD_HH-MM-SS`，同一秒内重复创建会追加序号避免覆盖。

每次请求都会把整个会话文件读入内存、追加消息后整体写回。对单用户本地使用足够，也是本项目有意保持的简单设计；如果要多用户或多实例部署，应换成数据库并加分页与并发控制。

## 已知限制

- **无鉴权**：接口不做用户校验，默认只监听 `127.0.0.1`，请勿直接暴露到公网
- **非流式输出**：模型调用使用 `stream=False`，需等完整回复生成后才返回；改造成流式可参考 FastAPI 的 `StreamingResponse`
- **无并发控制**：同一会话并发写入可能互相覆盖
- **无自动重试**：模型接口超时或限流时直接返回 500

## 许可证

[MIT License](LICENSE)
