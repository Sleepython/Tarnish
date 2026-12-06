# 失译之银 · Tarnish

<p align="center">
  <img src="client/public/brand/tarnish-logo.png" width="240" alt="失译之银 Tarnish 品牌标志" />
</p>

> 把翻译中丢失的意义刻成一根银条。

[**在线体验 →**](https://silver.icarusea.qzz.io/)

---

## 这是什么

Traduttore, traditore——意大利语里"翻译者"和"背叛者"只差一个音节，这句谚语本身就是一个翻译的悖论。而当它被译成中文"翻译即背叛"，那层声音上的巧合也跟着丢掉了。"缘分"译成 fate，就只剩命中注定，丢了恰好遇见。"囫囵吞枣"译成 to accept without thinking，枣不见了。而 tarnish 译成"失去光泽"，只剩物理变化，丢了英语里"声誉蒙尘"的暗喻——这个词，也是我们的英文名：银会失去光泽，意义也会在翻译中黯淡，失译之银要做的，是把那层黯淡的部分重新擦亮。

**失译之银**把原词和译词刻在银条两面。系统从知乎社区检索真人对这个词的讨论，结合词典与大模型，分析翻译过程中丢失了哪些意义，并把丢失的部分化作一个小魔法。每根银条都附有知乎回答的原文摘录和链接。然而，意义不是标准答案，是由每一个说这种话的人共同定义的。因此，我们加入了认可与质疑的按钮，每次的认可或质疑都会对应地改变银条的成色，成色过低的银条将会裂开。

## 功能

- **刻银**：输入一个词，选择语言对（中↔英、粤语↔普通话、日语、意大利语等），生成一根双面银条
- **银条翻转**：点击银条在正面（原词）和背面（译词）之间翻转，金属质感 + 光泽扫过动画
- **丢失的意义**：展示 2–4 层翻译中丢失的语义、文化联想或字面意象，每层标注引用来源
- **魔法**：基于丢失的意义设计一个具体的魔法效果
- **知乎引用**：展示支撑分析的知乎回答和文章摘录，附答主名、赞同数和原文链接
- **追问：问问刘看山**：银条下方的追问框，调用知乎直答回答词义相关的问题
- **认可与质疑**：用户可以认可或质疑一根银条的分析，质疑过多时银条会出现裂纹
- **银库**：浏览所有已刻银条，支持搜索、语言筛选和排序
- **分享**：分享到知乎、朋友圈，或下载银条图片

## 架构

```
client/  Vite + React + TypeScript
server/  Express + TypeScript + Zod
```

生产模式下 Express 托管前端构建产物，单端口运行。

### 生成流程

```
用户输入词 + 语言对
       ↓
知乎搜索检索 2–5 条相关回答（知识库 + 本地语料兜底）
       ↓
第一轮：词义分析（back / lost / retained / gap / chosen_lost）
       ↓
第二轮：魔法设计（2–4 个候选 → 过滤 → 选定）
       ↓
Zod 校验 → 存储 → 返回 SilverBar
```

- 主模型：MiMo（mimo-v2.6-pro）
- 备用：DeepSeek flash → 知乎直答（zhida-fast-1p5）
- 两轮分别独立采样（第一轮 temperature 0.5，第二轮 temperature 1.0 / top_p 0.95）

### 知乎开放能力

| 能力 | 用途 |
|------|------|
| 知乎搜索 | 主检索，查找与输入词相关的回答和文章 |
| 知识库 RAG | 补充检索，使用预整理的回答摘录 |
| 知乎直答 | "问问刘看山"追问 + 生成模型兜底 |
| OAuth 登录 | 用户身份验证，每人每条银条一票 |

### 存储

统一的 `Store` 接口，通过环境变量切换：

- `file`：本地 JSON 文件（开发和当前生产）
- `cloudbase`：腾讯云 CloudBase 文档数据库
- `browser`：浏览器 localStorage（备用部署）

## 本地运行

```bash
git clone https://github.com/Sleepython/Tarnish.git
cd Tarnish

npm install
cp .env.example .env
# 编辑 .env，填入必要的密钥

# 开发模式（前后端分别启动）
npm run dev

# 生产模式
npm run build
npm start
```

### 演示模式

不需要任何 API 密钥即可体验核心流程：

```bash
# .env 中设置
DEMO_MODE=true
```

演示模式使用预缓存的银条数据。

### 环境变量

见 `.env.example`。主要配置项：

- `LLM_PROVIDER` / `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY`：大模型
- `ZHIHU_ACCESS_SECRET`：知乎开放平台
- `STORE`：存储后端
- `DEMO_MODE`：演示模式

## 数据与素材

- `server/data/demo-cache.json`：演示用银条缓存
- `server/data/vault-cache.json`：银库预置银条
- `server/data/corpus.json`：本地兜底语料
- 刘看山素材：知乎官方赛事素材包，仅限比赛期间使用

## 灵感

创意灵感来自 R. F. Kuang 的小说 *Babel*（《巴别塔》）中"翻译的意义落差产生力量"这一设定。产品名称、视觉设计和所有银条内容均为原创，由系统根据知乎真人回答重新生成。
