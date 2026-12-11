// 构建时由 scripts/gen-whatsnew.mjs 从 CHANGELOG 生成，别直接改
export const WHATS_NEW: { version: string; date: string; zh: string; en: string }[] = [
 {
  "version": "0.17.0",
  "date": "2026-12-11",
  "zh": "### 新增\n- 图片默认居中（B 站反馈）：在插件设置里打开「图片默认居中」，单独一行、没设过对齐的图片就会居中，编辑和阅读视图都生效，粘贴进来的图片直接居中。点过左对齐、右对齐的图片不变，列表和引用里的图片也不动。工具条、改大小的手柄、「从库里插入图片」和「统一图片大小和对齐」都会把居中当成默认。不用装 gogoga 主题；已经在用主题「图片居中」的，两个开关开一个就行。笔记内容不会改，关掉就恢复靠左。",
  "en": "### Added\n- Center images by default (Bilibili feedback): turn on **Center images by default** in the plugin settings, and images on their own line that you haven't aligned are centered, in both editing and reading views. Pasted images are centered right away. Images you set to left or right keep their alignment, and images in lists and quotes stay where they are. The toolbar, the resize handles, Insert image from library and Make image sizes and alignment uniform all treat centered as the default. You don't need the gogoga theme for this; if you use the theme's **Center images** option, either one is enough. Your notes don't change: turn it off and images are left-aligned again."
 },
 {
  "version": "0.16.1",
  "date": "2026-12-10",
  "zh": "### 修复\n- 从网页复制 SVG 图片粘贴到笔记里，图片显示不出来，笔记里还留下一长串 `%22%20viewBox…` 这样的编码（用户反馈）。SVG 里常有 `rgb(…)`、`url(#…)` 这类带括号的写法，以前转存时图片地址在第一个右括号处就断了。现在整张 SVG 会完整存到本地，链接换成本地图片。\n- 转存前会检查 SVG 是否完整。不完整的不保存，原链接留在笔记里，并提示没下载下来。",
  "en": "### Fixed\n- Pasting an SVG image copied from a web page left a broken image and a long trail of code like `%22%20viewBox…` in the note (user feedback). SVGs often contain parentheses, as in `rgb(…)` or `url(#…)`, and the image address used to be cut off at the first closing parenthesis. The whole SVG is now saved locally and the link points to the local image.\n- SVGs are checked before they are saved. An incomplete one is not saved: the original link stays in the note and a notice says it couldn't be downloaded."
 },
 {
  "version": "0.16.0",
  "date": "2026-12-09",
  "zh": "### 新增\n- 文件名模板里的笔记名、原文件名可以限制长度（B 站用户反馈）：`{笔记名:20}`、`{原名:20}` 只取前 20 个字，比如 `{笔记名:20}-{日期}-{序号}`，笔记名再长文件名也不会太长。截完去掉末尾的空格和连字符；保存文件夹的模板里也能用，批量改名认得出截过的名字。\n- 在 gogoga Mind Map 里编辑图片（B 站用户反馈）：脑图 1.21.0 起，右键节点里的图片有「编辑图片 ▸」，用的就是本插件的裁剪旋转、标注、调整原图尺寸、透视校正、恢复编辑前的版本；在脑图里粘贴的图片也交给本插件命名、转格式，和在 Markdown 里粘贴一样。",
  "en": "### Added\n- Limit the length of the note name and the original name in the file name template (Bilibili feedback): `{note:20}` and `{name:20}` keep only the first 20 characters, e.g. `{note:20}-{date}-{seq}`, so long note names don't make long file names. Trailing spaces and dashes are trimmed. It works in the folder template too, and batch rename recognizes the shortened names.\n- Edit images in gogoga Mind Map (Bilibili feedback): from Mind Map 1.21.0, right-clicking an image in a node offers **Edit image ▸** with this plugin's crop and rotate, annotate, resize original, straighten perspective and restore tools. Images pasted into a mind map are also named and converted by this plugin, as when pasting in Markdown."
 },
 {
  "version": "0.15.0",
  "date": "2026-12-09",
  "zh": "### 新增\n- 点题注就能直接改（B 站用户反馈），不用再先选中图片、点工具条上的题注按钮。并排里点哪张图自己的题注，就改哪一张。\n- 裁剪窗口里的宽、高可以直接输入（B 站用户反馈）。裁剪框左上角不动，不会超出图片；锁定比例时另一边跟着变。每次修改都能 ⌘Z 撤回；在框里按回车只应用数值，不会保存。\n\n### 修复\n- 没设过宽度的图（比如刚粘贴的截图）拖手柄缩放时，图片会跟着鼠标走了（B 站用户反馈）。以前要松手后才一下变小。\n- 标题里的图（比如 `### ![[图.png]]`）现在也能选中、编辑（B 站用户反馈）。在脑图模式下给标题节点粘贴图片，写进笔记的就是这种。改宽度后仍是标题；不能对齐、并排。",
  "en": "### Added\n- Click a caption to edit it straight away. You no longer need to select the image and then press the caption button. In a row, clicking an image's own caption edits that one.\n- The crop window's width and height can be typed in. The crop box keeps its top-left corner and stays inside the image; with a ratio locked, the other side follows. Each change can be undone with Cmd/Ctrl+Z, and pressing Enter in the box only applies the number.\n\n### Fixed\n- Resizing an image that has no width yet, such as a freshly pasted screenshot, now follows the mouse while you drag. Before, the image only jumped to the new size after you let go.\n- Images inside headings, such as `### ![[image.png]]`, can now be selected and edited. This is what you get when you paste an image onto a heading topic in mind map mode. They stay headings when resized, but can't be aligned or put in rows."
 },
 {
  "version": "0.14.0",
  "date": "2026-12-09",
  "zh": "### 新增\n- 并排、拼图可以整组缩放（B 站用户反馈）：选中其中一张，拖整组外沿四个角里的任意一个，整组等比缩放并记住宽度；拖回最大，或右键「重置大小」，就恢复排满。\n- 在别的笔记里引用整组图片（B 站用户反馈）：右键图片「复制整组的引用」，会在这组最后一张图那一行末尾加块 ID，并复制 `![[笔记#^id]]`；粘到别的笔记里显示的是整组，排版、题注都跟原笔记一样。整篇嵌入笔记时，里面的并排、拼图也照原样显示。\n- 库外图片 `![](file:///…)` 现在也能排版（B 站用户反馈）：对齐、并排、题注、看大图都能用；裁剪、标注这些会改文件的功能不提供，库外的原图不会被改动。\n\n### 改进\n- 图床插件（Image auto upload、Imgur）不再被当成要停用的冲突插件（B 站用户反馈）：提示里说明，继续用图床只要关掉本插件的「粘贴、拖入图片时按模板命名」和「粘贴时转存网络图片」，并提供一键关掉这两项的按钮；对齐、并排、题注照样能用在图床的图片上。\n\n### 修复\n- 选中图片后，Excalidraw 的「在 Excalidraw 中标注图片」「裁剪图片」命令又能用了（[#7](https://github.com/JackWeiGogoga/gogoga-image/issues/7)）。Excalidraw 把图片换成画板后，这张图的对齐、题注注释行会一起去掉，不会露在笔记里；并排里的一张被换掉时，从并排里拆出来，其余几张照常排列。⌘Z 一步撤回。",
  "en": "### Added\n- Resize a whole side-by-side row or grid: select one of its images and drag any of the four corners around the group. The group scales evenly and remembers its width; drag it back to full size, or use **Reset size** in the right-click menu, to fill the row again.\n- Reuse a whole row or grid in another note: right-click an image and choose **Copy link to the whole group**. This adds a block ID to the group's last image line and copies `![[note#^id]]`. Pasted elsewhere, the group shows with the same layout and caption. Embedding the whole note keeps its rows and grids too.\n- Images outside the vault, written as `![](file:///…)`, are now laid out like other images: alignment, rows, captions and the image viewer all work. Editing tools that would change the file (crop, annotate and so on) are not offered, so the original file is never touched.\n\n### Improved\n- Image host plugins (Image auto upload, Imgur) are no longer flagged as something to turn off. The notice explains that you can keep using the image host by turning off this plugin's paste naming and web image download, and a button turns both off. Layout tools still work on hosted images.\n\n### Fixed\n- Excalidraw's **Annotate image in Excalidraw** and **Crop image** commands work on a selected image again ([#7](https://github.com/JackWeiGogoga/gogoga-image/issues/7)). When Excalidraw swaps the image for its drawing, the image's alignment and caption line is removed so it doesn't show as stray text, and an image taken from a row leaves the rest of the row intact. One Cmd/Ctrl+Z undoes the swap."
 },
 {
  "version": "0.13.0",
  "date": "2026-12-09",
  "zh": "### 新增\n- 统一图片尺寸和对齐（[#6](https://github.com/JackWeiGogoga/gogoga-image/issues/6)）：命令「统一图片尺寸和对齐」、笔记右键菜单「统一本篇图片尺寸和对齐」，选中一段文字后编辑器右键「统一选中图片的尺寸和对齐」只改选中的几行。可以等宽、等高（按每张图的原比例算出宽度，不会拉变形），也可以统一成左对齐、居中、右对齐；窗口里先显示会改动几张。并排、拼图里的图本来就等高铺满，只改对齐；文字环绕的图、列表里的图不改对齐。⌘Z 一步撤回。",
  "en": "### Added\n- Make image sizes and alignment uniform ([#6](https://github.com/JackWeiGogoga/gogoga-image/issues/6)): the command \"Make image sizes and alignment uniform\", **Make image sizes and alignment uniform in this note** in a note's menu, and, with text selected, **Make selected images uniform in size and alignment** in the editor's right-click menu (only the selected lines change). Give every image the same width or the same height (the width is worked out from each image's own proportions, so nothing is stretched), and/or the same alignment: left, center or right. The window shows how many images will change first. Side-by-side rows and grids already share a height and fill the row, so only their alignment changes; wrapped images and images in lists keep their alignment. One Cmd/Ctrl+Z undoes it all."
 },
 {
  "version": "0.12.0",
  "date": "2026-12-08",
  "zh": "### 新增\n- 图片链接的悬停预览里、点图片链接打开的单独图片标签页里，点一下图片就打开大图查看器，能缩放、拖动（[#5](https://github.com/JackWeiGogoga/gogoga-image/issues/5)）。手机上点图片链接看图时也能放大了。\n\n### 改进\n- 文件名模板用了 `{md5}` 时，内容完全相同的图片只存一份（[#4](https://github.com/JackWeiGogoga/gogoga-image/issues/4)）：再粘贴、拖入同一张图，直接用已有那张，不再存成「xxx-2」。\n- 批量处理里按 `{md5}` 模板改名时，如果发现和同文件夹里已有的图片内容完全一样（比如以前粘出来的「xxx-2」），这几张不改名，完成后问你要不要合并：合并后笔记和白板里的链接改指向留下的那张，重复的移进回收站。",
  "en": "### Added\n- Click an image in a link's hover preview, or in an image opened in its own tab, to open it in the image viewer with zoom and pan ([#5](https://github.com/JackWeiGogoga/gogoga-image/issues/5)). On phones, images opened from a link can now be zoomed too.\n\n### Changed\n- With `{md5}` in the file name template, identical images are stored once ([#4](https://github.com/JackWeiGogoga/gogoga-image/issues/4)): pasting or dropping the same image again reuses the existing file instead of saving \"xxx-2\".\n- When batch renaming with an `{md5}` template, images identical to one already in the same folder (such as old \"xxx-2\" copies) are left as they are, and afterwards you're asked whether to merge them: links in notes and canvases are pointed at the kept image and the duplicates go to the trash."
 },
 {
  "version": "0.11.0",
  "date": "2026-12-08",
  "zh": "### 新增\n- 阅读模式下右键图片有菜单了（[#3](https://github.com/JackWeiGogoga/gogoga-image/issues/3)）：并排、拼图里的图和网络图片以前右键没有反应。菜单里有复制图片、看大图（能左右切换这篇的其它图）；库里的图还有复制为 Base64、编辑图片、旋转、标注、调整原图尺寸、透视校正，以及原来的在新标签页打开、重命名等项。\n- 网络图片右键多了「复制图片链接」和「下载到本地」，阅读模式和编辑模式都有。下载后存到附件位置、按命名模板起名，笔记里这张图换成本地链接；编辑模式下 ⌘Z 撤回。",
  "en": "### Added\n- Right-clicking an image in Reading view now opens a menu ([#3](https://github.com/JackWeiGogoga/gogoga-image/issues/3)); images in side-by-side rows, grids and web images used to show nothing. It has Copy image and View image (switch to the note's other images with the arrow keys). Images in the vault also get Copy as Base64, Edit image, rotate, Annotate, Resize original, Perspective correction, plus the usual Open in new tab, Rename and so on.\n- Web images get \"Copy image link\" and \"Download to vault\" in both Reading view and the editor. Downloading saves the image to the attachment location with your naming template and switches this image's link to the local file; in the editor ⌘Z undoes it."
 },
 {
  "version": "0.10.3",
  "date": "2026-12-08",
  "zh": "### 新增\n- 环绕的图片旁边的字比图片短、笔记到这里就完了时，在实时预览里点图片下面的空白，会在图片下面新起一行、光标放过去，不用再一直回车（用户反馈）。环绕段数同时记成现有的段数，⌘Z 一步撤回。\n\n### 修复\n- 点图片旁边的空白处，有时图片像被选中、别的插件的文字格式条冒出来，光标在图片前面和下一行开头之间闪（用户反馈）。原因是按下后鼠标稍微一动（Windows 上按着不动也会）就被当成拖着选文字；现在挪过几像素才算拖选。",
  "en": "### Added\n- When the text beside a wrapped image is shorter than the image and the note ends there, clicking the empty space below the image in Live Preview starts a new line under it with the cursor there, instead of pressing Enter over and over (user feedback). The number of wrapped paragraphs is set to the current count; ⌘Z undoes it in one step.\n\n### Fixed\n- Clicking the empty space beside an image sometimes looked like it selected the image, brought up another plugin's text formatting bar, and made the cursor flicker between before the image and the start of the next line (user feedback). The slightest mouse movement after pressing (or none at all on Windows) was taken as dragging to select text; now it takes a few pixels."
 },
 {
  "version": "0.10.2",
  "date": "2026-12-08",
  "zh": "### 修复\n- 用 Linter 排过版的环绕图片：在实时预览里点图片时，注释下面那个空行不会再冒出来，旁边的文字不再往下跳一行又跳回去（用户反馈）。用方向键把光标移到那一行时照常显示，可以在那里打字。",
  "en": "### Fixed\n- Wrapped images formatted by Linter: clicking the image no longer brings back the blank line under its comment in Live Preview, so the text beside it stays put instead of jumping down a line and back. The line still shows when you move the cursor into it with the arrow keys, so you can type there."
 }
];
