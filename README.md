# 失译之银 · Tarnish

<p align="center">
  <img src="client/public/brand/tarnish-logo.png" width="240" alt="失译之银 Tarnish 品牌标志" />
</p>

> 把翻译中丢失的意义刻成一根银条。

[**在线体验 →**](https://silver.icarusea.qzz.io/)

---

## 这是什么

Traduttore, traditore——意大利语里"翻译者"和"背叛者"只差一个音节，这句谚语本身就是一个翻译的悖论。而当它被译成中文"翻译即背叛"，那层声音上的巧合也跟着丢掉了。"缘分"译成 fate，就只剩命中注定，丢了恰好遇见。"囫囵吞枣"译成 to accept without thinking，枣不见了。而 tarnish 译成"失去光泽"，只剩物理变化，丢了英语里"声誉蒙尘"的暗喻——这个词，也是我们的英文名：银会失去光泽，意义也会在翻译中黯淡，失译之银要做的，是把那层黯淡的部分重新擦亮。

**失译之银**把原词和译词刻在银条两面，结合词典与大模型，探索翻译中未被保留的意义，再把它化作一个小魔法。依据可以来自离线开放词典、本地语料和可选的社区检索；每层区分词典、知乎或大模型分析。认可与质疑改变银条成色，质疑过多时银条会断开。

当前界面仍为中文。英文界面、双语例句和新的问答社区来源属于后续方向，尚未实现。

![刻银台](docs/images/home.png)
![银条详情](docs/images/detail.png)

## 功能

- **刻银与翻转**：输入词语及语言对，生成双面银条、丢失的意义、魔法与使用场景。
- **依据**：展示词典段落及其来源、社区短摘录和原文链接；无引用的层标为大模型分析。引用存在不等于解释一定正确。
- **认可与质疑**：默认按浏览器设备一票，保留已有票数与记录。
- **银库**：同词分组、多译法切换、搜索、语言筛选、排序和裂纹筛选。
- **分享**：复制详情链接、下载银条图片，浏览器支持时使用系统分享。
- **进度与排队**：逐步显示词义分析与魔法结果，新刻银默认最多同时处理 4 个。

## 架构

`client/`：Vite + React + TypeScript。`server/`：Express + TypeScript + Zod。
生产环境由 Express 托管前端构建产物，单端口、单实例运行。

### 生成流程

```
原词 + 语言对 → 本地语料（可选社区检索）
             → 词典模式：查原词 → 选译词 → 查译词常用义项
             → 第一轮：词义、retained/gap 与段落引用
             → 第二轮：魔法候选 → 过滤 → 选定
             → 校验、保存银条、返回结果
```

- 主模型 MiMo pro；当前轮失败时使用配置的 DeepSeek flash，不以知乎直答兜底。
- 词典模式选译词/分析 temperature 0.2；普通模式分析默认 0.5；魔法默认 temperature 1.0、top_p 0.95。
- 模型用量以结构化 stdout 日志记录轮次、token、耗时和降级情况，不记录 prompt、回复正文或密钥；没有费用拦截。
- 词典缺失时退回普通生成路径并发出固定警告。离线词库不随代码分发。

### 可选知乎能力

搜索/知识库、历史追问后端、OAuth 代码保留，但分别由 `ZHIHU_RETRIEVAL_ENABLED`、`ZHIHU_ASK_ENABLED`、`ZHIHU_OAUTH_ENABLED` 控制，全部默认关闭。默认配置无需知乎凭据，不调用知乎接口。追问入口暂时隐藏，已有短摘录仍保留来源链接。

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

### 环境变量与词典

见 `.env.example`；真实密钥只填写在本地 `.env`：

- `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL`、`LLM_AUTH_HEADER`：主模型。
- `FALLBACK_LLM_API_KEY`、`FALLBACK_LLM_BASE_URL`、`FALLBACK_LLM_MODEL`、`FALLBACK_LLM_AUTH_HEADER`：备用模型。
- `STORE`、`DEMO_MODE`、`LIVE_MODE`、`FORGE_DAILY_LIMIT`、`FORGE_MAX_CONCURRENT`：存储、演示与流量限制。
- `DICTIONARY_EVIDENCE`、`DICT_DIR`：开启词典证据及只读词库目录；默认关闭。
- 三个 `ZHIHU_*_ENABLED` 开关默认关闭，无需填写知乎凭据。

词库构建需要 Python 3 和本地官方原始文件，详见 [词典构建说明](docs/dictionaries.md)。词库不进入 Git 或 Docker 镜像；部署时只读挂载。`npm run dict -- 缘分 zh en` 可查询本地词条。

### 离线验证

```bash
node --import tsx --test server/test/*.test.mjs client/test/*.test.mjs
python server/test/dictionary-build.test.py
npm run build
```

## 数据与素材说明

- 知乎内容通过官方接口取得，仅展示短摘录并附原文链接；公开数据限 `demo-cache.json`、`vault-cache.json`、`corpus.json`。第三方内容的权利归原作者及相应权利人。
- 公开版不含历史银条归档，`server/data/vault-archive.json` 是空数组占位。
- 实验与评测原始数据不包含在公开仓库中，完整开发记录保存在私有仓库。
- 银条与刻刀 SVG 为项目自绘，不包含第三方角色。字体保留 OFL，OpenCC 字表保留其 LICENSE。
- 代码与词典数据的许可不同；词典来源、裁剪说明和署名见 [NOTICE](data-dictionaries/NOTICE) 与 [sources.json](data-dictionaries/sources.json)。词典数据许可不等于给整个项目授予该许可。

## 灵感

创意参考 R. F. Kuang 的小说 *Babel* 中“翻译的意义落差产生力量”的设定。项目实现、模型创作与原著校订条目分别说明，见 [内容及第三方来源](docs/sources.md)。公开版不分发小说原文扫描或第三方整理词表。
