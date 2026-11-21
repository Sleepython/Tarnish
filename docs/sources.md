# 设定、内容与第三方素材来源

整理日期：2026-11-21。本文区分项目自身实现、原著设定、社区引用与第三方组件。来源说明不表示第三方对项目作出背书，也不将第三方内容纳入项目代码许可。

## 原著设定：《巴别塔》

项目的“银条两面刻写词对，翻译中丢失的意义产生魔法”设定，参考 R. F. Kuang（匡灵秀）的小说《巴别塔》（Babel）。这部分世界观不是本项目原创。书目信息与设定介绍可见出版方的 [Babel 页面](https://subterraneanpress.com/kuang-b/)；项目将其用于语言探索与交互原型，不代表小说官方产品。

需要区分两类银条：

- **原著校订条目**：当前普通银库中的“囫囵吞枣 → to accept without thinking”和“气 → steam”按已有原著资料人工校订。前者参照第一章情节，后者依据团队提供的第二十八章整理截图。依据及校订过程见[囫囵吞枣校订记录](../verification/vault-original-review.md)和[原著参考清单](../verification/babel-reference/index.md)。
- **项目创作条目**：其他银条的魔法主要来自模型候选与人工选择/修改。不能仅因词语曾出现在小说里，就把本项目对应的魔法称作原著效果；“居場所”的当前魔法没有在本项目证据中确认原著出处。

verification/babel-reference/ 的五张图片是团队提供的章节整理材料，并非本项目拥有版权的小说正文；转录保留待核实之处，不能作为所有词源或语言学判断的独立证据。项目没有收录整本小说。原著情节概述、知乎释义证据和模型创作须分别归因。

## 知乎引用与直答

检索通过[知乎数据开放平台](https://developer.zhihu.com/)提供的能力进行，统一封装在 server/src/zhihu/client.ts。项目同时收录知乎回答和专栏文章。

银条 citations 保留内容 ID、类型、标题、作者、原文链接、摘录、赞同数和来源标记。具体出处以每条 citation 的 url 为准；作者为空时显示“知乎用户”，这只是缺失作者信息的占位，不代表作者匿名身份已经核实。

- 页面展示的 excerpt 最多 100 字；模型分析使用关键词附近的 context，最多约 400 字。
- lost 中的 cite 指向实际引用 ID；无法由摘录支持的分析允许不引用，并显示“补充说明 / 来自大模型回答”。
- 引用 ID 校验只能证明引用存在，不能自动证明解释被原文充分支持。知乎摘录用于词义和语境讨论，不冒充小说魔法的出处。
- “问问刘看山”使用知乎直答，回答标注服务来源。实时回答和缓存回答都是模型输出，不等同于某位知乎作者原文。
- verification 中保留了历史检索样本、提示词输入和模型输出，用于核验创作过程；它们不是项目原创语料集，不附带任意再分发授权。公开仓库前应单独核对这些资料的使用范围。

应用不会自动发布知乎回答或文章。引用内容的权利归原作者及相应权利人；用户应通过来源链接阅读完整讨论。

## 刘看山官方素材与独立道具

刘看山是知乎官方 IP。[知乎黑客松 S3 官方页面](https://hackathon-s3.event.zhihu.com/)提供创作支持与刘看山素材入口，其中可直接找到[官方三视图素材包](https://hackathon-s3.event.zhihu.com/assets/kanshan-three-views.zip)。项目实际使用的静态/动态源文件由团队下载后提供，具体文件清单见[素材接入记录](../verification/m7/verification.md)。不能据三视图链接推定它就是所有动态图的下载地址。

仓库只保留页面实际使用的三个 WebP：

| 文件 | 来源与处理 | 用途 |
| --- | --- | --- |
| client/src/assets/kanshan/computer.webp | 官方“电脑”GIF 转码，保留动作、降低帧率 | 工作/加载状态 |
| client/src/assets/kanshan/computer-still.webp | 同一动作的静帧 | 减少动态效果模式 |
| client/src/assets/kanshan/idle.webp | 官方待机动画的选定静帧 | 休息状态与结果区域 |

人物素材未重绘或换色。魔法区域的左右镜像在展示层完成；帽子、魔法棒、书和闪光是项目独立 SVG 图层，不写回原图。道具说明见[props/README](../client/src/assets/props/README.md)，KANSHAN_PROPS=false 可关闭全部道具。

原始素材目录、压缩包与未使用图片不随仓库提交。赛事页面提供参赛创作素材，不应扩张解读为对任何场景、任何改造或公开再分发的无限许可；后续公开范围以官方说明为准。

## 字体与字形匹配数据

| 内容 | 来源 | 仓库处理与许可证 |
| --- | --- | --- |
| Noto Serif SC | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/notoserifsc) | 本地托管 500 字重子集；保留 [OFL.txt](../client/src/assets/fonts/OFL.txt)，SIL OFL 1.1；[处理说明](../client/src/assets/fonts/README.md) |
| OpenCC 字表 | [BYVoid/OpenCC](https://github.com/BYVoid/OpenCC) 的 TSCharacters.txt、JPShinjitaiCharacters.txt | 原样字表用于字符匹配，不改引用原文；保留 [LICENSE](../server/data/opencc/LICENSE)，Apache-2.0；[说明](../server/data/opencc/README.md) |

字体许可复核：Noto Serif SC 的 OFL 1.1 允许使用、嵌入、修改及随软件分发，须保留版权和许可声明，不能将字体本身单独出售。当前唯一随网页分发的字体是上述 Noto Serif SC 子集；其余字体名是系统回退。生产包也附带 [许可证副本](../client/public/licenses/NotoSerifSC-OFL.txt)，路径 `/licenses/NotoSerifSC-OFL.txt`。这不替代刘看山素材等其他内容各自的授权。

## 主要开源组件

以下版本来自本次干净安装的 package-lock.json 与安装包元数据；不是对最新版本的推荐。许可证原文随对应 npm 包分发，依赖锁文件记录传递依赖与确切版本。

| 组件 | 锁定版本 | 用途 | 包声明许可 / 来源 |
| --- | --- | --- | --- |
| React、React DOM | 19.3.1 | 页面与交互 | MIT；[React](https://github.com/react/react) |
| marked | 18.2.1 | Markdown 分词，后续由 React 白名单节点渲染 | MIT；[marked](https://github.com/markedjs/marked) |
| Express | 5.3.0 | HTTP API 与静态资源 | MIT；[Express](https://github.com/expressjs/express) |
| Zod | 4.6.7 | 输入、模型结果与数据校验 | MIT；[Zod](https://github.com/colinhacks/zod) |
| dotenv | 16.6.1 | 本地后端环境变量读取 | BSD-2-Clause；[dotenv](https://github.com/motdotla/dotenv) |
| @cloudbase/node-sdk | 4.2.1 | 可选 CloudBase Store | MIT；[腾讯云 CloudBase SDK](https://github.com/TencentCloudBase/node-sdk) |
| Axios（SDK 依赖） | 0.35.0 | SDK HTTP 请求；由根 overrides 固定 | MIT；[Axios](https://github.com/axios/axios) |
| TypeScript | 5.8.3 | 类型检查与后端编译 | Apache-2.0；[TypeScript](https://github.com/microsoft/TypeScript) |
| Vite | 6.4.6 | 前端开发与构建 | MIT；[Vite](https://github.com/vitejs/vite) |
| @vitejs/plugin-react | 4.7.0 | React 构建支持 | MIT；[插件仓库](https://github.com/vitejs/vite-plugin-react) |
| tsx | 4.23.15 | TypeScript 脚本与测试执行 | MIT；[tsx](https://github.com/privatenumber/tsx) |
| concurrently | 9.2.5 | 同时启动前后端开发进程 | MIT；[concurrently](https://github.com/open-cli-tools/concurrently) |

@types/node、@types/express、@types/react、@types/react-dom 等类型声明由 [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) 提供，具体版本与许可证见锁文件及安装包。上述表格是主要组件索引，不代替完整依赖树或各包许可文件；分发构建产物时仍应保留适用的版权与许可声明。

Node.js、Docker 和 Caddy 是运行/部署工具，不是本项目自行实现的基础设施。MiMo、DeepSeek 与知乎直答是外部模型服务，不属于随仓库分发的开源模型；密钥与账号配置不提交。
