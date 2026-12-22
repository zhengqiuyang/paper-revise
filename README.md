<h1 align="center">Paper Revise</h1>

<p align="center"><strong>英文论文改写、逐段审阅与 Word 同步</strong><br>
A Codex skill for revising academic English and reviewing DOCX edits locally.</p>

<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

<p align="center">
  <a href="https://github.com/zhengqiuyang/paper-revise/releases/latest">下载最新版</a> ·
  <a href="#安装技能">安装</a> ·
  <a href="#使用教程">使用教程</a> ·
  <a href="#可视化审阅">界面演示</a> ·
  <a href="#本地工具">命令行</a> ·
  <a href="LICENSE">MIT</a>
</p>

把排版好的英文论文交给 Codex，拿回一份 **Word 修订稿** 和一个 **可编辑的逐段对照页**。你可以看清每处改了什么，保留喜欢的表达，把自己的修改直接写回 Word。已有两版 DOCX 时，也可以单独运行本地工具。

![逐词对照模式下，左侧原文用橙色标出删改，右侧修订稿用绿色标出新增表达](docs/review.png)

*虚构的花园土温研究。摘要从 35 词改为 23 词，保留了 24 块样地、正午测量和六周观察期。*

## 从这里开始

| 你手边有什么 | 建议操作 | 得到什么 |
| --- | --- | --- |
| 一份英文稿，可能还有检测报告或审稿意见 | [安装技能](#安装技能)，在 Codex 中指定底稿和范围 | 英文修订稿，完整 Word 稿默认附审阅页 |
| 两份已经改好的 DOCX | [直接生成对照](#本地工具)，无需安装 Codex | 离线 HTML，可编辑并导出 Word |
| 想先体验界面 | [运行虚构示例](#试用示例)，不用提供自己的论文 | 7 处修改，可练习恢复原文、保护公式和保存 |

### 试用示例

下载并解压 [发行包](https://github.com/zhengqiuyang/paper-revise/releases/latest)，在能看到 `skills` 和 `tests` 的目录打开终端。使用 Python 3.10 或更高版本，运行以下命令。macOS 或 Linux 上可用 `python3`，Windows 上可用 `py`。

```sh
python tests/make_demo.py
```

用桌面版 Edge 或 Chrome 打开 `private/demo/review.html`。在右上角选择 **中文** 或 **English**。点击 **标出差异** 查看摘要，再去第 4 处尝试改写公式旁的句子。点击 **下载 Word**，检查导出的文档里是否保留了 ΔT。重复运行可指定新目录，如 `python tests/make_demo.py private/demo-2`。

## 项目特色

- **保留作者的表达。** 难读的长句可以先用中文讲清研究条件，再用常见英文重述。默认保留篇幅，用陈述句写摘要，已清楚的句子尽量少改。
- **按版本核对意见。** 有多轮报告时，按上下文定位旧稿中的标记，区分文字相似度与 AI 写作提示。作者后来修改的内容优先保留。
- **复核研究事实。** 对照脚本提示数值、常用单位、方括号引文、公式和表格变化。作者可以回到对应段落核查比较对象、误差方向和结论范围。
- **直接在排版稿上审阅。** 浏览器以修订稿为底稿，编辑正文并保留受保护的 Word 内容。支持逐词高亮、改动搜索、按进度筛选、撤销和单向同步。

## 安装技能

**手动安装**　从 [最新版本](https://github.com/zhengqiuyang/paper-revise/releases/latest) 下载 ZIP 并解压。把 `skills/paper-revise` 整个文件夹复制到个人技能目录。默认位置是 `~/.codex/skills/`，已设置 `CODEX_HOME` 时使用它下面的 `skills/`。请连同 `assets`、`agents` 和 `scripts` 一起复制。

**命令行安装**　也可获取 GitHub 当前版本，再按系统选择下面一组命令。已解压 ZIP 的用户从解压后的项目根目录执行安装命令即可。

```sh
git clone https://github.com/zhengqiuyang/paper-revise.git
cd paper-revise
```

<details>
<summary><strong>Windows · PowerShell</strong></summary>

```powershell
$skills = if ($env:CODEX_HOME) { Join-Path $env:CODEX_HOME 'skills' } else { Join-Path $HOME '.codex/skills' }
$target = Join-Path $skills 'paper-revise'
if (Test-Path -LiteralPath $target) { throw 'paper-revise already exists' }
New-Item -ItemType Directory -Force -Path $skills | Out-Null
Copy-Item -LiteralPath './skills/paper-revise' -Destination $target -Recurse
```

</details>

<details>
<summary><strong>macOS / Linux · Bash</strong></summary>

```bash
skills="${CODEX_HOME:-$HOME/.codex}/skills"
mkdir -p "$skills" && (
  if [ -e "$skills/paper-revise" ]; then
    echo "paper-revise already exists"
  else
    cp -R ./skills/paper-revise "$skills/"
  fi
)
```

</details>

两组安装命令都会保留已有的同名目录。升级时，先将旧版本备份到技能目录之外，再复制新版本。安装完成后检查 `skills/paper-revise/SKILL.md` 是否位于 Codex 个人目录下。在 Codex **新对话** 中输入 `$paper-revise` 调用。

## 使用教程

### 1. 选择底稿并说明修改范围

附上 DOCX 和需要参考的材料。以下三种请求可以直接复制，文件名按实际情况替换。

**整篇英文论文**

> $paper-revise 请在附上的 Word 排版稿上修改英文。用简单、准确的句式，保留原篇幅、数据、公式、引文和图表。给我一份修订稿和带中文修改理由的逐段审阅页。

**结合多轮报告**

> $paper-revise 以 final.docx 为准，对照两份报告，只改引言和讨论。保留我后来改过的句子。找不到对应段落的意见请单列。

**已有两版，只想对照**

> $paper-revise original.docx 是原稿，revised.docx 是修订稿。请直接生成可编辑的对照页和静态核对清单，保持两份输入文件不变。

### 2. 打开交付文件

| 文件示例 | 用途 |
| --- | --- |
| `revised.docx` | 查看完整排版，复核图表、分页和公式 |
| `review.html` | 在本地浏览器查看、修改并保存段落 |
| `changes.md` | 可选的静态清单，适合复核数值和引用，不能写回 Word |

## 可视化审阅

**切换语言**　审阅页首次打开时跟随浏览器的首选语言，中文环境显示中文，其他语言环境显示英文。点击右上角或同步弹窗中的 **中文 / English** 即可切换。浏览器允许本地存储时会记住选择。切换不会翻译论文原文、改变审阅进度或写入 Word。

旧版 HTML 是独立文件。请先保存已有改动，再用原稿和已保存的修订稿生成新的双语审阅页。

### 3. 查看差异并修改句子

左侧目录按章节排列，可以搜索改动中的关键词，或筛选待看和已改动的段落。点击 **标出差异**，橙色表示原稿被改动的文字，绿色表示当前稿新增的文字。点击 **返回编辑** 或右侧高亮区，继续修改英文。

![第 4 处正在编辑温差定义，右栏保留公式标记，左栏显示前三处已看](docs/edit.png)

| 操作 | 结果 |
| --- | --- |
| 采用原文 | 把左侧原句放回右栏。两版格式边界不兼容时此按钮不可用 |
| 还原修订稿 | 回到生成页面时的右栏内容 |
| 撤销本段操作 | 撤回本次打开页面后对该段的上一步修改 |
| 已看，下一处 | 记录进度并跳转。已看标记不影响保存，未查看的段落沿用修订稿 |

遇到 `⟦ΔT⟧` 这类标记时，可以修改两侧文字。保留标记和顺序，导出时会换回原有的公式、域或格式边界。

### 4. 将改动保存到 Word

点击 **开启 Word 同步**。首次使用推荐 **新建同步副本**，为审阅稿选择一个新文件名。若要直接修改原有修订稿，选择 **关联已有修订稿**，并选中生成此页时所用的修订稿。页面会检查文件版本。

<img src="docs/sync.png" alt="选择同步文件的弹窗，可关联已有修订稿或新建同步副本" width="540">

授权后，停止输入约一秒，等待右上角显示 **已同步至 Word**。同步方向为 **审阅页 → 本地 DOCX**。请避免同时用 Word 或 WPS 编辑同一文件。重新打开审阅页后需要重新关联文件。

- **浏览器无法直接保存**　点击 **下载 Word** 获取完整副本。
- **检测到外部改动**　页面会暂停写入。先下载副本，再与外部版本核对。
- **准备清除记录**　先保存 Word。浏览器本地记录含审阅进度和草稿，清除后不会删除已写出的文件。

## 本地工具

两份稿件的顺序是 **原稿在前、修订稿在后**。在项目根目录运行，只需 Python 3.10+ 标准库。输出路径请使用新文件名。

```sh
python skills/paper-revise/scripts/review_docx.py original.docx revised.docx --output review.html
python skills/paper-revise/scripts/compare_docx.py original.docx revised.docx --report changes.md
```

<details>
<summary><strong>自定义每处修改的标题和理由</strong></summary>

按静态清单中的改动序号创建 UTF-8 文件 `notes.json`，从 1 开始。`title` 和 `reason` 各自可填一段固定文字，或提供 `zh`、`en` 两种版本随界面切换。只有一种版本时原样显示。

```json
{
  "1": {
    "title": {"zh": "研究对象与样本范围", "en": "Study setting and sample"},
    "reason": {
      "zh": "在首句说明比较对象，保留地点和样本量。",
      "en": "Name the comparison first. Keep the setting and sample size."
    }
  }
}
```

```sh
python skills/paper-revise/scripts/review_docx.py original.docx revised.docx --output annotated.html --notes notes.json
```

</details>

<details>
<summary><strong>支持范围、核对清单与测试</strong></summary>

- 仅处理可信的普通 DOCX，主文档为 UTF-8 XML，文件无宏、无数字签名。压缩包和解压内容各限 96 MiB，主文档 XML 限 32 MiB。
- 对照按主文档直属的非空正文段落对齐。大幅重排后请人工核对。合段、删除和复杂修订可能只读。表格、图片、页眉、脚注和文本框不在编辑区内。只有格式或表格变化时，使用静态清单和 Word 检查。
- 静态脚本省略 `--report` 时只输出摘要和复核项。词数为估算值。数字和引文检查不能验证研究结论，重新保存文件也可能触发格式提示。交稿前请用 Word 核查最终版面。
- 退出码 0 表示运行完成，2 表示参数、文件或解析错误。运行测试使用 `python -m unittest discover -s tests -v`。

</details>

## 隐私与学术规范

> [!IMPORTANT]
> 审阅页内嵌完整修订稿（含其中的元数据和批注）以及原文片段。请将 HTML、DOCX、报告和说明文件保存在私人目录中。提交问题时请用虚构示例。

对照脚本和浏览器审阅页可离线运行。用 Codex 编辑稿件时，文件处理方式取决于客户端和所选模型。请遵守期刊及机构对引用、作者署名和 AI 使用披露的要求。

本项目与 Turnitin 无隶属关系，未接入其数据库或检测服务，不预测或保证分数。[Turnitin 报告说明](https://guides.turnitin.com/hc/en-us/articles/22774058814093-Using-the-AI-Writing-Report) 解释了 AI 写作指标和相似度的区别。

[MIT 许可证](LICENSE) · [反馈问题](https://github.com/zhengqiuyang/paper-revise/issues) · [English](README.en.md)
