# 离线词典

运行时使用 Kaikki English / Chinese / Japanese / Italian 与 CC-CEDICT 五个 SQLite 库。每库按需只读查询，页缓存上限 4 MiB，mmap 关闭；原始下载和数据库不随公开仓库分发。来源、SHA-256 和裁剪字段见 `data-dictionaries/sources.json`，署名与许可见同目录的 LICENSE / NOTICE。

构建器使用 Python 标准库，不下载文件、不访问模型或社区接口。准备一个本地目录，其中 `downloads/` 存放 sources.json 指定文件，`selected-downloads.json` 为 sources.json 中 `sources` 数组的副本（必须保留 name、local、sha256）。数据必须与固定哈希一致；新版本数据需要先审核并更新来源记录，不能跳过校验。

```bash
npm run dict:build -- --probe /path/to/local-dictionary-files --output data-dictionaries/sqlite
```

输出包含 `kaikki-en.sqlite`、`kaikki-zh.sqlite`、`kaikki-ja.sqlite`、`kaikki-it.sqlite`、`cedict.sqlite` 和 `version.json`。需要约 600 MiB 词库空间，另留原始文件和构建临时空间；不覆盖已存在的库。

在本地 `.env` 设置 `DICTIONARY_EVIDENCE=true`、`DICT_DIR` 指向输出目录。单独运行查询命令时，也需向该进程提供 `DICT_DIR` 环境变量：

```bash
DICT_DIR=data-dictionaries/sqlite npm run dict -- 缘分 zh en
```

Docker 使用只读 bind mount 挂入词库，`DICT_DIR` 指向容器内目录。不要挂载整个应用数据目录；不要将 SQLite 打进镜像。关闭开关后不加载 SQLite；启动检查失败时退回普通生成路径并发出固定警告，因此不能只凭开关判断词库是否可用。

知乎检索、历史追问和 OAuth 默认关闭；已有引用保留。生成使用 MiMo → DeepSeek，不经过知乎直答。词典段落存在只证明引用可定位，不自动保证语义推断正确。
