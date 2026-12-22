# Paper Revise

英文论文降重与审校技能，适用于 Codex。可以只给英文稿，也可以附上相似度报告、AI 写作报告或多轮修改意见。默认保留作者原有的表达习惯、研究内容、篇幅和文档结构。

An editing skill for English research papers. It pairs plain-English revision with optional Chinese restatement and local DOCX comparison. Compare two Word manuscripts side by side, edit a passage, and save changes directly to a local DOCX. The Python tools and generated page work offline with no third-party dependencies.

![使用虚构研究展示的逐段审阅页](docs/review.png)

## 快速开始

下载 [最新版本](https://github.com/zhengqiuyang/paper-revise/releases/latest) 或克隆仓库。

```sh
git clone https://github.com/zhengqiuyang/paper-revise.git
```

将仓库内的 `skills/paper-revise` 整个目录复制到 Codex 的个人技能目录。已设置 `CODEX_HOME` 时使用其下的 `skills`，否则使用 `~/.codex/skills`。最终应能找到 `skills/paper-revise/SKILL.md`。已有同名技能时先比较版本，避免覆盖自己的修改。

打开新对话，附上稿件，输入以下任一请求。

> $paper-revise 帮我修改这篇英文论文。保留原格式和篇幅，给我一份可逐段对照、编辑并同步到 Word 的审阅页。

> $paper-revise 对照这两份报告，只改方法与讨论部分。以我最新的排版稿为准。

> $paper-revise Revise the abstract in plain English. Preserve the uncertainty, numerical results and citations. Return the before and after text.

也可以直接说“帮我给英文论文降重”。显式指定技能名可以减少歧义。

## 编辑时会做什么

- 识别报告类型，按上下文找到对应稿件和段落，避免误改新版本。
- 对难读的句子可先用中文复述研究事实，核对限定条件后写回英文。保留作者已经说清楚的内容。
- 按摘要、引言、相关工作、方法、实验、结论分别编辑。摘要默认用陈述句开头。
- 保持引文归属、数据单位、技术术语和证据强度。支持带版式的稿件，实际编辑能力取决于所在环境的文档工具。
- 完整 Word 修订稿默认配套离线对照页。需要在 Word 中直接接受或拒绝改动时，可要求制作带修订标记的文档。

## 在浏览器审阅 Word

1. 用桌面版 Edge 或 Chrome 打开本地 HTML 文件。目录按章节排列，可搜索、过滤已看项目和查看逐词差异。左边是原文，右边可以编辑。可采用原文、还原修订稿、撤销或标为已看。
2. 选择 **开启 Word 同步**。推荐先新建同步副本。也可以选生成页面时的修订稿，页面会核对版本。浏览器需要获得该文件的读写许可。
3. 停止输入约一秒后会写入文件，等待显示“已同步至 Word”。写入是单向的。请勿同时在 Word 或 WPS 中编辑同一文件。检测到外部修改时会暂停，请下载副本后自行合并。
4. 无法直接写入时可点击 **下载 Word**。进度保存在当前浏览器的本地存储中，重新打开后需要重新关联文件。清除页面记录不会删除下载的文档。不要用浏览器缓存代替备份。

**隐私提醒**　对照页内嵌完整修订稿（含其中的元数据和批注）与部分原稿。请像保护原论文一样保护 HTML、说明文件、对照报告和浏览器草稿。不要把它们提交到 GitHub。

### 无需安装技能的本地演示

使用 Python 3.10+，在仓库根目录运行下列命令。示例在 `private/demo` 下生成虚构论文的两份 DOCX 和 `review.html`，不会覆盖旧文件。

```sh
python tests/make_demo.py
```

### 使用自己的稿件

```sh
python skills/paper-revise/scripts/review_docx.py original.docx revised.docx --output review.html
```

可加 `--notes notes.json` 提供审阅说明，序号与静态对照工具一致。

```json
{
  "1": {
    "title": "研究对象与样本范围",
    "reason": "在首句说明比较对象，保留地点和样本量。"
  }
}
```

工具以修订稿为底稿，只替换可编辑文字。双括号 `⟦ ⟧` 内是受保护的公式、域或格式边界。两版的边界不兼容时不能一键采用原文。跨段合并、删除或复杂结构可能只读。段落重排请人工核对。表格、图片、页眉、脚注和文本框等不在编辑区域内。仅处理可信的无宏、无签名、常规 UTF-8 DOCX。压缩包及解压内容分别限 96 MiB，主文档 XML 限 32 MiB。

## 静态对照与测试

Python 3.10 或更高版本即可。以下命令在仓库根目录执行。

```sh
python skills/paper-revise/scripts/compare_docx.py original.docx revised.docx --report changes.md
python -m unittest discover -s tests -v
```

不加 `--report` 时只在终端打印摘要和复核项。指定该参数时必须使用未占用的 Markdown 文件名。脚本只读取两份 Word，静态报告不能写回稿件。退出码 0 表示运行完成，复核项仍需人工判断。退出码 2 表示参数、文件或解析出错。

段落按正文中非空的直属段落对齐。正文词数是估算值，可能与 Word 有差别。方括号数字引文、数字和部分单位按文本识别。表格、公式、媒体、域和部分附属文件会单独比较。格式或软件重新保存也可能触发提示。脚本不识别全部引用格式，不验证数值与研究对象的对应关系，也不渲染页面。公式在对照中会显示为简化文本，原文件的公式不变。请仅对可信的普通 DOCX 使用此工具。

## 隐私与边界

本项目独立开发，未获 Turnitin 官方认证，也没有接入其数据库或检测服务。AI 写作指标和相似度应分开解读，详见 [Turnitin 的报告说明](https://guides.turnitin.com/hc/en-us/articles/22774058814093-Using-the-AI-Writing-Report)。本项目不预测或承诺具体得分。引用、作者署名和使用 AI 的披露应遵守适用的期刊与机构要求。

本地脚本不联网。使用 AI 编辑稿件时仍应了解所选客户端和模型的文件处理方式。请勿把稿件、报告、生成的对照、账号信息或未经许可的审稿意见提交到仓库。测试只用合成数据。

## 许可证

[MIT](LICENSE)。
